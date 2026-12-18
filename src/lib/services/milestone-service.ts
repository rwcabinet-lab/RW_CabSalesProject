import { prisma } from "@/lib/prisma";
import {
  Prisma,
  MilestoneStatus,
  ProjectStage,
  TaskPriority,
  TaskType,
} from "@prisma/client";
import { BadRequestError, ConflictError, ForbiddenError, NotFoundError } from "../errors";
import {
  AUDIT_STAGE_CODES,
  MILESTONE_DEFAULT_DAYS,
  MILESTONE_STAGE_LABELS,
  STAGE_CODE_TO_PHASE,
  STANDARD_MILESTONE_STAGE_CODES,
  computeAutoBillingDateFromAcceptance,
  extractAuditSubmittedAt,
  extractInstallDays,
  isClosureStageCode,
  isInstallChainStageCode,
  isInstallStageCode,
  isPreInstallStageCode,
  isPureSystemSkipNote,
  parseAuditSubmittedAtInput,
  parseInstallDaysInput,
  withAuditSubmittedAtInAttachments,
  withInstallDaysInAttachments,
} from "../constants";
import {
  ScheduleEngine,
  STAGE_CODE_TO_PROJECT_STAGE,
  addDaysToDateStr,
  getTaiwanDateString,
  getTaiwanDateTimeString,
} from "../schedule-engine";
import type {
  MilestonePhaseDTO,
  MilestoneStageCode,
  ProjectDetail,
  ProjectMilestoneItem,
} from "@/types/dto";
import { ConfigService } from "./config-service";
import { dateOnlyValue, milestoneInclude } from "./shared";

export const PRODUCTION_AUTO_SETTLE_LAST_RUN_KEY = "production_auto_settle_last_run";

interface ProductionAutoSettleState {
  dateKey: string;
  lastRunAt: string;
  candidateCount: number;
  transitionedCount: number;
  source: "cron" | "scheduler" | "manual" | "fallback";
}

const globalForProdSettle = globalThis as unknown as {
  lastProductionSettleDateKey?: string;
  activeProductionSettlePromise?: Promise<{
    dateKey: string;
    candidateCount: number;
    transitionedProjectIds: string[];
    skippedBecauseAlreadySettled: boolean;
  }>;
};

/** 取得台灣指定日期結束對應的 UTC 上界（YYYY-MM-DD 23:59:59.999 +08:00 === YYYY-MM-DDT15:59:59.999Z） */
export function getTaiwanEndOfDayUtc(dateKey: string): Date {
  return new Date(`${dateKey.slice(0, 10)}T15:59:59.999Z`);
}

/** 重設程序內當日結算快取（供自動化測試使用） */
export function resetProductionAutoSettleCacheForTest(): void {
  globalForProdSettle.lastProductionSettleDateKey = undefined;
  globalForProdSettle.activeProductionSettlePromise = undefined;
}

async function readProductionAutoSettleState(): Promise<ProductionAutoSettleState | null> {
  const appConfigDelegate = (prisma as unknown as {
    appConfig?: { findUnique?: typeof prisma.appConfig.findUnique };
  }).appConfig;
  if (typeof appConfigDelegate?.findUnique !== "function") return null;

  try {
    const row = await appConfigDelegate.findUnique({
      where: { key: PRODUCTION_AUTO_SETTLE_LAST_RUN_KEY },
    });
    if (!row?.value) return null;
    const parsed = JSON.parse(row.value) as Partial<ProductionAutoSettleState>;
    if (typeof parsed.dateKey === "string") {
      return {
        dateKey: parsed.dateKey,
        lastRunAt: typeof parsed.lastRunAt === "string" ? parsed.lastRunAt : "",
        candidateCount: typeof parsed.candidateCount === "number" ? parsed.candidateCount : 0,
        transitionedCount: typeof parsed.transitionedCount === "number" ? parsed.transitionedCount : 0,
        source: parsed.source || "cron",
      };
    }
  } catch {
    // 忽略異常紀錄，允許重新執行當日結算
  }
  return null;
}

async function writeProductionAutoSettleState(state: ProductionAutoSettleState): Promise<void> {
  globalForProdSettle.lastProductionSettleDateKey = state.dateKey;
  const appConfigDelegate = (prisma as unknown as {
    appConfig?: { upsert?: typeof prisma.appConfig.upsert };
  }).appConfig;
  if (typeof appConfigDelegate?.upsert !== "function") return;

  try {
    const stringValue = JSON.stringify(state);
    await appConfigDelegate.upsert({
      where: { key: PRODUCTION_AUTO_SETTLE_LAST_RUN_KEY },
      create: { id: PRODUCTION_AUTO_SETTLE_LAST_RUN_KEY, key: PRODUCTION_AUTO_SETTLE_LAST_RUN_KEY, value: stringValue },
      update: { value: stringValue },
    });
  } catch (error) {
    console.error("Failed to persist production auto-settle state:", error);
  }
}

type MilestoneRowWithRelations = {
  id: string;
  projectId: string;
  stageCode: string;
  phase: string;
  stageOrder: number;
  plannedDueDate: Date | null;
  actualDueDate: Date | null;
  status: MilestoneStatus;
  priority: TaskPriority;
  assignedToId: string | null;
  assignedTo?: { name: string } | null;
  attachments: string | null;
  notes: string | null;
  salesTask?: { subject: string; isCompleted: boolean } | null;
};

function mapMilestoneRowToItem(m: MilestoneRowWithRelations): ProjectMilestoneItem {
  const isAuditSubmitted = Boolean(
    m.salesTask?.subject.startsWith("【需審核】") &&
    !m.salesTask?.isCompleted &&
    m.status !== "COMPLETED"
  );
  return {
    id: m.id,
    projectId: m.projectId,
    stageCode: m.stageCode as MilestoneStageCode,
    phase: m.phase as MilestonePhaseDTO,
    stageOrder: m.stageOrder,
    plannedDueDate: dateOnlyValue(m.plannedDueDate),
    actualDueDate: dateOnlyValue(m.actualDueDate),
    status: m.status,
    priority: m.priority,
    assignedToId: m.assignedToId || null,
    assignedToName: m.assignedTo?.name || null,
    attachments: m.attachments,
    notes: m.notes,
    auditSubmitted: isAuditSubmitted,
    auditSubmittedAt: AUDIT_STAGE_CODES.has(m.stageCode)
      ? extractAuditSubmittedAt(m.attachments)
      : null,
    installDays: m.stageCode === "6-1" ? extractInstallDays(m.attachments) : null,
  };
}

/** 交易內取得專案列鎖（FOR UPDATE），序列化同一案場的排序、推進與回退避免競態 */
async function lockProjectInTx(tx: Prisma.TransactionClient, projectId: string): Promise<void> {
  const rawClient = tx as unknown as {
    $queryRaw?: (strings: TemplateStringsArray, ...values: unknown[]) => Promise<unknown>;
  };
  if (typeof rawClient.$queryRaw === "function") {
    await rawClient.$queryRaw`SELECT id FROM projects WHERE id = ${projectId} FOR UPDATE`;
  }
}

/** 交易內重讀案場最新里程碑並依 stageOrder 排序；若為簡化測試 Mock 環境則回退至傳入快照 */
async function fetchMilestonesInTx(
  tx: Prisma.TransactionClient,
  projectId: string,
  fallback?: ProjectMilestoneItem[],
): Promise<ProjectMilestoneItem[]> {
  const milestoneDelegate = (tx as unknown as {
    projectMilestone?: { findMany?: typeof prisma.projectMilestone.findMany };
  }).projectMilestone;
  if (typeof milestoneDelegate?.findMany === "function") {
    const rows = await milestoneDelegate.findMany({
      where: { projectId },
      include: milestoneInclude,
      orderBy: { stageOrder: "asc" },
    });
    const list = rows.map(mapMilestoneRowToItem);
    return ScheduleEngine.evaluateMilestones(list).milestones;
  }
  return fallback ? [...fallback].sort((a, b) => a.stageOrder - b.stageOrder) : [];
}

/** 交易內取得專案目前未完成待辦所屬里程碑 ID 集合；若為簡化測試環境未 mock findMany 則回傳 null */
async function getOpenTaskMilestoneIdsInTx(
  tx: Prisma.TransactionClient,
  projectId: string,
): Promise<Set<string> | null> {
  const taskDelegate = (tx as unknown as {
    salesTask?: { findMany?: typeof prisma.salesTask.findMany };
  }).salesTask;
  if (typeof taskDelegate?.findMany !== "function") {
    return null;
  }
  const rows = await taskDelegate.findMany({
    where: { projectId, isCompleted: false },
    select: { milestoneId: true },
  });
  if (!Array.isArray(rows)) {
    return null;
  }
  return new Set(rows.map((r) => r.milestoneId).filter((id): id is string => Boolean(id)));
}

export const MilestoneService = {
  /**
   * 檢核單一案場是否已到達 5-1【生產】之「預定出貨」台灣時間凌晨 00:00（plannedDueDate <= 今日）：
   * - 若未達觸發條件，零額外 DB 查詢直接回傳時程評估結果
   * - 若已達觸發條件，於交易鎖內將 5-1 標記完成（實際完成日＝預定出貨日）、啟動 5-2【出貨】並派發出貨待辦、同步更新專案階段
   */
  async settleSingleProjectDueProduction(
    projectId: string,
    currentList: ProjectMilestoneItem[],
    currentDate: Date = new Date(),
    fallbackSalesRepId?: string | null,
  ): Promise<{
    milestones: ProjectMilestoneItem[];
    transitioned: boolean;
    newCurrentStage?: string;
    isDelayed: boolean;
  }> {
    const todayStr = getTaiwanDateString(currentDate);
    const isLost = currentList.some((m) => m.stageCode === "X-2" && m.status === "COMPLETED");
    const sortedCheck = [...currentList].sort((a, b) => a.stageOrder - b.stageOrder);
    const prodIdx = sortedCheck.findIndex((m) => m.stageCode === "5-1");
    const prodItem = prodIdx >= 0 ? sortedCheck[prodIdx] : undefined;
    const canAutoSettle = Boolean(
      !isLost &&
      prodItem &&
      (prodItem.status === "IN_PROGRESS" || prodItem.status === "OVERDUE") &&
      prodItem.plannedDueDate &&
      prodItem.plannedDueDate.slice(0, 10) <= todayStr &&
      sortedCheck.slice(0, prodIdx).every((p) => p.status === "COMPLETED" || ["X-1", "X-2"].includes(p.stageCode)),
    );

    if (!canAutoSettle) {
      const evaluated = ScheduleEngine.evaluateMilestones(currentList, currentDate, isLost);
      return { milestones: evaluated.milestones, transitioned: false, isDelayed: evaluated.isDelayed };
    }

    const defaultDays = await ConfigService.getMilestoneDefaultDays();

    return prisma.$transaction(
      async (tx) => {
        await lockProjectInTx(tx, projectId);
        const latestList = await fetchMilestonesInTx(tx, projectId, currentList);
        const projectRecord =
          typeof (tx as unknown as { project?: { findUnique?: unknown } }).project?.findUnique === "function"
            ? await tx.project.findUnique({
                where: { id: projectId },
                select: { salesRepId: true, currentStage: true },
              })
            : await prisma.project.findUnique({
                where: { id: projectId },
                select: { salesRepId: true, currentStage: true },
              });

        if (projectRecord?.currentStage === "LOST" || projectRecord?.currentStage === "WRAP_UP") {
          const evaluated = ScheduleEngine.evaluateMilestones(
            latestList,
            currentDate,
            projectRecord.currentStage === "LOST",
          );
          return { milestones: evaluated.milestones, transitioned: false, isDelayed: evaluated.isDelayed };
        }

        const originalById = new Map(latestList.map((m) => [m.id, m]));
        const settled = ScheduleEngine.applyDueProductionTransition(latestList, {
          currentDate,
          defaultDays,
          isProjectLost: false,
        });

        if (!settled.transitioned || !settled.newCurrentStage) {
          return {
            milestones: settled.milestones,
            transitioned: false,
            isDelayed: settled.isProjectDelayed,
          };
        }

        const settleUpdates: Promise<unknown>[] = [];
        for (const m of settled.milestones) {
          const orig = originalById.get(m.id);
          const hasChanged =
            !orig ||
            orig.status !== m.status ||
            orig.actualDueDate !== m.actualDueDate ||
            orig.plannedDueDate !== m.plannedDueDate;
          if (hasChanged) {
            settleUpdates.push(
              tx.projectMilestone.update({
                where: { id: m.id },
                data: {
                  status: m.status,
                  plannedDueDate: m.plannedDueDate ? new Date(`${m.plannedDueDate.slice(0, 10)}T00:00:00.000Z`) : null,
                  actualDueDate: m.actualDueDate ? new Date(`${m.actualDueDate.slice(0, 10)}T00:00:00.000Z`) : null,
                },
              }),
            );
          }
        }
        if (settleUpdates.length > 0) {
          await Promise.all(settleUpdates);
        }

        if (settled.completedProductionId) {
          await tx.salesTask.deleteMany({
            where: { milestoneId: settled.completedProductionId, isCompleted: false },
          });
        }

        if (settled.activatedNextId) {
          const nextMs = settled.milestones.find((m) => m.id === settled.activatedNextId);
          const origNext = nextMs ? originalById.get(nextMs.id) : undefined;
          const targetAssigneeId =
            nextMs?.assignedToId || origNext?.assignedToId || projectRecord?.salesRepId || fallbackSalesRepId;
          if (nextMs && nextMs.stageCode !== "5-1" && targetAssigneeId) {
            const isDrawing =
              nextMs.phase === "PROPOSAL" ||
              nextMs.phase === "PRE_PROD" ||
              nextMs.stageCode.startsWith("3-") ||
              nextMs.stageCode.startsWith("4-");
            const dueDatetime = nextMs.plannedDueDate
              ? new Date(`${nextMs.plannedDueDate.slice(0, 10)}T00:00:00.000Z`)
              : new Date();
            await tx.salesTask.upsert({
              where: { milestoneId: nextMs.id },
              update: {
                assignedToId: targetAssigneeId,
                subject: MILESTONE_STAGE_LABELS[nextMs.stageCode as MilestoneStageCode] || "里程碑任務",
                dueDatetime,
                isCompleted: false,
                completedAt: null,
                resultNotes: null,
              },
              create: {
                projectId,
                milestoneId: nextMs.id,
                assignedToId: targetAssigneeId,
                taskType: isDrawing ? TaskType.DRAWING : TaskType.SITE_VISIT,
                subject: MILESTONE_STAGE_LABELS[nextMs.stageCode as MilestoneStageCode] || "里程碑任務",
                dueDatetime,
                priority: nextMs.priority || TaskPriority.MEDIUM,
                isCompleted: false,
              },
            });
          }
        }

        await tx.project.update({
          where: { id: projectId },
          data: {
            currentStage: settled.newCurrentStage as ProjectStage,
            isDelayed: settled.isProjectDelayed,
          },
        });

        return {
          milestones: settled.milestones,
          transitioned: true,
          newCurrentStage: settled.newCurrentStage,
          isDelayed: settled.isProjectDelayed,
        };
      },
      { maxWait: 10000, timeout: 25000 },
    );
  },

  /**
   * 每日批次檢核全廠 5-1【生產】已達「預定出貨」台灣時間凌晨 00:00（plannedDueDate <= 今日）之案件並自動轉入 5-2【出貨】：
   * - 利用 project_milestones 的 (status, plannedDueDate) 複合索引精準定位到期案件，避免每次掃描全廠資料表
   * - 供每日凌晨排程 Cron 與啟動備援統一呼叫
   */
  async settleAllDueProductionMilestones(
    currentDate: Date = new Date(),
    source: "cron" | "scheduler" | "manual" | "fallback" = "cron",
    options?: { force?: boolean },
  ): Promise<{
    dateKey: string;
    candidateCount: number;
    transitionedProjectIds: string[];
    skippedBecauseAlreadySettled: boolean;
  }> {
    const todayStr = getTaiwanDateString(currentDate);
    if (!options?.force && globalForProdSettle.activeProductionSettlePromise) {
      return globalForProdSettle.activeProductionSettlePromise;
    }

    const executeBatch = async () => {
      if (!options?.force && source === "fallback") {
        if (globalForProdSettle.lastProductionSettleDateKey === todayStr) {
          return {
            dateKey: todayStr,
            candidateCount: 0,
            transitionedProjectIds: [],
            skippedBecauseAlreadySettled: true,
          };
        }
        const persisted = await readProductionAutoSettleState();
        if (persisted?.dateKey === todayStr) {
          globalForProdSettle.lastProductionSettleDateKey = todayStr;
          return {
            dateKey: todayStr,
            candidateCount: 0,
            transitionedProjectIds: [],
            skippedBecauseAlreadySettled: true,
          };
        }
      }

      const milestoneDelegate = (prisma as unknown as {
        projectMilestone?: { findMany?: typeof prisma.projectMilestone.findMany };
      }).projectMilestone;
      if (typeof milestoneDelegate?.findMany !== "function") {
        return {
          dateKey: todayStr,
          candidateCount: 0,
          transitionedProjectIds: [],
          skippedBecauseAlreadySettled: false,
        };
      }

      const cutoffUtc = getTaiwanEndOfDayUtc(todayStr);
      const dueRows = await milestoneDelegate.findMany({
        where: {
          stageCode: "5-1",
          status: { in: [MilestoneStatus.IN_PROGRESS, MilestoneStatus.OVERDUE] },
          plannedDueDate: { lte: cutoffUtc },
          project: {
            currentStage: { notIn: [ProjectStage.LOST, ProjectStage.WRAP_UP] },
          },
        },
        select: { projectId: true },
        distinct: ["projectId"],
      });

      const candidateIds = Array.isArray(dueRows)
        ? dueRows
            .map((r) => r.projectId)
            .filter((id): id is string => Boolean(id))
        : [];
      const transitionedProjectIds: string[] = [];

      if (candidateIds.length > 0) {
        const candidateMilestones = await milestoneDelegate.findMany({
          where: { projectId: { in: candidateIds } },
          include: milestoneInclude,
          orderBy: { stageOrder: "asc" },
        });
        const byProject = new Map<string, ProjectMilestoneItem[]>();
        for (const m of Array.isArray(candidateMilestones) ? candidateMilestones : []) {
          const list = byProject.get(m.projectId) || [];
          list.push(mapMilestoneRowToItem(m));
          byProject.set(m.projectId, list);
        }

        await Promise.all(
          Array.from(byProject.entries()).map(async ([pid, list]) => {
            const res = await MilestoneService.settleSingleProjectDueProduction(pid, list, currentDate);
            if (res.transitioned) {
              transitionedProjectIds.push(pid);
            }
          }),
        );
      }

      await writeProductionAutoSettleState({
        dateKey: todayStr,
        lastRunAt: new Date().toISOString(),
        candidateCount: candidateIds.length,
        transitionedCount: transitionedProjectIds.length,
        source,
      });

      return {
        dateKey: todayStr,
        candidateCount: candidateIds.length,
        transitionedProjectIds,
        skippedBecauseAlreadySettled: false,
      };
    };

    const promise = executeBatch().finally(() => {
      if (globalForProdSettle.activeProductionSettlePromise === promise) {
        globalForProdSettle.activeProductionSettlePromise = undefined;
      }
    });
    globalForProdSettle.activeProductionSettlePromise = promise;
    return promise;
  },

  async getMilestonesByProjectIds(
    projectIds?: string[],
    currentDate: Date = new Date(),
  ): Promise<Record<string, ProjectMilestoneItem[]>> {
    if (projectIds && projectIds.length === 0) return {};

    // 多案場總覽查詢：先以每日一次的索引式批次檢查確保當日 5-1 已結算，避免每次開啟總表對全廠案件逐案掃描
    const isSingleProjectLookup = Boolean(projectIds && projectIds.length === 1);
    if (!isSingleProjectLookup) {
      await MilestoneService.settleAllDueProductionMilestones(currentDate, "fallback").catch((err) => {
        console.error("Fallback daily production settle check failed:", err);
      });
    }

    const ms = await prisma.projectMilestone.findMany({
      ...(projectIds ? { where: { projectId: { in: projectIds } } } : {}),
      include: milestoneInclude,
      orderBy: { stageOrder: "asc" },
    });
    const result: Record<string, ProjectMilestoneItem[]> = {};
    for (const m of ms) {
      const list = result[m.projectId] || [];
      list.push(mapMilestoneRowToItem(m));
      result[m.projectId] = list;
    }

    if (isSingleProjectLookup) {
      const entries = await Promise.all(
        Object.entries(result).map(async ([pid, list]) => {
          const settled = await MilestoneService.settleSingleProjectDueProduction(pid, list, currentDate);
          return [pid, settled.milestones] as const;
        }),
      );
      return Object.fromEntries(entries);
    }

    const evaluatedResult: Record<string, ProjectMilestoneItem[]> = {};
    for (const [pid, list] of Object.entries(result)) {
      const isLost = list.some((m) => m.stageCode === "X-2" && m.status === "COMPLETED");
      evaluatedResult[pid] = ScheduleEngine.evaluateMilestones(list, currentDate, isLost).milestones;
    }
    return evaluatedResult;
  },

  async getMilestonesByProjectId(projectId: string): Promise<ProjectMilestoneItem[]> {
    const result = await MilestoneService.getMilestonesByProjectIds([projectId]);
    return result[projectId] || [];
  },

  async ensureProjectMilestones(projectId: string) {
    const existing = await prisma.projectMilestone.findMany({
      where: { projectId },
      select: { id: true, stageCode: true, stageOrder: true, phase: true, plannedDueDate: true },
    });
    const existingCodes = new Set(existing.map((milestone) => milestone.stageCode));
    const missingCodes = STANDARD_MILESTONE_STAGE_CODES.filter((code) => !existingCodes.has(code));
    if (missingCodes.length === 0) return;

    const project = await prisma.project.findUnique({
      where: { id: projectId },
      select: { salesRepId: true },
    });
    if (!project) throw new NotFoundError("查無此案場資料");

    const defaultDays = await ConfigService.getMilestoneDefaultDays();

    // 建立現有子進度之預定完成日對照表
    const dateByCode = new Map<string, Date>();
    for (const m of existing) {
      if (m.plannedDueDate) {
        dateByCode.set(m.stageCode, new Date(m.plannedDueDate));
      }
    }

    // 依 STANDARD_MILESTONE_STAGE_CODES 標準順序推算缺失進度的預定完成日（以前置項目的預定日為基準累加）
    for (let i = 0; i < STANDARD_MILESTONE_STAGE_CODES.length; i++) {
      const code = STANDARD_MILESTONE_STAGE_CODES[i];
      if (!dateByCode.has(code)) {
        let prevDate: Date | null = null;
        for (let j = i - 1; j >= 0; j--) {
          const prevCode = STANDARD_MILESTONE_STAGE_CODES[j];
          if (dateByCode.has(prevCode)) {
            prevDate = new Date(dateByCode.get(prevCode)!);
            break;
          }
        }
        const baseDate = prevDate || new Date();
        const days = Number(defaultDays[code]) || MILESTONE_DEFAULT_DAYS[code] || 3;
        const targetDate = new Date(baseDate);
        targetDate.setDate(targetDate.getDate() + days);
        dateByCode.set(code, targetDate);
      }
    }

    const newRows = missingCodes.map((code) => {
      const stdIndex = STANDARD_MILESTONE_STAGE_CODES.indexOf(code);
      return {
        projectId,
        stageCode: code,
        phase: STAGE_CODE_TO_PHASE[code] || "DEVELOP",
        stageOrder: stdIndex !== -1 ? stdIndex + 1 : 99,
        plannedDueDate: dateByCode.get(code) || new Date(),
        status: MilestoneStatus.PENDING,
        assignedToId: project.salesRepId,
      };
    });

    await prisma.projectMilestone.createMany({
      data: newRows,
      skipDuplicates: true,
    });

    // 重新依標準順序排列，僅針對順序或階段不符的項目進行批次更新
    const all = await prisma.projectMilestone.findMany({
      where: { projectId },
      select: { id: true, stageCode: true, stageOrder: true, phase: true },
    });
    all.sort((a, b) => {
      const idxA = STANDARD_MILESTONE_STAGE_CODES.indexOf(a.stageCode as MilestoneStageCode);
      const idxB = STANDARD_MILESTONE_STAGE_CODES.indexOf(b.stageCode as MilestoneStageCode);
      if (idxA !== -1 && idxB !== -1) return idxA - idxB;
      return a.stageOrder - b.stageOrder;
    });

    const updates = all
      .map((item, idx) => {
        const targetOrder = idx + 1;
        const targetPhase = STAGE_CODE_TO_PHASE[item.stageCode as MilestoneStageCode] || "DEVELOP";
        if (item.stageOrder !== targetOrder || item.phase !== targetPhase) {
          return prisma.projectMilestone.update({
            where: { id: item.id },
            data: { stageOrder: targetOrder, phase: targetPhase },
          });
        }
        return null;
      })
      .filter((op): op is ReturnType<typeof prisma.projectMilestone.update> => op !== null);

    if (updates.length > 0) {
      await prisma.$transaction(updates);
    }
  },

  async submitMilestoneForReview(
    projectId: string,
    milestoneId: string,
    submittedById: string,
    reviewerId: string,
    notes?: string,
    existingMilestones?: ProjectMilestoneItem[],
    submittedAt?: string,
  ): Promise<{ auditSubmittedAt: string }> {
    const milestone = existingMilestones
      ? existingMilestones.find((m) => m.id === milestoneId)
      : await prisma.projectMilestone.findFirst({
          where: { id: milestoneId, projectId },
          select: { stageCode: true, status: true, priority: true, plannedDueDate: true, attachments: true },
        });
    if (!milestone) throw new NotFoundError("找不到此里程碑");
    if (!AUDIT_STAGE_CODES.has(milestone.stageCode)) {
      throw new BadRequestError("此里程碑不需要審核");
    }
    if (
      milestone.status !== MilestoneStatus.IN_PROGRESS &&
      milestone.status !== MilestoneStatus.OVERDUE
    ) {
      throw new ConflictError("只能提交目前進行中的審核項目");
    }

    let effectiveSubmittedAt = getTaiwanDateTimeString();
    if (submittedAt !== undefined && submittedAt !== "") {
      const parsed = parseAuditSubmittedAtInput(submittedAt);
      if (!parsed.valid || !parsed.value) {
        throw new BadRequestError("實際提交審核時間格式無效");
      }
      effectiveSubmittedAt = parsed.value;
    }

    const dueDatetime = milestone.plannedDueDate
      ? new Date(milestone.plannedDueDate)
      : new Date(Date.now() + 2 * 86400000);

    await prisma.salesTask.upsert({
      where: { milestoneId },
      create: {
        projectId,
        milestoneId,
        assignedToId: reviewerId,
        assignedById: submittedById,
        taskType: TaskType.DRAWING,
        subject: `【需審核】${MILESTONE_STAGE_LABELS[milestone.stageCode as MilestoneStageCode]}`,
        dueDatetime,
        priority: TaskPriority.HIGH,
        isCompleted: false,
        resultNotes: notes || null,
      },
      update: {
        assignedToId: reviewerId,
        assignedById: submittedById,
        subject: `【需審核】${MILESTONE_STAGE_LABELS[milestone.stageCode as MilestoneStageCode]}`,
        dueDatetime,
        priority: TaskPriority.HIGH,
        isCompleted: false,
        completedAt: null,
        resultNotes: notes || null,
      },
    });

    const nextAttachments = withAuditSubmittedAtInAttachments(
      milestone.attachments,
      effectiveSubmittedAt,
    );
    await prisma.projectMilestone.update({
      where: { id: milestoneId },
      data: { attachments: nextAttachments },
    });

    return { auditSubmittedAt: effectiveSubmittedAt };
  },

  async withdrawMilestoneReview(
    projectId: string,
    milestoneId: string,
    userId: string,
    isManager: boolean,
    notes?: string,
    existingMilestones?: ProjectMilestoneItem[],
  ) {
    const milestone = existingMilestones
      ? existingMilestones.find((m) => m.id === milestoneId)
      : await prisma.projectMilestone.findFirst({
          where: { id: milestoneId, projectId },
          select: { id: true, stageCode: true, status: true, priority: true, plannedDueDate: true, phase: true, assignedToId: true, attachments: true },
        });
    if (!milestone) throw new NotFoundError("找不到此里程碑");
    if (!AUDIT_STAGE_CODES.has(milestone.stageCode)) {
      throw new BadRequestError("此里程碑不需要審核");
    }
    if (
      milestone.status !== MilestoneStatus.IN_PROGRESS &&
      milestone.status !== MilestoneStatus.OVERDUE
    ) {
      throw new ConflictError("只能撤回目前進行中的審核項目");
    }

    const task = await prisma.salesTask.findUnique({
      where: { milestoneId },
      include: {
        project: {
          select: { salesRepId: true },
        },
      },
    });

    if (!task || !task.subject.startsWith("【需審核】") || task.isCompleted) {
      throw new ConflictError("此進度未在審核中或已完成審核");
    }

    const projectSalesRepId = task.project?.salesRepId || null;
    const canWithdraw =
      isManager ||
      userId === projectSalesRepId ||
      userId === milestone.assignedToId ||
      userId === task.assignedById;

    if (!canWithdraw) {
      throw new ForbiddenError("僅進度負責人、提交者、主責業務或主管可撤回審核");
    }

    const isDrawing =
      milestone.phase === "PROPOSAL" ||
      milestone.phase === "PRE_PROD" ||
      milestone.stageCode.startsWith("3-") ||
      milestone.stageCode.startsWith("4-");

    const targetAssigneeId = milestone.assignedToId || projectSalesRepId || userId;
    const cleanSubject = MILESTONE_STAGE_LABELS[milestone.stageCode as MilestoneStageCode] || "里程碑任務";

    await prisma.salesTask.update({
      where: { milestoneId },
      data: {
        assignedToId: targetAssigneeId,
        assignedById: userId,
        taskType: isDrawing ? TaskType.DRAWING : TaskType.SITE_VISIT,
        subject: cleanSubject,
        dueDatetime: milestone.plannedDueDate ? new Date(milestone.plannedDueDate) : task.dueDatetime,
        priority: (milestone.priority as TaskPriority) || TaskPriority.MEDIUM,
        isCompleted: false,
        completedAt: null,
        resultNotes: notes ? `[已撤回審核] ${notes}` : null,
      },
    });

    const clearedAttachments = withAuditSubmittedAtInAttachments(milestone.attachments, null);
    if (clearedAttachments !== (milestone.attachments ?? null)) {
      await prisma.projectMilestone.update({
        where: { id: milestoneId },
        data: { attachments: clearedAttachments },
      });
    }
  },

  async getMilestoneStageCode(projectId: string, milestoneId: string) {
    const milestone = await prisma.projectMilestone.findFirst({
      where: { projectId, id: milestoneId },
      select: { stageCode: true },
    });
    return milestone?.stageCode;
  },

  async updateMilestone(
    projectId: string,
    milestoneId: string,
    updates: Partial<ProjectMilestoneItem>,
    existingMilestones?: ProjectMilestoneItem[],
    customerSalesRep?: { id: string; name: string },
    cascadeShift: boolean = false,
  ): Promise<{
    milestone: ProjectMilestoneItem;
    allMilestones: ProjectMilestoneItem[];
    newStage?: string;
    isDelayed?: boolean;
    updatedExpectedDate?: string | null;
  }> {
    const defaultDaysConfig =
      updates.plannedDueDate !== undefined || updates.installDays !== undefined
        ? await ConfigService.getMilestoneDefaultDays()
        : MILESTONE_DEFAULT_DAYS;

    const { updatedRow, fullMilestones, shiftedMilestoneUpdates, updatedExpectedDate } = await prisma.$transaction(
      async (tx) => {
        await lockProjectInTx(tx, projectId);
        const currentFullMilestones = await fetchMilestonesInTx(tx, projectId, existingMilestones);

        const currentMilestone = currentFullMilestones.find((m) => m.id === milestoneId)
          ?? await tx.projectMilestone.findFirst({
              where: { id: milestoneId, projectId },
              select: {
                id: true,
                status: true,
                stageCode: true,
                phase: true,
                plannedDueDate: true,
                actualDueDate: true,
                priority: true,
                assignedToId: true,
                stageOrder: true,
                attachments: true,
              },
            });
        if (!currentMilestone) {
          throw new NotFoundError("找不到此里程碑");
        }
        if (currentMilestone.status === MilestoneStatus.COMPLETED) {
          throw new ConflictError("已完成的里程碑不可編輯");
        }
        if (
          currentMilestone.stageCode === "5-1" &&
          (currentMilestone.status === MilestoneStatus.IN_PROGRESS ||
            currentMilestone.status === MilestoneStatus.OVERDUE) &&
          updates.plannedDueDate !== undefined &&
          !updates.plannedDueDate
        ) {
          throw new BadRequestError("生產進行中不可清空預定出貨日期");
        }
        if (updates.auditSubmittedAt !== undefined && !AUDIT_STAGE_CODES.has(currentMilestone.stageCode)) {
          throw new BadRequestError("僅需審核項目可設定實際提交審核時間");
        }
        if (updates.installDays !== undefined && currentMilestone.stageCode !== "6-1") {
          throw new BadRequestError("僅「進場安裝」項目可設定安裝天數");
        }
        let parsedInstallDays: number | undefined;
        if (updates.installDays !== undefined) {
          const parsed = parseInstallDaysInput(updates.installDays);
          if (!parsed.valid) {
            throw new BadRequestError("安裝天數須為大於等於 1 的整數，不可留白");
          }
          parsedInstallDays = parsed.value;
        }
        let nextAuditAttachments: string | null | undefined = updates.attachments;
        if (updates.auditSubmittedAt !== undefined) {
          const parsedAuditAt = parseAuditSubmittedAtInput(updates.auditSubmittedAt);
          if (!parsedAuditAt.valid) {
            throw new BadRequestError("實際提交審核時間格式無效");
          }
          nextAuditAttachments = withAuditSubmittedAtInAttachments(
            (currentMilestone as { attachments?: string | null }).attachments,
            parsedAuditAt.value,
          );
        }

        // 計算連鎖平移天數
        const oldDueStr = currentMilestone.plannedDueDate
          ? typeof currentMilestone.plannedDueDate === "string"
            ? currentMilestone.plannedDueDate.slice(0, 10)
            : currentMilestone.plannedDueDate.toISOString().slice(0, 10)
          : null;

        let effectivePlannedDueDateInput = updates.plannedDueDate;
        let syncedExpectedDateStr: string | null | undefined = undefined;
        let effectiveInstallDaysFor61: number | undefined;

        if (currentMilestone.stageCode === "6-1" && (updates.plannedDueDate !== undefined || parsedInstallDays !== undefined)) {
          const projectRow = typeof (tx as unknown as { project?: { findUnique?: unknown } }).project?.findUnique === "function"
            ? await tx.project.findUnique({ where: { id: projectId }, select: { expectedDate: true } })
            : await prisma.project.findUnique({ where: { id: projectId }, select: { expectedDate: true } });
          const oldExpectedStr = projectRow?.expectedDate
            ? dateOnlyValue(projectRow.expectedDate)
            : oldDueStr;
          const nextExpectedStr =
            updates.plannedDueDate !== undefined
              ? (updates.plannedDueDate ? updates.plannedDueDate.slice(0, 10) : null)
              : oldExpectedStr;
          syncedExpectedDateStr = nextExpectedStr;

          const existingDays = extractInstallDays((currentMilestone as { attachments?: string | null }).attachments);
          effectiveInstallDaysFor61 =
            parsedInstallDays ??
            existingDays ??
            (Number(defaultDaysConfig["6-1"]) || MILESTONE_DEFAULT_DAYS["6-1"] || 5);

          nextAuditAttachments = withInstallDaysInAttachments(
            nextAuditAttachments ?? (currentMilestone as { attachments?: string | null }).attachments,
            effectiveInstallDaysFor61,
          );

          effectivePlannedDueDateInput = nextExpectedStr
            ? addDaysToDateStr(nextExpectedStr, effectiveInstallDaysFor61)
            : null;
        }

        let targetStatus = updates.status;
        if (targetStatus === undefined && effectivePlannedDueDateInput !== undefined) {
          const newDue = effectivePlannedDueDateInput ? effectivePlannedDueDateInput.slice(0, 10) : null;
          const today = getTaiwanDateString();
          if (currentMilestone.status === MilestoneStatus.OVERDUE) {
            if (!newDue || newDue >= today) {
              targetStatus = MilestoneStatus.IN_PROGRESS;
            }
          } else if (currentMilestone.status === MilestoneStatus.IN_PROGRESS) {
            if (newDue && newDue < today) {
              targetStatus = MilestoneStatus.OVERDUE;
            }
          }
        }

        const newDueStr = effectivePlannedDueDateInput ? effectivePlannedDueDateInput.slice(0, 10) : null;

        let diffDays = 0;
        const isClosureSource = isClosureStageCode(currentMilestone.stageCode);
        const isPreInstallSource = isPreInstallStageCode(currentMilestone.stageCode);
        const isInstallSource = isInstallStageCode(currentMilestone.stageCode);
        if (cascadeShift && !isClosureSource && oldDueStr && newDueStr && oldDueStr !== newDueStr) {
          const [oy, om, od] = oldDueStr.split("-").map(Number);
          const [ny, nm, nd] = newDueStr.split("-").map(Number);
          diffDays = Math.round((Date.UTC(ny, nm - 1, nd) - Date.UTC(oy, om - 1, od)) / (1000 * 60 * 60 * 24));
        }

        // 找出後續需平移或聯動推算的未完成里程碑（前段 1-1~5-2 與安裝段 6-1~6-5+7-1 互不越界，7-2 依 6-5 規則自動預排）
        const pendingShiftedUpdates: { id: string; newDateStr: string | null }[] = [];
        if (currentMilestone.stageCode === "6-1" && effectivePlannedDueDateInput !== undefined) {
          const shouldSyncInstallChildren =
            effectivePlannedDueDateInput === null ||
            oldDueStr === null ||
            cascadeShift;
          if (shouldSyncInstallChildren) {
            const derived = ScheduleEngine.applyInstallDateToMilestones(
              currentFullMilestones,
              syncedExpectedDateStr ?? null,
              defaultDaysConfig,
              effectiveInstallDaysFor61,
            );
            for (const m of derived) {
              if (
                m.id === milestoneId ||
                !(isInstallChainStageCode(m.stageCode) || m.stageCode === "7-2") ||
                m.status === MilestoneStatus.COMPLETED
              ) {
                continue;
              }
              const orig = currentFullMilestones.find((o) => o.id === m.id);
              const origDateStr = orig?.plannedDueDate ? String(orig.plannedDueDate).slice(0, 10) : null;
              if ((origDateStr ?? null) !== (m.plannedDueDate ?? null)) {
                pendingShiftedUpdates.push({ id: m.id, newDateStr: m.plannedDueDate ?? null });
              }
            }
          }
        } else if (diffDays !== 0 && (isPreInstallSource || isInstallSource)) {
          const todayStr = getTaiwanDateString();
          const currentOrder = currentMilestone.stageOrder ?? 0;
          for (const m of currentFullMilestones) {
            const inSameZone = isPreInstallSource
              ? isPreInstallStageCode(m.stageCode)
              : isInstallChainStageCode(m.stageCode) && m.stageCode !== "6-1";
            if (
              m.id !== milestoneId &&
              m.stageOrder > currentOrder &&
              m.status !== MilestoneStatus.COMPLETED &&
              inSameZone &&
              m.plannedDueDate
            ) {
              const rawDueDate = m.plannedDueDate as unknown;
              const mDueDateStr =
                typeof rawDueDate === "string"
                  ? rawDueDate
                  : rawDueDate instanceof Date
                    ? rawDueDate.toISOString()
                    : null;
              if (!mDueDateStr) continue;
              const [my, mm, md] = mDueDateStr.slice(0, 10).split("-").map(Number);
              const nextPlanned = new Date(Date.UTC(my, mm - 1, md));
              nextPlanned.setUTCDate(nextPlanned.getUTCDate() + diffDays);
              const nextDateStr = nextPlanned.toISOString().slice(0, 10);
              // 若提前平移，確保日期不早於今日
              const finalDateStr = diffDays < 0 && nextDateStr < todayStr ? todayStr : nextDateStr;
              pendingShiftedUpdates.push({ id: m.id, newDateStr: finalDateStr });
            }
          }
        }

        // 當直接編輯 6-5 或平移連動影響 6-5 預定完成日時，依 5日/15日規則同步預排（或清空）7-2 立帳日
        if (currentMilestone.stageCode !== "6-1") {
          const m65 = currentFullMilestones.find((m) => m.stageCode === "6-5");
          const m72 = currentFullMilestones.find((m) => m.stageCode === "7-2");
          if (m65 && m72 && m72.status !== MilestoneStatus.COMPLETED) {
            const shifted65 = pendingShiftedUpdates.find((u) => u.id === m65.id);
            const isDirect65DateChange =
              currentMilestone.stageCode === "6-5" &&
              effectivePlannedDueDateInput !== undefined &&
              newDueStr !== oldDueStr;
            const target65Str = isDirect65DateChange
              ? newDueStr
              : shifted65
                ? shifted65.newDateStr
                : undefined;
            if (target65Str !== undefined) {
              const target72Str = target65Str ? computeAutoBillingDateFromAcceptance(target65Str) : null;
              const orig72Str = m72.plannedDueDate ? String(m72.plannedDueDate).slice(0, 10) : null;
              if (target72Str !== orig72Str && !pendingShiftedUpdates.some((u) => u.id === m72.id)) {
                pendingShiftedUpdates.push({ id: m72.id, newDateStr: target72Str });
              }
            }
          }
        }

        // 防倒掛保護：編輯 5-1「預定出貨」時，確保 5-2「出貨」預定完成日不早於新預定出貨日
        if (currentMilestone.stageCode === "5-1" && newDueStr) {
          const m52 = currentFullMilestones.find((m) => m.stageCode === "5-2");
          if (m52 && m52.status !== MilestoneStatus.COMPLETED) {
            const shipDefaultDays = Number(defaultDaysConfig["5-2"]) || MILESTONE_DEFAULT_DAYS["5-2"] || 1;
            const minShipDate = addDaysToDateStr(newDueStr, shipDefaultDays);
            const existingShiftIdx = pendingShiftedUpdates.findIndex((u) => u.id === m52.id);
            if (existingShiftIdx >= 0) {
              const shiftedStr = pendingShiftedUpdates[existingShiftIdx].newDateStr;
              if (!shiftedStr || shiftedStr < newDueStr) {
                pendingShiftedUpdates[existingShiftIdx] = { id: m52.id, newDateStr: minShipDate };
              }
            } else {
              const origShipStr = m52.plannedDueDate ? String(m52.plannedDueDate).slice(0, 10) : null;
              const wasPendingDefaultEstimate = Boolean(
                currentMilestone.status === MilestoneStatus.PENDING &&
                  oldDueStr &&
                  origShipStr === addDaysToDateStr(oldDueStr, shipDefaultDays),
              );
              if (!origShipStr || origShipStr < newDueStr || wasPendingDefaultEstimate) {
                pendingShiftedUpdates.push({ id: m52.id, newDateStr: minShipDate });
              }
            }
          }
        }

        const milestone = await tx.projectMilestone.update({
          where: { id: milestoneId, projectId },
          data: {
            plannedDueDate: effectivePlannedDueDateInput ? new Date(effectivePlannedDueDateInput) : effectivePlannedDueDateInput === null ? null : undefined,
            actualDueDate: updates.actualDueDate ? new Date(updates.actualDueDate) : updates.actualDueDate === null ? null : undefined,
            status: targetStatus,
            priority: updates.priority,
            assignedToId: updates.assignedToId,
            attachments: nextAuditAttachments,
            notes: updates.notes,
          },
          include: {
            assignedTo: { select: { name: true } },
            salesTask: { select: { id: true, subject: true, isCompleted: true } },
          },
        });

        const effectiveStatus = (targetStatus ?? currentMilestone.status) as MilestoneStatus;
        const isActiveStatus =
          effectiveStatus === MilestoneStatus.IN_PROGRESS ||
          effectiveStatus === MilestoneStatus.OVERDUE;

        if (currentMilestone.stageCode === "5-1") {
          // 5-1 生產為自動計時階段，不派發手動待辦任務
          await tx.salesTask.deleteMany({
            where: { milestoneId, isCompleted: false },
          });
        } else if (updates.assignedToId !== undefined) {
          if (!updates.assignedToId) {
            await tx.salesTask.deleteMany({ where: { milestoneId } });
          } else if (isActiveStatus) {
            const auditSubmissionPending = Boolean(
              "auditSubmitted" in currentMilestone &&
              currentMilestone.auditSubmitted
            );
            if (!auditSubmissionPending) {
              const nextDue =
                updates.plannedDueDate !== undefined
                  ? updates.plannedDueDate
                    ? new Date(updates.plannedDueDate)
                    : new Date()
                  : currentMilestone.plannedDueDate
                    ? new Date(currentMilestone.plannedDueDate)
                    : new Date();
              const nextPriority = (updates.priority ?? currentMilestone.priority) as TaskPriority;
              const assigneeChanged = currentMilestone.assignedToId !== updates.assignedToId;
              await tx.salesTask.upsert({
                where: { milestoneId },
                create: {
                  projectId,
                  milestoneId,
                  assignedToId: updates.assignedToId,
                  taskType: currentMilestone.phase === "DESIGN" ? TaskType.DRAWING : TaskType.SITE_VISIT,
                  subject: MILESTONE_STAGE_LABELS[currentMilestone.stageCode as MilestoneStageCode],
                  dueDatetime: nextDue,
                  priority: nextPriority,
                  isCompleted: false,
                  completedAt: null,
                },
                update: {
                  assignedToId: updates.assignedToId,
                  taskType: currentMilestone.phase === "DESIGN" ? TaskType.DRAWING : TaskType.SITE_VISIT,
                  subject: MILESTONE_STAGE_LABELS[currentMilestone.stageCode as MilestoneStageCode],
                  dueDatetime: nextDue,
                  priority: nextPriority,
                  ...(assigneeChanged ? { isCompleted: false, completedAt: null, resultNotes: null } : {}),
                },
              });
            }
          } else {
            // 里程碑尚未進入進行中階段（例如 PENDING 待開始），僅記錄進度負責人，不建立/保留未完成待辦（避免幽靈待辦與409衝突）
            await tx.salesTask.deleteMany({
              where: { milestoneId, isCompleted: false },
            });
          }
        } else if (updates.plannedDueDate !== undefined) {
          const nextDue = updates.plannedDueDate ? new Date(updates.plannedDueDate) : new Date();
          await tx.salesTask.updateMany({
            where: { milestoneId },
            data: { dueDatetime: nextDue },
          });
        } else if (updates.priority !== undefined) {
          await tx.salesTask.updateMany({
            where: { milestoneId },
            data: { priority: updates.priority as TaskPriority },
          });
        }

        // 雙向同步：若修改 6-1 進場安裝之進場日期，同步更新專案主檔 expectedDate（維持為開工進場日）
        if (currentMilestone.stageCode === "6-1" && syncedExpectedDateStr !== undefined) {
          const newExpectedDate = syncedExpectedDateStr
            ? new Date(`${syncedExpectedDateStr.slice(0, 10)}T00:00:00.000Z`)
            : null;
          await tx.project.update({
            where: { id: projectId },
            data: { expectedDate: newExpectedDate },
          });
        }

        // 執行後續進度日期同步平移
        if (pendingShiftedUpdates.length > 0) {
          // 先查出後續里程碑中確實存在待辦任務者，避免對不存在任務之里程碑逐一發送無效的 updateMany 查詢
          const shiftedIds = pendingShiftedUpdates.map((s) => s.id);
          const existingTasks = await tx.salesTask.findMany({
            where: { milestoneId: { in: shiftedIds } },
            select: { id: true, milestoneId: true },
          });
          const taskMilestoneMap = new Map(existingTasks.map((t) => [t.milestoneId!, t.id]));

          const shiftOps: Promise<unknown>[] = [];
          for (const shift of pendingShiftedUpdates) {
            const shiftDate = shift.newDateStr ? new Date(`${shift.newDateStr}T00:00:00.000Z`) : null;
            shiftOps.push(
              tx.projectMilestone.update({
                where: { id: shift.id },
                data: { plannedDueDate: shiftDate },
              }),
            );
            if (shiftDate && taskMilestoneMap.has(shift.id)) {
              shiftOps.push(
                tx.salesTask.update({
                  where: { id: taskMilestoneMap.get(shift.id)! },
                  data: { dueDatetime: shiftDate },
                }),
              );
            }
          }
          if (shiftOps.length > 0) {
            await Promise.all(shiftOps);
          }

          // 雙向同步：若連鎖平移包含 6-1 進場安裝，同步更新專案主檔 expectedDate
          const shift61 = pendingShiftedUpdates.find((s) => {
            const target = currentFullMilestones.find((m) => m.id === s.id);
            return target?.stageCode === "6-1";
          });
          if (shift61) {
            await tx.project.update({
              where: { id: projectId },
              data: { expectedDate: shift61.newDateStr ? new Date(`${shift61.newDateStr}T00:00:00.000Z`) : null },
            });
          }
        }

        return {
          updatedRow: milestone,
          fullMilestones: currentFullMilestones,
          shiftedMilestoneUpdates: pendingShiftedUpdates,
          updatedExpectedDate: syncedExpectedDateStr,
        };
      },
      { maxWait: 10000, timeout: 25000 }
    );

    const shiftedDateMap = new Map(shiftedMilestoneUpdates.map((u) => [u.id, u.newDateStr]));
    const currentList = fullMilestones.map((m) => {
      if (m.id === milestoneId) {
        return {
          ...m,
          plannedDueDate: dateOnlyValue(updatedRow.plannedDueDate),
          actualDueDate: dateOnlyValue(updatedRow.actualDueDate),
          status: updatedRow.status,
          priority: updatedRow.priority,
          assignedToId: updatedRow.assignedToId || (customerSalesRep ? customerSalesRep.id : m.assignedToId),
          assignedToName: updatedRow.assignedTo?.name || (customerSalesRep ? customerSalesRep.name : m.assignedToName),
          attachments: updatedRow.attachments,
          notes: updatedRow.notes,
          auditSubmittedAt: AUDIT_STAGE_CODES.has(m.stageCode)
            ? extractAuditSubmittedAt(updatedRow.attachments)
            : null,
          installDays: m.stageCode === "6-1" ? extractInstallDays(updatedRow.attachments) : null,
        };
      }
      if (shiftedDateMap.has(m.id)) {
        return {
          ...m,
          plannedDueDate: shiftedDateMap.get(m.id) ?? null,
        };
      }
      return m;
    });

    const settled = await MilestoneService.settleSingleProjectDueProduction(
      projectId,
      currentList,
      new Date(),
      customerSalesRep?.id ?? null,
    );
    if (!settled.transitioned) {
      await prisma.project
        .update({
          where: { id: projectId },
          data: { isDelayed: settled.isDelayed },
        })
        .catch((err) => console.error("Failed to sync project isDelayed on milestone update:", err));
    }

    const evaluatedTarget = settled.milestones.find((m) => m.id === milestoneId)
      || (currentList.find((m) => m.id === milestoneId) as ProjectMilestoneItem);

    return {
      milestone: evaluatedTarget,
      allMilestones: settled.milestones,
      newStage: settled.transitioned ? settled.newCurrentStage : undefined,
      isDelayed: settled.isDelayed,
      updatedExpectedDate,
    };
  },

  async advanceMilestone(
    projectId: string,
    milestoneId: string,
    options?: {
      notes?: string;
      attachments?: string;
      completedDate?: string;
      installationDate?: string;
      installDays?: number;
      shippingDate?: string;
      skip?: boolean;
    },
    existingMilestones?: ProjectMilestoneItem[]
  ) {
    const defaultDays = await ConfigService.getMilestoneDefaultDays();

    return prisma.$transaction(
      async (tx) => {
        await lockProjectInTx(tx, projectId);
        const [list, projectRecord, openTaskMilestoneIds] = await Promise.all([
          fetchMilestonesInTx(tx, projectId, existingMilestones),
          typeof (tx as unknown as { project?: { findUnique?: unknown } }).project?.findUnique === "function"
            ? tx.project.findUnique({ where: { id: projectId }, select: { salesRepId: true } })
            : prisma.project.findUnique({ where: { id: projectId }, select: { salesRepId: true } }),
          getOpenTaskMilestoneIdsInTx(tx, projectId),
        ]);

        const originalById = new Map(list.map((m) => [m.id, m]));
        const result = ScheduleEngine.advanceMilestone(list, milestoneId, { ...options, defaultDays });

        const ops: Promise<unknown>[] = [];
        for (const milestone of result.updatedMilestones) {
          const orig = originalById.get(milestone.id);
          const hasChanged =
            !orig ||
            orig.status !== milestone.status ||
            orig.actualDueDate !== milestone.actualDueDate ||
            orig.plannedDueDate !== milestone.plannedDueDate ||
            orig.notes !== milestone.notes ||
            orig.attachments !== milestone.attachments;
          if (hasChanged) {
            ops.push(
              tx.projectMilestone.update({
                where: { id: milestone.id },
                data: {
                  status: milestone.status,
                  plannedDueDate: milestone.plannedDueDate ? new Date(`${milestone.plannedDueDate.slice(0, 10)}T00:00:00.000Z`) : null,
                  actualDueDate: milestone.actualDueDate ? new Date(milestone.actualDueDate) : null,
                  notes: milestone.notes,
                  attachments: milestone.attachments,
                },
              }),
            );
            if (
              orig &&
              orig.plannedDueDate !== milestone.plannedDueDate &&
              milestone.plannedDueDate &&
              (!openTaskMilestoneIds || openTaskMilestoneIds.has(milestone.id))
            ) {
              ops.push(
                tx.salesTask.updateMany({
                  where: { milestoneId: milestone.id, isCompleted: false },
                  data: {
                    dueDatetime: new Date(`${milestone.plannedDueDate.slice(0, 10)}T00:00:00.000Z`),
                  },
                }),
              );
            }
          }
          if (
            (milestone.id === milestoneId || (orig && orig.status !== "COMPLETED" && milestone.status === "COMPLETED")) &&
            (!openTaskMilestoneIds || openTaskMilestoneIds.has(milestone.id))
          ) {
            ops.push(
              tx.salesTask.updateMany({
                where: { milestoneId: milestone.id, isCompleted: false },
                data: {
                  isCompleted: true,
                  completedAt: milestone.actualDueDate ? new Date(milestone.actualDueDate) : new Date(),
                  resultNotes: milestone.notes || null,
                },
              }),
            );
          }
          if (orig && orig.status !== "IN_PROGRESS" && milestone.status === "IN_PROGRESS") {
            if (milestone.stageCode === "5-1") {
              ops.push(
                tx.salesTask.deleteMany({
                  where: { milestoneId: milestone.id, isCompleted: false },
                }),
              );
            } else {
              const isDrawing =
                milestone.phase === "PROPOSAL" ||
                milestone.phase === "PRE_PROD" ||
                milestone.stageCode.startsWith("3-") ||
                milestone.stageCode.startsWith("4-");
              const targetAssigneeId = milestone.assignedToId || orig?.assignedToId || projectRecord?.salesRepId;
              if (targetAssigneeId) {
                ops.push(
                  tx.salesTask.upsert({
                    where: { milestoneId: milestone.id },
                    update: {
                      assignedToId: targetAssigneeId,
                      dueDatetime: milestone.plannedDueDate ? new Date(`${milestone.plannedDueDate.slice(0, 10)}T00:00:00.000Z`) : new Date(),
                      isCompleted: false,
                    },
                    create: {
                      projectId,
                      milestoneId: milestone.id,
                      assignedToId: targetAssigneeId,
                      taskType: isDrawing ? TaskType.DRAWING : TaskType.SITE_VISIT,
                      subject: MILESTONE_STAGE_LABELS[milestone.stageCode as MilestoneStageCode] || "里程碑任務",
                      dueDatetime: milestone.plannedDueDate ? new Date(`${milestone.plannedDueDate.slice(0, 10)}T00:00:00.000Z`) : new Date(),
                      priority: milestone.priority || TaskPriority.MEDIUM,
                      isCompleted: false,
                    },
                  }),
                );
              }
            }
          }
        }

        const projectUpdateData: Prisma.ProjectUpdateInput = {
          currentStage: result.newCurrentStage as ProjectStage,
          isDelayed: result.isProjectDelayed,
        };
        const targetOrig = originalById.get(milestoneId);
        const isDispatch = targetOrig?.stageCode === "4-3" || targetOrig?.stageCode === "5-3";
        const installDate = isDispatch && !options?.skip
          ? (options?.installationDate || options?.completedDate)
          : undefined;
        if (installDate) {
          projectUpdateData.expectedDate = new Date(`${installDate.slice(0, 10)}T00:00:00.000Z`);
        }
        ops.push(
          tx.project.update({
            where: { id: projectId },
            data: projectUpdateData,
          }),
        );
        await Promise.all(ops);

        return { updatedMilestones: result.updatedMilestones, newStage: result.newCurrentStage, isDelayed: result.isProjectDelayed };
      },
      { maxWait: 10000, timeout: 25000 }
    );
  },

  async jumpToMilestone(
    projectId: string,
    milestoneId: string,
    options?: { skip?: boolean; completedDate?: string; notes?: string },
    existingMilestones?: ProjectMilestoneItem[]
  ) {
    const defaultDays = await ConfigService.getMilestoneDefaultDays();

    return prisma.$transaction(
      async (tx) => {
        await lockProjectInTx(tx, projectId);
        const [list, projectRecord, openTaskMilestoneIds] = await Promise.all([
          fetchMilestonesInTx(tx, projectId, existingMilestones),
          typeof (tx as unknown as { project?: { findUnique?: unknown } }).project?.findUnique === "function"
            ? tx.project.findUnique({ where: { id: projectId }, select: { salesRepId: true } })
            : prisma.project.findUnique({ where: { id: projectId }, select: { salesRepId: true } }),
          getOpenTaskMilestoneIdsInTx(tx, projectId),
        ]);

        const originalById = new Map(list.map((m) => [m.id, m]));
        const result = ScheduleEngine.jumpToMilestone(list, milestoneId, {
          skip: options?.skip !== false,
          completedDate: options?.completedDate,
          notes: options?.notes,
          defaultDays,
        });

        const jumpedCompletedIds: string[] = [];
        const milestoneOps: Promise<unknown>[] = [];
        for (const milestone of result.updatedMilestones) {
          const orig = originalById.get(milestone.id);
          const hasChanged =
            !orig ||
            orig.status !== milestone.status ||
            orig.actualDueDate !== milestone.actualDueDate ||
            orig.plannedDueDate !== milestone.plannedDueDate ||
            orig.notes !== milestone.notes;

          if (hasChanged) {
            milestoneOps.push(
              tx.projectMilestone.update({
                where: { id: milestone.id },
                data: {
                  status: milestone.status,
                  plannedDueDate: milestone.plannedDueDate ? new Date(`${milestone.plannedDueDate.slice(0, 10)}T00:00:00.000Z`) : null,
                  actualDueDate: milestone.actualDueDate ? new Date(`${milestone.actualDueDate.slice(0, 10)}T00:00:00.000Z`) : null,
                  notes: milestone.notes,
                },
              }),
            );
          }

          if (orig && orig.status !== "COMPLETED" && milestone.status === "COMPLETED") {
            jumpedCompletedIds.push(milestone.id);
            if (!openTaskMilestoneIds || openTaskMilestoneIds.has(milestone.id)) {
              milestoneOps.push(
                tx.salesTask.updateMany({
                  where: { milestoneId: milestone.id, isCompleted: false },
                  data: {
                    isCompleted: true,
                    completedAt: new Date(),
                    resultNotes: milestone.notes || null,
                  },
                }),
              );
            }
          }
        }

        // 確保目標之前與其他非目標未完成進度不殘留未完成待辦
        const targetMilestone = result.updatedMilestones.find((m) => m.id === milestoneId);
        const cleanupTaskIds = result.updatedMilestones
          .filter(
            (m) =>
              m.id !== milestoneId &&
              !jumpedCompletedIds.includes(m.id) &&
              (!openTaskMilestoneIds || openTaskMilestoneIds.has(m.id)),
          )
          .map((m) => m.id);
        if (cleanupTaskIds.length > 0) {
          milestoneOps.push(
            tx.salesTask.deleteMany({
              where: { milestoneId: { in: cleanupTaskIds }, isCompleted: false },
            }),
          );
        }

        if (targetMilestone && targetMilestone.stageCode === "5-1") {
          milestoneOps.push(
            tx.salesTask.deleteMany({
              where: { milestoneId: targetMilestone.id, isCompleted: false },
            }),
          );
        } else if (targetMilestone) {
          const origTarget = originalById.get(targetMilestone.id);
          const targetAssigneeId = targetMilestone.assignedToId || origTarget?.assignedToId || projectRecord?.salesRepId;
          const isDrawing =
            targetMilestone.phase === "PROPOSAL" ||
            targetMilestone.phase === "PRE_PROD" ||
            targetMilestone.stageCode.startsWith("3-") ||
            targetMilestone.stageCode.startsWith("4-");
          if (targetAssigneeId) {
            milestoneOps.push(
              tx.salesTask.upsert({
                where: { milestoneId: targetMilestone.id },
                update: {
                  assignedToId: targetAssigneeId,
                  subject: MILESTONE_STAGE_LABELS[targetMilestone.stageCode as MilestoneStageCode] || "里程碑任務",
                  dueDatetime: targetMilestone.plannedDueDate ? new Date(`${targetMilestone.plannedDueDate.slice(0, 10)}T00:00:00.000Z`) : new Date(),
                  isCompleted: false,
                  completedAt: null,
                  resultNotes: null,
                },
                create: {
                  projectId,
                  milestoneId: targetMilestone.id,
                  assignedToId: targetAssigneeId,
                  taskType: isDrawing ? TaskType.DRAWING : TaskType.SITE_VISIT,
                  subject: MILESTONE_STAGE_LABELS[targetMilestone.stageCode as MilestoneStageCode] || "里程碑任務",
                  dueDatetime: targetMilestone.plannedDueDate ? new Date(`${targetMilestone.plannedDueDate.slice(0, 10)}T00:00:00.000Z`) : new Date(),
                  priority: targetMilestone.priority || TaskPriority.MEDIUM,
                  isCompleted: false,
                },
              }),
            );
          }
        }

        milestoneOps.push(
          tx.project.update({
            where: { id: projectId },
            data: {
              currentStage: result.newCurrentStage as ProjectStage,
              isDelayed: result.isProjectDelayed,
            },
          }),
        );
        await Promise.all(milestoneOps);

        return {
          updatedMilestones: result.updatedMilestones,
          newStage: result.newCurrentStage,
          isDelayed: result.isProjectDelayed,
          jumpedCount: result.jumpedCount,
        };
      },
      { maxWait: 10000, timeout: 25000 }
    );
  },

  async setMilestoneCompletion(
    projectId: string,
    milestoneId: string,
    isCompleted: boolean,
    completedDate: string,
    notes?: string,
    existingMilestones?: ProjectMilestoneItem[]
  ) {
    return prisma.$transaction(
      async (tx) => {
        await lockProjectInTx(tx, projectId);
        const milestones = await fetchMilestonesInTx(tx, projectId, existingMilestones);
        const targetIndex = milestones.findIndex((milestone) => milestone.id === milestoneId);
        if (targetIndex < 0) {
          throw new NotFoundError("找不到此里程碑");
        }
        const target = milestones[targetIndex];
        if (target.stageCode === "5-1") {
          throw new BadRequestError("「生產」項目無手動完成功能，將於到達預定出貨日自動轉入出貨");
        }

        const targetStatus = isCompleted ? MilestoneStatus.COMPLETED : MilestoneStatus.IN_PROGRESS;
        const targetChanged = target.status !== targetStatus;
        const nextNotes = isCompleted && notes?.trim() ? notes.trim() : target.notes;

        // 若正規進度實際完成日早於預定完成日，計算提前天數；若取消完成則還原天數（前段 1-1~5-2 與安裝段 6-1~6-5 各自獨立，立帳階段全手動）
        const isRegularStage = !["X-1", "X-2"].includes(target.stageCode);
        const canShiftSchedule = isRegularStage && !isClosureStageCode(target.stageCode);
        const isPreInstallSource = isPreInstallStageCode(target.stageCode);
        const isInstallSource = isInstallStageCode(target.stageCode);

        // 狀態機防呆：正規進度不可跳級完成，目標之前的所有進度必須已全數完成
        if (isCompleted && isRegularStage) {
          const sorted = [...milestones].sort((a, b) => a.stageOrder - b.stageOrder);
          const sortedTargetIndex = sorted.findIndex((m) => m.id === milestoneId);
          if (sortedTargetIndex > 0) {
            const hasIncompletePreceding = sorted.slice(0, sortedTargetIndex).some((m) => m.status !== MilestoneStatus.COMPLETED);
            if (hasIncompletePreceding) {
              throw new ConflictError("無法跳級完成：前置里程碑尚未全數完成");
            }
          }
        }

        let daysSaved = 0;
        if (isCompleted && targetChanged && canShiftSchedule && target.plannedDueDate && completedDate) {
          const [py, pm, pd] = target.plannedDueDate.slice(0, 10).split("-").map(Number);
          const [ay, am, ad] = completedDate.slice(0, 10).split("-").map(Number);
          const diffDays = Math.round((Date.UTC(py, pm - 1, pd) - Date.UTC(ay, am - 1, ad)) / (1000 * 60 * 60 * 24));
          if (diffDays > 0) {
            daysSaved = diffDays;
          }
        } else if (!isCompleted && targetChanged && canShiftSchedule && target.plannedDueDate && target.actualDueDate) {
          const [py, pm, pd] = target.plannedDueDate.slice(0, 10).split("-").map(Number);
          const [ay, am, ad] = target.actualDueDate.slice(0, 10).split("-").map(Number);
          const diffDays = Math.round((Date.UTC(py, pm - 1, pd) - Date.UTC(ay, am - 1, ad)) / (1000 * 60 * 60 * 24));
          if (diffDays > 0) {
            daysSaved = -diffDays;
          }
        }

        let nextMilestones = milestones.map((milestone, idx) => {
          if (milestone.id === milestoneId) {
            return {
              ...milestone,
              actualDueDate: targetChanged
                ? isCompleted
                  ? completedDate
                  : null
                : milestone.actualDueDate,
              status: targetStatus,
              notes: nextNotes,
            };
          }
          const inSameZone = isPreInstallSource
            ? isPreInstallStageCode(milestone.stageCode)
            : isInstallSource && isInstallChainStageCode(milestone.stageCode) && milestone.stageCode !== "6-1";
          if (
            daysSaved !== 0 &&
            idx > targetIndex &&
            milestone.status !== MilestoneStatus.COMPLETED &&
            inSameZone &&
            milestone.plannedDueDate
          ) {
            const [iy, im, id] = milestone.plannedDueDate.slice(0, 10).split("-").map(Number);
            const nextPlanned = new Date(Date.UTC(iy, im - 1, id));
            nextPlanned.setUTCDate(nextPlanned.getUTCDate() - daysSaved);
            const todayStr = getTaiwanDateString();
            const nextPlannedStr = nextPlanned.toISOString().slice(0, 10);
            const finalPlannedStr = nextPlannedStr < todayStr ? todayStr : nextPlannedStr;
            return {
              ...milestone,
              plannedDueDate: finalPlannedStr,
            };
          }
          return milestone;
        });

        // 同步 7-2 立帳日：完成 6-5 依實際完成日強制設為 15 日；取消完成 6-5 則清空；6-5 預定日提前/還原亦連動預排 7-2
        let billingAutoUpdate: { id: string; plannedDueDate: string | null } | null = null;
        const m72Idx = nextMilestones.findIndex((m) => m.stageCode === "7-2");
        if (m72Idx !== -1 && nextMilestones[m72Idx].status !== MilestoneStatus.COMPLETED) {
          const orig72Str = nextMilestones[m72Idx].plannedDueDate ? nextMilestones[m72Idx].plannedDueDate!.slice(0, 10) : null;
          let target72Str: string | null | undefined;
          if (target.stageCode === "6-5" && targetChanged) {
            target72Str = isCompleted ? computeAutoBillingDateFromAcceptance(completedDate) : null;
          } else if (daysSaved !== 0) {
            const m65Idx = nextMilestones.findIndex((m) => m.stageCode === "6-5");
            if (m65Idx !== -1 && nextMilestones[m65Idx].plannedDueDate !== milestones[m65Idx].plannedDueDate) {
              target72Str = nextMilestones[m65Idx].plannedDueDate
                ? computeAutoBillingDateFromAcceptance(nextMilestones[m65Idx].plannedDueDate)
                : null;
            }
          }
          if (target72Str !== undefined && target72Str !== orig72Str) {
            nextMilestones = nextMilestones.map((m, i) =>
              i === m72Idx ? { ...m, plannedDueDate: target72Str ?? null } : m,
            );
            billingAutoUpdate = { id: nextMilestones[m72Idx].id, plannedDueDate: target72Str ?? null };
          }
        }

        const firstIncomplete = nextMilestones.find((milestone) => milestone.status !== MilestoneStatus.COMPLETED);
        const currentStage = firstIncomplete
          ? STAGE_CODE_TO_PROJECT_STAGE[firstIncomplete.stageCode] as ProjectStage
          : target.stageCode === "X-1" ? ProjectStage.WRAP_UP : ProjectStage.DONE;
        const evaluated = ScheduleEngine.evaluateMilestones(nextMilestones);

        const completionOps: Promise<unknown>[] = [
          tx.project.update({
            where: { id: projectId },
            data: { currentStage, isDelayed: evaluated.isDelayed },
          }),
        ];

        if (targetChanged) {
          completionOps.push(
            tx.projectMilestone.update({
              where: { id: milestoneId, projectId },
              data: {
                status: targetStatus,
                actualDueDate: isCompleted ? new Date(`${completedDate}T00:00:00.000Z`) : null,
                ...(isCompleted && notes?.trim() ? { notes: notes.trim() } : {}),
              },
            }),
            tx.salesTask.updateMany({
              where: { milestoneId },
              data: {
                isCompleted,
                completedAt: isCompleted ? new Date(`${completedDate}T00:00:00.000Z`) : null,
                ...(isCompleted && notes?.trim() ? { resultNotes: notes.trim() } : {}),
              },
            }),
          );
          if (billingAutoUpdate) {
            const nextBillingDateObj = billingAutoUpdate.plannedDueDate
              ? new Date(`${billingAutoUpdate.plannedDueDate}T00:00:00.000Z`)
              : null;
            completionOps.push(
              tx.projectMilestone.update({
                where: { id: billingAutoUpdate.id, projectId },
                data: { plannedDueDate: nextBillingDateObj },
              }),
              tx.salesTask.updateMany({
                where: { milestoneId: billingAutoUpdate.id, isCompleted: false },
                data: { dueDatetime: nextBillingDateObj || new Date() },
              }),
            );
          }
          if (daysSaved !== 0) {
            const openTaskMilestoneIds = await getOpenTaskMilestoneIdsInTx(tx, projectId);
            for (let i = targetIndex + 1; i < nextMilestones.length; i++) {
              const m = nextMilestones[i];
              const orig = milestones[i];
              if (m.plannedDueDate !== orig.plannedDueDate && m.plannedDueDate) {
                const shiftedDate = new Date(`${m.plannedDueDate}T00:00:00.000Z`);
                completionOps.push(
                  tx.projectMilestone.update({
                    where: { id: m.id, projectId },
                    data: { plannedDueDate: shiftedDate },
                  }),
                );
                if (!openTaskMilestoneIds || openTaskMilestoneIds.has(m.id)) {
                  completionOps.push(
                    tx.salesTask.updateMany({
                      where: { milestoneId: m.id, isCompleted: false },
                      data: { dueDatetime: shiftedDate },
                    }),
                  );
                }
                if (m.stageCode === "6-1") {
                  completionOps.push(
                    tx.project.update({
                      where: { id: projectId },
                      data: { expectedDate: shiftedDate },
                    }),
                  );
                }
              }
            }
          }
        }
        await Promise.all(completionOps);

        return evaluated.milestones;
      },
      { maxWait: 10000, timeout: 25000 }
    );
  },

  async rollbackMilestone(projectId: string, milestoneId: string, existingMilestones?: ProjectMilestoneItem[]) {
    const defaultDaysConfig = await ConfigService.getMilestoneDefaultDays();

    return prisma.$transaction(
      async (tx) => {
        await lockProjectInTx(tx, projectId);
        const rawMilestones = await fetchMilestonesInTx(tx, projectId, existingMilestones);
        const milestones = [...rawMilestones].sort((a, b) => a.stageOrder - b.stageOrder);

        const targetIndex = milestones.findIndex((milestone) => milestone.id === milestoneId);
        if (targetIndex < 0 || milestones[targetIndex].status !== "COMPLETED") {
          throw new NotFoundError("找不到已完成的里程碑");
        }
        const target = milestones[targetIndex];
        if (target.stageCode === "5-1") {
          throw new BadRequestError("「生產」項目無回退功能，請直接回退至「對圖」");
        }
        const completedAfterTarget = milestones
          .slice(targetIndex + 1)
          .filter((milestone) => milestone.status === "COMPLETED" && !["X-1", "X-2"].includes(milestone.stageCode));
        const canCrossCompletedProduction =
          target.stageCode === "4-5" &&
          completedAfterTarget.every((milestone) => milestone.stageCode === "5-1");
        if (completedAfterTarget.length > 0 && !canCrossCompletedProduction) {
          throw new ConflictError("請由最後一個已完成的里程碑開始回退");
        }
        const isAutoSkipped = Boolean(
          target.notes?.includes("系統自動略過") || target.notes?.includes("已略過"),
        );
        const shouldClearNotes = isAutoSkipped && isPureSystemSkipNote(target.notes);
        const todayStr = getTaiwanDateString();

        // 配套 2: 若為略過項目，前段項目一律重新展期；安裝段項目僅在已有進場日 (6-1) 時展期 6-2~6-5，6-1 自身保持原值不自動生出假進場日
        let targetNewPlannedDueDate = target.plannedDueDate;
        if (isAutoSkipped) {
          const m61 = milestones.find((m) => m.stageCode === "6-1");
          const canReExtendInstallSub =
            isInstallStageCode(target.stageCode) &&
            target.stageCode !== "6-1" &&
            Boolean(m61?.plannedDueDate);
          if (isPreInstallStageCode(target.stageCode) || canReExtendInstallSub) {
            const defaultDays = Number(defaultDaysConfig[target.stageCode]) || MILESTONE_DEFAULT_DAYS[target.stageCode] || 3;
            targetNewPlannedDueDate = addDaysToDateStr(todayStr, defaultDays);
          }
        }

        const stage = STAGE_CODE_TO_PROJECT_STAGE[target.stageCode] as ProjectStage;

        const targetIsPreInstall = isPreInstallStageCode(target.stageCode);
        const targetIsInstall = isInstallStageCode(target.stageCode);
        const isRollbackToDrawingConfirm = target.stageCode === "4-5";
        const isRollbackToAcceptance = target.stageCode === "6-5";
        const canShiftSchedule =
          !["X-1", "X-2"].includes(target.stageCode) &&
          !isClosureStageCode(target.stageCode) &&
          !isRollbackToDrawingConfirm;
        let daysToRestore = 0;
        if (canShiftSchedule && target.plannedDueDate && target.actualDueDate && !isAutoSkipped) {
          const [py, pm, pd] = target.plannedDueDate.slice(0, 10).split("-").map(Number);
          const [ay, am, ad] = target.actualDueDate.slice(0, 10).split("-").map(Number);
          const diffDays = Math.round((Date.UTC(py, pm - 1, pd) - Date.UTC(ay, am - 1, ad)) / (1000 * 60 * 60 * 24));
          if (diffDays > 0) {
            daysToRestore = diffDays;
          }
        }

        const reestimatedProdDates = new Map<string, string>();
        if (isRollbackToDrawingConfirm) {
          const baseForProd =
            targetNewPlannedDueDate && targetNewPlannedDueDate.slice(0, 10) >= todayStr
              ? targetNewPlannedDueDate.slice(0, 10)
              : todayStr;
          const prodDays = Number(defaultDaysConfig["5-1"]) || MILESTONE_DEFAULT_DAYS["5-1"] || 12;
          const shipDays = Number(defaultDaysConfig["5-2"]) || MILESTONE_DEFAULT_DAYS["5-2"] || 1;
          const estProdDate = addDaysToDateStr(baseForProd, prodDays);
          const estShipDate = addDaysToDateStr(estProdDate, shipDays);
          const m51 = milestones.find((m, idx) => idx > targetIndex && m.stageCode === "5-1");
          const m52 = milestones.find((m, idx) => idx > targetIndex && m.stageCode === "5-2");
          if (m51) reestimatedProdDates.set(m51.id, estProdDate);
          if (m52 && m52.status !== "COMPLETED") reestimatedProdDates.set(m52.id, estShipDate);
        }

        // 回退徹底清理：將目標之後所有未完成的常規里程碑（以及自出貨回退至對圖時跨過之 5-1 生產）一律重置為 PENDING
        const resetFullUpdateItems: Array<{ id: string; plannedDueDate: string | null; clearNotes: boolean }> = [];
        let updatedList = milestones.map((m, idx) => {
          const updated = { ...m };
          if (idx === targetIndex) {
            updated.status = MilestoneStatus.IN_PROGRESS;
            updated.actualDueDate = null;
            // 配套 2 & 3: 展期預定日，且只限純系統略過備註時清空，避免誤清使用者補充說明
            if (isAutoSkipped) {
              updated.plannedDueDate = targetNewPlannedDueDate;
              if (shouldClearNotes) {
                updated.notes = null;
              }
            }
          } else if (
            idx > targetIndex &&
            isRollbackToDrawingConfirm &&
            m.stageCode === "5-1"
          ) {
            const clearProdNotes = isPureSystemSkipNote(m.notes);
            updated.status = MilestoneStatus.PENDING;
            updated.actualDueDate = null;
            if (clearProdNotes) updated.notes = null;
            if (reestimatedProdDates.has(m.id)) {
              updated.plannedDueDate = reestimatedProdDates.get(m.id)!;
            }
            resetFullUpdateItems.push({
              id: m.id,
              plannedDueDate: updated.plannedDueDate ?? null,
              clearNotes: clearProdNotes,
            });
          } else if (
            idx > targetIndex &&
            m.status !== "COMPLETED" &&
            !["X-1", "X-2"].includes(m.stageCode)
          ) {
            updated.status = MilestoneStatus.PENDING;
            if (isRollbackToAcceptance && m.stageCode === "7-2" && m.plannedDueDate !== null) {
              updated.plannedDueDate = null;
              resetFullUpdateItems.push({
                id: m.id,
                plannedDueDate: null,
                clearNotes: false,
              });
            } else if (reestimatedProdDates.has(m.id)) {
              updated.plannedDueDate = reestimatedProdDates.get(m.id)!;
              resetFullUpdateItems.push({
                id: m.id,
                plannedDueDate: updated.plannedDueDate ?? null,
                clearNotes: false,
              });
            }
          }
          const inSameZone = targetIsPreInstall
            ? isPreInstallStageCode(m.stageCode)
            : targetIsInstall && isInstallChainStageCode(m.stageCode) && m.stageCode !== "6-1";
          if (
            daysToRestore > 0 &&
            idx > targetIndex &&
            m.status !== "COMPLETED" &&
            inSameZone &&
            m.plannedDueDate
          ) {
            const [iy, im, id] = m.plannedDueDate.slice(0, 10).split("-").map(Number);
            const nextPlanned = new Date(Date.UTC(iy, im - 1, id));
            nextPlanned.setUTCDate(nextPlanned.getUTCDate() + daysToRestore);
            updated.plannedDueDate = nextPlanned.toISOString().slice(0, 10);
          }
          return updated;
        });

        // 若因回退 6-1~6-4 還原天數連帶調整了 6-5 預定完成日，同步更新 7-2 預排立帳日
        let rollbackBillingSyncItem: { id: string; plannedDueDate: string | null } | null = null;
        if (!isRollbackToAcceptance && daysToRestore > 0 && targetIsInstall) {
          const orig65 = milestones.find((m, idx) => idx > targetIndex && m.stageCode === "6-5");
          const next65 = updatedList.find((m, idx) => idx > targetIndex && m.stageCode === "6-5");
          const next72Idx = updatedList.findIndex((m) => m.stageCode === "7-2");
          if (
            orig65 &&
            next65 &&
            next65.plannedDueDate !== orig65.plannedDueDate &&
            next72Idx !== -1 &&
            updatedList[next72Idx].status !== MilestoneStatus.COMPLETED
          ) {
            const next72Date = next65.plannedDueDate
              ? computeAutoBillingDateFromAcceptance(next65.plannedDueDate)
              : null;
            if (next72Date !== updatedList[next72Idx].plannedDueDate) {
              updatedList = updatedList.map((m, i) =>
                i === next72Idx ? { ...m, plannedDueDate: next72Date } : m,
              );
              rollbackBillingSyncItem = { id: updatedList[next72Idx].id, plannedDueDate: next72Date };
            }
          }
        }

        const { milestones: evaluatedMilestones, isDelayed } = ScheduleEngine.evaluateMilestones(updatedList);
        const evaluatedTarget = evaluatedMilestones[targetIndex];

        const resetFullIds = new Set(resetFullUpdateItems.map((item) => item.id));
        const resetPendingMilestoneIds: string[] = [];
        const subsequentCleanupTaskMilestoneIds: string[] = [];
        const shiftMilestoneIds: string[] = [];

        for (let i = targetIndex + 1; i < updatedList.length; i++) {
          const m = updatedList[i];
          const orig = milestones[i];
          const isSubseqRegularIncomplete =
            m.status !== MilestoneStatus.COMPLETED && !["X-1", "X-2"].includes(m.stageCode);
          const inSameZone = targetIsPreInstall
            ? isPreInstallStageCode(m.stageCode)
            : targetIsInstall && isInstallChainStageCode(m.stageCode) && m.stageCode !== "6-1";

          if (!resetFullIds.has(m.id) && m.status !== orig.status && m.status === MilestoneStatus.PENDING) {
            resetPendingMilestoneIds.push(m.id);
          }
          if (isSubseqRegularIncomplete) {
            subsequentCleanupTaskMilestoneIds.push(m.id);
          }
          if (isSubseqRegularIncomplete && inSameZone && daysToRestore > 0 && m.plannedDueDate) {
            shiftMilestoneIds.push(m.id);
          }
        }

        const projectRecord = typeof (tx as unknown as { project?: { findUnique?: unknown } }).project?.findUnique === "function"
          ? await tx.project.findUnique({ where: { id: projectId }, select: { salesRepId: true } })
          : await prisma.project.findUnique({ where: { id: projectId }, select: { salesRepId: true } });
        const targetAssigneeId = target.assignedToId || projectRecord?.salesRepId;
        const isDrawing =
          target.phase === "PROPOSAL" ||
          target.phase === "PRE_PROD" ||
          target.stageCode.startsWith("3-") ||
          target.stageCode.startsWith("4-");

        // 1. 回退目標里程碑狀態並清空實際完成日（若為略過項目，同步更新重新展期之預定日並依規則清除系統標記）
        await tx.projectMilestone.update({
          where: { id: target.id },
          data: {
            status: evaluatedTarget.status,
            actualDueDate: null,
            ...(isAutoSkipped && targetNewPlannedDueDate ? { plannedDueDate: new Date(`${targetNewPlannedDueDate}T00:00:00.000Z`) } : {}),
            ...(shouldClearNotes ? { notes: null } : {}),
          },
        });
        // 2. 配套 1: 重置關聯任務為未完成，若無待辦任務（如自動略過項目）則自動補建對應類型之待辦任務
        if (targetAssigneeId) {
          const targetDue = targetNewPlannedDueDate
            ? new Date(`${targetNewPlannedDueDate}T00:00:00.000Z`)
            : target.plannedDueDate
              ? new Date(target.plannedDueDate)
              : new Date();
          await tx.salesTask.upsert({
            where: { milestoneId: target.id },
            update: {
              isCompleted: false,
              completedAt: null,
              dueDatetime: targetDue,
              ...(isAutoSkipped ? { resultNotes: null } : {}),
            },
            create: {
              projectId,
              milestoneId: target.id,
              assignedToId: targetAssigneeId,
              taskType: isDrawing ? TaskType.DRAWING : TaskType.SITE_VISIT,
              subject: MILESTONE_STAGE_LABELS[target.stageCode as MilestoneStageCode] || "里程碑任務",
              dueDatetime: targetDue,
              priority: (target.priority as TaskPriority) || TaskPriority.MEDIUM,
              isCompleted: false,
            },
          });
        }
        // 3. 更新案場階段與逾期評估 + 4. 批次平行重置受影響後續里程碑與清理殘留待辦
        const rollbackOps: Promise<unknown>[] = [
          tx.project.update({
            where: { id: projectId },
            data: { currentStage: stage, isDelayed },
          }),
          ...resetFullUpdateItems.map((resetItem) =>
            tx.projectMilestone.update({
              where: { id: resetItem.id },
              data: {
                status: MilestoneStatus.PENDING,
                actualDueDate: null,
                plannedDueDate: resetItem.plannedDueDate ? new Date(`${resetItem.plannedDueDate}T00:00:00.000Z`) : null,
                ...(resetItem.clearNotes ? { notes: null } : {}),
              },
            }),
          ),
        ];
        if (resetPendingMilestoneIds.length > 0) {
          rollbackOps.push(
            tx.projectMilestone.updateMany({
              where: { id: { in: resetPendingMilestoneIds } },
              data: { status: MilestoneStatus.PENDING },
            }),
          );
        }
        if (subsequentCleanupTaskMilestoneIds.length > 0) {
          rollbackOps.push(
            tx.salesTask.deleteMany({
              where: { milestoneId: { in: subsequentCleanupTaskMilestoneIds }, isCompleted: false },
            }),
          );
        }
        if (isRollbackToDrawingConfirm && resetFullUpdateItems.length > 0) {
          // 若跨過已自動完成的 5-1 回退至對圖，一併清除 5-1 上可能存在的已完成系統待辦
          const prodResetIds = milestones
            .filter((m, idx) => idx > targetIndex && m.stageCode === "5-1")
            .map((m) => m.id);
          if (prodResetIds.length > 0) {
            rollbackOps.push(
              tx.salesTask.deleteMany({
                where: { milestoneId: { in: prodResetIds } },
              }),
            );
          }
        }
        if (rollbackBillingSyncItem) {
          rollbackOps.push(
            tx.projectMilestone.update({
              where: { id: rollbackBillingSyncItem.id },
              data: {
                plannedDueDate: rollbackBillingSyncItem.plannedDueDate
                  ? new Date(`${rollbackBillingSyncItem.plannedDueDate}T00:00:00.000Z`)
                  : null,
              },
            }),
          );
        }
        await Promise.all(rollbackOps);

        // 5. 若有提前天數需還原，使用單一高效 SQL 批次平移所有後續里程碑與任務日期，避免數十次循序網路往返延遲
        if (daysToRestore > 0 && shiftMilestoneIds.length > 0) {
          await tx.$executeRaw`
            UPDATE project_milestones
            SET planned_due_date = planned_due_date + (${daysToRestore} * INTERVAL '1 day')
            WHERE id = ANY(${shiftMilestoneIds}::text[])
          `;
          await tx.$executeRaw`
            UPDATE sales_tasks
            SET due_datetime = due_datetime + (${daysToRestore} * INTERVAL '1 day')
            WHERE milestone_id = ANY(${shiftMilestoneIds}::text[]) AND is_completed = false
          `;

          // 雙向同步：若還原平移包含 6-1 進場安裝，同步更新專案主檔 expectedDate
          const shifted61 = updatedList.find(
            (m, idx) => idx > targetIndex && m.stageCode === "6-1" && m.plannedDueDate
          );
          if (shifted61?.plannedDueDate) {
            await tx.project.update({
              where: { id: projectId },
              data: { expectedDate: new Date(`${shifted61.plannedDueDate}T00:00:00.000Z`) },
            });
          }
        }

        return evaluatedMilestones;
      },
      { maxWait: 10000, timeout: 25000 }
    );
  },

  async advanceProjectToSpecialStage(
    projectId: string,
    stageCode: "X-1" | "X-2",
    reason: string,
    existingProject?: ProjectDetail,
    existingMilestones?: ProjectMilestoneItem[],
  ) {
    const defaultDays = await ConfigService.getMilestoneDefaultDays();
    const currentStage = STAGE_CODE_TO_PROJECT_STAGE[stageCode] as ProjectStage;
    const actualDueDate = new Date();
    const plannedDueDate = new Date(actualDueDate);
    const days = Number(defaultDays[stageCode]) || MILESTONE_DEFAULT_DAYS[stageCode] || (stageCode === "X-1" ? 14 : 0);
    plannedDueDate.setDate(plannedDueDate.getDate() + days);
    const isWrapUp = stageCode === "X-1";

    if (existingProject && existingMilestones) {
      const existingMilestone = existingMilestones.find((m) => m.stageCode === stageCode);
      const maxOrder = existingMilestones.reduce((max, m) => Math.max(max, m.stageOrder), 0);
      const stageOrder = existingMilestone ? existingMilestone.stageOrder : maxOrder + 1;
      const projectSalesId = existingProject.salesRepId || existingProject.customerSalesRepId;
      const projectSalesName = existingProject.salesRepName || existingProject.customerSalesRepName;

      const milestoneOp = existingMilestone
        ? prisma.projectMilestone.update({
            where: { id: existingMilestone.id },
            data: {
              status: isWrapUp ? MilestoneStatus.IN_PROGRESS : MilestoneStatus.COMPLETED,
              plannedDueDate: isWrapUp ? plannedDueDate : undefined,
              actualDueDate: isWrapUp ? null : actualDueDate,
              notes: reason,
              assignedToId: existingMilestone.assignedToId || projectSalesId,
            },
          })
        : prisma.projectMilestone.create({
            data: {
              projectId,
              stageCode,
              phase: STAGE_CODE_TO_PHASE[stageCode],
              stageOrder,
              status: isWrapUp ? MilestoneStatus.IN_PROGRESS : MilestoneStatus.COMPLETED,
              plannedDueDate: isWrapUp ? plannedDueDate : null,
              actualDueDate: isWrapUp ? null : actualDueDate,
              notes: reason,
              assignedToId: projectSalesId,
            },
          });

      const ops: Prisma.PrismaPromise<unknown>[] = [
        milestoneOp,
        prisma.project.update({
          where: { id: projectId },
          data: { currentStage, ...(stageCode === "X-2" ? { isDelayed: false } : {}) },
        }),
      ];
      if (stageCode === "X-2") {
        ops.push(
          prisma.salesTask.updateMany({
            where: { projectId, isCompleted: false },
            data: { isCompleted: true, completedAt: actualDueDate, resultNotes: "流標" },
          })
        );
      }
      const [savedMs] = (await prisma.$transaction(ops)) as [{ id: string }, ...unknown[]];

      const updatedItem: ProjectMilestoneItem = existingMilestone
        ? {
            ...existingMilestone,
            status: isWrapUp ? MilestoneStatus.IN_PROGRESS : MilestoneStatus.COMPLETED,
            plannedDueDate: isWrapUp ? dateOnlyValue(plannedDueDate) : existingMilestone.plannedDueDate,
            actualDueDate: isWrapUp ? null : dateOnlyValue(actualDueDate),
            notes: reason,
            assignedToId: existingMilestone.assignedToId || projectSalesId || null,
            assignedToName: existingMilestone.assignedToName || projectSalesName,
          }
        : {
            id: savedMs.id,
            projectId,
            stageCode,
            phase: STAGE_CODE_TO_PHASE[stageCode] as MilestonePhaseDTO,
            stageOrder,
            status: isWrapUp ? MilestoneStatus.IN_PROGRESS : MilestoneStatus.COMPLETED,
            priority: "MEDIUM",
            plannedDueDate: isWrapUp ? dateOnlyValue(plannedDueDate) : null,
            actualDueDate: isWrapUp ? null : dateOnlyValue(actualDueDate),
            notes: reason,
            attachments: null,
            assignedToId: projectSalesId || null,
            assignedToName: projectSalesName,
          };

      const nextList = existingMilestone
        ? existingMilestones.map((m) => (m.id === existingMilestone.id ? updatedItem : m))
        : [...existingMilestones, updatedItem];

      return ScheduleEngine.evaluateMilestones(nextList).milestones;
    }

    await prisma.$transaction(async (tx) => {
      const project = await tx.project.findUnique({
        where: { id: projectId },
        select: { customer: { select: { salesRepId: true } } },
      });
      if (!project) throw new NotFoundError("查無此案場資料");

      const existingMilestone = await tx.projectMilestone.findFirst({
        where: { projectId, stageCode },
      });
      const stageOrder = existingMilestone
        ? existingMilestone.stageOrder
        : ((await tx.projectMilestone.aggregate({
            where: { projectId },
            _max: { stageOrder: true },
          }))._max.stageOrder || 0) + 1;

      if (existingMilestone) {
        await tx.projectMilestone.update({
          where: { id: existingMilestone.id },
          data: {
            status: isWrapUp ? MilestoneStatus.IN_PROGRESS : MilestoneStatus.COMPLETED,
            plannedDueDate: isWrapUp ? plannedDueDate : undefined,
            actualDueDate: isWrapUp ? null : actualDueDate,
            notes: reason,
            assignedToId: existingMilestone.assignedToId || project.customer.salesRepId,
          },
        });
      } else {
        await tx.projectMilestone.create({
          data: {
            projectId,
            stageCode,
            phase: STAGE_CODE_TO_PHASE[stageCode],
            stageOrder,
            status: isWrapUp ? MilestoneStatus.IN_PROGRESS : MilestoneStatus.COMPLETED,
            plannedDueDate: isWrapUp ? plannedDueDate : null,
            actualDueDate: isWrapUp ? null : actualDueDate,
            notes: reason,
            assignedToId: project.customer.salesRepId,
          },
        });
      }

      await tx.project.update({
        where: { id: projectId },
        data: { currentStage, ...(stageCode === "X-2" ? { isDelayed: false } : {}) },
      });
      if (stageCode === "X-2") {
        await tx.salesTask.updateMany({
          where: { projectId, isCompleted: false },
          data: { isCompleted: true, completedAt: actualDueDate, resultNotes: "流標" },
        });
      }
    });

    return MilestoneService.getMilestonesByProjectId(projectId);
  },

  async activateLegacyWrapUpMilestone(projectId: string) {
    await prisma.$transaction(async (tx) => {
      const project = await tx.project.findUnique({
        where: { id: projectId },
        select: { currentStage: true },
      });
      if (project?.currentStage !== ProjectStage.WRAP_UP) return;

      const milestone = await tx.projectMilestone.findFirst({
        where: { projectId, stageCode: "X-1", status: MilestoneStatus.COMPLETED, plannedDueDate: null },
      });
      if (!milestone) return;

      const defaultDays = await ConfigService.getMilestoneDefaultDays();
      const plannedDueDate = new Date();
      const days = Number(defaultDays["X-1"]) || MILESTONE_DEFAULT_DAYS["X-1"] || 14;
      plannedDueDate.setDate(plannedDueDate.getDate() + days);
      await tx.projectMilestone.update({
        where: { id: milestone.id },
        data: {
          status: MilestoneStatus.IN_PROGRESS,
          plannedDueDate,
          actualDueDate: null,
        },
      });
    });

    return MilestoneService.getMilestonesByProjectId(projectId);
  },

  async cancelLostStatus(projectId: string) {
    return await prisma.$transaction(async (tx) => {
      const project = await tx.project.findUnique({
        where: { id: projectId },
        select: { id: true, currentStage: true },
      });
      if (!project) throw new NotFoundError("查無此案場資料");
      if (project.currentStage !== ProjectStage.LOST) {
        throw new ConflictError("此案件非流標狀態，無法取消流標");
      }

      // 1. 刪除 X-2 里程碑紀錄 (流標進度)
      await tx.projectMilestone.deleteMany({
        where: { projectId, stageCode: "X-2" },
      });

      // 2. 取得剩下的常規里程碑
      const remainingMilestones = await tx.projectMilestone.findMany({
        where: { projectId },
        orderBy: { stageOrder: "asc" },
      });

      // 3. 找出未完成的第一個常規進度
      const firstIncomplete = remainingMilestones
        .filter((m) => m.stageCode !== "X-1" && m.stageCode !== "X-2")
        .find((m) => m.status !== MilestoneStatus.COMPLETED);

      const hasActive = remainingMilestones.some(
        (m) => m.status === MilestoneStatus.IN_PROGRESS || m.status === MilestoneStatus.OVERDUE
      );
      if (firstIncomplete && !hasActive) {
        await tx.projectMilestone.update({
          where: { id: firstIncomplete.id },
          data: { status: MilestoneStatus.IN_PROGRESS },
        });
        firstIncomplete.status = MilestoneStatus.IN_PROGRESS;

        // 連動復原該里程碑的待辦任務，使其重新出現在案場筆記（5-1 生產除外）
        if (firstIncomplete.stageCode !== "5-1") {
          await tx.salesTask.updateMany({
            where: { milestoneId: firstIncomplete.id, resultNotes: "流標" },
            data: { isCompleted: false, completedAt: null, resultNotes: null },
          });
        }
      }

      // 4. 計算還原後的案場階段
      let restoredStage: ProjectStage = ProjectStage.DEVELOP;
      if (firstIncomplete) {
        restoredStage =
          (STAGE_CODE_TO_PROJECT_STAGE[firstIncomplete.stageCode as keyof typeof STAGE_CODE_TO_PROJECT_STAGE] as ProjectStage) ||
          ProjectStage.DEVELOP;
      } else {
        const hasWrapUp = remainingMilestones.some((m) => m.stageCode === "X-1");
        restoredStage = hasWrapUp ? ProjectStage.WRAP_UP : ProjectStage.DONE;
      }

      // 5. 直接於交易內依最新里程碑狀態重新評估時程延誤（避免外部非交易查詢讀到未提交舊資料）
      const evaluatedInput = remainingMilestones.map((m) => mapMilestoneRowToItem(m));
      const { isDelayed } = ScheduleEngine.evaluateMilestones(evaluatedInput, new Date(), false);

      await tx.project.update({
        where: { id: projectId },
        data: { currentStage: restoredStage, isDelayed },
      });

      return { restoredStage, isDelayed };
    });
  },

  async completeWrapUpMilestone(
    projectId: string,
    milestoneId: string,
    options: { notes?: string; completedDate: string },
    existingProject?: ProjectDetail,
    existingMilestones?: ProjectMilestoneItem[],
  ) {
    if (existingProject && existingMilestones) {
      if (existingProject.currentStage !== ProjectStage.WRAP_UP) {
        throw new ConflictError("案件已離開收尾階段");
      }
      const milestone = existingMilestones.find(
        (m) =>
          m.id === milestoneId &&
          m.stageCode === "X-1" &&
          (m.status === MilestoneStatus.IN_PROGRESS || m.status === MilestoneStatus.OVERDUE)
      );
      if (!milestone) {
        throw new ConflictError("只能完成目前進行中的收尾項目");
      }

      const nextNotes = options.notes?.trim() || milestone.notes;
      const updatedList = existingMilestones.map((m) =>
        m.id === milestoneId
          ? {
              ...m,
              status: MilestoneStatus.COMPLETED,
              actualDueDate: options.completedDate.slice(0, 10),
              notes: nextNotes,
            }
          : m
      );
      const evaluated = ScheduleEngine.evaluateMilestones(updatedList);

      await prisma.$transaction([
        prisma.projectMilestone.update({
          where: { id: milestone.id },
          data: {
            status: MilestoneStatus.COMPLETED,
            actualDueDate: new Date(options.completedDate),
            notes: nextNotes,
          },
        }),
        prisma.project.update({
          where: { id: projectId },
          data: { isDelayed: evaluated.isDelayed },
        }),
      ]);

      return evaluated.milestones;
    }

    await prisma.$transaction(async (tx) => {
      const project = await tx.project.findUnique({
        where: { id: projectId },
        select: { currentStage: true },
      });
      if (!project) {
        throw new NotFoundError("查無此案場資料");
      }
      if (project.currentStage !== ProjectStage.WRAP_UP) {
        throw new ConflictError("案件已離開收尾階段");
      }

      const milestone = await tx.projectMilestone.findFirst({
        where: {
          id: milestoneId,
          projectId,
          stageCode: "X-1",
          status: { in: [MilestoneStatus.IN_PROGRESS, MilestoneStatus.OVERDUE] },
        },
      });
      if (!milestone) {
        throw new ConflictError("只能完成目前進行中的收尾項目");
      }

      await tx.projectMilestone.update({
        where: { id: milestone.id },
        data: {
          status: MilestoneStatus.COMPLETED,
          actualDueDate: new Date(options.completedDate),
          notes: options.notes?.trim() || milestone.notes,
        },
      });
    });

    const updatedMilestones = await MilestoneService.getMilestonesByProjectId(projectId);
    const { isDelayed } = ScheduleEngine.evaluateMilestones(updatedMilestones);
    await prisma.project.update({ where: { id: projectId }, data: { isDelayed } });
    return updatedMilestones;
  },

  async returnProjectToProduction(projectId: string) {
    await prisma.$transaction(async (tx) => {
      const productionMilestones = await tx.projectMilestone.findMany({
        where: { projectId, phase: "PRODUCTION" },
        orderBy: { stageOrder: "asc" },
      });

      const firstIncomplete = productionMilestones.find((milestone) => milestone.status !== MilestoneStatus.COMPLETED);
      const targetMilestone = firstIncomplete || productionMilestones[productionMilestones.length - 1];
      if (!targetMilestone) {
        throw new ConflictError(`專案 ${projectId} 無可復原的製造階段里程碑`);
      }

      const prodUpdates = productionMilestones
        .filter((milestone) => !(milestone.status === MilestoneStatus.COMPLETED && milestone.id !== targetMilestone?.id))
        .map((milestone) =>
          tx.projectMilestone.update({
            where: { id: milestone.id },
            data: {
              status: milestone.id === targetMilestone?.id ? MilestoneStatus.IN_PROGRESS : MilestoneStatus.PENDING,
              ...(milestone.id === targetMilestone?.id && milestone.status === MilestoneStatus.COMPLETED
                ? { actualDueDate: null }
                : {}),
            },
          }),
        );

      await Promise.all([
        ...prodUpdates,
        tx.project.update({
          where: { id: projectId },
          data: { currentStage: ProjectStage.PRODUCTION, isDelayed: false },
        }),
      ]);
    });

    return MilestoneService.getMilestonesByProjectId(projectId);
  },

  async getMilestoneRecords(milestoneId: string) {
    const records = await prisma.milestoneRecord.findMany({
      where: { milestoneId },
      relationLoadStrategy: "join",
      include: { assignedTo: { select: { id: true, name: true } } },
      orderBy: { recordOrder: "asc" },
    });
    return records.map((r) => ({
      id: r.id,
      milestoneId: r.milestoneId,
      recordOrder: r.recordOrder,
      plannedDueDate: dateOnlyValue(r.plannedDueDate),
      actualDueDate: dateOnlyValue(r.actualDueDate),
      amount: r.amount ? Number(r.amount) : null,
      notes: r.notes || "",
      assignedToId: r.assignedToId || null,
      assignedToName: r.assignedTo?.name || null,
      createdAt: r.createdAt.toISOString(),
    }));
  },

  async addMilestoneRecord(milestoneId: string, data: {
    plannedDueDate?: string;
    actualDueDate?: string;
    amount?: number;
    notes?: string;
    assignedToId?: string;
  }) {
    return prisma.$transaction(async (tx) => {
      const maxOrder = (await tx.milestoneRecord.aggregate({
        where: { milestoneId },
        _max: { recordOrder: true },
      }))._max.recordOrder || 0;

      const record = await tx.milestoneRecord.create({
        data: {
          milestoneId,
          recordOrder: maxOrder + 1,
          plannedDueDate: data.plannedDueDate ? new Date(data.plannedDueDate) : null,
          actualDueDate: data.actualDueDate ? new Date(data.actualDueDate) : null,
          amount: data.amount !== undefined ? data.amount : null,
          notes: data.notes || null,
          assignedToId: data.assignedToId || null,
        },
        relationLoadStrategy: "join",
        include: { assignedTo: { select: { id: true, name: true } } },
      });

      if (data.actualDueDate) {
        const parentMs = await tx.projectMilestone.findUnique({
          where: { id: milestoneId },
          select: { stageCode: true },
        });
        if (parentMs?.stageCode !== "5-1") {
          await tx.projectMilestone.update({
            where: { id: milestoneId },
            data: { actualDueDate: new Date(data.actualDueDate) },
          });
        }
      }

      return record;
    });
  },

  async deleteMilestoneRecord(recordId: string) {
    return prisma.milestoneRecord.delete({ where: { id: recordId } });
  },

  async reorderMilestones(
    projectId: string,
    orderedMilestoneIds: string[],
    milestoneDates?: Record<string, string | null>,
  ): Promise<ProjectMilestoneItem[]> {
    return prisma.$transaction(
      async (tx) => {
        await lockProjectInTx(tx, projectId);
        const existing = await tx.projectMilestone.findMany({
          where: { projectId },
          select: { id: true, status: true, stageOrder: true, plannedDueDate: true, stageCode: true, phase: true },
          orderBy: { stageOrder: "asc" },
        });
        const existingIdSet = new Set(existing.map((m) => m.id));
        const orderedSet = new Set(orderedMilestoneIds);
        if (orderedSet.size !== orderedMilestoneIds.length) {
          throw new BadRequestError("排序清單包含重複的里程碑項目");
        }

        for (const id of orderedMilestoneIds) {
          if (!existingIdSet.has(id)) {
            throw new BadRequestError(`里程碑項目不存在或不屬於此案件: ${id}`);
          }
        }

        // 補足可能未在傳入清單中的其他項目（確保全量排序不遺漏）
        const fullOrderedIds = [...orderedMilestoneIds];
        for (const m of existing) {
          if (!orderedSet.has(m.id)) {
            fullOrderedIds.push(m.id);
          }
        }

        // 建立現有資料對照表（含 stageOrder、status、stageCode、phase 與 plannedDueDate）
        const existingMap = new Map(
          existing.map((m) => [
            m.id,
            {
              stageOrder: m.stageOrder,
              status: m.status,
              stageCode: m.stageCode,
              phase: STAGE_CODE_TO_PHASE[m.stageCode as MilestoneStageCode] || m.phase,
              plannedDueDateStr: dateOnlyValue(m.plannedDueDate),
            },
          ])
        );

        // 防撞車與狀態機不變量檢查：已完成/進行中/已逾期、額外階段、「4-5 對圖 ➔ 5-1 生產 ➔ 5-2 出貨」與「6-1 進場安裝」不可變動順位，且待開始項目不可跨階段移動
        const FIXED_PROD_CHAIN_CODES = new Set(["4-5", "5-1", "5-2"]);
        for (let idx = 0; idx < existing.length; idx++) {
          const slotExisting = existing[idx];
          const targetId = fullOrderedIds[idx];
          if (slotExisting.stageCode === "6-1" && targetId !== slotExisting.id) {
            throw new ConflictError("「6-1 進場安裝」固定為安裝階段第一順位，不可調整至其他項目之後");
          }
          if (FIXED_PROD_CHAIN_CODES.has(slotExisting.stageCode) && targetId !== slotExisting.id) {
            throw new ConflictError("「對圖 ➔ 生產 ➔ 出貨」為固定銜接工序，不可調整先後順序");
          }
          if (
            (slotExisting.status !== MilestoneStatus.PENDING || ["X-1", "X-2"].includes(slotExisting.stageCode)) &&
            targetId !== slotExisting.id
          ) {
            throw new ConflictError("已完成與進行中項目不可調整順序，僅可調整待開始項目的先後順序");
          }
          if (targetId !== slotExisting.id) {
            const movedItem = existingMap.get(targetId);
            const slotPhase = STAGE_CODE_TO_PHASE[slotExisting.stageCode as MilestoneStageCode] || slotExisting.phase;
            if (movedItem?.stageCode === "6-1") {
              throw new ConflictError("「6-1 進場安裝」固定為安裝階段第一順位，不可調整順序");
            }
            if (movedItem && FIXED_PROD_CHAIN_CODES.has(movedItem.stageCode)) {
              throw new ConflictError("「對圖 ➔ 生產 ➔ 出貨」為固定銜接工序，不可調整先後順序");
            }
            if (movedItem && (movedItem.status !== MilestoneStatus.PENDING || ["X-1", "X-2"].includes(movedItem.stageCode))) {
              throw new ConflictError("已完成與進行中項目不可調整順序，僅可調整待開始項目的先後順序");
            }
            if (movedItem && movedItem.phase !== slotPhase) {
              throw new ConflictError("不可跨大階段調整里程碑順序");
            }
          }
        }

        // 僅針對順序或預定完成日有實際變動的項目進行更新，大幅減少遠端資料庫負擔與避免交易超時 (Timeout)
        const toUpdate = fullOrderedIds
          .map((id, index) => {
            const targetOrder = index + 1;
            const current = existingMap.get(id);
            const targetDateStr = milestoneDates ? milestoneDates[id] : undefined;

            const orderChanged = current ? current.stageOrder !== targetOrder : true;
            const dateChanged =
              targetDateStr !== undefined && current
                ? (current.plannedDueDateStr ?? null) !== (targetDateStr ?? null)
                : false;

            if (!orderChanged && !dateChanged) return null;

            const updateData: { stageOrder?: number; plannedDueDate?: Date | null } = {};
            if (orderChanged) updateData.stageOrder = targetOrder;
            if (dateChanged) {
              if (!targetDateStr) {
                updateData.plannedDueDate = null;
              } else {
                const dateOnly = targetDateStr.slice(0, 10);
                updateData.plannedDueDate = /^\d{4}-\d{2}-\d{2}$/.test(dateOnly)
                  ? new Date(`${dateOnly}T00:00:00.000Z`)
                  : new Date(targetDateStr);
              }
            }

            return { id, data: updateData };
          })
          .filter(
            (item): item is { id: string; data: { stageOrder?: number; plannedDueDate?: Date | null } } =>
              item !== null
          );

        if (toUpdate.length > 0) {
          await Promise.all(
            toUpdate.map(async ({ id, data }) => {
              await tx.projectMilestone.update({
                where: { id },
                data,
              });
              if (data.plannedDueDate !== undefined) {
                await tx.salesTask.updateMany({
                  where: { milestoneId: id, isCompleted: false },
                  data: { dueDatetime: data.plannedDueDate || new Date() },
                });
              }
            })
          );

          // 雙向同步：若自訂排序有包含 6-1 預定完成日更新，同步更新專案主檔 expectedDate
          const m61ToUpdate = toUpdate.find((item) => {
            const m = existing.find((ex) => ex.id === item.id);
            return m?.stageCode === "6-1" && item.data.plannedDueDate !== undefined;
          });
          if (m61ToUpdate) {
            await tx.project.update({
              where: { id: projectId },
              data: { expectedDate: m61ToUpdate.data.plannedDueDate || null },
            });
          }
        }

        const updated = await tx.projectMilestone.findMany({
          where: { projectId },
          include: milestoneInclude,
          orderBy: { stageOrder: "asc" },
        });

        return updated.map(mapMilestoneRowToItem);
      },
      { maxWait: 10000, timeout: 20000 }
    );
  },
};
