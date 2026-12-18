import { NextRequest, NextResponse } from "next/server";
import { DataService } from "@/lib/data-service";
import {
  ScheduleEngine,
  STAGE_CODE_TO_PROJECT_STAGE,
  getTaiwanDateString,
  getTaiwanDateTimeString,
  getPausedScheduleOrders,
  computeIsSubsequentToPaused,
} from "@/lib/schedule-engine";
import { getUserFromRequest, getRolePages } from "@/lib/access-control";
import {
  AUDIT_STAGE_CODES,
  STANDARD_MILESTONE_STAGE_CODES,
  isJumpableStageCode,
  isSkippableStageCode,
  isValidWrapUpNotes,
  requiresWrapUpNotes,
  WRAP_UP_NOTES_ERROR,
  parseAuditSubmittedAtInput,
  parseInstallDaysInput,
  resolveBillingInfoFromMilestones,
  resolveInstallDaysFromMilestones,
} from "@/lib/constants";
import { AppError, handleApiError } from "@/lib/errors";

export const dynamic = "force-dynamic";

function isValidDateOnly(value: unknown): value is string {
  if (typeof value !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const date = new Date(`${value}T00:00:00.000Z`);
  return !Number.isNaN(date.getTime()) && date.toISOString().slice(0, 10) === value;
}

function attachTrafficLights<
  T extends Parameters<typeof ScheduleEngine.getTrafficLight>[0] & { stageOrder?: number }
>(
  milestones: T[],
  isProjectLost = false,
) {
  const pausedOrders = getPausedScheduleOrders(milestones);

  return milestones.map((m) => {
    const isSubsequentToPaused = computeIsSubsequentToPaused(m, pausedOrders);
    const itemWithSubsequent = { ...m, isSubsequentToPaused };
    const status = isProjectLost && itemWithSubsequent.status === "OVERDUE" ? ("IN_PROGRESS" as const) : itemWithSubsequent.status;
    return {
      ...itemWithSubsequent,
      status,
      trafficLight: isProjectLost
        ? { color: "GRAY" as const, label: itemWithSubsequent.status === "COMPLETED" ? "已完成" : "流標", daysDiff: 0 }
        : ScheduleEngine.getTrafficLight(itemWithSubsequent),
    };
  });
}

function withProjectBillingInfo<T extends Record<string, unknown>>(
  project: T,
  milestones: Array<{ stageCode: string; status: string; plannedDueDate?: string | null; actualDueDate?: string | null; attachments?: string | null; installDays?: number | null }>,
) {
  const { billingDate, isBillingCompleted } = resolveBillingInfoFromMilestones(milestones);
  const installDays = resolveInstallDaysFromMilestones(milestones);
  return {
    ...project,
    ...(installDays !== null ? { installDays } : {}),
    billingDate: billingDate ?? undefined,
    isBillingCompleted,
  };
}

export async function GET(
  req: NextRequest,
  { params }: { params: { id: string } }
) {
  try {
    const user = await getUserFromRequest(req);
    if (!user) {
      return NextResponse.json({ error: "請先登入" }, { status: 401 });
    }
    const readerPages = await getRolePages(user.role);
    if (user.role !== "ADMIN" && !readerPages.includes("projects")) {
      return NextResponse.json({ error: "目前層級無權存取案場與里程碑資料" }, { status: 403 });
    }

    const projectId = params.id;
    const combined = await DataService.getProjectWithMilestones(projectId);
    if (!combined) {
      return NextResponse.json({ error: "查無此案場資料" }, { status: 404 });
    }
    const { project: projectRecord } = combined;

    const isManager = ["ADMIN", "LEVEL_MANAGER", "SALES_MANAGER"].includes(user.role);
    if (!isManager) {
      const isRelated =
        projectRecord.salesRepId === user.id ||
        projectRecord.salesAssistantId === user.id ||
        projectRecord.customerSalesRepId === user.id ||
        combined.milestones.some((m) => m.assignedToId === user.id);
      if (!isRelated) {
        return NextResponse.json({ error: "您無權存取此案場時程" }, { status: 403 });
      }
    }
    let initialMilestones = combined.milestones;
    if (projectRecord.currentStage !== "LOST") {
      const existingCodes = new Set(initialMilestones.map((m) => m.stageCode));
      const hasMissing = STANDARD_MILESTONE_STAGE_CODES.some((code) => !existingCodes.has(code));
      if (hasMissing) {
        await DataService.ensureProjectMilestones(projectId);
        initialMilestones = await DataService.getMilestonesByProjectId(projectId);
      }
    }
    const hasLegacyWrapUp =
      projectRecord.currentStage === "WRAP_UP" &&
      initialMilestones.some((m) => m.stageCode === "X-1" && m.status === "COMPLETED" && !m.plannedDueDate);
    const milestones = hasLegacyWrapUp
      ? await DataService.activateLegacyWrapUpMilestone(projectId)
      : initialMilestones;
    const isProjectLost = projectRecord.currentStage === "LOST";
    const { milestones: evaluatedMilestones, isDelayed } = ScheduleEngine.evaluateMilestones(milestones, new Date(), isProjectLost);
    const project = { ...projectRecord, isDelayed: isProjectLost ? false : isDelayed };

    return NextResponse.json({
      project,
      milestones: attachTrafficLights(evaluatedMilestones, isProjectLost),
    });
  } catch (error) {
    return handleApiError(error, "無法讀取里程碑");
  }
}

export async function PUT(
  req: NextRequest,
  { params }: { params: { id: string } }
) {
  try {
    const projectId = params.id;
    const body = await req.json();
    const {
      action,
      milestoneId,
      notes,
      attachments,
      updates,
      stageCode,
      reason,
      actualDueDate,
      installationDate,
      installDays,
      shippingDate,
      auditSubmittedAt,
      isCompleted,
      skip,
      orderedMilestoneIds,
      milestoneDates,
      orderedMilestones,
      cascadeShift,
    } = body;

    const [user, combined] = await Promise.all([
      getUserFromRequest(req),
      DataService.getProjectWithMilestones(projectId),
    ]);
    if (!user) {
      return NextResponse.json({ error: "請先登入" }, { status: 401 });
    }
    const userPages = await getRolePages(user.role);
    if (user.role !== "ADMIN" && !userPages.includes("projects")) {
      return NextResponse.json({ error: "目前層級無權存取案場與里程碑資料" }, { status: 403 });
    }
    if (!combined) {
      return NextResponse.json({ error: "查無此案場資料" }, { status: 404 });
    }
    const { project, milestones: initialMilestones } = combined;
    const isManager = ["ADMIN", "LEVEL_MANAGER", "SALES_MANAGER"].includes(user.role);
    const isProjectRelated =
      isManager ||
      project.salesRepId === user.id ||
      project.salesAssistantId === user.id ||
      project.customerSalesRepId === user.id ||
      initialMilestones.some((m) => m.assignedToId === user.id);
    if (!isProjectRelated) {
      return NextResponse.json({ error: "您無權操作此案場里程碑" }, { status: 403 });
    }
    const canReorder = user.role === "ADMIN" || userPages.includes("milestone_reorder");
    const canManageOrReorder = isManager || canReorder;

    if (action === "cancelLost") {
      if (!isManager) {
        return NextResponse.json({ error: "僅管理權限可取消流標狀態" }, { status: 403 });
      }
      if (project.currentStage !== "LOST") {
        return NextResponse.json({ error: "此案件非流標狀態" }, { status: 400 });
      }
      const { restoredStage, isDelayed } = await DataService.cancelLostStatus(projectId);
      const updatedCombined = await DataService.getProjectWithMilestones(projectId);
      const updatedProject = updatedCombined?.project || { ...project, currentStage: restoredStage, isDelayed };
      const updatedMilestones = updatedCombined?.milestones || [];
      return NextResponse.json({
        success: true,
        project: updatedProject,
        milestones: attachTrafficLights(updatedMilestones, false),
        message: "已成功取消流標狀態",
      });
    }

    if (project.currentStage === "LOST") {
      return NextResponse.json({ error: "此案件已流標，階段項目不可編輯或推進" }, { status: 409 });
    }

    if (action === "reorder") {
      if (!canReorder) {
        return NextResponse.json({ error: "您無權變更里程碑進度順序" }, { status: 403 });
      }

      const targetOrderedIds: string[] =
        Array.isArray(orderedMilestoneIds) && orderedMilestoneIds.length > 0
          ? orderedMilestoneIds
          : Array.isArray(orderedMilestones)
          ? orderedMilestones.map((m: any) => m?.id).filter(Boolean)
          : [];

      if (targetOrderedIds.length === 0) {
        return NextResponse.json({ error: "缺少 orderedMilestoneIds 排序資料" }, { status: 400 });
      }

      const datesMap: Record<string, string | null> = { ...(milestoneDates || {}) };
      if (Array.isArray(orderedMilestones)) {
        for (const m of orderedMilestones) {
          if (m && typeof m.id === "string" && m.plannedDueDate !== undefined) {
            datesMap[m.id] = m.plannedDueDate;
          }
        }
      }

      try {
        const updatedMilestones = await DataService.reorderMilestones(
          projectId,
          targetOrderedIds,
          Object.keys(datesMap).length > 0 ? datesMap : undefined
        );
        const { milestones: evaluatedMilestones, isDelayed } = ScheduleEngine.evaluateMilestones(updatedMilestones);
        const updatedProject = withProjectBillingInfo({ ...project, isDelayed }, evaluatedMilestones);

        return NextResponse.json({
          success: true,
          project: updatedProject,
          milestones: attachTrafficLights(evaluatedMilestones),
          message: "里程碑進度順序已更新",
        });
      } catch (reorderError) {
        console.error("更新里程碑順序錯誤:", reorderError);
        return handleApiError(reorderError, "變更里程碑順序失敗");
      }
    }

    const canReviewAudit = isManager || user.id === project.salesRepId;

    if (action === "submitAudit") {
      if (!milestoneId || typeof milestoneId !== "string") {
        return NextResponse.json({ error: "缺少 milestoneId" }, { status: 400 });
      }
      if (notes !== undefined && typeof notes !== "string") {
        return NextResponse.json({ error: "審核備註格式無效" }, { status: 400 });
      }
      let normalizedAuditSubmittedAt = getTaiwanDateTimeString();
      if (auditSubmittedAt !== undefined) {
        const parsedAuditAt = parseAuditSubmittedAtInput(auditSubmittedAt);
        if (!parsedAuditAt.valid) {
          return NextResponse.json({ error: "實際提交審核時間格式無效" }, { status: 400 });
        }
        if (parsedAuditAt.value) {
          normalizedAuditSubmittedAt = parsedAuditAt.value;
        }
      }
      const milestone = initialMilestones.find((item) => item.id === milestoneId);
      if (!milestone) return NextResponse.json({ error: "找不到此里程碑" }, { status: 404 });
      if (!AUDIT_STAGE_CODES.has(milestone.stageCode)) {
        return NextResponse.json({ error: "此里程碑不需要審核" }, { status: 400 });
      }
      const canSubmitAudit =
        milestone.assignedToId === user.id ||
        isManager ||
        user.id === project.salesRepId;
      if (!canSubmitAudit) {
        return NextResponse.json({ error: "僅此進度的負責人員、主責業務或主管可提交審核" }, { status: 403 });
      }

      const reviewerId = project.salesRepId || project.customerSalesRepId || user.id;
      const submitResult = await DataService.submitMilestoneForReview(
        projectId,
        milestoneId,
        user.id,
        reviewerId,
        notes,
        initialMilestones,
        normalizedAuditSubmittedAt,
      );
      const updatedMilestones = initialMilestones.map((m) =>
        m.id === milestoneId
          ? { ...m, auditSubmitted: true, auditSubmittedAt: submitResult.auditSubmittedAt }
          : m
      );
      return NextResponse.json({
        success: true,
        project,
        milestones: attachTrafficLights(updatedMilestones),
      });
    }

    if (action === "withdrawAudit") {
      if (!milestoneId || typeof milestoneId !== "string") {
        return NextResponse.json({ error: "缺少 milestoneId" }, { status: 400 });
      }
      if (notes !== undefined && typeof notes !== "string") {
        return NextResponse.json({ error: "撤回原因格式無效" }, { status: 400 });
      }
      const milestone = initialMilestones.find((item) => item.id === milestoneId);
      if (!milestone) return NextResponse.json({ error: "找不到此里程碑" }, { status: 404 });
      if (!AUDIT_STAGE_CODES.has(milestone.stageCode)) {
        return NextResponse.json({ error: "此里程碑不需要審核" }, { status: 400 });
      }

      await DataService.withdrawMilestoneReview(
        projectId,
        milestoneId,
        user.id,
        isManager,
        notes,
        initialMilestones,
      );
      const updatedMilestones = initialMilestones.map((m) =>
        m.id === milestoneId
          ? { ...m, auditSubmitted: false, auditSubmittedAt: null }
          : m
      );
      return NextResponse.json({
        success: true,
        project,
        milestones: attachTrafficLights(updatedMilestones),
        message: "已成功撤回審核，進度已恢復為進行中",
      });
    }

    if (action === "returnToProduction") {
      if (!isManager) {
        return NextResponse.json({ error: "僅主管可回到第三階段" }, { status: 403 });
      }
      if (project.currentStage !== "WRAP_UP") {
        return NextResponse.json({ error: "只有收尾階段可返回第三階段" }, { status: 409 });
      }

      const milestones = await DataService.returnProjectToProduction(projectId);
      const { isDelayed } = ScheduleEngine.evaluateMilestones(milestones);
      const updatedProject = { ...project, currentStage: "PRODUCTION", isDelayed };
      return NextResponse.json({
        success: true,
        project: updatedProject,
        milestones: attachTrafficLights(milestones),
      });
    }

    if (action === "specialAdvance") {
      if (!isManager) {
        return NextResponse.json({ error: "僅主管可推進至額外階段" }, { status: 403 });
      }
      if (stageCode !== "X-1" && stageCode !== "X-2") {
        return NextResponse.json({ error: "無效的額外階段" }, { status: 400 });
      }
      if (typeof reason !== "string" || !reason.trim()) {
        return NextResponse.json({ error: "請填寫推進原因" }, { status: 400 });
      }

      const nextStageCode: "X-1" | "X-2" = stageCode;
      const milestones = await DataService.advanceProjectToSpecialStage(
        projectId,
        nextStageCode,
        reason.trim(),
        project,
        initialMilestones,
      );
      const { isDelayed } = ScheduleEngine.evaluateMilestones(milestones);
      const updatedProject = {
        ...project,
        currentStage: STAGE_CODE_TO_PROJECT_STAGE[nextStageCode] || project.currentStage,
        isDelayed,
      };
      return NextResponse.json({
        success: true,
        project: updatedProject,
        milestones: attachTrafficLights(milestones),
      });
    }

    if (!milestoneId) {
      return NextResponse.json({ error: "缺少 milestoneId" }, { status: 400 });
    }

    const targetMilestone = initialMilestones.find((item) => item.id === milestoneId);

    if (action === "rollback") {
      const canRollback = isManager || user.id === project.salesRepId;
      if (!canRollback) {
        return NextResponse.json({ error: "僅主管或主責業務可回退已完成的進度" }, { status: 403 });
      }
      if (targetMilestone?.stageCode === "5-1") {
        return NextResponse.json({ error: "「生產」項目無回退功能，請直接回退至「對圖」" }, { status: 400 });
      }
      const milestones = await DataService.rollbackMilestone(projectId, milestoneId, initialMilestones);
      const { isDelayed } = ScheduleEngine.evaluateMilestones(milestones);
      const updatedStage = targetMilestone
        ? STAGE_CODE_TO_PROJECT_STAGE[targetMilestone.stageCode] || project.currentStage
        : project.currentStage;
      const updatedProject = withProjectBillingInfo(
        { ...project, currentStage: updatedStage, isDelayed },
        milestones,
      );
      return NextResponse.json({
        success: true,
        project: updatedProject,
        milestones: attachTrafficLights(milestones),
      });
    }

    if (action === "toggleCompletion") {
      if (typeof isCompleted !== "boolean") {
        return NextResponse.json({ error: "缺少完成狀態" }, { status: 400 });
      }
      if (targetMilestone?.stageCode === "5-1") {
        return NextResponse.json({ error: "「生產」項目無手動完成功能，將於到達預定出貨日自動轉入出貨" }, { status: 400 });
      }
      if (notes !== undefined && typeof notes !== "string") {
        return NextResponse.json({ error: "完成備註格式無效" }, { status: 400 });
      }
      if (isCompleted && requiresWrapUpNotes(targetMilestone?.stageCode) && !isValidWrapUpNotes(notes)) {
        return NextResponse.json({ error: WRAP_UP_NOTES_ERROR }, { status: 400 });
      }
      if (isCompleted && AUDIT_STAGE_CODES.has(targetMilestone?.stageCode || "")) {
        if (!targetMilestone?.auditSubmitted) {
          return NextResponse.json({ error: "請先提交審核，再由審核人員完成此進度" }, { status: 409 });
        }
        if (!canReviewAudit) {
          return NextResponse.json({ error: "僅審核人員可完成此進度" }, { status: 403 });
        }
      }
      if (isCompleted && actualDueDate !== undefined && !isValidDateOnly(actualDueDate)) {
        return NextResponse.json({ error: "實際完成日格式無效" }, { status: 400 });
      }
      const milestones = await DataService.setMilestoneCompletion(
        projectId,
        milestoneId,
        isCompleted,
        isCompleted ? actualDueDate || new Date().toISOString().slice(0, 10) : "",
        typeof notes === "string" ? notes : undefined,
        initialMilestones,
      );
      const firstIncomplete = milestones.find((m) => m.status !== "COMPLETED");
      const currentStage = firstIncomplete
        ? STAGE_CODE_TO_PROJECT_STAGE[firstIncomplete.stageCode] || project.currentStage
        : targetMilestone?.stageCode === "X-1" ? "WRAP_UP" : "DONE";
      const { isDelayed } = ScheduleEngine.evaluateMilestones(milestones);
      const updatedProject = withProjectBillingInfo(
        { ...project, currentStage, isDelayed },
        milestones,
      );
      return NextResponse.json({
        success: true,
        project: updatedProject,
        milestones: attachTrafficLights(milestones),
      });
    }

    if (action === "jump") {
      const canJump = isManager || user.id === project.salesRepId;
      if (!canJump) {
        return NextResponse.json({ error: "僅主管或主責業務可使用一鍵跳轉功能" }, { status: 403 });
      }
      if (project.currentStage === "WRAP_UP" || project.currentStage === "LOST") {
        return NextResponse.json({ error: "目前案場階段不支援一鍵跳轉" }, { status: 409 });
      }
      if (!targetMilestone) {
        return NextResponse.json({ error: "找不到目標里程碑" }, { status: 404 });
      }
      if (!isJumpableStageCode(targetMilestone.stageCode)) {
        return NextResponse.json({ error: "最多只能跳轉到「6-5 提交成果驗收」" }, { status: 400 });
      }
      if (skip !== undefined && typeof skip !== "boolean") {
        return NextResponse.json({ error: "略過標記格式無效" }, { status: 400 });
      }
      if (notes !== undefined && typeof notes !== "string") {
        return NextResponse.json({ error: "備註格式無效" }, { status: 400 });
      }
      const isSkip = skip !== false;
      const targetIdx = initialMilestones.findIndex((m) => m.id === targetMilestone.id);
      const crossesNonSkippable = initialMilestones.some(
        (m, idx) => idx < targetIdx && m.status !== "COMPLETED" && !isSkippableStageCode(m.stageCode),
      );
      if (isSkip && crossesNonSkippable) {
        return NextResponse.json(
          { error: "跳轉跨過「6-4 內部驗收」時不可使用略過模式，請填寫實際完成日" },
          { status: 400 },
        );
      }
      if (!isSkip && actualDueDate !== undefined && !isValidDateOnly(actualDueDate)) {
        return NextResponse.json({ error: "實際完成日格式無效" }, { status: 400 });
      }
      if (!isSkip) {
        const crossesWrapUp = initialMilestones.some(
          (m, idx) => idx < targetIdx && m.status !== "COMPLETED" && requiresWrapUpNotes(m.stageCode),
        );
        if (crossesWrapUp && !isValidWrapUpNotes(notes)) {
          return NextResponse.json({ error: WRAP_UP_NOTES_ERROR }, { status: 400 });
        }
      }

      const result = await DataService.jumpToMilestone(
        projectId,
        milestoneId,
        {
          skip: isSkip,
          completedDate: !isSkip ? actualDueDate : undefined,
          notes,
        },
        initialMilestones,
      );

      const updatedProject = withProjectBillingInfo(
        {
          ...project,
          currentStage: result.newStage,
          isDelayed: result.isDelayed,
        },
        result.updatedMilestones,
      );

      return NextResponse.json({
        success: true,
        message: `已成功一鍵跳轉並推進案場階段至 ${result.newStage}`,
        project: updatedProject,
        milestones: attachTrafficLights(result.updatedMilestones),
      });
    }

    if (action !== "advance") {
      if (!canManageOrReorder) {
        return NextResponse.json({ error: "您無權編輯里程碑時程與人員" }, { status: 403 });
      }
      if (
        !updates ||
        Object.keys(updates).some((key) => !["plannedDueDate", "assignedToId", "priority", "notes", "auditSubmittedAt", "installDays"].includes(key))
      ) {
        return NextResponse.json({ error: "僅可編輯預定完成日、負責人、優先度、備註、實際提交審核時間及安裝天數" }, { status: 400 });
      }
      if (updates.installDays !== undefined) {
        if (targetMilestone?.stageCode !== "6-1") {
          return NextResponse.json({ error: "僅「進場安裝」項目可設定安裝天數" }, { status: 400 });
        }
        const parsedInstallDays = parseInstallDaysInput(updates.installDays);
        if (!parsedInstallDays.valid) {
          return NextResponse.json({ error: "安裝天數須為大於等於 1 的整數，不可留白" }, { status: 400 });
        }
        updates.installDays = parsedInstallDays.value;
      }
      if (
        (updates.plannedDueDate !== undefined &&
          updates.plannedDueDate !== null &&
          !isValidDateOnly(updates.plannedDueDate)) ||
        (updates.assignedToId !== undefined &&
          updates.assignedToId !== null &&
          typeof updates.assignedToId !== "string") ||
        (updates.notes !== undefined && typeof updates.notes !== "string") ||
        (updates.priority !== undefined && !["HIGH", "MEDIUM", "LOW"].includes(updates.priority))
      ) {
        return NextResponse.json({ error: "里程碑欄位格式無效" }, { status: 400 });
      }
      if (
        targetMilestone?.stageCode === "5-1" &&
        (targetMilestone.status === "IN_PROGRESS" || targetMilestone.status === "OVERDUE") &&
        updates.plannedDueDate === null
      ) {
        return NextResponse.json({ error: "生產進行中不可清空預定出貨日期" }, { status: 400 });
      }
      if (updates.auditSubmittedAt !== undefined) {
        if (!AUDIT_STAGE_CODES.has(targetMilestone?.stageCode || "")) {
          return NextResponse.json({ error: "僅需審核項目可設定實際提交審核時間" }, { status: 400 });
        }
        const parsedAuditAt = parseAuditSubmittedAtInput(updates.auditSubmittedAt);
        if (!parsedAuditAt.valid) {
          return NextResponse.json({ error: "實際提交審核時間格式無效" }, { status: 400 });
        }
        updates.auditSubmittedAt = parsedAuditAt.value;
      }
      if (updates.assignedToId !== undefined) {
        if (targetMilestone?.auditSubmitted) {
          return NextResponse.json({ error: "審核進行中，暫不可變更此進度負責人" }, { status: 409 });
        }
      }
      if (typeof updates.assignedToId === "string" && updates.assignedToId) {
        const assignee = await DataService.getUserById(updates.assignedToId);
        if (!assignee || assignee.role === "ADMIN" || assignee.role === "LEVEL_MANAGER") {
          return NextResponse.json({ error: "負責人員不可為管理者或理級主管" }, { status: 400 });
        }
      }
    }

    if (action === "advance") {
      if (targetMilestone?.stageCode === "5-1") {
        return NextResponse.json(
          { error: "「生產」項目無手動完成功能，將於到達預定出貨日自動轉入出貨" },
          { status: 400 },
        );
      }
      if (skip !== undefined && typeof skip !== "boolean") {
        return NextResponse.json({ error: "略過標記格式無效" }, { status: 400 });
      }
      if (notes !== undefined && typeof notes !== "string") {
        return NextResponse.json({ error: "推進備註格式無效" }, { status: 400 });
      }
      const isSkip = skip === true;
      const canSkip = isManager || user.id === project.salesRepId;

      if (requiresWrapUpNotes(targetMilestone?.stageCode, isSkip) && !isValidWrapUpNotes(notes)) {
        return NextResponse.json({ error: WRAP_UP_NOTES_ERROR }, { status: 400 });
      }

      if (isSkip) {
        if (!canSkip) {
          return NextResponse.json({ error: "僅主管或主責業務可執行項目略過" }, { status: 403 });
        }
        if (project.currentStage === "WRAP_UP" || project.currentStage === "LOST") {
          return NextResponse.json({ error: "目前案場階段不支援項目略過" }, { status: 409 });
        }
        if (!targetMilestone || !isSkippableStageCode(targetMilestone.stageCode)) {
          return NextResponse.json({ error: "內部驗收、提交成果驗收、立帳/結案與額外階段不可略過" }, { status: 400 });
        }
      }

      const isDispatch =
        targetMilestone?.stageCode === "4-3" ||
        targetMilestone?.stageCode === "5-3";
      const isDrawingConfirm = targetMilestone?.stageCode === "4-5";

      let effShippingDate: string | undefined;
      if (isDrawingConfirm) {
        if (shippingDate !== undefined && typeof shippingDate !== "string") {
          return NextResponse.json({ error: "預定出貨日期格式無效" }, { status: 400 });
        }
        const candidateShip = (
          typeof shippingDate === "string"
            ? shippingDate
            : !isSkip && typeof actualDueDate === "string"
              ? actualDueDate
              : ""
        ).trim();
        if (!candidateShip) {
          return NextResponse.json({ error: "請設定預定出貨日期" }, { status: 400 });
        }
        if (!isValidDateOnly(candidateShip)) {
          return NextResponse.json({ error: "預定出貨日期格式無效" }, { status: 400 });
        }
        effShippingDate = candidateShip;
      }

      let parsedAdvanceInstallDays: number | undefined;
      if (!isSkip) {
        if (isDispatch) {
          const effInstallationDate = (installationDate || actualDueDate)?.trim();
          if (!effInstallationDate) {
            return NextResponse.json({ error: "請設定進場日期" }, { status: 400 });
          }
          if (!isValidDateOnly(effInstallationDate)) {
            return NextResponse.json({ error: "進場日期格式無效" }, { status: 400 });
          }
          if (installDays !== undefined) {
            const parsed = parseInstallDaysInput(installDays);
            if (!parsed.valid) {
              return NextResponse.json({ error: "安裝天數須為大於等於 1 的整數，不可留白" }, { status: 400 });
            }
            parsedAdvanceInstallDays = parsed.value;
          }
        } else if (!isDrawingConfirm && actualDueDate !== undefined && !isValidDateOnly(actualDueDate)) {
          return NextResponse.json({ error: "實際完成日格式無效" }, { status: 400 });
        } else if (isDrawingConfirm && actualDueDate !== undefined && actualDueDate !== effShippingDate && !isValidDateOnly(actualDueDate)) {
          return NextResponse.json({ error: "實際完成日格式無效" }, { status: 400 });
        }
      }
      if (project.currentStage === "WRAP_UP") {
        if (!targetMilestone || targetMilestone.stageCode !== "X-1") {
          return NextResponse.json({ error: "收尾階段僅可完成收尾項目" }, { status: 409 });
        }

        const milestones = await DataService.completeWrapUpMilestone(
          projectId,
          milestoneId,
          {
            notes: typeof notes === "string" ? notes : undefined,
            completedDate: actualDueDate || new Date().toISOString().slice(0, 10),
          },
          project,
          initialMilestones,
        );
        const { isDelayed } = ScheduleEngine.evaluateMilestones(milestones);
        const updatedProject = { ...project, isDelayed };
        return NextResponse.json({
          success: true,
          project: updatedProject,
          milestones: attachTrafficLights(milestones),
        });
      }
      if (project.currentStage === "LOST") {
        return NextResponse.json({ error: "此案件已進入額外階段，無法繼續推進一般里程碑" }, { status: 409 });
      }
      if (!isSkip && AUDIT_STAGE_CODES.has(targetMilestone?.stageCode || "")) {
        if (!targetMilestone?.auditSubmitted) {
          return NextResponse.json({ error: "請先提交審核，再由審核人員完成此進度" }, { status: 409 });
        }
        if (!canReviewAudit) {
          return NextResponse.json({ error: "僅審核人員可完成此進度" }, { status: 403 });
        }
      }

      // 快速推進此里程碑完成（或略過），並啟動下一里程碑
      const effInstallationDate = isDispatch && !isSkip ? (installationDate || actualDueDate)?.trim() : undefined;
      const result = await DataService.advanceMilestone(
        projectId,
        milestoneId,
        {
          notes,
          attachments,
          completedDate: isSkip
            ? undefined
            : isDispatch
              ? (actualDueDate && actualDueDate !== effInstallationDate ? actualDueDate : getTaiwanDateString())
              : isDrawingConfirm
                ? (actualDueDate && actualDueDate !== effShippingDate ? actualDueDate : getTaiwanDateString())
                : actualDueDate,
          installationDate: effInstallationDate,
          installDays: parsedAdvanceInstallDays,
          shippingDate: effShippingDate,
          skip: isSkip,
        },
        initialMilestones,
      );

      const updatedProject = withProjectBillingInfo(
        {
          ...project,
          ...(effInstallationDate ? { expectedDate: effInstallationDate } : {}),
          currentStage: result.newStage,
          isDelayed: result.isDelayed,
        },
        result.updatedMilestones,
      );

      return NextResponse.json({
        success: true,
        message: isSkip
          ? `已略過此項目並推進案場階段至 ${result.newStage}`
          : `成功完成里程碑並推進案場階段至 ${result.newStage}`,
        project: updatedProject,
        milestones: attachTrafficLights(result.updatedMilestones),
      });
    }

    // 一般修改
    if (updates?.notes !== undefined) {
      if ((targetMilestone?.stageCode === "X-1" || targetMilestone?.stageCode === "X-2") && (typeof updates.notes !== "string" || !updates.notes.trim())) {
        return NextResponse.json({ error: "額外階段的推進原因不可空白" }, { status: 400 });
      }
      if (targetMilestone?.stageCode === "X-1" || targetMilestone?.stageCode === "X-2") {
        updates.notes = updates.notes.trim();
      }
    }
    if (cascadeShift && !canReorder) {
      return NextResponse.json({ error: "您無權使用後續日期同步平移功能" }, { status: 403 });
    }

    const { milestone: updated, allMilestones, newStage, isDelayed: updatedIsDelayed, updatedExpectedDate } = await DataService.updateMilestone(
      projectId,
      milestoneId,
      updates || {},
      initialMilestones,
      {
        id: project.salesRepId || project.customerSalesRepId || "",
        name: project.salesRepName || project.customerSalesRepName || "",
      },
      Boolean(cascadeShift),
    );
    const { milestones: evaluatedMilestones, isDelayed: evalDelayed } = ScheduleEngine.evaluateMilestones(allMilestones);
    const finalIsDelayed = typeof updatedIsDelayed === "boolean" ? updatedIsDelayed : evalDelayed;
    const updatedProject = withProjectBillingInfo(
      {
        ...project,
        ...(updatedExpectedDate !== undefined ? { expectedDate: updatedExpectedDate ?? undefined } : {}),
        ...(newStage ? { currentStage: newStage } : {}),
        isDelayed: finalIsDelayed,
      },
      evaluatedMilestones,
    );

    const didDateChange = Boolean(
      updates?.plannedDueDate &&
      targetMilestone?.plannedDueDate?.slice(0, 10) !== String(updates.plannedDueDate).slice(0, 10)
    );

    return NextResponse.json({
      success: true,
      milestone: updated,
      project: updatedProject,
      milestones: attachTrafficLights(evaluatedMilestones),
      message: newStage
        ? "已更新預定出貨日期，並因已達預定出貨日自動轉入「出貨」"
        : cascadeShift && didDateChange
          ? "已儲存進度設定，並同步平移後續未完成進度之預定完成日"
          : undefined,
    });
  } catch (error) {
    return handleApiError(error, "更新里程碑失敗");
  }
}
