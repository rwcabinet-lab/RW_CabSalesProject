import { prisma } from "@/lib/prisma";
import {
  hasUserChangedPassword,
  PASSWORD_CHANGED_CONFIG_KEY,
  type PasswordChangedMap,
} from "@/lib/password";
import { ConfigService } from "@/lib/services/config-service";

export const USER_AUTH_CONFIG_PREFIX = "user_auth_";

export interface UserAuthRecord {
  passwordHash?: string | null;
  passwordChangedAt?: string | null;
  updatedAt: string;
}

export interface UserPasswordState {
  passwordHash: string | null;
  mustChangePassword: boolean;
}

export function getUserAuthConfigKey(userId: string): string {
  return `${USER_AUTH_CONFIG_PREFIX}${userId}`;
}

function parseUserAuthRecord(rawValue: string): UserAuthRecord | null {
  try {
    const parsed = JSON.parse(rawValue) as Partial<UserAuthRecord>;
    if (parsed && typeof parsed === "object") {
      return {
        ...(parsed.passwordHash !== undefined ? { passwordHash: parsed.passwordHash } : {}),
        ...(parsed.passwordChangedAt !== undefined
          ? { passwordChangedAt: parsed.passwordChangedAt }
          : {}),
        updatedAt: typeof parsed.updatedAt === "string" ? parsed.updatedAt : "",
      };
    }
  } catch {
    // 忽略異常格式
  }
  return null;
}

/**
 * 讀取單一使用者密碼雜湊與改密狀態（優先讀取獨立使用者金鑰 user_auth_<userId>，無資料時向下相容舊版共享設定）
 */
export async function getUserPasswordState(
  userId: string,
  employeeNo?: string | null,
): Promise<UserPasswordState> {
  const key = getUserAuthConfigKey(userId);
  let perUserRecord: UserAuthRecord | null = null;

  const appConfigDelegate = (prisma as unknown as {
    appConfig?: { findUnique?: typeof prisma.appConfig.findUnique };
  }).appConfig;

  if (typeof appConfigDelegate?.findUnique === "function") {
    try {
      const row = await appConfigDelegate.findUnique({ where: { key } });
      if (row?.value) {
        perUserRecord = parseUserAuthRecord(row.value);
      }
    } catch (error) {
      console.error("Failed to read per-user auth state:", error);
    }
  }

  const hasPerUserHash =
    perUserRecord !== null && typeof perUserRecord.passwordHash === "string";
  const hasPerUserChangedFlag =
    perUserRecord !== null && "passwordChangedAt" in perUserRecord;

  if (hasPerUserHash && hasPerUserChangedFlag) {
    return {
      passwordHash: perUserRecord?.passwordHash ?? null,
      mustChangePassword: !perUserRecord?.passwordChangedAt,
    };
  }

  const [legacyPasswords, legacyChangedMap] = await Promise.all([
    hasPerUserHash
      ? Promise.resolve({} as Record<string, string>)
      : ConfigService.getAppConfig<Record<string, string>>("user_passwords", {}).catch(
          () => ({} as Record<string, string>),
        ),
    hasPerUserChangedFlag
      ? Promise.resolve({} as PasswordChangedMap)
      : ConfigService.getAppConfig<PasswordChangedMap>(
          PASSWORD_CHANGED_CONFIG_KEY,
          {},
        ).catch(() => ({} as PasswordChangedMap)),
  ]);

  const resolvedHash = hasPerUserHash
    ? perUserRecord?.passwordHash ?? null
    : legacyPasswords[userId] || (employeeNo ? legacyPasswords[employeeNo] : null) || null;

  const changedBySelf = hasPerUserChangedFlag
    ? Boolean(perUserRecord?.passwordChangedAt)
    : hasUserChangedPassword(userId, employeeNo, legacyChangedMap);

  return {
    passwordHash: resolvedHash,
    mustChangePassword: !changedBySelf,
  };
}

/**
 * 獨立寫入單一使用者密碼與自主改密標記（避免全廠帳號共用同一設定列發生並發覆寫）
 */
export async function saveUserPasswordState(
  userId: string,
  state: {
    passwordHash: string;
    passwordChangedAt: string | null;
  },
): Promise<void> {
  const key = getUserAuthConfigKey(userId);
  const record: UserAuthRecord = {
    passwordHash: state.passwordHash,
    passwordChangedAt: state.passwordChangedAt,
    updatedAt: new Date().toISOString(),
  };
  const stringValue = JSON.stringify(record);

  await prisma.appConfig.upsert({
    where: { key },
    create: { id: key, key, value: stringValue },
    update: { value: stringValue },
  });
}

/**
 * 批次讀取全體使用者是否已設定密碼（整合獨立使用者儲存與舊版相容資料）
 */
export async function getAllUsersPasswordMap(
  users: Array<{ id: string; email: string }>,
): Promise<Map<string, boolean>> {
  const appConfigDelegate = (prisma as unknown as {
    appConfig?: { findMany?: typeof prisma.appConfig.findMany };
  }).appConfig;

  const [perUserRows, legacyPasswords] = await Promise.all([
    typeof appConfigDelegate?.findMany === "function"
      ? appConfigDelegate.findMany({
          where: { key: { startsWith: USER_AUTH_CONFIG_PREFIX } },
        }).catch(() => [])
      : Promise.resolve([]),
    ConfigService.getAppConfig<Record<string, string>>("user_passwords", {}).catch(
      () => ({} as Record<string, string>),
    ),
  ]);

  const perUserHashSet = new Map<string, boolean>();
  for (const row of perUserRows) {
    const uid = row.key.slice(USER_AUTH_CONFIG_PREFIX.length);
    if (!uid) continue;
    const parsed = parseUserAuthRecord(row.value);
    if (parsed && "passwordHash" in parsed) {
      perUserHashSet.set(uid, Boolean(parsed.passwordHash));
    }
  }

  const result = new Map<string, boolean>();
  for (const u of users) {
    if (perUserHashSet.has(u.id)) {
      result.set(u.id, Boolean(perUserHashSet.get(u.id)));
    } else {
      result.set(u.id, Boolean(legacyPasswords[u.id] || legacyPasswords[u.email]));
    }
  }
  return result;
}
