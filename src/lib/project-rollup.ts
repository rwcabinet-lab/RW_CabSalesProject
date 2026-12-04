import { matchesStage } from "./constants";
import { ScheduleEngine } from "./schedule-engine";

export interface RollupTrafficLight {
  color: "RED" | "YELLOW" | "GREEN" | "GRAY";
  label: string;
  daysDiff: number;
}

export interface PhaseRollupInput {
  id: string;
  currentStage: string;
  isDelayed: boolean;
  isClosed?: boolean;
  quoteAmount?: number | null;
  totalAmount?: number | null;
  estimatedBudget?: number | null;
  cost?: number | null;
  unitCount?: number | null;
  expectedDate?: string | null;
  billingDate?: string | null;
  isBillingCompleted?: boolean;
  trafficLight?: RollupTrafficLight;
  salesRepName?: string | null;
  salesAssistantName?: string | null;
  projectName?: string | null;
  phaseName?: string | null;
  siteAddress?: string | null;
  milestones?: Array<{
    stageCode: string;
    status: string;
    stageOrder?: number;
    plannedDueDate?: string | null;
    isSubsequentToPaused?: boolean;
  }>;
}

/**
 * 過濾多期專案的母案彙總容器，僅保留實際執行的單期案場與各分期子案。
 * 只要某專案被其他專案的 parentId 參照，即為母案容器。
 */
export function getConcreteProjects<T extends { id: string; parentId?: string | null }>(
  projects: T[],
): T[] {
  const parentProjectIds = new Set(
    projects.map((p) => p.parentId).filter((id): id is string => Boolean(id)),
  );
  if (parentProjectIds.size === 0) return projects;
  return projects.filter((p) => !parentProjectIds.has(p.id));
}

/**
 * 判斷單一具體案場（或單一分期）是否已結案（含 BILLED/CLOSED/DONE 或完成 7-2 立帳）
 */
export function isConcreteProjectClosed(project: {
  currentStage: string;
  isClosed?: boolean;
  milestones?: Array<{
    stageCode: string;
    status: string;
    stageOrder?: number;
    plannedDueDate?: string | null;
    isSubsequentToPaused?: boolean;
  }>;
}): boolean {
  if (project.isClosed) return true;
  return ScheduleEngine.isProjectClosed(project, (project.milestones ?? []) as never[]);
}

/**
 * 判斷案場（含多期母案）是否全數已流標
 */
export function isHierarchyProjectLost<T extends PhaseRollupInput>(
  project: T & { phases?: PhaseRollupInput[] },
): boolean {
  if (project.phases && project.phases.length > 0) {
    return project.phases.every((ph) => ph.currentStage === "LOST");
  }
  return project.currentStage === "LOST";
}

/**
 * 判斷案場（含多期母案）是否已全數完結結案（全非進行中、非全流標，且至少一期已結案）
 */
export function isHierarchyProjectClosed<T extends PhaseRollupInput>(
  project: T & { phases?: PhaseRollupInput[] },
): boolean {
  if (project.phases && project.phases.length > 0) {
    if (isHierarchyProjectLost(project)) return false;
    return project.phases.every(
      (ph) => ph.currentStage === "LOST" || isConcreteProjectClosed(ph),
    );
  }
  return isConcreteProjectClosed(project);
}

/**
 * 判斷案場（含多期母案）是否處於逾期狀態（僅評估進行中、未流標且未結案項目）
 */
export function isHierarchyProjectDelayed<T extends PhaseRollupInput>(
  project: T & { phases?: PhaseRollupInput[] },
): boolean {
  if (project.phases && project.phases.length > 0) {
    if (isHierarchyProjectLost(project) || isHierarchyProjectClosed(project)) {
      return false;
    }
    return project.phases.some(
      (ph) => ph.currentStage !== "LOST" && !isConcreteProjectClosed(ph) && Boolean(ph.isDelayed),
    );
  }
  return (
    project.currentStage !== "LOST" &&
    !isConcreteProjectClosed(project) &&
    Boolean(project.isDelayed)
  );
}

/**
 * 取得案場有效報價金額（多期母案加總各分期，單期案場依序取 quoteAmount / totalAmount / estimatedBudget）
 */
export function getEffectiveProjectQuote<T extends PhaseRollupInput>(
  project: T & { phases?: PhaseRollupInput[] },
): number {
  if (project.phases && project.phases.length > 0) {
    return project.phases.reduce(
      (sum, c) =>
        sum + (Number(c.quoteAmount) || Number(c.totalAmount) || Number(c.estimatedBudget) || 0),
      0,
    );
  }
  return (
    Number(project.quoteAmount) ||
    Number(project.totalAmount) ||
    Number(project.estimatedBudget) ||
    0
  );
}

/**
 * 將多期子分期的金額、戶數、日期、延誤狀態與四色燈號彙總回母案容器
 */
export function rollupParentProjectFields<
  TParent extends { currentStage: string },
  TChild extends PhaseRollupInput,
>(parent: TParent, childPhases: TChild[]) {
  const totalQuote = childPhases.reduce(
    (sum, c) =>
      sum + (Number(c.quoteAmount) || Number(c.totalAmount) || Number(c.estimatedBudget) || 0),
    0,
  );
  const totalCost = childPhases.reduce((sum, c) => sum + (Number(c.cost) || 0), 0);
  const totalUnits = childPhases.reduce((sum, c) => sum + (Number(c.unitCount) || 0), 0);

  const isAllLost = childPhases.every((c) => c.currentStage === "LOST");
  const isAllClosed =
    !isAllLost &&
    childPhases.every((c) => c.currentStage === "LOST" || isConcreteProjectClosed(c));
  const activePhases = childPhases.filter(
    (c) => c.currentStage !== "LOST" && !isConcreteProjectClosed(c),
  );

  let rolledColor: "RED" | "YELLOW" | "GREEN" | "GRAY" = "GREEN";
  let rolledLabel = "正常";
  if (activePhases.some((c) => c.trafficLight?.color === "RED")) {
    rolledColor = "RED";
    rolledLabel = "逾";
  } else if (activePhases.some((c) => c.trafficLight?.color === "YELLOW")) {
    rolledColor = "YELLOW";
    rolledLabel = "即將到期";
  } else if (activePhases.some((c) => c.trafficLight?.color === "GREEN")) {
    rolledColor = "GREEN";
    rolledLabel = "正常";
  } else if (isAllLost) {
    rolledColor = "GRAY";
    rolledLabel = "流標";
  } else if (isAllClosed) {
    rolledColor = "GRAY";
    rolledLabel = "已結案";
  } else {
    rolledColor = "GRAY";
    rolledLabel = "需追蹤";
  }

  const isAnyDelayed = activePhases.some((c) => Boolean(c.isDelayed));
  const upcomingDates = childPhases
    .map((c) => c.expectedDate)
    .filter((d): d is string => Boolean(d))
    .sort();
  const upcomingBillingDates = childPhases
    .map((c) => c.billingDate)
    .filter((d): d is string => Boolean(d))
    .sort();

  const currentStage = isAllLost
    ? "LOST"
    : isAllClosed
      ? "BILLED"
      : activePhases[0]?.currentStage || parent.currentStage;

  return {
    quoteAmount: totalQuote,
    totalAmount: totalQuote || null,
    cost: totalCost,
    unitCount: totalUnits,
    isDelayed: isAnyDelayed,
    isClosed: isAllClosed,
    currentStage,
    expectedDate: upcomingDates[0] || "",
    billingDate: upcomingBillingDates[0] || "",
    isBillingCompleted:
      !isAllLost &&
      childPhases.every((c) => c.currentStage === "LOST" || Boolean(c.isBillingCompleted)),
    trafficLight: { color: rolledColor, label: rolledLabel, daysDiff: 0 },
  };
}

/**
 * 取得單一具體案場的視覺時程四色狀態燈號（RED / YELLOW / GREEN / GRAY）
 */
export function getConcreteProjectTrafficLight(
  project: PhaseRollupInput,
  currentDate: Date = new Date(),
): RollupTrafficLight {
  if (project.currentStage === "LOST") {
    return { color: "GRAY", label: "流標", daysDiff: 0 };
  }
  if (isConcreteProjectClosed(project)) {
    return { color: "GRAY", label: "已結案", daysDiff: 0 };
  }
  if (project.trafficLight) {
    if (project.isDelayed && project.trafficLight.color !== "RED") {
      return { color: "RED", label: project.trafficLight.label || "逾期", daysDiff: project.trafficLight.daysDiff };
    }
    return project.trafficLight;
  }

  const milestones = project.milestones ?? [];
  if (milestones.length > 0) {
    const sorted = [...milestones].sort((a, b) => (a.stageOrder ?? 0) - (b.stageOrder ?? 0));
    const active =
      project.currentStage === "WRAP_UP"
        ? sorted.find((m) => m.stageCode === "X-1")
        : sorted.find((m) => m.status === "OVERDUE") ||
          sorted.find((m) => m.status === "IN_PROGRESS") ||
          sorted.find((m) => m.status === "PENDING") ||
          sorted[sorted.length - 1];

    if (active) {
      const light = ScheduleEngine.getTrafficLight(active as never, currentDate, false);
      if ((project.isDelayed || active.status === "OVERDUE") && light.color !== "RED") {
        return { color: "RED", label: light.label || "逾期", daysDiff: light.daysDiff };
      }
      return light;
    }
  }

  return project.isDelayed
    ? { color: "RED", label: "逾期", daysDiff: -1 }
    : { color: "GREEN", label: "正常", daysDiff: 0 };
}

/**
 * 取得案場（含多期母子階層）視覺時程狀態燈號，確保「即將到期 (YELLOW)」與「需追蹤 (GRAY)」精準分類
 */
export function getHierarchyProjectVisualTrafficLight<T extends PhaseRollupInput>(
  project: T & { phases?: PhaseRollupInput[] },
  currentDate: Date = new Date(),
): RollupTrafficLight {
  if (project.phases && project.phases.length > 0) {
    const enrichedPhases = project.phases.map((ph) => ({
      ...ph,
      trafficLight: getConcreteProjectTrafficLight(ph, currentDate),
      isClosed: isConcreteProjectClosed(ph),
    }));
    return rollupParentProjectFields(project, enrichedPhases).trafficLight;
  }
  return getConcreteProjectTrafficLight(project, currentDate);
}

/**
 * 視覺時程狀態燈號篩選判斷（涵蓋 逾期 RED / 即將到期 YELLOW / 進度正常 GREEN / 需追蹤未排定 GRAY / 已結案 BILLED / 流標 LOST）
 */
export function matchesProjectStatusFilter<T extends PhaseRollupInput>(
  project: T & { phases?: PhaseRollupInput[] },
  statusFilter: string,
  currentDate: Date = new Date(),
): boolean {
  if (!statusFilter) return true;

  const isClosed = isHierarchyProjectClosed(project);
  const isLost = isHierarchyProjectLost(project);
  const isDelayed = isHierarchyProjectDelayed(project);
  const light = getHierarchyProjectVisualTrafficLight(project, currentDate);

  if (statusFilter === "RED") {
    return !isClosed && !isLost && (isDelayed || light.color === "RED");
  }
  if (statusFilter === "YELLOW") {
    return !isClosed && !isLost && !isDelayed && light.color === "YELLOW";
  }
  if (statusFilter === "GREEN") {
    return !isClosed && !isLost && !isDelayed && light.color === "GREEN";
  }
  if (statusFilter === "GRAY") {
    return !isClosed && !isLost && light.color === "GRAY";
  }
  if (statusFilter === "BILLED" || statusFilter === "CLOSED") {
    return isClosed;
  }
  if (statusFilter === "LOST") {
    return isLost;
  }
  return true;
}

/**
 * 支援多期母子階層的階段篩選判斷
 */
export function matchesProjectStageFilter<T extends PhaseRollupInput>(
  project: T & { phases?: PhaseRollupInput[] },
  stageFilter: string,
): boolean {
  if (!stageFilter) return true;
  if (stageFilter === "ACTIVE") {
    return !isHierarchyProjectLost(project) && !isHierarchyProjectClosed(project);
  }
  if (stageFilter === "BILLED" || stageFilter === "CLOSED") {
    return isHierarchyProjectClosed(project);
  }
  if (stageFilter === "LOST") {
    return isHierarchyProjectLost(project) || Boolean(project.phases?.some((ph) => ph.currentStage === "LOST"));
  }
  if (project.phases && project.phases.length > 0) {
    return project.phases.some((ph) => matchesStage(ph.currentStage, stageFilter));
  }
  return matchesStage(project.currentStage, stageFilter);
}

/**
 * 支援多期母子階層的關鍵字搜尋（比對母案與各分期案名、客戶、地址、業務、業助）
 */
export function matchesProjectSearchQuery<
  T extends PhaseRollupInput & { customerName?: string | null },
>(
  project: T & { phases?: Array<PhaseRollupInput & { customerName?: string | null }> },
  searchQuery: string,
): boolean {
  const q = searchQuery.trim().toLowerCase();
  if (!q) return true;

  const matchSelf = (item: PhaseRollupInput & { customerName?: string | null }) =>
    Boolean(
      item.projectName?.toLowerCase().includes(q) ||
        item.phaseName?.toLowerCase().includes(q) ||
        item.customerName?.toLowerCase().includes(q) ||
        item.siteAddress?.toLowerCase().includes(q) ||
        item.salesRepName?.toLowerCase().includes(q) ||
        item.salesAssistantName?.toLowerCase().includes(q),
    );

  if (matchSelf(project)) return true;
  if (project.phases && project.phases.length > 0) {
    return project.phases.some((ph) => matchSelf(ph));
  }
  return false;
}

/**
 * 支援多期母子階層的負責業務篩選
 */
export function matchesProjectSalesFilter<T extends PhaseRollupInput>(
  project: T & { phases?: PhaseRollupInput[] },
  salesRepName: string,
): boolean {
  if (!salesRepName) return true;
  if (project.salesRepName === salesRepName) return true;
  if (project.phases && project.phases.length > 0) {
    return project.phases.some((ph) => ph.salesRepName === salesRepName);
  }
  return false;
}
