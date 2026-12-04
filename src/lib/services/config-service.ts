import { prisma } from "../prisma";
import { NotFoundError } from "../errors";
import {
  CUSTOMER_TYPE_START_STAGE_CODES,
  MILESTONE_DEFAULT_DAYS,
  MilestoneStageCode,
  normalizeMilestoneDefaultDays,
} from "../constants";
import { appConfigCache, APP_CONFIG_TTL_MS } from "./shared";

export const LOGIN_LOG_RETENTION_DAYS = 30;
export const USER_LOGIN_LOG_PREFIX = "user_login_logs_";
const USER_LOGIN_LOG_PER_USER_MAX = 200;

export function getUserLoginLogsConfigKey(userId: string): string {
  return `${USER_LOGIN_LOG_PREFIX}${userId}`;
}

function parseLoginLogArray(rawValue: string | null | undefined): LoginLogRecord[] {
  if (!rawValue) return [];
  try {
    const parsed = JSON.parse(rawValue);
    return Array.isArray(parsed) ? (parsed as LoginLogRecord[]) : [];
  } catch {
    return [];
  }
}

export interface LoginLogRecord {
  id: string;
  userId: string;
  employeeNo: string;
  userName: string;
  role: string;
  loginAt: string;
  ipAddress?: string;
  userAgent?: string;
  status: "SUCCESS" | "FAILED";
  failureReason?: string;
}

/**
 * 過濾並僅保留最近 N 天（預設 30 天）內的登入紀錄
 */
export function pruneLoginLogs<T extends { loginAt: string }>(
  records: T[],
  retentionDays: number = LOGIN_LOG_RETENTION_DAYS,
  now: Date = new Date(),
): T[] {
  const cutoffMs = now.getTime() - Math.max(1, retentionDays) * 24 * 60 * 60 * 1000;
  return records.filter((r) => {
    const ms = new Date(r.loginAt).getTime();
    return !Number.isNaN(ms) && ms >= cutoffMs;
  });
}

export const ConfigService = {
  async getAppConfig<T = unknown>(key: string, defaultValue?: T): Promise<T> {
    const cached = appConfigCache.get(key);
    if (cached && cached.expiresAt > Date.now()) {
      return cached.value as T;
    }
    const config = await prisma.appConfig.findUnique({ where: { key } });
    if (!config) {
      if (defaultValue !== undefined) return defaultValue;
      throw new NotFoundError(`找不到設定項目: ${key}`);
    }
    const parsed = JSON.parse(config.value) as T;
    appConfigCache.set(key, { value: parsed, expiresAt: Date.now() + APP_CONFIG_TTL_MS });
    return parsed;
  },

  async setAppConfig(key: string, value: unknown) {
    const stringValue = JSON.stringify(value);
    const updated = await prisma.appConfig.upsert({
      where: { key },
      create: { id: key, key, value: stringValue },
      update: { value: stringValue },
    });
    appConfigCache.set(key, { value, expiresAt: Date.now() + APP_CONFIG_TTL_MS });
    return updated;
  },

  async getMilestoneDefaultDays(): Promise<Record<string, number>> {
    const raw = await ConfigService.getAppConfig<Record<string, number>>(
      "milestone_default_days",
      MILESTONE_DEFAULT_DAYS,
    );
    return normalizeMilestoneDefaultDays(raw);
  },

  async getCustomerTypeStartStages(): Promise<Record<string, MilestoneStageCode>> {
    return ConfigService.getAppConfig<Record<string, MilestoneStageCode>>(
      "customer_type_start_stages",
      CUSTOMER_TYPE_START_STAGE_CODES as Record<string, MilestoneStageCode>
    );
  },

  async recordLoginLog(log: {
    userId: string;
    employeeNo: string;
    userName: string;
    role: string;
    loginAt: string;
    ipAddress?: string;
    userAgent?: string;
    status: "SUCCESS" | "FAILED";
    failureReason?: string;
  }) {
    const key = getUserLoginLogsConfigKey(log.userId);
    const newRecord: LoginLogRecord = {
      id: `log_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`,
      ...log,
    };

    try {
      const prismaWithTx = prisma as unknown as {
        $transaction?: typeof prisma.$transaction;
        appConfig?: typeof prisma.appConfig;
      };

      const appendWithClient = async (
        client: Pick<typeof prisma, "appConfig">,
      ) => {
        const existingRow =
          typeof client.appConfig?.findUnique === "function"
            ? await client.appConfig.findUnique({ where: { key } })
            : null;
        const records = parseLoginLogArray(existingRow?.value);
        const updated = pruneLoginLogs([newRecord, ...records]).slice(
          0,
          USER_LOGIN_LOG_PER_USER_MAX,
        );
        const stringValue = JSON.stringify(updated);
        if (typeof client.appConfig?.upsert === "function") {
          await client.appConfig.upsert({
            where: { key },
            create: { id: key, key, value: stringValue },
            update: { value: stringValue },
          });
        }
      };

      if (typeof prismaWithTx.$transaction === "function") {
        await prismaWithTx.$transaction(async (tx) => {
          const rawTx = tx as unknown as {
            $queryRaw?: (strings: TemplateStringsArray, ...values: unknown[]) => Promise<unknown>;
          };
          if (typeof rawTx.$queryRaw === "function") {
            await rawTx.$queryRaw`SELECT id FROM app_configs WHERE key = ${key} FOR UPDATE`;
          }
          await appendWithClient(tx as unknown as Pick<typeof prisma, "appConfig">);
        });
      } else {
        await appendWithClient(prisma as unknown as Pick<typeof prisma, "appConfig">);
      }
    } catch (error) {
      console.error("Failed to record login log:", error);
    }
  },

  async getLoginLogsByUser(targetUserId: string) {
    const targetUser = await prisma.user.findFirst({
      where: {
        OR: [{ id: targetUserId }, { email: targetUserId }],
      },
      select: { id: true, email: true },
    });

    const targetId = targetUser?.id || targetUserId;
    const targetEmployeeNo = targetUser?.email;
    const perUserKey = getUserLoginLogsConfigKey(targetId);

    const [perUserRow, legacyRow] = await Promise.all([
      prisma.appConfig.findUnique({ where: { key: perUserKey } }).catch(() => null),
      prisma.appConfig.findUnique({ where: { key: "login_records" } }).catch(() => null),
    ]);

    const perUserLogs = parseLoginLogArray(perUserRow?.value);
    const legacyLogs = parseLoginLogArray(legacyRow?.value).filter((r) => {
      if (r.userId === targetId) return true;
      if (targetEmployeeNo && r.employeeNo?.toLowerCase() === targetEmployeeNo.toLowerCase()) return true;
      return false;
    });

    const mergedById = new Map<string, LoginLogRecord>();
    for (const record of [...perUserLogs, ...legacyLogs]) {
      if (record && record.id && !mergedById.has(record.id)) {
        mergedById.set(record.id, record);
      }
    }

    return pruneLoginLogs(Array.from(mergedById.values())).sort(
      (a, b) => new Date(b.loginAt).getTime() - new Date(a.loginAt).getTime(),
    );
  },

  async getLatestLoginAtByUsers(
    users: Array<{ id: string; email: string }>,
  ): Promise<Map<string, string>> {
    const [perUserRows, legacyRow] = await Promise.all([
      typeof (prisma.appConfig as unknown as { findMany?: unknown }).findMany === "function"
        ? prisma.appConfig
            .findMany({ where: { key: { startsWith: USER_LOGIN_LOG_PREFIX } } })
            .catch(() => [])
        : Promise.resolve([]),
      prisma.appConfig.findUnique({ where: { key: "login_records" } }).catch(() => null),
    ]);

    const perUserLatestMap = new Map<string, string>();
    for (const row of perUserRows) {
      const uid = row.key.slice(USER_LOGIN_LOG_PREFIX.length);
      if (!uid) continue;
      const records = pruneLoginLogs(parseLoginLogArray(row.value));
      let bestMs = -1;
      let bestIso = "";
      for (const r of records) {
        if (r.status === "FAILED") continue;
        const ms = new Date(r.loginAt).getTime();
        if (!Number.isNaN(ms) && ms > bestMs) {
          bestMs = ms;
          bestIso = r.loginAt;
        }
      }
      if (bestIso) {
        perUserLatestMap.set(uid, bestIso);
      }
    }

    const legacyRecords = pruneLoginLogs(parseLoginLogArray(legacyRow?.value)).filter(
      (r) => r.status !== "FAILED",
    );

    const result = new Map<string, string>();
    for (const u of users) {
      let latestIso = perUserLatestMap.get(u.id) || "";
      let latestMs = latestIso ? new Date(latestIso).getTime() : -1;
      const emailLower = u.email?.toLowerCase();

      for (const r of legacyRecords) {
        if (
          r.userId === u.id ||
          (emailLower && r.employeeNo?.toLowerCase() === emailLower)
        ) {
          const ms = new Date(r.loginAt).getTime();
          if (!Number.isNaN(ms) && ms > latestMs) {
            latestMs = ms;
            latestIso = r.loginAt;
          }
        }
      }

      if (latestIso) {
        result.set(u.id, latestIso);
      }
    }

    return result;
  },
};
