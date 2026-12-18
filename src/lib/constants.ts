import type {
  CustomerDTO as CustomerItem,
  MilestonePhaseDTO as MilestonePhase,
  MilestoneStageCodeDTO as MilestoneStageCode,
  MilestoneDTO as ProjectMilestoneItem,
  ProjectDTO as ProjectDetail,
  TaskDTO as SalesTaskItem,
} from "@/types/dto";

export type {
  CustomerDTO as CustomerItem,
  MilestonePhaseDTO as MilestonePhase,
  MilestoneStageCodeDTO as MilestoneStageCode,
  MilestoneDTO as ProjectMilestoneItem,
  ProjectDTO as ProjectDetail,
  TaskDTO as SalesTaskItem,
} from "@/types/dto";

/** 客戶類型中文對照表 (完全對齊系統 7 大標準客戶類型) */
export const CUSTOMER_TYPE_LABELS: Record<string, string> = {
  LONGMEI_STORE: "隆美",
  CABINET_FACTORY: "工廠",
  DESIGN_COMPANY: "設計公司",
  DEALER_COMPANY: "經銷公司",
  CONSTRUCTION: "建設/營造",
  INDIVIDUAL: "一般消費者",
  PR: "公關案",
  // 向下相容歷史資料
  CONTRACTOR: "公關案",
  DESIGNER: "設計公司",
  DEALER: "經銷公司",
  HOMEOWNER: "一般消費者",
  LABOR_MATERIAL: "連工帶料",
  DIRECT: "直接業主",
};

/** 各客戶類型建立案場時的預設起始進度 */
export const CUSTOMER_TYPE_START_STAGE_CODES: Partial<Record<string, MilestoneStageCode>> = {
  CABINET_FACTORY: "4-5", // 工廠 ➔ 4-5 對圖
  DESIGN_COMPANY: "3-1",  // 設計公司 ➔ 3-1 設計圖
  DEALER_COMPANY: "3-2",  // 經銷公司 ➔ 3-2 報價單
  // 向下相容別名
  DESIGNER: "3-1",
  DEALER: "3-2",
  LABOR_MATERIAL: "4-5",
};

/** 判斷案件階段是否符合特定欄位/階段（含歷史向下相容） */
export function matchesStage(projectStage: string, columnId: string): boolean {
  if (projectStage === columnId) return true;
  if (columnId === "DEVELOP" && ["CONTACT", "INQUIRY", "MEASUREMENT", "QUOTE", "CONTRACT"].includes(projectStage)) return true;
  if (columnId === "PROPOSAL" && projectStage === "DESIGN") return true;
  if (columnId === "PROD_SHIP" && (projectStage === "PRODUCTION" || projectStage === "HANDOFF")) return true;
  if ((columnId === "BILLED" || columnId === "CLOSED") && (projectStage === "BILLED" || projectStage === "CLOSED" || projectStage === "DONE")) return true;
  return false;
}

/** 各子進度的顯示名稱 (7大階段 + 額外階段) */
export const MILESTONE_STAGE_LABELS: Record<MilestoneStageCode, string> = {
  // ① 案件開發
  "1-1": "客源開發",
  "1-2": "案件分配",
  // ② 現況及需求確認
  "2-1": "需求訪談",
  "2-2": "設計建議",
  "2-3": "圖面索取",
  "2-4": "丈量",
  "2-5": "場勘",
  // ③ 提案/報價/簽約
  "3-1": "設計圖",
  "3-2": "報價單",
  "3-3": "提案簡報製作",
  "3-4": "提案簡報",
  "3-5": "合約擬定",
  "3-6": "送約/簽約",
  // ④ 生產前確認/拆單
  "4-1": "復丈",
  "4-2": "二次場勘",
  "4-3": "派工",
  "4-4": "施工圖",
  "4-5": "對圖",
  // ⑤ 生產及派送
  "5-1": "生產",
  "5-2": "出貨",
  "5-3": "派工", // 歷史向下相容
  // ⑥ 安裝及驗收
  "6-1": "進場安裝",
  "6-2": "追補料",
  "6-3": "收尾",
  "6-4": "內部驗收",
  "6-5": "提交成果驗收",
  // ⑦ 立帳/結案
  "7-1": "加減帳",
  "7-2": "立帳",
  "7-3": "結案",
  "7-4": "結案",
  // 額外階段
  "X-1": "收尾",
  "X-2": "流標",
};

/** 各子進度的介面作業提示說明 */
export const MILESTONE_STAGE_HINTS: Partial<Record<string, string>> = {
  "4-3": "請指定進場安裝日期",
  "4-5": "請指定預定出貨日期",
};

/** 「6-3 收尾」非略過完成時，備註須至少填寫之字數 */
export const WRAP_UP_NOTES_MIN_LENGTH = 5;
export const WRAP_UP_NOTES_PLACEHOLDER = "請說明收尾處理內容或原因";
export const WRAP_UP_NOTES_ERROR = `「6-3 收尾」完成時須於備註說明收尾處理內容或原因（至少 ${WRAP_UP_NOTES_MIN_LENGTH} 個字）`;

/** 判斷子進度完成時是否需強制填寫收尾備註（僅 6-3 收尾，略過除外） */
export function requiresWrapUpNotes(stageCode: string | null | undefined, isSkip = false): boolean {
  return stageCode === "6-3" && !isSkip;
}

/** 驗證收尾備註是否符合最少字數（去除前後空白後計算字數） */
export function isValidWrapUpNotes(notes: unknown): boolean {
  return typeof notes === "string" && Array.from(notes.trim()).length >= WRAP_UP_NOTES_MIN_LENGTH;
}

/** 固定工序不可拖曳對調的子進度集合（對圖 ➔ 生產 ➔ 出貨、進場安裝第一順位） */
export const LOCKED_ORDER_STAGE_CODES = new Set<string>(["4-5", "5-1", "5-2", "6-1"]);

/** 判斷里程碑是否屬於自動計時轉入進度（無手動完成與回退按鈕、不派發手動待辦） */
export function isAutoTransitionStageCode(stageCode: string): boolean {
  return stageCode === "5-1";
}

/** 取得里程碑預定日期欄位顯示標籤（6-1 進場日期、5-1 預定出貨、其餘預定完成） */
export function getMilestonePlannedDateLabel(
  stageCode: string,
  variant: "short" | "input" = "short",
): string {
  if (stageCode === "6-1") return "進場日期";
  if (stageCode === "5-1") return "預定出貨";
  return variant === "input" ? "預定完成日" : "預定完成";
}

/** 需要審核的子進度清單 (繪圖/報價/合約/施工圖) */
export const AUDIT_STAGE_CODES = new Set<string>([
  "3-1", // 設計圖
  "3-2", // 報價單
  "3-5", // 合約擬定
  "4-4", // 施工圖
]);

function isValidCalendarDate(y: number, m: number, d: number): boolean {
  if (m < 1 || m > 12 || d < 1 || d > 31) return false;
  const dt = new Date(Date.UTC(y, m - 1, d));
  return dt.getUTCFullYear() === y && dt.getUTCMonth() === m - 1 && dt.getUTCDate() === d;
}

function formatDateInTaipeiDateTime(date: Date): string {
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

/** 驗證並正規化實際提交審核時間輸入值（支援 YYYY-MM-DDTHH:mm、YYYY-MM-DD HH:mm、YYYY-MM-DD 或 ISO 時間字串） */
export function parseAuditSubmittedAtInput(
  value: unknown,
): { valid: true; value: string | null } | { valid: false } {
  if (value === null || value === "") {
    return { valid: true, value: null };
  }
  if (typeof value !== "string") {
    return { valid: false };
  }
  const trimmed = value.trim();
  if (!trimmed) {
    return { valid: true, value: null };
  }

  const dtMatch = /^(\d{4})-(\d{2})-(\d{2})[T ](\d{2}):(\d{2})$/.exec(trimmed);
  if (dtMatch) {
    const [, ys, ms, ds, hs, mins] = dtMatch;
    const y = Number(ys);
    const m = Number(ms);
    const d = Number(ds);
    const hh = Number(hs);
    const mm = Number(mins);
    if (!isValidCalendarDate(y, m, d) || hh < 0 || hh > 23 || mm < 0 || mm > 59) {
      return { valid: false };
    }
    return { valid: true, value: `${ys}-${ms}-${ds}T${hs}:${mins}` };
  }

  const dMatch = /^(\d{4})-(\d{2})-(\d{2})$/.exec(trimmed);
  if (dMatch) {
    const [, ys, ms, ds] = dMatch;
    if (!isValidCalendarDate(Number(ys), Number(ms), Number(ds))) {
      return { valid: false };
    }
    return { valid: true, value: `${ys}-${ms}-${ds}` };
  }

  if (/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}(?::\d{2}(?:\.\d+)?)?(?:Z|[+-]\d{2}:?\d{2})$/i.test(trimmed)) {
    const parsed = new Date(trimmed);
    if (!Number.isNaN(parsed.getTime())) {
      return { valid: true, value: formatDateInTaipeiDateTime(parsed) };
    }
  }

  return { valid: false };
}

function parseAttachmentMetaObject(existingAttachments?: string | null): Record<string, unknown> {
  if (!existingAttachments) return {};
  const trimmed = existingAttachments.trim();
  if (!trimmed) return {};
  if (trimmed.startsWith("{")) {
    try {
      const parsed = JSON.parse(trimmed);
      if (parsed && typeof parsed === "object" && !Array.isArray(parsed)) {
        return { ...(parsed as Record<string, unknown>) };
      }
    } catch {
      return { raw: existingAttachments };
    }
  }
  return { raw: existingAttachments };
}

function serializeAttachmentMetaObject(meta: Record<string, unknown>): string | null {
  const keys = Object.keys(meta);
  if (keys.length === 0) return null;
  if (keys.length === 1 && typeof meta.raw === "string") {
    return meta.raw;
  }
  return JSON.stringify(meta);
}

/** 自里程碑 attachments JSON 欄位萃取實際提交審核時間（無則回傳 null） */
export function extractAuditSubmittedAt(attachments?: string | null): string | null {
  if (!attachments) return null;
  const trimmed = attachments.trim();
  if (!trimmed.startsWith("{")) return null;
  try {
    const parsed = JSON.parse(trimmed) as { auditSubmittedAt?: unknown };
    if (typeof parsed?.auditSubmittedAt !== "string") return null;
    const result = parseAuditSubmittedAtInput(parsed.auditSubmittedAt);
    return result.valid ? result.value : null;
  } catch {
    return null;
  }
}

/** 將實際提交審核時間寫入（或清除）attachments JSON 欄位，保留既有的非審核附檔資訊 */
export function withAuditSubmittedAtInAttachments(
  existingAttachments: string | null | undefined,
  auditSubmittedAt: string | null,
): string | null {
  const meta = parseAttachmentMetaObject(existingAttachments);
  if (auditSubmittedAt) {
    meta.auditSubmittedAt = auditSubmittedAt;
  } else {
    delete meta.auditSubmittedAt;
  }
  return serializeAttachmentMetaObject(meta);
}

/** 驗證安裝天數輸入值（須為大於等於 1 之正整數，不可留白） */
export function parseInstallDaysInput(
  value: unknown,
): { valid: true; value: number } | { valid: false } {
  if (value === null || value === undefined || value === "") {
    return { valid: false };
  }
  const num = typeof value === "number" ? value : Number(String(value).trim());
  if (!Number.isFinite(num) || !Number.isInteger(num) || num < 1) {
    return { valid: false };
  }
  return { valid: true, value: num };
}

/** 自 6-1 進場安裝里程碑 attachments JSON 欄位萃取安裝天數（未設定則回傳 null） */
export function extractInstallDays(attachments?: string | null): number | null {
  if (!attachments) return null;
  const trimmed = attachments.trim();
  if (!trimmed.startsWith("{")) return null;
  try {
    const parsed = JSON.parse(trimmed) as { installDays?: unknown };
    const result = parseInstallDaysInput(parsed?.installDays);
    return result.valid ? result.value : null;
  } catch {
    return null;
  }
}

/** 將安裝天數寫入（或清除）attachments JSON 欄位，保留既有的其他附檔資訊 */
export function withInstallDaysInAttachments(
  existingAttachments: string | null | undefined,
  installDays: number | null,
): string | null {
  const meta = parseAttachmentMetaObject(existingAttachments);
  if (installDays !== null && Number.isInteger(installDays) && installDays >= 1) {
    meta.installDays = installDays;
  } else {
    delete meta.installDays;
  }
  return serializeAttachmentMetaObject(meta);
}

/** 由 6-1【進場安裝】里程碑萃取安裝天數（無則回傳 null） */
export function resolveInstallDaysFromMilestones(
  milestones: Array<{
    stageCode: string;
    attachments?: string | null;
    installDays?: number | null;
  }>,
): number | null {
  const m61 = milestones.find((m) => m.stageCode === "6-1");
  if (!m61) return null;
  if (typeof m61.installDays === "number" && Number.isInteger(m61.installDays) && m61.installDays >= 1) {
    return m61.installDays;
  }
  return extractInstallDays(m61.attachments);
}

/** 格式化顯示實際提交審核時間（例如 2026-11-24T11:05 -> 2026-11-24 11:05） */
export function formatAuditSubmittedAt(value?: string | null): string {
  if (!value) return "";
  const trimmed = value.trim();
  if (/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$/.test(trimmed)) {
    return trimmed.replace("T", " ");
  }
  return trimmed;
}

/** 哪些進度屬於報價相關 (只有此類項目歷次紀錄才有報價欄位) */
export const QUOTE_STAGE_CODES = new Set<string>([
  "3-2", // 報價單
  "7-1", // 加減帳
]);

/** 各子進度預設作業天數 */
export const MILESTONE_DEFAULT_DAYS: Record<MilestoneStageCode, number> = {
  "1-1": 5, "1-2": 2,
  "2-1": 3, "2-2": 3, "2-3": 2, "2-4": 2, "2-5": 2,
  "3-1": 5, "3-2": 5, "3-3": 3, "3-4": 2, "3-5": 5, "3-6": 2,
  "4-1": 2, "4-2": 2, "4-3": 2, "4-4": 5, "4-5": 3,
  "5-1": 12, "5-2": 1, "5-3": 2,
  "6-1": 5, "6-2": 3, "6-3": 2, "6-4": 2, "6-5": 2,
  "7-1": 3, "7-2": 5, "7-3": 30, "7-4": 30,
  "X-1": 5, "X-2": 0,
};

export const PHASE_LABELS: Record<MilestonePhase, string> = {
  DEVELOP:     "第一階段：案件開發",
  REQUIREMENT: "第二階段：現況及需求確認",
  PROPOSAL:    "第三階段：提案/報價/簽約",
  PRE_PROD:    "第四階段：生產前確認/拆單",
  PROD_SHIP:   "第五階段：生產及派送",
  INSTALL:     "第六階段：安裝及驗收",
  CLOSURE:     "第七階段：立帳/結案",
  EXTRA:       "額外階段：流標",
  // 向下相容
  CONTACT:     "接洽期",
  DESIGN:      "設計確認期",
  PRODUCTION:  "生產施工期",
};

export const PROJECT_STAGE_LABELS: Record<string, string> = {
  DEVELOP: "案件開發",
  REQUIREMENT: "現況及需求確認",
  PROPOSAL: "提案/報價/簽約",
  PRE_PROD: "生產前確認/拆單",
  PROD_SHIP: "生產及派送",
  INSTALL: "安裝及驗收",
  CLOSURE: "立帳/結案",
  CLOSED: "已結案",
  BILLED: "已結案",
  WRAP_UP: "收尾",
  LOST: "流標",
  INQUIRY: "接洽期",
  MEASUREMENT: "接洽期",
  QUOTE: "接洽期",
  CONTRACT: "接洽期",
  CAD_DRAWING: "設計確認期",
  HANDOFF: "生產施工期",
  DONE: "完成",
  CONTACT: "接洽期",
  DESIGN: "設計確認期",
  PRODUCTION: "生產施工期",
};

export const STAGE_CODE_TO_PHASE: Record<MilestoneStageCode, MilestonePhase> = {
  "1-1": "DEVELOP", "1-2": "DEVELOP",
  "2-1": "REQUIREMENT", "2-2": "REQUIREMENT", "2-3": "REQUIREMENT", "2-4": "REQUIREMENT", "2-5": "REQUIREMENT",
  "3-1": "PROPOSAL", "3-2": "PROPOSAL", "3-3": "PROPOSAL", "3-4": "PROPOSAL", "3-5": "PROPOSAL", "3-6": "PROPOSAL",
  "4-1": "PRE_PROD", "4-2": "PRE_PROD", "4-3": "PRE_PROD", "4-4": "PRE_PROD", "4-5": "PRE_PROD",
  "5-1": "PROD_SHIP", "5-2": "PROD_SHIP", "5-3": "PROD_SHIP",
  "6-1": "INSTALL", "6-2": "INSTALL", "6-3": "INSTALL", "6-4": "INSTALL", "6-5": "INSTALL",
  "7-1": "CLOSURE", "7-2": "CLOSURE", "7-3": "CLOSURE", "7-4": "CLOSURE",
  "X-1": "EXTRA", "X-2": "EXTRA",
};

export const STANDARD_MILESTONE_STAGE_CODES: MilestoneStageCode[] = [
  "1-1", "1-2",
  "2-1", "2-2", "2-3", "2-4", "2-5",
  "3-1", "3-2", "3-3", "3-4", "3-5", "3-6",
  "4-1", "4-2", "4-3", "4-4", "4-5",
  "5-1", "5-2",
  "6-1", "6-2", "6-3", "6-4", "6-5",
  "7-1", "7-2", "7-3",
];

/** 屬於第七階段【立帳/結案】的進度代碼（全手動設定日期與推進，不納入時程自動推算與連鎖平移） */
export const CLOSURE_STAGE_CODES = new Set<string>(["7-1", "7-2", "7-3", "7-4"]);

/** 屬於第六階段【安裝及驗收】的進度代碼（以手動設定之 6-1 進場日為基準，與前段 1-1 ~ 5-2 時程脫鉤） */
export const INSTALL_STAGE_CODES = new Set<string>(["6-1", "6-2", "6-3", "6-4", "6-5"]);

/** 判斷里程碑代碼是否屬於第七階段【立帳/結案】 */
export function isClosureStageCode(stageCode: string): boolean {
  return (
    CLOSURE_STAGE_CODES.has(stageCode) ||
    STAGE_CODE_TO_PHASE[stageCode as MilestoneStageCode] === "CLOSURE"
  );
}

/** 判斷里程碑代碼是否屬於第六階段【安裝及驗收】 */
export function isInstallStageCode(stageCode: string): boolean {
  return (
    INSTALL_STAGE_CODES.has(stageCode) ||
    STAGE_CODE_TO_PHASE[stageCode as MilestoneStageCode] === "INSTALL"
  );
}

/** 判斷里程碑代碼是否屬於前段自動排程區（1-1 ~ 5-2，不含安裝與立帳/額外階段） */
export function isPreInstallStageCode(stageCode: string): boolean {
  return (
    !isInstallStageCode(stageCode) &&
    !isClosureStageCode(stageCode) &&
    stageCode !== "X-1" &&
    stageCode !== "X-2"
  );
}

/** 判斷里程碑代碼是否屬於安裝及後續連動排程區（6-1 ~ 6-5 ＋ 7-1 加減帳） */
export function isInstallChainStageCode(stageCode: string): boolean {
  return isInstallStageCode(stageCode) || stageCode === "7-1";
}

/** 禁止使用「此項略過」或「以上略過」的子進度代碼（內部驗收、提交成果驗收、立帳/結案與額外階段） */
export const NON_SKIPPABLE_STAGE_CODES = new Set<string>([
  "6-4", "6-5", "7-1", "7-2", "7-3", "7-4", "X-1", "X-2",
]);

/** 判斷里程碑代碼是否允許單項「此項略過」或跳轉略過（1-1 ~ 6-3） */
export function isSkippableStageCode(stageCode: string): boolean {
  return (
    STANDARD_MILESTONE_STAGE_CODES.includes(stageCode as MilestoneStageCode) &&
    !NON_SKIPPABLE_STAGE_CODES.has(stageCode)
  );
}

/** 判斷里程碑代碼是否允許「一鍵跳轉」目標（標準進度 1-1 ~ 6-5，不含第七階段與額外階段） */
export function isJumpableStageCode(stageCode: string): boolean {
  return (
    STANDARD_MILESTONE_STAGE_CODES.includes(stageCode as MilestoneStageCode) &&
    !isClosureStageCode(stageCode)
  );
}

/**
 * 依「6-5 提交成果驗收」完成日期計算「7-2 立帳」自動立帳日期：
 * - 當月 5 日（含）之前 ➔ 當月 15 日
 * - 當月 5 日之後 ➔ 次月 15 日
 */
export function computeAutoBillingDateFromAcceptance(
  dateStr: string | null | undefined,
): string | null {
  if (!dateStr || typeof dateStr !== "string") return null;
  const match = /^(\d{4})-(\d{2})-(\d{2})/.exec(dateStr.trim());
  if (!match) return null;
  const y = Number(match[1]);
  const m = Number(match[2]);
  const d = Number(match[3]);
  if (!isValidCalendarDate(y, m, d)) return null;
  if (d <= 5) {
    return `${String(y).padStart(4, "0")}-${String(m).padStart(2, "0")}-15`;
  }
  const nextYear = m === 12 ? y + 1 : y;
  const nextMonth = m === 12 ? 1 : m + 1;
  return `${String(nextYear).padStart(4, "0")}-${String(nextMonth).padStart(2, "0")}-15`;
}

/** 判斷里程碑是否為「已略過」（含系統自動略過、單項略過與一鍵跳轉略過） */
export function isMilestoneSkipped(milestone: { status: string; notes?: string | null }): boolean {
  if (milestone.status !== "COMPLETED") return false;
  return Boolean(
    milestone.notes?.includes("已略過") || milestone.notes?.includes("系統自動略過"),
  );
}

/** 判斷備註是否僅為系統產生的略過標記（回退時可安全清除） */
export function isPureSystemSkipNote(notes?: string | null): boolean {
  if (!notes) return false;
  const trimmed = notes.trim();
  return (
    trimmed.startsWith("【系統自動略過") ||
    trimmed.startsWith("【已略過") ||
    trimmed.startsWith("【一鍵跳轉")
  );
}

/** 由 7-2【立帳】里程碑萃取立帳日期與完成鎖定狀態（7-2 完成後以實際完成日為準） */
export function resolveBillingInfoFromMilestones(
  milestones: Array<{
    stageCode: string;
    status: string;
    plannedDueDate?: string | Date | null;
    actualDueDate?: string | Date | null;
  }>,
): { billingDate: string | null; isBillingCompleted: boolean } {
  const m72 = milestones.find((m) => m.stageCode === "7-2");
  if (!m72) return { billingDate: null, isBillingCompleted: false };
  const isBillingCompleted = m72.status === "COMPLETED";
  const rawDate = isBillingCompleted
    ? (m72.actualDueDate ?? m72.plannedDueDate)
    : m72.plannedDueDate;
  if (!rawDate) return { billingDate: null, isBillingCompleted };
  const dateStr =
    rawDate instanceof Date
      ? rawDate.toISOString().slice(0, 10)
      : String(rawDate).slice(0, 10);
  return { billingDate: dateStr || null, isBillingCompleted };
}

/** 正規化各階段進度預設天數設定：僅保留現行 28 項標準里程碑並排除歷史廢止代碼，缺漏或無效值以系統預設補齊 */
export function normalizeMilestoneDefaultDays(value: unknown): Record<string, number> {
  const raw =
    typeof value === "object" && value !== null && !Array.isArray(value)
      ? (value as Record<string, unknown>)
      : {};

  const normalized: Record<string, number> = {};
  for (const code of STANDARD_MILESTONE_STAGE_CODES) {
    const candidate = Number(raw[code]);
    normalized[code] =
      Number.isFinite(candidate) && candidate >= 1
        ? Math.floor(candidate)
        : MILESTONE_DEFAULT_DAYS[code] || 3;
  }
  return normalized;
}

/** 預設案件表格欄位定義 (合併報價/戶數為單一欄位，複合欄位取消「/」並採上下主次顯示) */
export const DEFAULT_PROJECT_COLUMNS = [
  { key: "trafficLight", label: "狀態", visible: true, order: 0 },
  { key: "projectName", label: "案場 工地", visible: true, order: 1 },
  { key: "customer", label: "客戶 折數", visible: true, order: 2 },
  { key: "salesRep", label: "業務 案場業助", visible: true, order: 3 },
  { key: "stageProgress", label: "階段 進度", visible: true, order: 4 },
  { key: "quoteAndUnits", label: "報價 戶數", visible: true, order: 5 },
  { key: "expectedDate", label: "進場日", visible: true, order: 6 },
  { key: "billingDate", label: "立帳日", visible: true, order: 7 },
  { key: "actions", label: "操作", visible: true, order: 8 },
];

/** 欄位標題雙層主次顯示定義（主標在上、次標在下，無「/」分隔符號） */
export const PROJECT_COLUMN_HEADER_LINES: Record<string, { primary: string; secondary?: string }> = {
  trafficLight: { primary: "狀態" },
  projectName: { primary: "案場", secondary: "工地" },
  customer: { primary: "客戶", secondary: "折數" },
  salesRep: { primary: "業務", secondary: "案場業助" },
  stageProgress: { primary: "階段", secondary: "進度" },
  quoteAndUnits: { primary: "報價", secondary: "戶數" },
  expectedDate: { primary: "進場日" },
  billingDate: { primary: "立帳日" },
  actions: { primary: "操作" },
};

export function normalizeProjectColumns(value: unknown) {
  if (!Array.isArray(value)) return DEFAULT_PROJECT_COLUMNS;

  const savedColumns = value.filter(
    (column): column is { key: string; label?: string; visible?: boolean; order?: number } =>
      typeof column === "object" &&
      column !== null &&
      typeof (column as { key?: unknown }).key === "string",
  );
  const quoteColumns = savedColumns.filter(({ key }) =>
    ["quoteAndUnits", "amount", "unitCount", "budget"].includes(key),
  );
  const stageColumns = savedColumns.filter(({ key }) =>
    ["stageProgress", "stage", "activeMilestone"].includes(key),
  );
  const quoteColumn = quoteColumns.length
    ? {
        key: "quoteAndUnits",
        label: "報價 戶數",
        visible: quoteColumns.some((column) => column.visible !== false),
        order: Math.min(...quoteColumns.map((column) =>
          typeof column.order === "number" ? column.order : Number.MAX_SAFE_INTEGER,
        )),
      }
    : undefined;
  const stageProgressColumn = stageColumns.length
    ? {
        key: "stageProgress",
        label: "階段 進度",
        visible: stageColumns.some((column) => column.visible !== false),
        order: Math.min(...stageColumns.map((column) =>
          typeof column.order === "number" ? column.order : Number.MAX_SAFE_INTEGER,
        )),
      }
    : undefined;

  const savedByKey = new Map(
    savedColumns
      .filter(({ key }) => !["amount", "unitCount", "budget", "stage", "activeMilestone"].includes(key))
      .map((column) => [column.key, column]),
  );
  const normalized = DEFAULT_PROJECT_COLUMNS.map((column) => {
    if (column.key === "quoteAndUnits" && quoteColumn) return quoteColumn;
    if (column.key === "stageProgress" && stageProgressColumn) return stageProgressColumn;
    const saved = savedByKey.get(column.key);
    if (saved) {
      return { ...column, ...saved, label: column.label, visible: saved.visible !== false };
    }
    if (column.key === "billingDate") {
      // 既有儲存配置未包含立帳日期時，預設安插於「進場日」正後方
      const expectedOrder = savedByKey.get("expectedDate")?.order;
      if (typeof expectedOrder === "number") {
        return { ...column, order: expectedOrder + 0.5 };
      }
    }
    return column;
  });

  return normalized
    .sort((a, b) => a.order - b.order)
    .map((column, order) => ({ ...column, order }));
}
