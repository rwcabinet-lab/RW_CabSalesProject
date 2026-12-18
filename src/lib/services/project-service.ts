import { prisma } from "@/lib/prisma";
import {
  Prisma,
  MilestoneStatus,
  ProjectStage,
  TaskPriority,
  TaskType,
} from "@prisma/client";
import { BadRequestError, ConflictError } from "../errors";
import {
  AUDIT_STAGE_CODES,
  CUSTOMER_TYPE_LABELS,
  CUSTOMER_TYPE_START_STAGE_CODES,
  INSTALL_STAGE_CODES,
  MILESTONE_DEFAULT_DAYS,
  MILESTONE_STAGE_LABELS,
  STAGE_CODE_TO_PHASE,
  STANDARD_MILESTONE_STAGE_CODES,
  computeAutoBillingDateFromAcceptance,
  extractAuditSubmittedAt,
  extractInstallDays,
  isClosureStageCode,
  isInstallStageCode,
  resolveBillingInfoFromMilestones,
  resolveInstallDaysFromMilestones,
  withInstallDaysInAttachments,
} from "../constants";
import { ScheduleEngine, STAGE_CODE_TO_PROJECT_STAGE, addDaysToDateStr } from "../schedule-engine";
import type {
  MilestonePhaseDTO,
  MilestoneStageCode,
  ProjectDetail,
  ProjectMilestoneItem,
} from "@/types/dto";
import {
  customerTypeFromDatabase,
  dateOnlyValue,
  dateValue,
  projectInclude,
} from "./shared";
import { ConfigService } from "./config-service";
import { MilestoneService } from "./milestone-service";

const TRANSACTION_OPTIONS = { maxWait: 10000, timeout: 25000 } as const;

async function lockProjectInTx(tx: Prisma.TransactionClient, projectId: string): Promise<void> {
  const rawClient = tx as unknown as {
    $queryRaw?: (strings: TemplateStringsArray, ...values: unknown[]) => Promise<unknown>;
  };
  if (typeof rawClient.$queryRaw === "function") {
    await rawClient.$queryRaw`SELECT id FROM projects WHERE id = ${projectId} FOR UPDATE`;
  }
}

async function buildStandardMilestonesAndInitialStage(params: {
  customerType: string;
  assignedSalesRepId: string;
  expectedDate?: string | null;
  installDays?: number;
  billingDate?: string | null;
  startStageCode?: string;
  defaultDays?: Record<string, number>;
  dynamicTypeStages?: Record<string, MilestoneStageCode>;
}) {
  const defaultDays = params.defaultDays ?? await ConfigService.getMilestoneDefaultDays();
  const dynamicTypeStages = params.dynamicTypeStages ?? await ConfigService.getCustomerTypeStartStages();
  const allCodes = STANDARD_MILESTONE_STAGE_CODES;
  const effectiveInstallDays =
    params.installDays !== undefined && Number.isInteger(params.installDays) && params.installDays >= 1
      ? params.installDays
      : (Number(defaultDays["6-1"]) || MILESTONE_DEFAULT_DAYS["6-1"] || 5);

  // 依客戶類型或指定參數決定起始進度（方案一：自動批次略過前置進度）
  const targetStartCode =
    (params.startStageCode && allCodes.includes(params.startStageCode as MilestoneStageCode)
      ? (params.startStageCode as MilestoneStageCode)
      : undefined) ||
    dynamicTypeStages[params.customerType] ||
    CUSTOMER_TYPE_START_STAGE_CODES[params.customerType] ||
    "1-1";

  const targetIndex = allCodes.indexOf(targetStartCode);
  const validTargetIndex = targetIndex !== -1 ? targetIndex : 0;
  const finalStartCode = allCodes[validTargetIndex];
  const customerTypeLabel = CUSTOMER_TYPE_LABELS[params.customerType] || params.customerType;

  const today = new Date();
  let cursorDate = new Date(today);
  let installCursorDate: Date | null = params.expectedDate
    ? new Date(`${params.expectedDate.slice(0, 10)}T00:00:00.000Z`)
    : null;
  let planned65Str: string | null = null;

  const milestoneRows = allCodes.map((code, index) => {
    const isSkipped = index < validTargetIndex;
    const isActive = index === validTargetIndex;

    let plannedDueDate: Date | null;
    const actualDueDate: Date | null = null;
    let status: MilestoneStatus;
    let notes: string | null = null;
    let attachments: string | null = null;

    if (code === "6-1") {
      attachments = withInstallDaysInAttachments(null, effectiveInstallDays);
    }

    if (isSkipped) {
      status = MilestoneStatus.COMPLETED;
      if (isInstallStageCode(code)) {
        if (code === "6-1" && params.expectedDate) {
          installCursorDate = new Date(`${addDaysToDateStr(params.expectedDate.slice(0, 10), effectiveInstallDays)}T00:00:00.000Z`);
          plannedDueDate = new Date(installCursorDate);
        } else {
          plannedDueDate = null;
        }
      } else {
        plannedDueDate = new Date(today);
      }
      notes = `【系統自動略過：依客戶類型（${customerTypeLabel}）跳轉】`;
    } else if (code === "7-1") {
      // 7-1 加減帳納入安裝段推算：有進場日時接續 6-5 往後推算，未填進場日時維持空白
      status = isActive ? MilestoneStatus.IN_PROGRESS : MilestoneStatus.PENDING;
      if (!installCursorDate) {
        plannedDueDate = null;
      } else {
        const days = Number(defaultDays[code]) || MILESTONE_DEFAULT_DAYS[code] || 3;
        installCursorDate = new Date(installCursorDate);
        installCursorDate.setUTCDate(installCursorDate.getUTCDate() + days);
        plannedDueDate = new Date(installCursorDate);
      }
    } else if (isClosureStageCode(code)) {
      // 7-2 立帳 / 7-3 結案採手動排程（7-2 可由表單手填，或於已填進場日時依 6-5 預定日自動預排）
      status = isActive ? MilestoneStatus.IN_PROGRESS : MilestoneStatus.PENDING;
      if (code === "7-2" && params.billingDate) {
        const dateStr = params.billingDate.slice(0, 10);
        plannedDueDate = new Date(`${dateStr}T00:00:00.000Z`);
      } else if (code === "7-2" && planned65Str) {
        const autoBilling = computeAutoBillingDateFromAcceptance(planned65Str);
        plannedDueDate = autoBilling ? new Date(`${autoBilling}T00:00:00.000Z`) : null;
      } else {
        plannedDueDate = null;
      }
    } else if (isInstallStageCode(code)) {
      // 第六階段【安裝及驗收】未填寫進場日前一律空白；有填入進場日時，6-1 預定完工 ＝ 進場日 ＋ 安裝天數，再往後推算 6-2 ~ 6-5
      status = isActive ? MilestoneStatus.IN_PROGRESS : MilestoneStatus.PENDING;
      if (!installCursorDate) {
        plannedDueDate = null;
      } else if (code === "6-1") {
        installCursorDate = new Date(installCursorDate);
        installCursorDate.setUTCDate(installCursorDate.getUTCDate() + effectiveInstallDays);
        plannedDueDate = new Date(installCursorDate);
      } else {
        const days = Number(defaultDays[code]) || MILESTONE_DEFAULT_DAYS[code] || 3;
        installCursorDate = new Date(installCursorDate);
        installCursorDate.setUTCDate(installCursorDate.getUTCDate() + days);
        plannedDueDate = new Date(installCursorDate);
      }
      if (code === "6-5" && plannedDueDate) {
        planned65Str = plannedDueDate.toISOString().slice(0, 10);
      }
    } else if (isActive) {
      status = MilestoneStatus.IN_PROGRESS;
      const days = Number(defaultDays[code]) || MILESTONE_DEFAULT_DAYS[code] || 3;
      plannedDueDate = new Date(today);
      plannedDueDate.setDate(plannedDueDate.getDate() + days);
      cursorDate = new Date(plannedDueDate);
    } else {
      status = MilestoneStatus.PENDING;
      const days = Number(defaultDays[code]) || MILESTONE_DEFAULT_DAYS[code] || 3;
      plannedDueDate = new Date(cursorDate);
      plannedDueDate.setDate(plannedDueDate.getDate() + days);
      cursorDate = new Date(plannedDueDate);
    }

    return {
      stageCode: code,
      phase: STAGE_CODE_TO_PHASE[code] || "DEVELOP",
      stageOrder: index + 1,
      plannedDueDate,
      actualDueDate,
      status,
      notes,
      attachments,
      assignedToId: params.assignedSalesRepId,
    };
  });

  const initialProjectStage = (STAGE_CODE_TO_PROJECT_STAGE[finalStartCode] || ProjectStage.DEVELOP) as ProjectStage;
  return { milestoneRows, finalStartCode, initialProjectStage, defaultDays };
}

async function createInitialSalesTask(
  tx: Prisma.TransactionClient,
  projectId: string,
  finalStartCode: MilestoneStageCode,
  assignedSalesRepId: string,
) {
  // 5-1 生產為自動計時階段，不派發手動待辦任務
  if (finalStartCode === "5-1") return;

  const activeMilestone = await tx.projectMilestone.findFirst({
    where: { projectId, stageCode: finalStartCode },
  });
  if (!activeMilestone) return;

  const isDrawing =
    activeMilestone.phase === "PROPOSAL" ||
    activeMilestone.phase === "PRE_PROD" ||
    finalStartCode.startsWith("3-") ||
    finalStartCode.startsWith("4-");

  await tx.salesTask.create({
    data: {
      projectId,
      milestoneId: activeMilestone.id,
      assignedToId: assignedSalesRepId,
      taskType: isDrawing ? TaskType.DRAWING : TaskType.SITE_VISIT,
      subject: MILESTONE_STAGE_LABELS[finalStartCode] || "里程碑任務",
      dueDatetime: activeMilestone.plannedDueDate || new Date(),
      priority: TaskPriority.MEDIUM,
      isCompleted: false,
    },
  });
}

async function syncInstallMilestonesByExpectedDate(
  tx: Prisma.TransactionClient | typeof prisma,
  projectId: string,
  expectedDate: string | null | undefined,
  defaultDays: Record<string, number>,
  installDaysOverride?: number,
  options?: { skipBillingAutoSync?: boolean },
): Promise<{ didUpdate72: boolean; next72Date: string | null }> {
  const installRows = await tx.projectMilestone.findMany({
    where: { projectId, stageCode: { in: [...Array.from(INSTALL_STAGE_CODES), "7-1", "7-2"] } },
    select: { id: true, stageCode: true, status: true, stageOrder: true, plannedDueDate: true, attachments: true },
    orderBy: { stageOrder: "asc" },
  });
  if (installRows.length === 0) return { didUpdate72: false, next72Date: null };

  const installIds = installRows.map((r) => r.id);
  const openTaskRows =
    typeof (tx as unknown as { salesTask?: { findMany?: unknown } }).salesTask?.findMany === "function"
      ? await tx.salesTask.findMany({
          where: { milestoneId: { in: installIds }, isCompleted: false },
          select: { milestoneId: true },
        })
      : undefined;
  const openTaskMilestoneIds = Array.isArray(openTaskRows)
    ? new Set(openTaskRows.map((t) => t.milestoneId).filter((id): id is string => Boolean(id)))
    : null;

  const baseDateStr = expectedDate ? expectedDate.slice(0, 10) : null;
  let cursor = baseDateStr;
  let m61Completed = false;
  let m65Completed = false;
  let m65NextDueStr: string | null = null;
  let m65Updated = false;
  let m72Row: (typeof installRows)[number] | undefined;
  const ops: Promise<unknown>[] = [];

  for (const row of installRows) {
    if (row.stageCode === "7-2") {
      m72Row = row;
      continue;
    }

    if (row.stageCode === "6-1") {
      const existingDays = extractInstallDays(row.attachments);
      const effectiveInstallDays =
        installDaysOverride !== undefined && Number.isInteger(installDaysOverride) && installDaysOverride >= 1
          ? installDaysOverride
          : existingDays ?? (Number(defaultDays["6-1"]) || MILESTONE_DEFAULT_DAYS["6-1"] || 5);
      const nextAttachments = withInstallDaysInAttachments(row.attachments, effectiveInstallDays);

      if (row.status === MilestoneStatus.COMPLETED) {
        m61Completed = true;
        if (row.plannedDueDate) {
          cursor = row.plannedDueDate.toISOString().slice(0, 10);
        }
        if (nextAttachments !== row.attachments) {
          ops.push(
            tx.projectMilestone.update({
              where: { id: row.id },
              data: { attachments: nextAttachments },
            }),
          );
        }
        continue;
      }
      const nextDueStr = baseDateStr ? addDaysToDateStr(baseDateStr, effectiveInstallDays) : null;
      cursor = nextDueStr;
      const currentDueStr = row.plannedDueDate ? row.plannedDueDate.toISOString().slice(0, 10) : null;
      if (currentDueStr === nextDueStr && nextAttachments === row.attachments) {
        continue;
      }
      const nextDate = nextDueStr ? new Date(`${nextDueStr}T00:00:00.000Z`) : null;
      ops.push(
        tx.projectMilestone.update({
          where: { id: row.id },
          data: { plannedDueDate: nextDate, attachments: nextAttachments },
        }),
      );
      if (nextDate && currentDueStr !== nextDueStr && (!openTaskMilestoneIds || openTaskMilestoneIds.has(row.id))) {
        ops.push(
          tx.salesTask.updateMany({
            where: { milestoneId: row.id, isCompleted: false },
            data: { dueDatetime: nextDate },
          }),
        );
      }
      continue;
    }

    if (row.status === MilestoneStatus.COMPLETED) {
      if (row.stageCode === "6-5") {
        m65Completed = true;
        if (row.plannedDueDate) {
          cursor = row.plannedDueDate.toISOString().slice(0, 10);
        }
      }
      continue;
    }

    if (m61Completed) continue;

    const currentDueStr = row.plannedDueDate ? row.plannedDueDate.toISOString().slice(0, 10) : null;
    if (!cursor) {
      if (row.stageCode === "6-5" && currentDueStr !== null) {
        m65NextDueStr = null;
        m65Updated = true;
      }
      if (currentDueStr === null) continue;
      ops.push(
        tx.projectMilestone.update({
          where: { id: row.id },
          data: { plannedDueDate: null },
        }),
      );
    } else {
      const days = Number(defaultDays[row.stageCode]) || MILESTONE_DEFAULT_DAYS[row.stageCode as MilestoneStageCode] || 3;
      cursor = addDaysToDateStr(cursor, days);
      if (row.stageCode === "6-5") {
        m65NextDueStr = cursor;
        m65Updated = currentDueStr !== cursor;
      }
      if (currentDueStr === cursor) continue;
      const nextDate = new Date(`${cursor}T00:00:00.000Z`);
      ops.push(
        tx.projectMilestone.update({
          where: { id: row.id },
          data: { plannedDueDate: nextDate },
        }),
      );
      if (!openTaskMilestoneIds || openTaskMilestoneIds.has(row.id)) {
        ops.push(
          tx.salesTask.updateMany({
            where: { milestoneId: row.id, isCompleted: false },
            data: { dueDatetime: nextDate },
          }),
        );
      }
    }
  }

  // 當 6-5 預定完成日變動或清空進場日時，同步依 5日/15日規則預排或清空未完成之 7-2 立帳日
  let didUpdate72 = false;
  let next72DateStr: string | null = null;
  if (!options?.skipBillingAutoSync && m72Row && m72Row.status !== MilestoneStatus.COMPLETED) {
    const current72Str = m72Row.plannedDueDate ? m72Row.plannedDueDate.toISOString().slice(0, 10) : null;
    let target72Str: string | null | undefined;
    if (baseDateStr === null && !m65Completed) {
      target72Str = null;
    } else if (m65Updated) {
      target72Str = m65NextDueStr ? computeAutoBillingDateFromAcceptance(m65NextDueStr) : null;
    }
    if (target72Str !== undefined && target72Str !== current72Str) {
      didUpdate72 = true;
      next72DateStr = target72Str;
      const next72Date = target72Str ? new Date(`${target72Str}T00:00:00.000Z`) : null;
      ops.push(
        tx.projectMilestone.update({
          where: { id: m72Row.id },
          data: { plannedDueDate: next72Date },
        }),
      );
      if (!openTaskMilestoneIds || openTaskMilestoneIds.has(m72Row.id)) {
        ops.push(
          tx.salesTask.updateMany({
            where: { milestoneId: m72Row.id, isCompleted: false },
            data: { dueDatetime: next72Date || new Date() },
          }),
        );
      }
    }
  }

  if (ops.length > 0) {
    await Promise.all(ops);
  }
  return { didUpdate72, next72Date: next72DateStr };
}

async function createProjectWithMilestonesInTx(
  tx: Prisma.TransactionClient,
  params: {
    projectName: string;
    customerId: string;
    siteAddress: string;
    siteCondition?: string;
    expectedDate?: string;
    unitCount?: number;
    cost?: number;
    quoteAmount?: number;
    parentId?: string;
    phaseNumber?: number;
    phaseName?: string;
    assignedSalesRepId: string;
    milestoneRows: Awaited<ReturnType<typeof buildStandardMilestonesAndInitialStage>>["milestoneRows"];
    finalStartCode: MilestoneStageCode;
    initialProjectStage: ProjectStage;
  },
): Promise<ProjectDetail> {
  const p = await tx.project.create({
    data: {
      projectName: params.projectName,
      customerId: params.customerId,
      siteAddress: params.siteAddress,
      siteCondition: params.siteCondition,
      salesRepId: params.assignedSalesRepId,
      currentStage: params.initialProjectStage,
      expectedDate: params.expectedDate ? new Date(params.expectedDate) : undefined,
      unitCount: params.unitCount,
      cost: params.cost,
      quoteAmount: params.quoteAmount,
      estimatedBudget: params.quoteAmount || params.cost,
      parentId: params.parentId,
      phaseNumber: params.phaseNumber,
      phaseName: params.phaseName,
      milestones: {
        createMany: {
          data: params.milestoneRows,
        },
      },
    },
    relationLoadStrategy: "join",
    include: projectInclude,
  });

  await createInitialSalesTask(tx, p.id, params.finalStartCode, params.assignedSalesRepId);

  const billingInfo = resolveBillingInfoFromMilestones(params.milestoneRows);
  const installDays = resolveInstallDaysFromMilestones(params.milestoneRows);
  return {
    id: p.id,
    projectName: p.projectName,
    customerId: p.customerId,
    customerName: p.customer.name,
    customerType: customerTypeFromDatabase(p.customer.customerType),
    defaultDiscount: Number(p.customer.defaultDiscount),
    siteAddress: p.siteAddress,
    siteCondition: p.siteCondition || undefined,
    salesRepId: p.salesRepId,
    salesRepName: p.salesRep.name,
    customerSalesRepId: p.customer.salesRepId,
    customerSalesRepName: p.customer.salesRep.name,
    salesAssistantId: p.salesAssistantId || undefined,
    salesAssistantName: p.salesAssistant?.name,
    currentStage: p.currentStage,
    isDelayed: p.isDelayed,
    expectedDate: dateValue(p.expectedDate),
    installDays,
    billingDate: billingInfo.billingDate ?? undefined,
    isBillingCompleted: billingInfo.isBillingCompleted,
    estimatedBudget: p.estimatedBudget != null ? Number(p.estimatedBudget) : undefined,
    unitCount: p.unitCount ?? undefined,
    cost: p.cost != null ? Number(p.cost) : undefined,
    quoteAmount: p.quoteAmount != null ? Number(p.quoteAmount) : undefined,
    parentId: p.parentId ?? undefined,
    phaseNumber: p.phaseNumber ?? undefined,
    phaseName: p.phaseName ?? undefined,
  };
}

export const ProjectService = {
  async getProjects(filter?: { where?: Prisma.ProjectWhereInput }): Promise<ProjectDetail[]> {
    const projects = await prisma.project.findMany({
      where: filter?.where,
      include: {
        ...projectInclude,
        milestones: {
          where: { stageCode: { in: ["6-1", "7-2"] } },
          select: { stageCode: true, status: true, plannedDueDate: true, actualDueDate: true, attachments: true },
        },
      },
      orderBy: { createdAt: "desc" },
    });
    return projects.map((p) => {
      const billingInfo = resolveBillingInfoFromMilestones(p.milestones);
      const installDays = resolveInstallDaysFromMilestones(p.milestones);
      return {
        id: p.id,
        projectName: p.projectName,
        customerId: p.customerId,
        customerName: p.customer.name,
        customerType: customerTypeFromDatabase(p.customer.customerType),
        defaultDiscount: Number(p.customer.defaultDiscount),
        siteAddress: p.siteAddress,
        siteCondition: p.siteCondition || undefined,
        salesRepId: p.salesRepId,
        salesRepName: p.salesRep.name,
        customerSalesRepId: p.customer.salesRepId,
        customerSalesRepName: p.customer.salesRep.name,
        salesAssistantId: p.salesAssistantId || undefined,
        salesAssistantName: p.salesAssistant?.name,
        currentStage: p.currentStage,
        isDelayed: p.isDelayed,
        expectedDate: dateValue(p.expectedDate),
        installDays,
        billingDate: billingInfo.billingDate ?? undefined,
        isBillingCompleted: billingInfo.isBillingCompleted,
        estimatedBudget: p.estimatedBudget != null ? Number(p.estimatedBudget) : undefined,
        unitCount: p.unitCount ?? undefined,
        cost: p.cost != null ? Number(p.cost) : undefined,
        quoteAmount: p.quoteAmount != null ? Number(p.quoteAmount) : undefined,
        parentId: p.parentId ?? undefined,
        phaseNumber: p.phaseNumber ?? undefined,
        phaseName: p.phaseName ?? undefined,
      };
    });
  },

  async getProjectById(
    id: string,
    options?: { evaluateSchedule?: boolean }
  ): Promise<ProjectDetail | undefined> {
    if (options?.evaluateSchedule !== false) {
      const combined = await ProjectService.getProjectWithMilestones(id);
      return combined?.project;
    }
    const p = await prisma.project.findUnique({
      where: { id },
      relationLoadStrategy: "join",
      include: {
        ...projectInclude,
        milestones: {
          where: { stageCode: { in: ["6-1", "7-2"] } },
          select: { stageCode: true, status: true, plannedDueDate: true, actualDueDate: true, attachments: true },
        },
      },
    });
    if (!p) return undefined;
    const billingInfo = resolveBillingInfoFromMilestones(p.milestones);
    const installDays = resolveInstallDaysFromMilestones(p.milestones);
    return {
      id: p.id,
      projectName: p.projectName,
      customerId: p.customerId,
      customerName: p.customer.name,
      customerType: customerTypeFromDatabase(p.customer.customerType),
      defaultDiscount: Number(p.customer.defaultDiscount),
      siteAddress: p.siteAddress,
      siteCondition: p.siteCondition || undefined,
      salesRepId: p.salesRepId,
      salesRepName: p.salesRep.name,
      customerSalesRepId: p.customer.salesRepId,
      customerSalesRepName: p.customer.salesRep.name,
      salesAssistantId: p.salesAssistantId || undefined,
      salesAssistantName: p.salesAssistant?.name,
      currentStage: p.currentStage,
      isDelayed: p.isDelayed,
      expectedDate: dateValue(p.expectedDate),
      installDays,
      billingDate: billingInfo.billingDate ?? undefined,
      isBillingCompleted: billingInfo.isBillingCompleted,
      estimatedBudget: p.estimatedBudget != null ? Number(p.estimatedBudget) : undefined,
      unitCount: p.unitCount ?? undefined,
      cost: p.cost != null ? Number(p.cost) : undefined,
      quoteAmount: p.quoteAmount != null ? Number(p.quoteAmount) : undefined,
      parentId: p.parentId ?? undefined,
      phaseNumber: p.phaseNumber ?? undefined,
      phaseName: p.phaseName ?? undefined,
    };
  },

  async getProjectWithMilestones(
    id: string
  ): Promise<{ project: ProjectDetail; milestones: ProjectMilestoneItem[] } | undefined> {
    const p = await prisma.project.findUnique({
      where: { id },
      relationLoadStrategy: "join",
      include: {
        ...projectInclude,
        milestones: {
          include: {
            assignedTo: { select: { name: true } },
            salesTask: { select: { id: true, subject: true, isCompleted: true } },
          },
          orderBy: { stageOrder: "asc" },
        },
      },
    });
    if (!p) return undefined;
    const rawMilestones: ProjectMilestoneItem[] = p.milestones.map((m) => {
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
        assignedToId: m.assignedToId || p.customer.salesRepId,
        assignedToName: m.assignedTo?.name || p.customer.salesRep.name,
        attachments: m.attachments,
        notes: m.notes,
        auditSubmitted: isAuditSubmitted,
        auditSubmittedAt: AUDIT_STAGE_CODES.has(m.stageCode)
          ? extractAuditSubmittedAt(m.attachments)
          : null,
        installDays: m.stageCode === "6-1" ? extractInstallDays(m.attachments) : null,
      };
    });
    const isSpecialStage = p.currentStage === "LOST" || p.currentStage === "WRAP_UP";
    const settled = isSpecialStage
      ? null
      : await MilestoneService.settleSingleProjectDueProduction(
          id,
          rawMilestones,
          new Date(),
          p.salesRepId,
        );

    const evaluated = settled
      ? { milestones: settled.milestones, isDelayed: settled.isDelayed }
      : ScheduleEngine.evaluateMilestones(rawMilestones, new Date(), p.currentStage === "LOST");
    const effectiveCurrentStage = settled?.transitioned && settled.newCurrentStage
      ? (settled.newCurrentStage as ProjectStage)
      : p.currentStage;
    const correctIsDelayed = effectiveCurrentStage === "LOST" ? false : evaluated.isDelayed;

    if (!settled?.transitioned) {
      if (p.isDelayed !== correctIsDelayed) {
        prisma.project
          .update({
            where: { id },
            data: { isDelayed: correctIsDelayed },
          })
          .catch((err) => console.error("Failed to auto-sync project isDelayed:", err));
      }
      const statusChanged = evaluated.milestones.filter((m) => {
        const orig = rawMilestones.find((r) => r.id === m.id);
        return orig && orig.status !== m.status;
      });
      if (statusChanged.length > 0) {
        Promise.all(
          statusChanged.map((m) =>
            prisma.projectMilestone.update({
              where: { id: m.id },
              data: { status: m.status },
            })
          )
        ).catch((err) => console.error("Failed to auto-sync milestone status:", err));
      }
    }

    const billingInfo = resolveBillingInfoFromMilestones(evaluated.milestones);
    const installDays = resolveInstallDaysFromMilestones(evaluated.milestones);
    const project: ProjectDetail = {
      id: p.id,
      projectName: p.projectName,
      customerId: p.customerId,
      customerName: p.customer.name,
      customerType: customerTypeFromDatabase(p.customer.customerType),
      defaultDiscount: Number(p.customer.defaultDiscount),
      siteAddress: p.siteAddress,
      siteCondition: p.siteCondition || undefined,
      salesRepId: p.salesRepId,
      salesRepName: p.salesRep.name,
      customerSalesRepId: p.customer.salesRepId,
      customerSalesRepName: p.customer.salesRep.name,
      salesAssistantId: p.salesAssistantId || undefined,
      salesAssistantName: p.salesAssistant?.name,
      currentStage: effectiveCurrentStage,
      isDelayed: correctIsDelayed,
      expectedDate: dateValue(p.expectedDate),
      installDays,
      billingDate: billingInfo.billingDate ?? undefined,
      isBillingCompleted: billingInfo.isBillingCompleted,
      estimatedBudget: p.estimatedBudget != null ? Number(p.estimatedBudget) : undefined,
      unitCount: p.unitCount ?? undefined,
      cost: p.cost != null ? Number(p.cost) : undefined,
      quoteAmount: p.quoteAmount != null ? Number(p.quoteAmount) : undefined,
      parentId: p.parentId ?? undefined,
      phaseNumber: p.phaseNumber ?? undefined,
      phaseName: p.phaseName ?? undefined,
    };
    return { project, milestones: evaluated.milestones };
  },

  async addProject(data: {
    projectName: string;
    customerId: string;
    siteAddress: string;
    siteCondition?: string;
    expectedDate?: string;
    installDays?: number;
    billingDate?: string;
    unitCount?: number;
    cost?: number;
    quoteAmount?: number;
    salesRepId?: string;
    startStageCode?: string;
    parentId?: string;
    phaseNumber?: number;
    phaseName?: string;
  }): Promise<ProjectDetail | undefined> {
    const customer = await prisma.customer.findUnique({
      where: { id: data.customerId },
      select: { id: true, salesRepId: true, customerType: true },
    });
    if (!customer) return undefined;

    if (data.salesRepId) {
      const rep = await prisma.user.findUnique({
        where: { id: data.salesRepId },
        select: { role: true },
      });
      if (rep && (rep.role === "ADMIN" || rep.role === "LEVEL_MANAGER")) {
        throw new BadRequestError("不可指派管理者或理級主管為主責業務");
      }
    }

    const defaultDays = await ConfigService.getMilestoneDefaultDays();
    const dynamicTypeStages = await ConfigService.getCustomerTypeStartStages();
    const assignedSalesRepId = data.salesRepId || customer.salesRepId;
    const { milestoneRows, finalStartCode, initialProjectStage } =
      await buildStandardMilestonesAndInitialStage({
        customerType: customer.customerType,
        assignedSalesRepId,
        expectedDate: data.expectedDate,
        installDays: data.installDays,
        billingDate: data.billingDate,
        startStageCode: data.startStageCode,
        defaultDays,
        dynamicTypeStages,
      });

    return await prisma.$transaction(async (tx) => {
      return createProjectWithMilestonesInTx(tx, {
        ...data,
        assignedSalesRepId,
        milestoneRows,
        finalStartCode,
        initialProjectStage,
      });
    }, TRANSACTION_OPTIONS);
  },

  async addProjectPhase(
    parentProjectId: string,
    data: {
      phaseName: string;
      expectedDate?: string;
      installDays?: number;
      billingDate?: string;
      unitCount?: number;
      cost?: number;
      quoteAmount?: number;
      salesRepId?: string;
      startStageCode?: string;
    }
  ): Promise<ProjectDetail> {
    const [defaultDays, dynamicTypeStages] = await Promise.all([
      ConfigService.getMilestoneDefaultDays(),
      ConfigService.getCustomerTypeStartStages(),
    ]);

    return await prisma.$transaction(async (tx) => {
      await lockProjectInTx(tx, parentProjectId);

      const parent = await tx.project.findUnique({
        where: { id: parentProjectId },
        include: {
          phases: {
            orderBy: { phaseNumber: "asc" },
          },
          milestones: true,
        },
      });
      if (!parent) {
        throw new BadRequestError("找不到母案場");
      }
      if (parent.parentId) {
        throw new BadRequestError("分期子案不可再拆立分期");
      }

      if (data.salesRepId && data.salesRepId !== parent.salesRepId) {
        const rep = await tx.user.findUnique({
          where: { id: data.salesRepId },
          select: { role: true },
        });
        if (rep && (rep.role === "ADMIN" || rep.role === "LEVEL_MANAGER")) {
          throw new BadRequestError("不可指派管理者或理級主管為主責業務");
        }
      }

      if (parent.phases.length === 0) {
        const phase1Name = data.phaseName.trim() || "第 1 期";
        const phase1ProjectName =
          phase1Name === "第 1 期"
            ? parent.projectName
            : `${parent.projectName} - ${phase1Name}`;

        const phase1 = await tx.project.create({
          data: {
            projectName: phase1ProjectName,
            customerId: parent.customerId,
            siteAddress: parent.siteAddress,
            siteCondition: parent.siteCondition,
            salesRepId: data.salesRepId || parent.salesRepId,
            salesAssistantId: parent.salesAssistantId,
            currentStage: parent.currentStage,
            isDelayed: parent.isDelayed,
            expectedDate: data.expectedDate ? new Date(data.expectedDate) : parent.expectedDate,
            unitCount: data.unitCount !== undefined ? data.unitCount : parent.unitCount,
            cost: data.cost !== undefined ? data.cost : parent.cost,
            quoteAmount: data.quoteAmount !== undefined ? data.quoteAmount : parent.quoteAmount,
            estimatedBudget:
              (data.quoteAmount !== undefined ? data.quoteAmount : parent.quoteAmount) ||
              (data.cost !== undefined ? data.cost : parent.cost) ||
              parent.estimatedBudget,
            parentId: parent.id,
            phaseNumber: 1,
            phaseName: phase1Name,
          },
          relationLoadStrategy: "join",
          include: projectInclude,
        });

        await tx.projectMilestone.updateMany({
          where: { projectId: parent.id },
          data: { projectId: phase1.id },
        });
        await tx.salesTask.updateMany({
          where: { projectId: parent.id },
          data: { projectId: phase1.id },
        });

        // 若有指定預定進場日或安裝天數，於同一交易內連動同步 phase1 的 6-1 ~ 6-5、7-1 及 7-2 預排
        const phase1Expected = data.expectedDate !== undefined ? data.expectedDate : dateValue(parent.expectedDate);
        const phase1BillingManuallySet = data.billingDate !== undefined && data.billingDate !== "";
        const syncPhase1Res =
          data.expectedDate !== undefined || data.installDays !== undefined
            ? await syncInstallMilestonesByExpectedDate(tx, phase1.id, phase1Expected, defaultDays, data.installDays, {
                skipBillingAutoSync: phase1BillingManuallySet,
              })
            : { didUpdate72: false, next72Date: null };

        // 若有指定立帳日期且 7-2 尚未完成，於同一交易內連動同步 phase1 的 7-2 里程碑與待辦
        let billingInfo = resolveBillingInfoFromMilestones(parent.milestones);
        if (data.billingDate !== undefined) {
          const m72 = await tx.projectMilestone.findFirst({
            where: { projectId: phase1.id, stageCode: "7-2" },
            select: { id: true, status: true, plannedDueDate: true, actualDueDate: true },
          });
          if (m72 && m72.status !== MilestoneStatus.COMPLETED) {
            const nextBillingDate = data.billingDate
              ? new Date(`${data.billingDate.slice(0, 10)}T00:00:00.000Z`)
              : null;
            await tx.projectMilestone.update({
              where: { id: m72.id },
              data: { plannedDueDate: nextBillingDate },
            });
            await tx.salesTask.updateMany({
              where: { milestoneId: m72.id, isCompleted: false },
              data: { dueDatetime: nextBillingDate || new Date() },
            });
            billingInfo = resolveBillingInfoFromMilestones([
              { stageCode: "7-2", status: m72.status, plannedDueDate: nextBillingDate, actualDueDate: m72.actualDueDate },
            ]);
          } else if (m72) {
            billingInfo = resolveBillingInfoFromMilestones([{ stageCode: "7-2", ...m72 }]);
          }
        } else if (syncPhase1Res.didUpdate72) {
          billingInfo = { billingDate: syncPhase1Res.next72Date, isBillingCompleted: false };
        }

        // 母案轉型為彙總容器，清空履約執行欄位（由各分期動態加總彙整）
        await tx.project.update({
          where: { id: parent.id },
          data: {
            quoteAmount: null,
            cost: null,
            unitCount: null,
            estimatedBudget: null,
            expectedDate: null,
            isDelayed: false,
          },
        });

        const phase1InstallDays =
          data.installDays !== undefined
            ? data.installDays
            : resolveInstallDaysFromMilestones(parent.milestones);

        return {
          id: phase1.id,
          projectName: phase1.projectName,
          customerId: phase1.customerId,
          customerName: phase1.customer.name,
          customerType: customerTypeFromDatabase(phase1.customer.customerType),
          defaultDiscount: Number(phase1.customer.defaultDiscount),
          siteAddress: phase1.siteAddress,
          siteCondition: phase1.siteCondition || undefined,
          salesRepId: phase1.salesRepId,
          salesRepName: phase1.salesRep.name,
          customerSalesRepId: phase1.customer.salesRepId,
          customerSalesRepName: phase1.customer.salesRep.name,
          salesAssistantId: phase1.salesAssistantId || undefined,
          salesAssistantName: phase1.salesAssistant?.name,
          currentStage: phase1.currentStage,
          isDelayed: phase1.isDelayed,
          expectedDate: dateValue(phase1.expectedDate),
          installDays: phase1InstallDays,
          billingDate: billingInfo.billingDate ?? undefined,
          isBillingCompleted: billingInfo.isBillingCompleted,
          estimatedBudget: phase1.estimatedBudget != null ? Number(phase1.estimatedBudget) : undefined,
          unitCount: phase1.unitCount ?? undefined,
          cost: phase1.cost != null ? Number(phase1.cost) : undefined,
          quoteAmount: phase1.quoteAmount != null ? Number(phase1.quoteAmount) : undefined,
          parentId: phase1.parentId ?? undefined,
          phaseNumber: phase1.phaseNumber ?? undefined,
          phaseName: phase1.phaseName ?? undefined,
        };
      }

      const maxPhaseNum = Math.max(0, ...parent.phases.map((p) => p.phaseNumber || 0));
      const nextPhaseNum = maxPhaseNum + 1;
      const phaseName = data.phaseName.trim() || `第 ${nextPhaseNum} 期`;

      const customer = await tx.customer.findUnique({
        where: { id: parent.customerId },
        select: { id: true, salesRepId: true, customerType: true },
      });
      if (!customer) {
        throw new BadRequestError("找不到母案場關聯客戶");
      }

      const assignedSalesRepId = data.salesRepId || parent.salesRepId || customer.salesRepId;
      const { milestoneRows, finalStartCode, initialProjectStage } =
        await buildStandardMilestonesAndInitialStage({
          customerType: customer.customerType,
          assignedSalesRepId,
          expectedDate: data.expectedDate,
          installDays: data.installDays,
          billingDate: data.billingDate,
          startStageCode: data.startStageCode,
          defaultDays,
          dynamicTypeStages,
        });

      return createProjectWithMilestonesInTx(tx, {
        projectName: `${parent.projectName} - ${phaseName}`,
        customerId: parent.customerId,
        siteAddress: parent.siteAddress,
        siteCondition: parent.siteCondition || undefined,
        expectedDate: data.expectedDate,
        unitCount: data.unitCount,
        cost: data.cost,
        quoteAmount: data.quoteAmount,
        parentId: parent.id,
        phaseNumber: nextPhaseNum,
        phaseName,
        assignedSalesRepId,
        milestoneRows,
        finalStartCode,
        initialProjectStage,
      });
    }, TRANSACTION_OPTIONS);
  },

  async updateProject(id: string, data: {
    projectName?: string;
    customerId?: string;
    siteAddress?: string;
    siteCondition?: string | null;
    expectedDate?: string | null;
    installDays?: number;
    billingDate?: string | null;
    unitCount?: number | null;
    cost?: number | null;
    quoteAmount?: number | null;
    salesAssistantId?: string | null;
    salesRepId?: string;
    estimatedBudget?: number | null;
    phaseName?: string | null;
    phaseNumber?: number | null;
  }): Promise<ProjectDetail | undefined> {
    const existing = await prisma.project.findUnique({
      where: { id },
      select: {
        salesRepId: true,
        expectedDate: true,
        cost: true,
        quoteAmount: true,
        parentId: true,
        customer: { select: { customerType: true } },
        _count: { select: { phases: true, milestones: true } },
        milestones: {
          where: { stageCode: { in: ["6-1", "7-2"] } },
          select: {
            id: true,
            stageCode: true,
            status: true,
            plannedDueDate: true,
            actualDueDate: true,
            attachments: true,
          },
        },
      },
    });
    if (!existing) return undefined;

    const preloadedMilestones = existing.milestones ?? [];
    const preloaded61 = preloadedMilestones.find((m) => m.stageCode === "6-1");
    const preloaded72 = preloadedMilestones.find((m) => m.stageCode === "7-2");
    const currentInstallDays = extractInstallDays(preloaded61?.attachments);
    const installDaysChanged =
      data.installDays !== undefined && data.installDays !== currentInstallDays;

    const salesRepChanged = Boolean(data.salesRepId && data.salesRepId !== existing.salesRepId);
    if (salesRepChanged && data.salesRepId) {
      const rep = await prisma.user.findUnique({
        where: { id: data.salesRepId },
        select: { role: true },
      });
      if (rep && (rep.role === "ADMIN" || rep.role === "LEVEL_MANAGER")) {
        throw new BadRequestError("不可指派管理者或理級主管為主責業務");
      }
    }

    const oldExpectedStr = existing.expectedDate ? dateOnlyValue(existing.expectedDate) : null;
    const newExpectedStr =
      data.expectedDate !== undefined
        ? (data.expectedDate ? data.expectedDate.slice(0, 10) : null)
        : oldExpectedStr;
    const expectedDateChanged = data.expectedDate !== undefined && newExpectedStr !== oldExpectedStr;
    const isEmptyShellStandalone =
      !existing.parentId &&
      existing._count.phases === 0 &&
      existing._count.milestones === 0;

    const nextQuoteForBudget =
      data.quoteAmount !== undefined
        ? data.quoteAmount
        : existing.quoteAmount != null
          ? Number(existing.quoteAmount)
          : null;
    const nextCostForBudget =
      data.cost !== undefined
        ? data.cost
        : existing.cost != null
          ? Number(existing.cost)
          : null;
    const syncedEstimatedBudget =
      data.estimatedBudget !== undefined
        ? data.estimatedBudget
        : data.quoteAmount !== undefined || data.cost !== undefined
          ? (nextQuoteForBudget !== null
              ? nextQuoteForBudget
              : data.quoteAmount === null
                ? null
                : nextCostForBudget)
          : undefined;

    const updateData: Prisma.ProjectUncheckedUpdateInput = {
      ...(data.projectName !== undefined ? { projectName: data.projectName } : {}),
      ...(data.customerId !== undefined ? { customerId: data.customerId } : {}),
      ...(data.siteAddress !== undefined ? { siteAddress: data.siteAddress } : {}),
      ...(data.siteCondition !== undefined ? { siteCondition: data.siteCondition || null } : {}),
      ...(data.expectedDate !== undefined ? { expectedDate: data.expectedDate ? new Date(data.expectedDate) : null } : {}),
      ...(data.unitCount !== undefined ? { unitCount: data.unitCount } : {}),
      ...(data.cost !== undefined ? { cost: data.cost } : {}),
      ...(data.quoteAmount !== undefined ? { quoteAmount: data.quoteAmount } : {}),
      ...(syncedEstimatedBudget !== undefined ? { estimatedBudget: syncedEstimatedBudget } : {}),
      ...(data.salesAssistantId !== undefined ? { salesAssistantId: data.salesAssistantId || null } : {}),
      ...(data.salesRepId ? { salesRepId: data.salesRepId } : {}),
      ...(data.phaseName !== undefined ? { phaseName: data.phaseName } : {}),
      ...(data.phaseNumber !== undefined ? { phaseNumber: data.phaseNumber } : {}),
    };

    const assignedSalesRepId = data.salesRepId || existing.salesRepId;
    const rebuiltMilestones = isEmptyShellStandalone
      ? await buildStandardMilestonesAndInitialStage({
          customerType: existing.customer.customerType,
          assignedSalesRepId,
          expectedDate: newExpectedStr,
          installDays: data.installDays,
          billingDate: data.billingDate ?? undefined,
        })
      : null;

    if (rebuiltMilestones) {
      updateData.currentStage = rebuiltMilestones.initialProjectStage;
      updateData.isDelayed = false;
    }

    const defaultDaysForInstall =
      !rebuiltMilestones && (expectedDateChanged || installDaysChanged)
        ? await ConfigService.getMilestoneDefaultDays()
        : null;

    return await prisma.$transaction(async (tx) => {
      if (salesRepChanged && data.salesRepId && !rebuiltMilestones) {
        const oldSalesRepId = existing.salesRepId;
        const newSalesRepId = data.salesRepId;

        // 連動未進行項目（PENDING）或原主責業務尚未完成的里程碑負責人
        await tx.projectMilestone.updateMany({
          where: {
            projectId: id,
            status: { not: MilestoneStatus.COMPLETED },
            OR: [
              { status: MilestoneStatus.PENDING },
              { assignedToId: oldSalesRepId },
              { assignedToId: null },
            ],
          },
          data: { assignedToId: newSalesRepId },
        });

        // 連動未完成且原屬舊業務之待辦任務
        await tx.salesTask.updateMany({
          where: {
            projectId: id,
            isCompleted: false,
            assignedToId: oldSalesRepId,
          },
          data: { assignedToId: newSalesRepId },
        });
      }

      const p = await tx.project.update({
        where: { id },
        data: updateData,
        relationLoadStrategy: "join",
        include: projectInclude,
      });

      let syncedBillingDate: string | undefined;
      let syncedBillingCompleted = false;

      if (rebuiltMilestones) {
        // 既有空殼母案補齊標準 28 項里程碑與起始待辦
        await tx.projectMilestone.createMany({
          data: rebuiltMilestones.milestoneRows.map((m) => ({
            ...m,
            projectId: id,
          })),
        });
        await createInitialSalesTask(tx, id, rebuiltMilestones.finalStartCode, assignedSalesRepId);
        const billingInfo = resolveBillingInfoFromMilestones(rebuiltMilestones.milestoneRows);
        syncedBillingDate = billingInfo.billingDate ?? undefined;
        syncedBillingCompleted = billingInfo.isBillingCompleted;
      } else {
        const oldBillingPlanned = preloaded72?.plannedDueDate ? dateOnlyValue(preloaded72.plannedDueDate) : null;
        const oldBillingActual = preloaded72?.actualDueDate ? dateOnlyValue(preloaded72.actualDueDate) : null;
        const normalizedBillingInput =
          data.billingDate !== undefined
            ? (data.billingDate ? data.billingDate.slice(0, 10) : null)
            : undefined;
        const billingDateManuallyChanged = Boolean(
          normalizedBillingInput !== undefined &&
          normalizedBillingInput !== oldBillingPlanned &&
          !(preloaded72?.status === MilestoneStatus.COMPLETED && normalizedBillingInput === oldBillingActual),
        );

        // 雙向同步：若更新案件主檔之 expectedDate 或 installDays，同步更新未完成之 6-1 ~ 6-5、7-1 及 7-2 預排（若同時手改立帳日則保留手改值）
        const syncInstallRes =
          (expectedDateChanged || installDaysChanged) && defaultDaysForInstall
            ? await syncInstallMilestonesByExpectedDate(tx, id, newExpectedStr, defaultDaysForInstall, data.installDays, {
                skipBillingAutoSync: billingDateManuallyChanged,
              })
            : { didUpdate72: false, next72Date: null };

        // 雙向同步：同步 7-2 立帳里程碑（未完成時可更新預定立帳日；已完成則鎖定依實際完成日為準）
        const baseM72 =
          preloaded72 ??
          (preloadedMilestones.length === 0
            ? await tx.projectMilestone.findFirst({
                where: { projectId: id, stageCode: "7-2" },
                select: { id: true, status: true, plannedDueDate: true, actualDueDate: true },
              })
            : undefined);
        const m72 =
          baseM72 && syncInstallRes.didUpdate72
            ? {
                ...baseM72,
                plannedDueDate: syncInstallRes.next72Date ? new Date(`${syncInstallRes.next72Date}T00:00:00.000Z`) : null,
              }
            : baseM72;
        if (m72) {
          syncedBillingCompleted = m72.status === MilestoneStatus.COMPLETED;
          if (data.billingDate !== undefined) {
            const currentActual = m72.actualDueDate ? dateOnlyValue(m72.actualDueDate) : null;
            const currentPlanned = m72.plannedDueDate ? dateOnlyValue(m72.plannedDueDate) : null;
            if (m72.status === MilestoneStatus.COMPLETED) {
              if (normalizedBillingInput !== currentActual) {
                throw new ConflictError("7-2 立帳已完成，立帳日期已鎖定為實際完成日，請至項目 7-2 修改");
              }
              syncedBillingDate = currentActual || undefined;
            } else if (billingDateManuallyChanged && normalizedBillingInput !== currentPlanned) {
              const newBillingDate = normalizedBillingInput ? new Date(`${normalizedBillingInput}T00:00:00.000Z`) : null;
              await tx.projectMilestone.update({
                where: { id: m72.id },
                data: { plannedDueDate: newBillingDate },
              });
              await tx.salesTask.updateMany({
                where: { milestoneId: m72.id, isCompleted: false },
                data: { dueDatetime: newBillingDate || new Date() },
              });
              syncedBillingDate = normalizedBillingInput || undefined;
            } else {
              syncedBillingDate = currentPlanned || undefined;
            }
          } else {
            const info = resolveBillingInfoFromMilestones([{ stageCode: "7-2", ...m72 }]);
            syncedBillingDate = info.billingDate ?? undefined;
          }
        }
      }

      const syncedInstallDays = rebuiltMilestones
        ? extractInstallDays(rebuiltMilestones.milestoneRows.find((m) => m.stageCode === "6-1")?.attachments)
        : installDaysChanged && data.installDays !== undefined
          ? data.installDays
          : preloaded61
            ? currentInstallDays
            : extractInstallDays(
                (
                  await tx.projectMilestone.findFirst({
                    where: { projectId: id, stageCode: "6-1" },
                    select: { attachments: true },
                  })
                )?.attachments,
              );

      return {
        id: p.id,
        projectName: p.projectName,
        customerId: p.customerId,
        customerName: p.customer.name,
        customerType: customerTypeFromDatabase(p.customer.customerType),
        defaultDiscount: Number(p.customer.defaultDiscount),
        siteAddress: p.siteAddress,
        siteCondition: p.siteCondition || undefined,
        salesRepId: p.salesRepId,
        salesRepName: p.salesRep.name,
        customerSalesRepId: p.customer.salesRepId,
        customerSalesRepName: p.customer.salesRep.name,
        salesAssistantId: p.salesAssistantId || undefined,
        salesAssistantName: p.salesAssistant?.name,
        currentStage: p.currentStage,
        isDelayed: p.isDelayed,
        expectedDate: dateValue(p.expectedDate),
        installDays: syncedInstallDays,
        billingDate: syncedBillingDate,
        isBillingCompleted: syncedBillingCompleted,
        estimatedBudget: p.estimatedBudget != null ? Number(p.estimatedBudget) : undefined,
        unitCount: p.unitCount ?? undefined,
        cost: p.cost != null ? Number(p.cost) : undefined,
        quoteAmount: p.quoteAmount != null ? Number(p.quoteAmount) : undefined,
        parentId: p.parentId ?? undefined,
        phaseNumber: p.phaseNumber ?? undefined,
        phaseName: p.phaseName ?? undefined,
      };
    }, TRANSACTION_OPTIONS);
  },

  async deleteProject(id: string): Promise<{ deleted: boolean; revertedToSingle: boolean; parentId?: string }> {
    return await prisma.$transaction(async (tx) => {
      const target = await tx.project.findUnique({
        where: { id },
        select: {
          id: true,
          parentId: true,
          siteAddress: true,
          siteCondition: true,
          salesRepId: true,
          salesAssistantId: true,
          currentStage: true,
          isDelayed: true,
          expectedDate: true,
          unitCount: true,
          cost: true,
          quoteAmount: true,
          estimatedBudget: true,
        },
      });
      if (!target) {
        return { deleted: false, revertedToSingle: false };
      }

      if (target.parentId) {
        await lockProjectInTx(tx, target.parentId);
        const siblingCount = await tx.project.count({
          where: { parentId: target.parentId },
        });

        // 方案 B：刪除僅存的最後一個分期時，無損還原回母案並恢復為單一案件
        if (siblingCount <= 1) {
          await tx.projectMilestone.updateMany({
            where: { projectId: target.id },
            data: { projectId: target.parentId },
          });
          await tx.salesTask.updateMany({
            where: { projectId: target.id },
            data: { projectId: target.parentId },
          });
          await tx.project.update({
            where: { id: target.parentId },
            data: {
              siteAddress: target.siteAddress,
              siteCondition: target.siteCondition,
              salesRepId: target.salesRepId,
              salesAssistantId: target.salesAssistantId,
              currentStage: target.currentStage,
              isDelayed: target.isDelayed,
              expectedDate: target.expectedDate,
              unitCount: target.unitCount,
              cost: target.cost,
              quoteAmount: target.quoteAmount,
              estimatedBudget: target.estimatedBudget,
            },
          });
          const result = await tx.project.deleteMany({ where: { id: target.id } });
          return {
            deleted: result.count > 0,
            revertedToSingle: result.count > 0,
            parentId: target.parentId,
          };
        }
      }

      const result = await tx.project.deleteMany({ where: { id: target.id } });
      return { deleted: result.count > 0, revertedToSingle: false };
    }, TRANSACTION_OPTIONS);
  },

  async evaluateAllSchedules(currentDate: Date = new Date()) {
    const [projects, milestonesByProject] = await Promise.all([
      ProjectService.getProjects(),
      MilestoneService.getMilestonesByProjectIds(undefined, currentDate),
    ]);

    const updates: Prisma.PrismaPromise<unknown>[] = [];
    let delayedCount = 0;

    for (const p of projects) {
      const ms = milestonesByProject[p.id] || [];
      const evaluatedDelayed = ScheduleEngine.isProjectDelayed(p, ms, currentDate);
      if (evaluatedDelayed) delayedCount++;

      if (p.isDelayed !== evaluatedDelayed) {
        updates.push(
          prisma.project.update({
            where: { id: p.id },
            data: { isDelayed: evaluatedDelayed },
          })
        );
      }
    }

    if (updates.length > 0) {
      await prisma.$transaction(updates);
    }

    return {
      totalProjects: projects.length,
      delayedCount,
      updatedCount: updates.length,
    };
  },
};
