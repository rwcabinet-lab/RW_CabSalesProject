import { beforeEach, describe, expect, it, vi } from "vitest";
import { NextRequest } from "next/server";
import { MilestoneStatus, ProjectStage, TaskPriority } from "@prisma/client";

const {
  mockAppConfigStore,
  mockPrismaAppConfigFindUnique,
  mockPrismaAppConfigFindMany,
  mockPrismaAppConfigUpsert,
  mockPrismaAppConfigDeleteMany,
  mockPrismaProjectMilestoneFindMany,
  mockPrismaProjectFindUnique,
  mockPrismaProjectUpdate,
  mockPrismaProjectMilestoneUpdate,
  mockPrismaSalesTaskUpsert,
  mockPrismaSalesTaskDeleteMany,
  mockPrismaUserFindFirst,
  mockGetUserFromRequest,
  mockTx,
} = vi.hoisted(() => {
  const store = new Map<string, string>();
  const tx = {
    $queryRaw: vi.fn().mockResolvedValue([]),
    appConfig: {
      findUnique: vi.fn(async ({ where }: { where: { key: string } }) =>
        store.has(where.key) ? { key: where.key, value: store.get(where.key)! } : null,
      ),
      upsert: vi.fn(
        async ({
          where,
          create,
          update,
        }: {
          where: { key: string };
          create: { value: string };
          update: { value: string };
        }) => {
          const val = store.has(where.key) ? update.value : create.value;
          store.set(where.key, val);
          return { key: where.key, value: val };
        },
      ),
    },
    project: {
      findUnique: vi.fn(),
      update: vi.fn(),
    },
    projectMilestone: {
      findMany: vi.fn(),
      update: vi.fn(),
    },
    salesTask: {
      upsert: vi.fn(),
      deleteMany: vi.fn(),
    },
  };

  return {
    mockAppConfigStore: store,
    mockPrismaAppConfigFindUnique: vi.fn(async ({ where }: { where: { key: string } }) =>
      store.has(where.key) ? { key: where.key, value: store.get(where.key)! } : null,
    ),
    mockPrismaAppConfigFindMany: vi.fn(
      async ({
        where,
      }: {
        where?: { key?: { in?: string[]; startsWith?: string } };
      }) => {
        const res: Array<{ key: string; value: string }> = [];
        for (const [key, value] of store.entries()) {
          if (where?.key?.in && where.key.in.includes(key)) {
            res.push({ key, value });
          } else if (where?.key?.startsWith && key.startsWith(where.key.startsWith)) {
            res.push({ key, value });
          }
        }
        return res;
      },
    ),
    mockPrismaAppConfigUpsert: vi.fn(
      async ({
        where,
        create,
        update,
      }: {
        where: { key: string };
        create: { value: string };
        update: { value: string };
      }) => {
        const val = store.has(where.key) ? update.value : create.value;
        store.set(where.key, val);
        return { key: where.key, value: val };
      },
    ),
    mockPrismaAppConfigDeleteMany: vi.fn(
      async ({ where }: { where?: { key?: { in?: string[] } | string } }) => {
        let count = 0;
        if (typeof where?.key === "string") {
          if (store.delete(where.key)) count++;
        } else if (where?.key && typeof where.key === "object" && Array.isArray(where.key.in)) {
          for (const k of where.key.in) {
            if (store.delete(k)) count++;
          }
        }
        return { count };
      },
    ),
    mockPrismaProjectMilestoneFindMany: vi.fn(),
    mockPrismaProjectFindUnique: vi.fn(),
    mockPrismaProjectUpdate: vi.fn(),
    mockPrismaProjectMilestoneUpdate: vi.fn(),
    mockPrismaSalesTaskUpsert: vi.fn(),
    mockPrismaSalesTaskDeleteMany: vi.fn(),
    mockPrismaUserFindFirst: vi.fn(),
    mockGetUserFromRequest: vi.fn(),
    mockTx: tx,
  };
});

vi.mock("@/lib/prisma", () => ({
  prisma: {
    appConfig: {
      findUnique: mockPrismaAppConfigFindUnique,
      findMany: mockPrismaAppConfigFindMany,
      upsert: mockPrismaAppConfigUpsert,
      deleteMany: mockPrismaAppConfigDeleteMany,
    },
    project: {
      findUnique: mockPrismaProjectFindUnique,
      update: mockPrismaProjectUpdate,
    },
    projectMilestone: {
      findMany: mockPrismaProjectMilestoneFindMany,
      update: mockPrismaProjectMilestoneUpdate,
    },
    salesTask: {
      upsert: mockPrismaSalesTaskUpsert,
      deleteMany: mockPrismaSalesTaskDeleteMany,
    },
    user: {
      findFirst: mockPrismaUserFindFirst,
    },
    $transaction: vi.fn(async (cb: (txClient: typeof mockTx) => Promise<unknown>) =>
      typeof cb === "function" ? cb(mockTx) : cb,
    ),
  },
}));

vi.mock("@/lib/access-control", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@/lib/access-control")>();
  return {
    ...actual,
    getUserFromRequest: mockGetUserFromRequest,
  };
});

import { STANDARD_MILESTONE_STAGE_CODES, STAGE_CODE_TO_PHASE } from "@/lib/constants";
import {
  MilestoneService,
  PRODUCTION_AUTO_SETTLE_LAST_RUN_KEY,
  getTaiwanEndOfDayUtc,
  resetProductionAutoSettleCacheForTest,
} from "@/lib/services/milestone-service";
import {
  ConfigService,
  USER_LOGIN_LOG_PREFIX,
  getUserLoginLogsConfigKey,
} from "@/lib/services/config-service";
import { appConfigCache } from "@/lib/services/shared";
import { msUntilNextTaiwanMidnight } from "@/lib/production-scheduler";
import {
  ACCOUNT_MAX_FAILURES,
  checkLoginRateLimitPersistent,
  clearRateLimits,
  getAccountLockoutConfigKey,
  getIpLimitConfigKey,
  recordLoginAttemptPersistent,
  recordLoginFailurePersistent,
  recordLoginSuccessPersistent,
} from "@/lib/rate-limiter";
import {
  getAllUsersPasswordMap,
  getUserAuthConfigKey,
  getUserPasswordState,
  saveUserPasswordState,
} from "@/lib/password-store";
import {
  GET as getSettleProductionCron,
  POST as postSettleProductionCron,
} from "@/app/api/cron/settle-production/route";

function buildDbMilestonesFor51Due(projectId: string, dueDate: string) {
  const idx51 = STANDARD_MILESTONE_STAGE_CODES.indexOf("5-1");
  return STANDARD_MILESTONE_STAGE_CODES.map((code, idx) => ({
    id: `${projectId}-${code}`,
    projectId,
    stageCode: code,
    phase: STAGE_CODE_TO_PHASE[code],
    stageOrder: idx + 1,
    plannedDueDate: new Date(`${dueDate}T00:00:00.000Z`),
    actualDueDate: idx < idx51 ? new Date("2026-12-01T00:00:00.000Z") : null,
    status:
      idx < idx51
        ? MilestoneStatus.COMPLETED
        : idx === idx51
          ? MilestoneStatus.IN_PROGRESS
          : MilestoneStatus.PENDING,
    priority: TaskPriority.MEDIUM,
    assignedToId: "rep-1",
    assignedTo: { id: "rep-1", name: "林業務" },
    attachments: null,
    notes: null,
    salesTask: null,
  }));
}

describe("排程效率與系統擴充性測試", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockAppConfigStore.clear();
    appConfigCache.clear();
    clearRateLimits();
    resetProductionAutoSettleCacheForTest();
    delete process.env.CRON_SECRET;
  });

  describe("5-1 生產每日凌晨批次排程結算與單案備援", () => {
    it("msUntilNextTaiwanMidnight 與 getTaiwanEndOfDayUtc 精準計算台灣時間零點邊界", () => {
      // 2026-12-04T15:00:00Z = 台灣 2026-12-04 23:00:00，距 00:00:05 應為 60 分 + 5 秒
      const at2300Tst = new Date("2026-12-04T15:00:00.000Z");
      expect(msUntilNextTaiwanMidnight(at2300Tst)).toBe(60 * 60 * 1000 + 5 * 1000);

      // 台灣 2026-12-04 結束的 UTC 上界應為 2026-12-04T15:59:59.999Z
      expect(getTaiwanEndOfDayUtc("2026-12-04").toISOString()).toBe("2026-12-04T15:59:59.999Z");
    });

    it("settleAllDueProductionMilestones 使用索引條件批次轉換到期案件，列表查詢當日不再重複全廠掃描", async () => {
      const midnightTst = new Date("2026-12-10T00:00:05+08:00");
      const dueRows = buildDbMilestonesFor51Due("proj-due-1", "2026-12-10");

      mockPrismaProjectMilestoneFindMany
        .mockResolvedValueOnce([{ projectId: "proj-due-1" }]) // 索引篩選出的唯一候選
        .mockResolvedValueOnce(dueRows); // 只讀取該候選專案的里程碑
      mockTx.projectMilestone.findMany.mockResolvedValueOnce(dueRows);
      mockTx.project.findUnique.mockResolvedValueOnce({
        salesRepId: "rep-1",
        currentStage: ProjectStage.PROD_SHIP,
      });

      const batchRes = await MilestoneService.settleAllDueProductionMilestones(
        midnightTst,
        "scheduler",
      );
      expect(batchRes.dateKey).toBe("2026-12-10");
      expect(batchRes.candidateCount).toBe(1);
      expect(batchRes.transitionedProjectIds).toEqual(["proj-due-1"]);
      expect(batchRes.skippedBecauseAlreadySettled).toBe(false);

      // Checkpoint 應已寫入今日 2026-12-10
      const savedCheckpoint = JSON.parse(
        mockAppConfigStore.get(PRODUCTION_AUTO_SETTLE_LAST_RUN_KEY)!,
      );
      expect(savedCheckpoint.dateKey).toBe("2026-12-10");
      expect(savedCheckpoint.transitionedCount).toBe(1);

      // 後續列表查詢 getMilestonesByProjectIds（如主管總控 / 案場筆記）應直接評估而不觸發重複結算交易
      mockPrismaProjectMilestoneFindMany.mockResolvedValueOnce(dueRows);
      const listMap = await MilestoneService.getMilestonesByProjectIds(undefined, midnightTst);
      expect(listMap["proj-due-1"]).toHaveLength(STANDARD_MILESTONE_STAGE_CODES.length);
      expect(mockPrismaProjectMilestoneFindMany).toHaveBeenCalledTimes(3);
      expect(mockTx.project.update).toHaveBeenCalledTimes(1);
    });

    it("Cron 端點 /api/cron/settle-production 應驗證 CRON_SECRET 與 ADMIN 權限（拒絕 401/403）", async () => {
      process.env.CRON_SECRET = "super-secret-cron-token";

      // 1. 匿名未帶 Secret -> 401
      mockGetUserFromRequest.mockResolvedValueOnce(null);
      const unauthRes = await getSettleProductionCron(
        new NextRequest("http://localhost/api/cron/settle-production"),
      );
      expect(unauthRes.status).toBe(401);

      // 2. 非 ADMIN 同仁 -> 403
      mockGetUserFromRequest.mockResolvedValueOnce({
        id: "sales-1",
        name: "王業務",
        role: "SALES",
      });
      const forbiddenRes = await postSettleProductionCron(
        new NextRequest("http://localhost/api/cron/settle-production", {
          method: "POST",
        }),
      );
      expect(forbiddenRes.status).toBe(403);

      // 3. 攜帶正確 Bearer CRON_SECRET -> 200
      mockPrismaProjectMilestoneFindMany.mockResolvedValueOnce([]);
      const cronRes = await getSettleProductionCron(
        new NextRequest("http://localhost/api/cron/settle-production", {
          headers: { Authorization: "Bearer super-secret-cron-token" },
        }),
      );
      expect(cronRes.status).toBe(200);
      const body = await cronRes.json();
      expect(body.success).toBe(true);
      expect(body.source).toBe("cron");
    });
  });

  describe("帳號安全鎖定持久化與跨重啟防護", () => {
    it("連續失敗鎖定寫入資料庫，即使清空記憶體模擬重啟仍持續封鎖 15 分鐘，登入成功後即時解除", async () => {
      const ip = "203.0.113.55";
      const empNo = "A2820";

      for (let i = 0; i < ACCOUNT_MAX_FAILURES; i++) {
        await recordLoginAttemptPersistent(ip);
        await recordLoginFailurePersistent(empNo);
      }

      expect(mockAppConfigStore.has(getAccountLockoutConfigKey(empNo))).toBe(true);
      expect(mockAppConfigStore.has(getIpLimitConfigKey(ip))).toBe(true);

      // 模擬伺服器重啟（單機記憶體 Map 全數清空）
      clearRateLimits();

      const blockedAfterRestart = await checkLoginRateLimitPersistent("198.51.100.1", empNo);
      expect(blockedAfterRestart.allowed).toBe(false);
      expect(blockedAfterRestart.error).toContain("帳號連續登入失敗已達上限，已啟動防護鎖定");

      // 成功驗證（或管理員重設）後立即清除資料庫與記憶體鎖定
      await recordLoginSuccessPersistent(empNo);
      expect(mockAppConfigStore.has(getAccountLockoutConfigKey(empNo))).toBe(false);

      const unlocked = await checkLoginRateLimitPersistent("198.51.100.1", empNo);
      expect(unlocked.allowed).toBe(true);
    });
  });

  describe("登入紀錄與使用者密碼／改密紀錄獨立儲存", () => {
    it("各使用者登入紀錄分別儲存於 user_login_logs_<userId>，互不覆寫且向下相容合併舊版紀錄", async () => {
      const nowIso = new Date().toISOString();
      const earlierIso = new Date(Date.now() - 60_000).toISOString();

      // 模擬舊版全局 login_records 已存有一筆歷史紀錄
      mockAppConfigStore.set(
        "login_records",
        JSON.stringify([
          {
            id: "legacy-u1",
            userId: "u1",
            employeeNo: "A2820",
            userName: "王業務",
            role: "SALES",
            loginAt: earlierIso,
            status: "SUCCESS",
          },
          {
            id: "legacy-u2",
            userId: "u2",
            employeeNo: "B1001",
            userName: "林業助",
            role: "ASSISTANT",
            loginAt: earlierIso,
            status: "SUCCESS",
          },
        ]),
      );

      await Promise.all([
        ConfigService.recordLoginLog({
          userId: "u1",
          employeeNo: "A2820",
          userName: "王業務",
          role: "SALES",
          loginAt: nowIso,
          status: "SUCCESS",
        }),
        ConfigService.recordLoginLog({
          userId: "u2",
          employeeNo: "B1001",
          userName: "林業助",
          role: "ASSISTANT",
          loginAt: nowIso,
          status: "FAILED",
          failureReason: "密碼不符",
        }),
      ]);

      expect(mockAppConfigStore.has(getUserLoginLogsConfigKey("u1"))).toBe(true);
      expect(mockAppConfigStore.has(getUserLoginLogsConfigKey("u2"))).toBe(true);

      mockPrismaUserFindFirst.mockResolvedValueOnce({ id: "u1", email: "A2820" });
      const u1Logs = await ConfigService.getLoginLogsByUser("u1");
      expect(u1Logs).toHaveLength(2);
      expect(u1Logs[0].loginAt).toBe(nowIso);
      expect(u1Logs[1].id).toBe("legacy-u1");

      const latestMap = await ConfigService.getLatestLoginAtByUsers([
        { id: "u1", email: "A2820" },
        { id: "u2", email: "B1001" },
      ]);
      expect(latestMap.get("u1")).toBe(nowIso);
      // u2 最新為 FAILED，最後成功登入應取舊版 SUCCESS 紀錄
      expect(latestMap.get("u2")).toBe(earlierIso);
      expect(
        Array.from(mockAppConfigStore.keys()).filter((k) => k.startsWith(USER_LOGIN_LOG_PREFIX)),
      ).toHaveLength(2);
    });

    it("個人密碼與改密標記獨立儲存於 user_auth_<userId>，重設密碼後不受舊共享鍵值影響", async () => {
      mockAppConfigStore.set("user_passwords", JSON.stringify({ u1: "legacyHash1", B1001: "legacyHash2" }));
      mockAppConfigStore.set("user_password_changed", JSON.stringify({ u1: "2026-10-01T00:00:00Z" }));

      // 1. 尚未遷移前向下相容讀取舊版共享鍵值
      const legacyU1 = await getUserPasswordState("u1", "A2820");
      expect(legacyU1.passwordHash).toBe("legacyHash1");
      expect(legacyU1.mustChangePassword).toBe(false);

      const legacyU2 = await getUserPasswordState("u2", "B1001");
      expect(legacyU2.passwordHash).toBe("legacyHash2");
      expect(legacyU2.mustChangePassword).toBe(true);

      // 2. 管理員重設 u1 密碼寫入獨立鍵值（passwordChangedAt = null），不需異動舊共享物件即可要求改密
      await saveUserPasswordState("u1", {
        passwordHash: "scrypt$aa$bb",
        passwordChangedAt: null,
      });
      expect(mockAppConfigStore.has(getUserAuthConfigKey("u1"))).toBe(true);

      const resetU1 = await getUserPasswordState("u1", "A2820");
      expect(resetU1.passwordHash).toBe("scrypt$aa$bb");
      expect(resetU1.mustChangePassword).toBe(true);

      const batchMap = await getAllUsersPasswordMap([
        { id: "u1", email: "A2820" },
        { id: "u2", email: "B1001" },
        { id: "u3", email: "C0003" },
      ]);
      expect(batchMap.get("u1")).toBe(true);
      expect(batchMap.get("u2")).toBe(true);
      expect(batchMap.get("u3")).toBe(false);
    });
  });
});
