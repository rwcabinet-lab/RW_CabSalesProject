import { createHash } from "crypto";
import { prisma } from "@/lib/prisma";

/**
 * 登入端點防暴力破解與連線限流機制 (Login Rate Limiter)
 * 1. IP 維度：防止單一 IP 短時間內發動分散式掃描或撞庫（1 分鐘至多 10 次嘗試）
 * 2. 帳號維度：防止針對特定員工編號進行密碼字典暴力破解（15 分鐘內連續失敗 5 次即鎖定 15 分鐘）
 * 3. 登入成功時：自動重設該帳號之失敗計數器
 * 4. 支援跨執行個體 / 重啟持久化（依帳號與 IP 各自獨立寫入 app_configs，避免共用大物件鎖競爭）
 */

export interface AttemptRecord {
  count: number;
  firstAttemptAt: number;
  lockedUntil?: number;
}

export const IP_WINDOW_MS = 60 * 1000; // 1 分鐘
export const IP_MAX_ATTEMPTS = 10; // 1 分鐘至多 10 次

export const ACCOUNT_WINDOW_MS = 15 * 60 * 1000; // 15 分鐘
export const ACCOUNT_MAX_FAILURES = 5; // 連續 5 次失敗
export const ACCOUNT_LOCKOUT_MS = 15 * 60 * 1000; // 鎖定 15 分鐘

export const AUTH_IP_LIMIT_PREFIX = "auth_ip_limit_";
export const AUTH_LOCKOUT_PREFIX = "auth_lockout_";

const globalForRateLimit = globalThis as unknown as {
  loginIpAttempts?: Map<string, AttemptRecord>;
  loginAccountFailures?: Map<string, AttemptRecord>;
};

const ipAttempts = globalForRateLimit.loginIpAttempts ?? new Map<string, AttemptRecord>();
const accountFailures = globalForRateLimit.loginAccountFailures ?? new Map<string, AttemptRecord>();

globalForRateLimit.loginIpAttempts = ipAttempts;
globalForRateLimit.loginAccountFailures = accountFailures;

export interface RateLimitResult {
  allowed: boolean;
  error?: string;
  retryAfterSeconds?: number;
}

export function getIpLimitConfigKey(ip: string): string {
  const normalized = ip.trim() || "unknown";
  const digest = createHash("sha256").update(normalized).digest("hex").slice(0, 24);
  return `${AUTH_IP_LIMIT_PREFIX}${digest}`;
}

export function getAccountLockoutConfigKey(employeeNo: string): string {
  const normalized = employeeNo.trim().toLowerCase();
  const digest = createHash("sha256").update(normalized).digest("hex").slice(0, 24);
  return `${AUTH_LOCKOUT_PREFIX}${digest}`;
}

function isIpRecordValid(record: AttemptRecord, now: number): boolean {
  return now - record.firstAttemptAt < IP_WINDOW_MS;
}

function isAccountRecordValid(record: AttemptRecord, now: number): boolean {
  if (typeof record.lockedUntil === "number" && now < record.lockedUntil) {
    return true;
  }
  return now - record.firstAttemptAt < ACCOUNT_WINDOW_MS;
}

function parseAttemptRecord(rawValue: string): AttemptRecord | null {
  try {
    const parsed = JSON.parse(rawValue) as Partial<AttemptRecord>;
    if (
      typeof parsed.count === "number" &&
      Number.isFinite(parsed.count) &&
      typeof parsed.firstAttemptAt === "number" &&
      Number.isFinite(parsed.firstAttemptAt)
    ) {
      return {
        count: parsed.count,
        firstAttemptAt: parsed.firstAttemptAt,
        ...(typeof parsed.lockedUntil === "number" && Number.isFinite(parsed.lockedUntil)
          ? { lockedUntil: parsed.lockedUntil }
          : {}),
      };
    }
  } catch {
    // 忽略異常紀錄
  }
  return null;
}

function mergeRecords(
  current: AttemptRecord | undefined,
  incoming: AttemptRecord | null,
  validator: (r: AttemptRecord, now: number) => boolean,
  now: number,
): AttemptRecord | undefined {
  const currValid = current && validator(current, now) ? current : undefined;
  const incValid = incoming && validator(incoming, now) ? incoming : undefined;
  if (!currValid) return incValid;
  if (!incValid) return currValid;

  const sameWindow = Math.abs(currValid.firstAttemptAt - incValid.firstAttemptAt) < ACCOUNT_WINDOW_MS;
  const lockedUntil = Math.max(currValid.lockedUntil ?? 0, incValid.lockedUntil ?? 0) || undefined;
  return {
    count: sameWindow ? Math.max(currValid.count, incValid.count) : Math.max(currValid.count, incValid.count),
    firstAttemptAt: Math.min(currValid.firstAttemptAt, incValid.firstAttemptAt),
    ...(lockedUntil ? { lockedUntil } : {}),
  };
}

/**
 * 檢查當前請求 IP 與目標工號是否處於限流或安全鎖定狀態（同步記憶體版）
 */
export function checkLoginRateLimit(ip: string, employeeNo?: string): RateLimitResult {
  const now = Date.now();

  // 1. IP 維度檢查
  const ipKey = ip.trim() || "unknown";
  const ipRecord = ipAttempts.get(ipKey);
  if (ipRecord) {
    if (now - ipRecord.firstAttemptAt < IP_WINDOW_MS) {
      if (ipRecord.count >= IP_MAX_ATTEMPTS) {
        const retryAfterSeconds = Math.max(1, Math.ceil((ipRecord.firstAttemptAt + IP_WINDOW_MS - now) / 1000));
        return {
          allowed: false,
          error: `連線嘗試過於頻繁，為維護安全，請於 ${retryAfterSeconds} 秒後重試`,
          retryAfterSeconds,
        };
      }
    } else {
      ipAttempts.delete(ipKey);
    }
  }

  // 2. 帳號/工號維度失敗鎖定檢查
  if (employeeNo) {
    const accKey = employeeNo.trim().toLowerCase();
    const accRecord = accountFailures.get(accKey);
    if (accRecord) {
      if (accRecord.lockedUntil && now < accRecord.lockedUntil) {
        const retryAfterSeconds = Math.max(1, Math.ceil((accRecord.lockedUntil - now) / 1000));
        const retryMinutes = Math.ceil(retryAfterSeconds / 60);
        return {
          allowed: false,
          error: `帳號連續登入失敗已達上限，已啟動防護鎖定，請於 ${retryMinutes} 分鐘後再試`,
          retryAfterSeconds,
        };
      }
      if (now - accRecord.firstAttemptAt >= ACCOUNT_WINDOW_MS) {
        accountFailures.delete(accKey);
      }
    }
  }

  return { allowed: true };
}

/**
 * 檢查當前請求 IP 與目標工號之限流／鎖定狀態（同步結合 PostgreSQL 持久化紀錄，重啟與多執行個體不重置）
 */
export async function checkLoginRateLimitPersistent(
  ip: string,
  employeeNo?: string,
): Promise<RateLimitResult> {
  const syncResult = checkLoginRateLimit(ip, employeeNo);
  if (!syncResult.allowed) return syncResult;

  const appConfigDelegate = (prisma as unknown as {
    appConfig?: {
      findMany?: typeof prisma.appConfig.findMany;
      deleteMany?: typeof prisma.appConfig.deleteMany;
    };
  }).appConfig;
  if (typeof appConfigDelegate?.findMany !== "function") {
    return syncResult;
  }

  const now = Date.now();
  const ipKey = ip.trim() || "unknown";
  const ipConfigKey = getIpLimitConfigKey(ipKey);
  const accKey = employeeNo ? employeeNo.trim().toLowerCase() : "";
  const accConfigKey = accKey ? getAccountLockoutConfigKey(accKey) : "";
  const keys = accConfigKey ? [ipConfigKey, accConfigKey] : [ipConfigKey];

  try {
    const rows = await appConfigDelegate.findMany({
      where: { key: { in: keys } },
    });
    const expiredKeys: string[] = [];

    for (const row of rows) {
      const parsed = parseAttemptRecord(row.value);
      if (row.key === ipConfigKey) {
        if (parsed && isIpRecordValid(parsed, now)) {
          const merged = mergeRecords(ipAttempts.get(ipKey), parsed, isIpRecordValid, now);
          if (merged) ipAttempts.set(ipKey, merged);
        } else {
          expiredKeys.push(ipConfigKey);
        }
      } else if (accConfigKey && row.key === accConfigKey) {
        if (parsed && isAccountRecordValid(parsed, now)) {
          const merged = mergeRecords(accountFailures.get(accKey), parsed, isAccountRecordValid, now);
          if (merged) accountFailures.set(accKey, merged);
        } else {
          expiredKeys.push(accConfigKey);
        }
      }
    }

    if (expiredKeys.length > 0 && typeof appConfigDelegate.deleteMany === "function") {
      void appConfigDelegate.deleteMany({ where: { key: { in: expiredKeys } } }).catch(() => {});
    }
  } catch (error) {
    console.error("Failed to check persistent login rate limit:", error);
  }

  return checkLoginRateLimit(ip, employeeNo);
}

/**
 * 記錄一次登入請求（用於 IP 維度計數）
 */
export function recordLoginAttempt(ip: string): void {
  const now = Date.now();
  const ipKey = ip.trim() || "unknown";
  const ipRecord = ipAttempts.get(ipKey);

  if (!ipRecord || now - ipRecord.firstAttemptAt >= IP_WINDOW_MS) {
    ipAttempts.set(ipKey, { count: 1, firstAttemptAt: now });
  } else {
    ipRecord.count += 1;
  }
}

async function persistAttemptIncrement(
  configKey: string,
  windowMs: number,
  maxBeforeLock: number | null,
  lockoutMs: number,
  now: number,
): Promise<AttemptRecord> {
  const fallbackRecord: AttemptRecord = { count: 1, firstAttemptAt: now };

  const upsertSingleRow = async (
    client: Pick<typeof prisma, "appConfig">,
    existingRaw?: string | null,
  ): Promise<AttemptRecord> => {
    const existing = existingRaw ? parseAttemptRecord(existingRaw) : null;
    const isExpired =
      !existing ||
      (!(typeof existing.lockedUntil === "number" && now < existing.lockedUntil) &&
        now - existing.firstAttemptAt >= windowMs);

    const nextRecord: AttemptRecord = isExpired
      ? { count: 1, firstAttemptAt: now }
      : {
          count: existing.count + 1,
          firstAttemptAt: existing.firstAttemptAt,
          ...(existing.lockedUntil ? { lockedUntil: existing.lockedUntil } : {}),
        };

    if (maxBeforeLock !== null && nextRecord.count >= maxBeforeLock) {
      nextRecord.lockedUntil = Math.max(nextRecord.lockedUntil ?? 0, now + lockoutMs);
    }

    const stringValue = JSON.stringify(nextRecord);
    if (typeof client.appConfig?.upsert === "function") {
      await client.appConfig.upsert({
        where: { key: configKey },
        create: { id: configKey, key: configKey, value: stringValue },
        update: { value: stringValue },
      });
    }
    return nextRecord;
  };

  try {
    const prismaWithTx = prisma as unknown as {
      $transaction?: typeof prisma.$transaction;
      appConfig?: typeof prisma.appConfig;
    };

    if (typeof prismaWithTx.$transaction === "function") {
      return await prismaWithTx.$transaction(async (tx) => {
        const rawTx = tx as unknown as {
          $queryRaw?: (strings: TemplateStringsArray, ...values: unknown[]) => Promise<unknown>;
          appConfig?: typeof prisma.appConfig;
        };
        if (typeof rawTx.$queryRaw === "function") {
          await rawTx.$queryRaw`SELECT id FROM app_configs WHERE key = ${configKey} FOR UPDATE`;
        }
        const existingRow =
          typeof rawTx.appConfig?.findUnique === "function"
            ? await rawTx.appConfig.findUnique({ where: { key: configKey } })
            : null;
        return upsertSingleRow(tx as unknown as Pick<typeof prisma, "appConfig">, existingRow?.value);
      });
    }

    if (typeof prismaWithTx.appConfig?.findUnique === "function") {
      const existingRow = await prismaWithTx.appConfig.findUnique({ where: { key: configKey } });
      return await upsertSingleRow(prisma as unknown as Pick<typeof prisma, "appConfig">, existingRow?.value);
    }
  } catch (error) {
    console.error("Failed to persist login attempt increment:", error);
  }

  return fallbackRecord;
}

/**
 * 記錄一次登入請求並同步持久化（IP 維度）
 */
export async function recordLoginAttemptPersistent(ip: string): Promise<void> {
  recordLoginAttempt(ip);
  const ipKey = ip.trim() || "unknown";
  const now = Date.now();
  const next = await persistAttemptIncrement(
    getIpLimitConfigKey(ipKey),
    IP_WINDOW_MS,
    null,
    0,
    now,
  );
  const merged = mergeRecords(ipAttempts.get(ipKey), next, isIpRecordValid, now);
  if (merged) ipAttempts.set(ipKey, merged);
}

/**
 * 記錄一次登入失敗（用於帳號防暴力猜測計數）
 */
export function recordLoginFailure(employeeNo?: string): void {
  if (!employeeNo) return;
  const now = Date.now();
  const accKey = employeeNo.trim().toLowerCase();
  const accRecord = accountFailures.get(accKey);

  if (!accRecord || now - accRecord.firstAttemptAt >= ACCOUNT_WINDOW_MS) {
    accountFailures.set(accKey, { count: 1, firstAttemptAt: now });
  } else {
    accRecord.count += 1;
    if (accRecord.count >= ACCOUNT_MAX_FAILURES) {
      accRecord.lockedUntil = now + ACCOUNT_LOCKOUT_MS;
    }
  }
}

/**
 * 記錄一次登入失敗並原子持久化至資料庫，確保伺服器重啟或多節點負載平衡時鎖定狀態持續有效
 */
export async function recordLoginFailurePersistent(employeeNo?: string): Promise<void> {
  if (!employeeNo) return;
  recordLoginFailure(employeeNo);
  const accKey = employeeNo.trim().toLowerCase();
  const now = Date.now();
  const next = await persistAttemptIncrement(
    getAccountLockoutConfigKey(accKey),
    ACCOUNT_WINDOW_MS,
    ACCOUNT_MAX_FAILURES,
    ACCOUNT_LOCKOUT_MS,
    now,
  );
  const merged = mergeRecords(accountFailures.get(accKey), next, isAccountRecordValid, now);
  if (merged) accountFailures.set(accKey, merged);
}

/**
 * 登入成功時，立即清除該帳號累積之失敗計數與鎖定
 */
export function recordLoginSuccess(employeeNo?: string): void {
  if (!employeeNo) return;
  accountFailures.delete(employeeNo.trim().toLowerCase());
}

/**
 * 登入成功時，同時清除記憶體與資料庫的帳號失敗鎖定紀錄
 */
export async function recordLoginSuccessPersistent(employeeNo?: string): Promise<void> {
  if (!employeeNo) return;
  recordLoginSuccess(employeeNo);
  const appConfigDelegate = (prisma as unknown as {
    appConfig?: { deleteMany?: typeof prisma.appConfig.deleteMany };
  }).appConfig;
  if (typeof appConfigDelegate?.deleteMany !== "function") return;

  try {
    await appConfigDelegate.deleteMany({
      where: { key: getAccountLockoutConfigKey(employeeNo) },
    });
  } catch (error) {
    console.error("Failed to clear persistent login failure lockout:", error);
  }
}

/**
 * 清除所有記憶體限流狀態（供測試與系統維護使用）
 */
export function clearRateLimits(): void {
  ipAttempts.clear();
  accountFailures.clear();
}
