import {
  ProjectMilestoneItem,
  MilestoneStageCode,
  MILESTONE_STAGE_LABELS,
  MILESTONE_DEFAULT_DAYS,
  STAGE_CODE_TO_PHASE,
  extractInstallDays,
  withInstallDaysInAttachments,
  isClosureStageCode,
  isInstallStageCode,
  isInstallChainStageCode,
  isPreInstallStageCode,
  isJumpableStageCode,
  isSkippableStageCode,
  computeAutoBillingDateFromAcceptance,
} from "./constants";
import { BadRequestError, ConflictError } from "./errors";

/** 純 UTC 日期字串加減天數 (YYYY-MM-DD) */
export function addDaysToDateStr(dateStr: string, days: number): string {
  const [y, m, d] = dateStr.slice(0, 10).split("-").map(Number);
  const dt = new Date(Date.UTC(y, m - 1, d));
  dt.setUTCDate(dt.getUTCDate() + days);
  return dt.toISOString().slice(0, 10);
}

export interface TrafficLightStatus {
  color: "RED" | "YELLOW" | "GREEN" | "GRAY";
  label: string;
  daysDiff: number;
}

/** 取得台灣時區 (Asia/Taipei, UTC+8) 之 YYYY-MM-DD 日期字串，解決 UTC 換日造成的清晨 8 小時偏差 */
export function getTaiwanDateString(date: Date = new Date()): string {
  const formatter = new Intl.DateTimeFormat("en-CA", {
    timeZone: "Asia/Taipei",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  });
  return formatter.format(date);
}

/** 取得台灣時區 (Asia/Taipei, UTC+8) 之 YYYY-MM-DDTHH:mm 日期時間字串 */
export function getTaiwanDateTimeString(date: Date = new Date()): string {
  const parts = new Intl.DateTimeFormat("en-CA", {
    timeZone: "Asia/Taipei",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    hour12: false,
  }).formatToParts(date);
  const get = (type: string) => parts.find((p) => p.type === type)?.value || "";
  const hour = get("hour") === "24" ? "00" : get("hour");
  return `${get("year")}-${get("month")}-${get("day")}T${hour}:${get("minute")}`;
}

export interface TaskScheduleStatus {
  isOverdue: boolean;
  isDueToday: boolean;
  isPaused: boolean;
  isCompleted: boolean;
  dueDateStr: string;
  badgeLabel: "已逾期" | "已到期" | "需追蹤" | "已完成" | null;
}

/** 評估待辦事項時程狀態（逾期/當天到期/需追蹤/完成） */
export function getTaskScheduleStatus(
  task: {
    dueDatetime?: string | null;
    isCompleted?: boolean;
    isPaused?: boolean;
  },
  currentDate: Date = new Date()
): TaskScheduleStatus {
  const todayStr = getTaiwanDateString(currentDate);
  const dueDateStr = task.dueDatetime ? task.dueDatetime.slice(0, 10) : "";
  const isCompleted = Boolean(task.isCompleted);
  const isPaused = Boolean(task.isPaused);

  if (isCompleted) {
    return {
      isOverdue: false,
      isDueToday: false,
      isPaused,
      isCompleted: true,
      dueDateStr,
      badgeLabel: "已完成",
    };
  }

  if (isPaused) {
    return {
      isOverdue: false,
      isDueToday: false,
      isPaused: true,
      isCompleted: false,
      dueDateStr,
      badgeLabel: "需追蹤",
    };
  }

  if (!dueDateStr) {
    return {
      isOverdue: false,
      isDueToday: false,
      isPaused: false,
      isCompleted: false,
      dueDateStr: "",
      badgeLabel: null,
    };
  }

  if (dueDateStr < todayStr) {
    return {
      isOverdue: true,
      isDueToday: false,
      isPaused: false,
      isCompleted: false,
      dueDateStr,
      badgeLabel: "已逾期",
    };
  }

  if (dueDateStr === todayStr) {
    return {
      isOverdue: false,
      isDueToday: true,
      isPaused: false,
      isCompleted: false,
      dueDateStr,
      badgeLabel: "已到期",
    };
  }

  return {
    isOverdue: false,
    isDueToday: false,
    isPaused: false,
    isCompleted: false,
    dueDateStr,
    badgeLabel: null,
  };
}

/** 里程碑子進度代碼 → 專案大階段對應 */
export const STAGE_CODE_TO_PROJECT_STAGE: Record<MilestoneStageCode, string> = {
  // ① 案件開發
  "1-1": "DEVELOP", "1-2": "DEVELOP",
  // ② 現況及需求確認
  "2-1": "REQUIREMENT", "2-2": "REQUIREMENT", "2-3": "REQUIREMENT", "2-4": "REQUIREMENT", "2-5": "REQUIREMENT",
  // ③ 提案/報價/簽約
  "3-1": "PROPOSAL", "3-2": "PROPOSAL", "3-3": "PROPOSAL", "3-4": "PROPOSAL", "3-5": "PROPOSAL", "3-6": "PROPOSAL",
  // ④ 生產前確認/拆單
  "4-1": "PRE_PROD", "4-2": "PRE_PROD", "4-3": "PRE_PROD", "4-4": "PRE_PROD", "4-5": "PRE_PROD",
  // ⑤ 生產及派送
  "5-1": "PROD_SHIP", "5-2": "PROD_SHIP", "5-3": "PROD_SHIP",
  // ⑥ 安裝及驗收
  "6-1": "INSTALL", "6-2": "INSTALL", "6-3": "INSTALL", "6-4": "INSTALL", "6-5": "INSTALL",
  // ⑦ 立帳/結案
  "7-1": "CLOSURE", "7-2": "CLOSURE", "7-3": "CLOSURE", "7-4": "CLOSURE",
  // 額外階段
  "X-1": "WRAP_UP", "X-2": "LOST",
};

/**
 * 分區取得前段（1-1 ~ 5-2）與安裝段（6-1 ~ 6-5）第一個未完成且無預定完成日之里程碑順序。
 * - 前段與安裝段各自獨立，前段「需追蹤」不會遮蔽手動設定之進場日與 6-2~6-5 排程
 * - 第七階段【立帳/結案】採全手動設定日期與推進，不觸發也不受暫停傳播影響
 */
export interface PausedScheduleOrders {
  preInstallPausedOrder: number | null;
  installPausedOrder: number | null;
}

export function getPausedScheduleOrders(
  milestones: Array<{
    stageCode: string;
    stageOrder?: number;
    status: string;
    plannedDueDate?: string | null;
  }>,
): PausedScheduleOrders {
  const sorted = [...milestones].sort((a, b) => (a.stageOrder ?? 0) - (b.stageOrder ?? 0));
  const preInstallPaused = sorted.find(
    (m) =>
      m.status !== "COMPLETED" &&
      !m.plannedDueDate &&
      !isClosureStageCode(m.stageCode) &&
      !isInstallStageCode(m.stageCode),
  );
  const installPaused = sorted.find(
    (m) =>
      m.status !== "COMPLETED" &&
      !m.plannedDueDate &&
      isInstallStageCode(m.stageCode),
  );
  return {
    preInstallPausedOrder: preInstallPaused?.stageOrder ?? null,
    installPausedOrder: installPaused?.stageOrder ?? null,
  };
}

/**
 * 取得第一個「納入時程連動」且未完成又缺乏預定完成日之里程碑順序。
 * 第七階段【立帳/結案】採全手動設定日期與推進，不觸發後續暫停傳播。
 */
export function getPausedScheduleOrder(
  milestones: Array<{
    stageCode: string;
    stageOrder?: number;
    status: string;
    plannedDueDate?: string | null;
  }>,
): number | null {
  const { preInstallPausedOrder, installPausedOrder } = getPausedScheduleOrders(milestones);
  if (preInstallPausedOrder !== null && installPausedOrder !== null) {
    return Math.min(preInstallPausedOrder, installPausedOrder);
  }
  return preInstallPausedOrder ?? installPausedOrder ?? null;
}

/** 判斷單一里程碑是否因同區前置項目處於「需追蹤」而需暫停計算（立帳/結案項目一律不連坐暫停） */
export function computeIsSubsequentToPaused(
  milestone: {
    stageCode: string;
    stageOrder?: number;
    status: string;
    isSubsequentToPaused?: boolean;
  },
  pausedOrderOrOrders: number | null | PausedScheduleOrders,
): boolean {
  if (isClosureStageCode(milestone.stageCode)) return false;
  if (typeof milestone.isSubsequentToPaused === "boolean") {
    return milestone.isSubsequentToPaused;
  }
  if (milestone.status === "COMPLETED") return false;

  const order = milestone.stageOrder ?? 0;
  if (pausedOrderOrOrders !== null && typeof pausedOrderOrOrders === "object") {
    const zonePausedOrder = isInstallStageCode(milestone.stageCode)
      ? pausedOrderOrOrders.installPausedOrder
      : pausedOrderOrOrders.preInstallPausedOrder;
    return Boolean(zonePausedOrder !== null && order > zonePausedOrder);
  }

  return Boolean(pausedOrderOrOrders !== null && order > pausedOrderOrOrders);
}

export const ScheduleEngine = {
  /**
   * 計算特定里程碑的時程燈號
   * 🔴 逾期卡關  🟡 3天內到期  🟢 正常進行中  ⚪ 已完成/未啟動/需追蹤/未排定
   */
  getTrafficLight(
    milestone: ProjectMilestoneItem,
    currentDate: Date = new Date(),
    isProjectLost: boolean = false,
  ): TrafficLightStatus {
    if (isProjectLost || milestone.stageCode === "X-2") {
      return { color: "GRAY", label: milestone.status === "COMPLETED" ? "已完成" : "流標", daysDiff: 0 };
    }

    if (milestone.status === "COMPLETED") {
      return { color: "GRAY", label: "已完成", daysDiff: 0 };
    }

    if (milestone.isSubsequentToPaused) {
      return { color: "GRAY", label: "未排定時程", daysDiff: 999 };
    }

    if (!milestone.plannedDueDate) {
      return { color: "GRAY", label: "需追蹤", daysDiff: 999 };
    }

    const [dy, dm, dd] = milestone.plannedDueDate.slice(0, 10).split("-").map(Number);
    const dueDateUtc = Date.UTC(dy, dm - 1, dd);
    const [cy, cm, cd] = getTaiwanDateString(currentDate).split("-").map(Number);
    const curDateUtc = Date.UTC(cy, cm - 1, cd);
    const daysDiff = Math.round((dueDateUtc - curDateUtc) / (1000 * 60 * 60 * 24));

    if (daysDiff < 0) {
      return { color: "RED", label: `逾 ${Math.abs(daysDiff)} 天`, daysDiff };
    }

    if (daysDiff === 0) {
      return { color: "RED", label: "已到期", daysDiff: 0 };
    }

    if (daysDiff <= 3) {
      return { color: "YELLOW", label: `剩 ${daysDiff} 天`, daysDiff };
    }

    return { color: "GREEN", label: `剩 ${daysDiff} 天`, daysDiff };
  },

  /**
   * 判定專案是否已立帳完成 (BILLED / CLOSED 階段，或 7-2 立帳里程碑已完成)
   */
  isProjectClosed(
    project: { currentStage: string },
    milestones: ProjectMilestoneItem[] = [],
  ): boolean {
    if (project.currentStage === "BILLED" || project.currentStage === "CLOSED" || project.currentStage === "DONE") return true;
    return milestones.some((m) => m.stageCode === "7-2" && m.status === "COMPLETED");
  },

  /**
   * 評估專案是否逾期卡關：
   * 1. 已流標 (LOST) 或已立帳完成 (BILLED / CLOSED / 7-2 COMPLETED) 視為非逾期 (false)
   * 2. 活躍里程碑 (OVERDUE 或 IN_PROGRESS) 之時程燈號若為 RED 或狀態為 OVERDUE 則判定為逾期 (true)
   * 3. 否則若活躍里程碑存在且未逾期則為 false；無活躍里程碑時回退專案既有 isDelayed
   */
  isProjectDelayed(
    project: { currentStage: string; isDelayed?: boolean },
    milestones: ProjectMilestoneItem[] = [],
    currentDate: Date = new Date(),
  ): boolean {
    if (project.currentStage === "LOST" || ScheduleEngine.isProjectClosed(project, milestones)) {
      return false;
    }

    const activeM = milestones.find((m) => m.status === "OVERDUE" || m.status === "IN_PROGRESS");
    if (activeM) {
      const tl = ScheduleEngine.getTrafficLight(activeM, currentDate);
      return tl.color === "RED" || activeM.status === "OVERDUE";
    }
    return Boolean(project.isDelayed);
  },

  /**
   * 重新評估整份里程碑清單，標記逾期項目與需追蹤後續項目
   */
  evaluateMilestones(
    milestones: ProjectMilestoneItem[],
    currentDate: Date = new Date(),
    isProjectLost: boolean = false,
  ): {
    milestones: ProjectMilestoneItem[];
    isDelayed: boolean;
  } {
    const lost = isProjectLost || milestones.some((m) => m.stageCode === "X-2" && m.status === "COMPLETED");

    if (lost) {
      // 流標案件：各進度不再顯示逾期，時程狀態亦不標示逾期
      const sanitized = milestones.map((m) => {
        if (m.status === "OVERDUE") {
          return { ...m, status: "IN_PROGRESS" as const, isSubsequentToPaused: false };
        }
        return { ...m, isSubsequentToPaused: false };
      });
      return { milestones: sanitized, isDelayed: false };
    }

    // 尋找前段與安裝段第一個未完成且無預定完成日項目（第七階段採全手動，不參與暫停傳播）
    const pausedOrders = getPausedScheduleOrders(milestones);

    let hasOverdue = false;
    const curDateOnly = getTaiwanDateString(currentDate);

    const evaluated = milestones.map((m) => {
      if (m.status === "COMPLETED") {
        return { ...m, isSubsequentToPaused: false };
      }

      const isSubsequentToPaused = computeIsSubsequentToPaused(
        { stageCode: m.stageCode, stageOrder: m.stageOrder, status: m.status },
        pausedOrders,
      );

      // 若為需追蹤進度的後續項目：不計算逾期，並標記 isSubsequentToPaused = true
      if (isSubsequentToPaused) {
        if (m.status === "OVERDUE") {
          return { ...m, status: "IN_PROGRESS" as const, isSubsequentToPaused: true };
        }
        return { ...m, isSubsequentToPaused: true };
      }

      if (m.plannedDueDate && m.status !== "PENDING") {
        const dueDateOnly = m.plannedDueDate.slice(0, 10);
        if (dueDateOnly < curDateOnly) {
          hasOverdue = true;
          return { ...m, status: "OVERDUE" as const, isSubsequentToPaused: false };
        } else if (m.status === "OVERDUE") {
          return { ...m, status: "IN_PROGRESS" as const, isSubsequentToPaused: false };
        }
      } else if (!m.plannedDueDate && m.status === "OVERDUE") {
        return { ...m, status: "IN_PROGRESS" as const, isSubsequentToPaused: false };
      }

      return { ...m, isSubsequentToPaused: false };
    });

    return { milestones: evaluated, isDelayed: hasOverdue };
  },

  /**
   * 依 6-1 進場安裝日期與安裝天數推算（或清空）6-1 預定完工日及 6-2 ~ 6-5 未完成里程碑之預定完成日
   * - 若有指定 installDaysOverride 或 6-1 已設定 installDays，則 6-1 預定完成日 ＝ 進場日期 ＋ 安裝天數
   * - 若為未設定過安裝天數之既有舊案（兩者皆無），維持以進場日期本身作為基準（相容舊案）
   */
  applyInstallDateToMilestones(
    milestones: ProjectMilestoneItem[],
    installationDate: string | null,
    defaultDays: Record<string, number> = MILESTONE_DEFAULT_DAYS,
    installDaysOverride?: number | null,
  ): ProjectMilestoneItem[] {
    const sorted = [...milestones].sort((a, b) => a.stageOrder - b.stageOrder);
    const installIndex = sorted.findIndex((m) => m.stageCode === "6-1");
    if (installIndex === -1) return sorted;

    const normalizedDate = installationDate ? installationDate.slice(0, 10) : null;
    let cursor = normalizedDate;

    const updatedById = new Map<string, string | null>();
    const updatedMetaById = new Map<string, { attachments?: string | null; installDays?: number | null }>();
    for (let i = installIndex; i < sorted.length; i++) {
      const m = sorted[i];
      if (!isInstallChainStageCode(m.stageCode)) continue;
      if (m.stageCode === "6-1") {
        const storedDays = m.installDays ?? extractInstallDays(m.attachments);
        const effectiveInstallDays =
          installDaysOverride !== undefined && installDaysOverride !== null && installDaysOverride >= 1
            ? Math.floor(installDaysOverride)
            : storedDays;
        if (effectiveInstallDays !== null && effectiveInstallDays >= 1) {
          updatedMetaById.set(m.id, {
            attachments: withInstallDaysInAttachments(m.attachments, effectiveInstallDays),
            installDays: effectiveInstallDays,
          });
        }
        if (m.status !== "COMPLETED") {
          const m61TargetDate =
            normalizedDate && effectiveInstallDays !== null && effectiveInstallDays >= 1
              ? addDaysToDateStr(normalizedDate, effectiveInstallDays)
              : normalizedDate;
          updatedById.set(m.id, m61TargetDate);
          cursor = m61TargetDate;
        } else if (m.plannedDueDate) {
          cursor = m.plannedDueDate.slice(0, 10);
        }
        continue;
      }
      if (m.status === "COMPLETED") {
        if (m.stageCode === "6-5" && m.plannedDueDate) {
          cursor = m.plannedDueDate.slice(0, 10);
        }
        continue;
      }
      if (!cursor) {
        updatedById.set(m.id, null);
      } else {
        const days = Number(defaultDays[m.stageCode]) || MILESTONE_DEFAULT_DAYS[m.stageCode] || 3;
        cursor = addDaysToDateStr(cursor, days);
        updatedById.set(m.id, cursor);
      }
    }

    const m65 = sorted.find((m) => m.stageCode === "6-5");
    const m72 = sorted.find((m) => m.stageCode === "7-2");
    if (m65 && m72 && m72.status !== "COMPLETED") {
      if (updatedById.has(m65.id)) {
        const newM65Due = updatedById.get(m65.id) ?? null;
        updatedById.set(m72.id, newM65Due ? computeAutoBillingDateFromAcceptance(newM65Due) : null);
      } else if (normalizedDate === null && m65.status !== "COMPLETED") {
        updatedById.set(m72.id, null);
      }
    }

    return sorted.map((m) => {
      const hasDate = updatedById.has(m.id);
      const hasMeta = updatedMetaById.has(m.id);
      if (!hasDate && !hasMeta) return m;
      return {
        ...m,
        ...(hasDate ? { plannedDueDate: updatedById.get(m.id) ?? null } : {}),
        ...(hasMeta ? updatedMetaById.get(m.id) : {}),
      };
    });
  },

  /**
   * 依 5-1 預定出貨日期同步更新 5-1 並對 5-2 出貨執行預定完成日防倒掛保護：
   * - 若 5-2 原本無預定日、早於新預定出貨日、或仍維持「舊 5-1 + 出貨預設天數」之初期估算值，則自動順推為「新預定出貨日 + 出貨預設天數」
   * - 若人員已手動將 5-2 排定於更晚之多天出貨日期，則保留人員設定不覆寫
   */
  applyShippingDateToMilestones(
    milestones: ProjectMilestoneItem[],
    shippingDate: string,
    defaultDays: Record<string, number> = MILESTONE_DEFAULT_DAYS,
  ): ProjectMilestoneItem[] {
    const sorted = [...milestones].sort((a, b) => a.stageOrder - b.stageOrder);
    const prodIndex = sorted.findIndex((m) => m.stageCode === "5-1");
    if (prodIndex === -1) return sorted;

    const normalizedDate = shippingDate.slice(0, 10);
    const prodItem = sorted[prodIndex];
    const oldProdDate = prodItem.plannedDueDate ? prodItem.plannedDueDate.slice(0, 10) : null;

    const shipIndex = sorted.findIndex((m) => m.stageCode === "5-2");
    const shipDefaultDays = Number(defaultDays["5-2"]) || MILESTONE_DEFAULT_DAYS["5-2"] || 1;
    const defaultNextShipDate = addDaysToDateStr(normalizedDate, shipDefaultDays);

    return sorted.map((m, idx) => {
      if (idx === prodIndex && m.status !== "COMPLETED") {
        return { ...m, plannedDueDate: normalizedDate };
      }
      if (idx === shipIndex && m.status !== "COMPLETED") {
        const oldShipDate = m.plannedDueDate ? m.plannedDueDate.slice(0, 10) : null;
        const wasDefaultEstimate = Boolean(
          oldProdDate && oldShipDate === addDaysToDateStr(oldProdDate, shipDefaultDays),
        );
        if (!oldShipDate || oldShipDate < normalizedDate || wasDefaultEstimate) {
          return { ...m, plannedDueDate: defaultNextShipDate };
        }
      }
      return m;
    });
  },

  /**
   * 檢核並執行 5-1【生產】到達「預定出貨」台灣時間凌晨 00:00（plannedDueDate <= 今日）自動轉入 5-2【出貨】
   */
  applyDueProductionTransition(
    milestones: ProjectMilestoneItem[],
    options?: {
      currentDate?: Date;
      defaultDays?: Record<string, number>;
      isProjectLost?: boolean;
    },
  ): {
    milestones: ProjectMilestoneItem[];
    transitioned: boolean;
    completedProductionId: string | null;
    activatedNextId: string | null;
    shippingDueDate: string | null;
    newCurrentStage: string | null;
    isProjectDelayed: boolean;
  } {
    const currentDate = options?.currentDate ?? new Date();
    const defaultDays = options?.defaultDays ?? MILESTONE_DEFAULT_DAYS;
    const lost =
      Boolean(options?.isProjectLost) ||
      milestones.some((m) => m.stageCode === "X-2" && m.status === "COMPLETED");

    const sorted = [...milestones].sort((a, b) => a.stageOrder - b.stageOrder);
    if (lost) {
      const evaluated = this.evaluateMilestones(sorted, currentDate, true);
      return {
        milestones: evaluated.milestones,
        transitioned: false,
        completedProductionId: null,
        activatedNextId: null,
        shippingDueDate: null,
        newCurrentStage: null,
        isProjectDelayed: evaluated.isDelayed,
      };
    }

    const prodIndex = sorted.findIndex((m) => m.stageCode === "5-1");
    if (prodIndex === -1) {
      const evaluated = this.evaluateMilestones(sorted, currentDate, false);
      return {
        milestones: evaluated.milestones,
        transitioned: false,
        completedProductionId: null,
        activatedNextId: null,
        shippingDueDate: null,
        newCurrentStage: null,
        isProjectDelayed: evaluated.isDelayed,
      };
    }

    const prodItem = sorted[prodIndex];
    const isProdActive = prodItem.status === "IN_PROGRESS" || prodItem.status === "OVERDUE";
    const allPrecedingCompleted = sorted
      .slice(0, prodIndex)
      .every((m) => m.status === "COMPLETED" || ["X-1", "X-2"].includes(m.stageCode));
    const dueStr = prodItem.plannedDueDate ? prodItem.plannedDueDate.slice(0, 10) : null;
    const todayStr = getTaiwanDateString(currentDate);

    if (!isProdActive || !allPrecedingCompleted || !dueStr || dueStr > todayStr) {
      const evaluated = this.evaluateMilestones(sorted, currentDate, false);
      return {
        milestones: evaluated.milestones,
        transitioned: false,
        completedProductionId: null,
        activatedNextId: null,
        shippingDueDate: null,
        newCurrentStage: null,
        isProjectDelayed: evaluated.isDelayed,
      };
    }

    const nextList = [...sorted];
    nextList[prodIndex] = {
      ...prodItem,
      status: "COMPLETED",
      actualDueDate: dueStr,
    };

    let activatedNextId: string | null = null;
    let newCurrentStage = STAGE_CODE_TO_PROJECT_STAGE["5-1"] || "PROD_SHIP";
    const nextIndex = prodIndex + 1;
    if (nextIndex < nextList.length) {
      const nextItem = nextList[nextIndex];
      let nextPlanned = nextItem.plannedDueDate;
      if (nextItem.stageCode === "5-2") {
        const shipDefaultDays = Number(defaultDays["5-2"]) || MILESTONE_DEFAULT_DAYS["5-2"] || 1;
        const rawShipDue = nextPlanned ? nextPlanned.slice(0, 10) : null;
        if (!rawShipDue || rawShipDue < dueStr) {
          nextPlanned = addDaysToDateStr(dueStr, shipDefaultDays);
        }
      }
      if (nextItem.status !== "COMPLETED") {
        nextList[nextIndex] = {
          ...nextItem,
          status: "IN_PROGRESS",
          plannedDueDate: nextPlanned,
        };
        activatedNextId = nextItem.id;
        newCurrentStage = STAGE_CODE_TO_PROJECT_STAGE[nextItem.stageCode] || newCurrentStage;
      } else {
        const firstIncomplete = nextList.find(
          (m) => m.status !== "COMPLETED" && !["X-1", "X-2"].includes(m.stageCode),
        );
        newCurrentStage = firstIncomplete
          ? STAGE_CODE_TO_PROJECT_STAGE[firstIncomplete.stageCode] || "DONE"
          : "DONE";
      }
    } else {
      newCurrentStage = "DONE";
    }

    const evaluated = this.evaluateMilestones(nextList, currentDate, false);
    return {
      milestones: evaluated.milestones,
      transitioned: true,
      completedProductionId: prodItem.id,
      activatedNextId,
      shippingDueDate: dueStr,
      newCurrentStage,
      isProjectDelayed: evaluated.isDelayed,
    };
  },

  /**
   * 快速推進里程碑：完成（或略過）目標並自動啟動下一進度
   */
  advanceMilestone(
    milestones: ProjectMilestoneItem[],
    targetMilestoneId: string,
    options?: {
      notes?: string;
      attachments?: string;
      completedDate?: string;
      installationDate?: string;
      installDays?: number;
      shippingDate?: string;
      skip?: boolean;
      defaultDays?: Record<string, number>;
      currentDate?: Date;
    }
  ): {
    updatedMilestones: ProjectMilestoneItem[];
    newCurrentStage: string;
    isProjectDelayed: boolean;
  } {
    let sorted = [...milestones].sort((a, b) => a.stageOrder - b.stageOrder);
    const targetIndex = sorted.findIndex((m) => m.id === targetMilestoneId);

    if (
      targetIndex === -1 ||
      !["IN_PROGRESS", "OVERDUE"].includes(sorted[targetIndex].status) ||
      sorted.slice(0, targetIndex).some((milestone) => milestone.status !== "COMPLETED")
    ) {
      throw new ConflictError("只能完成目前進行中的里程碑");
    }

    const targetMilestone = sorted[targetIndex];
    if (targetMilestone.stageCode === "5-1") {
      throw new BadRequestError("「生產」項目無手動完成功能，將於到達預定出貨日自動轉入出貨");
    }
    const isSkip = Boolean(options?.skip);
    if (isSkip && !isSkippableStageCode(targetMilestone.stageCode)) {
      throw new BadRequestError("內部驗收、提交成果驗收、立帳/結案與額外階段不可略過");
    }

    const isDispatch = targetMilestone.stageCode === "4-3" || targetMilestone.stageCode === "5-3";
    const isDrawingConfirm = targetMilestone.stageCode === "4-5";
    const todayStr = getTaiwanDateString(options?.currentDate ?? new Date());
    const nowDate = (options?.completedDate || todayStr).slice(0, 10);
    const defaultDays = options?.defaultDays ?? MILESTONE_DEFAULT_DAYS;

    let installationDate = options?.installationDate?.trim().slice(0, 10);
    if (isDispatch && !isSkip) {
      if (!installationDate && options?.completedDate && options.completedDate.trim()) {
        installationDate = options.completedDate.trim().slice(0, 10);
      }
      if (!installationDate) {
        throw new BadRequestError("請設定進場日期");
      }
    }

    let shippingDate = options?.shippingDate?.trim().slice(0, 10);
    if (isDrawingConfirm) {
      if (!shippingDate && !isSkip && options?.completedDate && options.completedDate.trim()) {
        shippingDate = options.completedDate.trim().slice(0, 10);
      }
      if (!shippingDate) {
        throw new BadRequestError("請設定預定出貨日期");
      }
    }

    const trimmedNotes = options?.notes?.trim();
    const skipNote = trimmedNotes
      ? trimmedNotes.startsWith("【已略過")
        ? trimmedNotes
        : `【已略過】${trimmedNotes}`
      : "【已略過】";

    // 1. 標記當前進度為已完成（略過時實際完成日留空，並於備註標示已略過）
    sorted[targetIndex] = {
      ...sorted[targetIndex],
      status: "COMPLETED",
      actualDueDate: isSkip
        ? null
        : isDispatch
          ? (options?.completedDate && options.completedDate !== installationDate ? options.completedDate.slice(0, 10) : todayStr)
          : isDrawingConfirm
            ? (options?.completedDate && options.completedDate !== shippingDate ? options.completedDate.slice(0, 10) : todayStr)
            : nowDate,
      notes: isSkip ? skipNote : (options?.notes || sorted[targetIndex].notes),
      attachments: options?.attachments || sorted[targetIndex].attachments,
    };

    // 2. 若為正常完成派工項目，同步設定「進場安裝」(6-1) 並以「進場日期 + 安裝天數」推算 6-1 預定完工與 6-2 ~ 6-5
    if (isDispatch && !isSkip && installationDate) {
      const m61 = sorted.find((m) => m.stageCode === "6-1");
      const existingInstallDays = m61 ? (m61.installDays ?? extractInstallDays(m61.attachments)) : null;
      const effectiveInstallDays =
        options?.installDays !== undefined && Number.isInteger(options.installDays) && options.installDays >= 1
          ? options.installDays
          : existingInstallDays ?? (Number(defaultDays["6-1"]) || MILESTONE_DEFAULT_DAYS["6-1"] || 5);
      sorted = this.applyInstallDateToMilestones(sorted, installationDate, defaultDays, effectiveInstallDays);
    }

    // 2b. 若為推進對圖 (4-5)，強制同步設定 5-1「預定出貨」並對 5-2 執行防倒掛保護
    if (isDrawingConfirm && shippingDate) {
      sorted = this.applyShippingDateToMilestones(sorted, shippingDate, defaultDays);
    }

    // 2c. 若完成「6-5 提交成果驗收」，依實際完成日套用 5日/15日規則強制設定 7-2 立帳日期
    if (targetMilestone.stageCode === "6-5" && !isSkip) {
      const m72Idx = sorted.findIndex((m) => m.stageCode === "7-2");
      if (m72Idx !== -1 && sorted[m72Idx].status !== "COMPLETED") {
        const autoBillingDate = computeAutoBillingDateFromAcceptance(nowDate);
        if (autoBillingDate) {
          sorted[m72Idx] = { ...sorted[m72Idx], plannedDueDate: autoBillingDate };
        }
      }
    }

    let newCurrentStage = STAGE_CODE_TO_PROJECT_STAGE[sorted[targetIndex].stageCode] || "CONTACT";

    // 3. 啟動下一進度
    const nextIndex = targetIndex + 1;
    if (nextIndex < sorted.length) {
      sorted[nextIndex] = { ...sorted[nextIndex], status: "IN_PROGRESS" };
      newCurrentStage = STAGE_CODE_TO_PROJECT_STAGE[sorted[nextIndex].stageCode] || newCurrentStage;
    } else {
      newCurrentStage = "DONE";
    }

    // 4. 若為單項略過（對圖除外，對圖已由強制預定出貨日排定 5-1/5-2），將同分區後續未完成進度以今日為基準重新順延接上（延伸至 7-1 加減帳，不觸碰 6-1 與 7-2/7-3）
    if (isSkip && !isDrawingConfirm && nextIndex < sorted.length) {
      const skippedIsPreInstall = isPreInstallStageCode(targetMilestone.stageCode);
      const skippedIsInstallSub = isInstallStageCode(targetMilestone.stageCode) && targetMilestone.stageCode !== "6-1";
      const m61 = sorted.find((m) => m.stageCode === "6-1");
      let cursor = todayStr;
      let updated65Due: string | null = null;

      for (let i = nextIndex; i < sorted.length; i++) {
        const m = sorted[i];
        if (m.status === "COMPLETED") continue;
        if (skippedIsPreInstall && isPreInstallStageCode(m.stageCode)) {
          const days = Number(defaultDays[m.stageCode]) || MILESTONE_DEFAULT_DAYS[m.stageCode] || 3;
          cursor = addDaysToDateStr(cursor, days);
          sorted[i] = { ...m, plannedDueDate: cursor };
        } else if (skippedIsInstallSub && isInstallChainStageCode(m.stageCode) && m.stageCode !== "6-1" && m61?.plannedDueDate) {
          const days = Number(defaultDays[m.stageCode]) || MILESTONE_DEFAULT_DAYS[m.stageCode] || 3;
          cursor = addDaysToDateStr(cursor, days);
          sorted[i] = { ...m, plannedDueDate: cursor };
          if (m.stageCode === "6-5") {
            updated65Due = cursor;
          }
        }
      }

      if (updated65Due) {
        const m72Idx = sorted.findIndex((m) => m.stageCode === "7-2");
        if (m72Idx !== -1 && sorted[m72Idx].status !== "COMPLETED") {
          const autoBilling = computeAutoBillingDateFromAcceptance(updated65Due);
          if (autoBilling) {
            sorted[m72Idx] = { ...sorted[m72Idx], plannedDueDate: autoBilling };
          }
        }
      }
    }

    // 5. 若剛啟動的 5-1 生產其「預定出貨」已達今日或過去日期，立即自動完成生產並轉入出貨
    const autoProd = this.applyDueProductionTransition(sorted, {
      currentDate: options?.currentDate,
      defaultDays,
    });
    if (autoProd.transitioned && autoProd.newCurrentStage) {
      return {
        updatedMilestones: autoProd.milestones,
        newCurrentStage: autoProd.newCurrentStage,
        isProjectDelayed: autoProd.isProjectDelayed,
      };
    }

    const { milestones: evaluatedMilestones, isDelayed } = this.evaluateMilestones(sorted, options?.currentDate);

    return { updatedMilestones: evaluatedMilestones, newCurrentStage, isProjectDelayed: isDelayed };
  },

  /**
   * 一鍵跳轉至特定進度（上限 6-5 提交成果驗收）：
   * - 中間跨過之項目（含未審核關卡與 4-3 派工）一律標記為已完成（略過時實際完成日留空）
   * - 進場日 (6-1) 與立帳日 (7-2) 不受前段重算影響，原本空白維持空白、有填保留原日期
   */
  jumpToMilestone(
    milestones: ProjectMilestoneItem[],
    targetMilestoneId: string,
    options?: {
      skip?: boolean;
      completedDate?: string;
      notes?: string;
      defaultDays?: Record<string, number>;
      currentDate?: Date;
    },
  ): {
    updatedMilestones: ProjectMilestoneItem[];
    newCurrentStage: string;
    isProjectDelayed: boolean;
    jumpedCount: number;
  } {
    const sorted = [...milestones].sort((a, b) => a.stageOrder - b.stageOrder);
    const targetIndex = sorted.findIndex((m) => m.id === targetMilestoneId);
    if (targetIndex === -1) {
      throw new ConflictError("找不到目標里程碑");
    }

    const targetMilestone = sorted[targetIndex];
    if (!isJumpableStageCode(targetMilestone.stageCode)) {
      throw new BadRequestError("最多只能跳轉到「6-5 提交成果驗收」");
    }
    if (targetMilestone.status !== "PENDING") {
      throw new ConflictError("只能跳轉至尚未開始的後續進度");
    }
    const firstIncompleteIndex = sorted.findIndex((m) => m.status !== "COMPLETED");
    if (firstIncompleteIndex === -1 || targetIndex <= firstIncompleteIndex) {
      throw new ConflictError("目標進度必須排在目前進行中進度之後");
    }

    const isSkip = options?.skip !== false;
    const crossesNonSkippable = sorted
      .slice(0, targetIndex)
      .some((m) => m.status !== "COMPLETED" && !isSkippableStageCode(m.stageCode));
    if (isSkip && crossesNonSkippable) {
      throw new BadRequestError("跳轉跨過「6-4 內部驗收」時不可使用略過模式，請填寫實際完成日");
    }
    const currentDate = options?.currentDate ?? new Date();
    const todayStr = getTaiwanDateString(currentDate);
    const nowDate = (options?.completedDate || todayStr).slice(0, 10);
    const defaultDays = options?.defaultDays ?? MILESTONE_DEFAULT_DAYS;
    const trimmedNotes = options?.notes?.trim();

    let jumpedCount = 0;
    for (let i = 0; i < targetIndex; i++) {
      const m = sorted[i];
      if (m.status === "COMPLETED") continue;
      jumpedCount++;
      const note = isSkip
        ? (trimmedNotes ? `【已略過：一鍵跳轉】${trimmedNotes}` : "【已略過：一鍵跳轉】")
        : (trimmedNotes ? `【一鍵跳轉完成】${trimmedNotes}` : "【一鍵跳轉完成】");
      sorted[i] = {
        ...m,
        status: "COMPLETED",
        actualDueDate: isSkip ? null : nowDate,
        notes: note,
      };
    }

    // 啟動目標進度
    sorted[targetIndex] = {
      ...sorted[targetIndex],
      status: "IN_PROGRESS",
      actualDueDate: null,
    };

    // 以今日為基準重算目標項目與後續同區未完成項目預定完成日（安裝區延伸至 7-1 加減帳，並同步預排 7-2）
    const targetIsPreInstall = isPreInstallStageCode(targetMilestone.stageCode);
    const m61 = sorted.find((m) => m.stageCode === "6-1");
    let cursor = todayStr;
    let updated65DueInJump: string | null = null;

    for (let i = targetIndex; i < sorted.length; i++) {
      const m = sorted[i];
      if (m.status === "COMPLETED") continue;

      if (targetIsPreInstall && isPreInstallStageCode(m.stageCode)) {
        const days = Number(defaultDays[m.stageCode]) || MILESTONE_DEFAULT_DAYS[m.stageCode] || 3;
        cursor = addDaysToDateStr(cursor, days);
        sorted[i] = { ...m, plannedDueDate: cursor };
      } else if (!targetIsPreInstall && isInstallChainStageCode(m.stageCode) && m.stageCode !== "6-1") {
        // 目標在 6-2 ~ 6-5：若已有手動進場日則以今日往後推算 6-2~6-5 及 7-1；若無進場日則維持空白（需追蹤）
        if (m61?.plannedDueDate) {
          const days = Number(defaultDays[m.stageCode]) || MILESTONE_DEFAULT_DAYS[m.stageCode] || 3;
          cursor = addDaysToDateStr(cursor, days);
          sorted[i] = { ...m, plannedDueDate: cursor };
          if (m.stageCode === "6-5") {
            updated65DueInJump = cursor;
          }
        } else {
          sorted[i] = { ...m, plannedDueDate: null };
        }
      }
    }

    if (updated65DueInJump) {
      const m72Idx = sorted.findIndex((m) => m.stageCode === "7-2");
      if (m72Idx !== -1 && sorted[m72Idx].status !== "COMPLETED") {
        const autoBilling = computeAutoBillingDateFromAcceptance(updated65DueInJump);
        if (autoBilling) {
          sorted[m72Idx] = { ...sorted[m72Idx], plannedDueDate: autoBilling };
        }
      }
    }

    const newCurrentStage = STAGE_CODE_TO_PROJECT_STAGE[targetMilestone.stageCode] || "DEVELOP";
    const { milestones: evaluatedMilestones, isDelayed } = this.evaluateMilestones(sorted, currentDate);

    return {
      updatedMilestones: evaluatedMilestones,
      newCurrentStage,
      isProjectDelayed: isDelayed,
      jumpedCount,
    };
  },
};
