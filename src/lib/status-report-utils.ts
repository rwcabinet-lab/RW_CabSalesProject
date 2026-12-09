import { getTaiwanDateString } from "@/lib/schedule-engine";
import type { ManagerProjectStatusReportDTO } from "@/types/dto";

export interface TargetConfigPeriodInput {
  periodKey: string;
  periodLabel: string;
  targetAmount: number;
  manualActual: number;
  isCurrent?: boolean;
}

export interface NormalizedTargetConfig {
  annualYear: number;
  annualTarget: number;
  periods: TargetConfigPeriodInput[];
}

const DEFAULT_2026_QUARTER_PRESETS: Record<1 | 2 | 3 | 4, { targetAmount: number; manualActual: number }> = {
  1: { targetAmount: 60_000_000, manualActual: 45_500_000 },
  2: { targetAmount: 60_000_000, manualActual: 37_900_000 },
  3: { targetAmount: 60_000_000, manualActual: 52_600_000 },
  4: { targetAmount: 60_000_000, manualActual: 0 },
};

/**
 * 取得台灣時區當下年份與月份
 */
export function getCurrentTaiwanYearMonth(currentDate: Date = new Date()): {
  year: number;
  month: number;
} {
  const dateStr = getTaiwanDateString(currentDate);
  const year = Number(dateStr.slice(0, 4));
  const month = Number(dateStr.slice(5, 7));
  return {
    year: Number.isInteger(year) ? year : new Date().getFullYear(),
    month: Number.isInteger(month) && month >= 1 && month <= 12 ? month : 1,
  };
}

/**
 * 建立報表年度選單選項（涵蓋去年至未來三年與已選年份）
 */
export function getReportYearOptions(currentYear: number, selectedYear?: number): number[] {
  const minYear = Math.min(2025, currentYear - 1, selectedYear ?? currentYear);
  const maxYear = Math.max(2029, currentYear + 3, selectedYear ?? currentYear);
  const years: number[] = [];
  for (let y = minYear; y <= maxYear; y++) {
    years.push(y);
  }
  return years;
}

function toFiniteNonNegative(value: unknown, fallback: number): number {
  const num = typeof value === "number" ? value : Number(value);
  return Number.isFinite(num) && num >= 0 ? num : fallback;
}

/**
 * 正規化經營會議目標配置：
 * - 自動補齊 Q1 / Q2 / Q3 / Q4 / 當月 五個完整期間（相容過去僅存 Q1~Q3 的舊資料）
 * - 動態套用所選年份與月份標籤，避免寫死 2026 或 10 月
 */
export function normalizeTargetConfig(
  rawConfig: {
    annualYear?: unknown;
    annualTarget?: unknown;
    periods?: Array<{
      periodKey?: unknown;
      periodLabel?: unknown;
      targetAmount?: unknown;
      manualActual?: unknown;
      actualAmount?: unknown;
      isCurrent?: unknown;
    }>;
  } | null | undefined,
  selectedYear: number,
  selectedMonth: number,
): NormalizedTargetConfig {
  const rawPeriods = Array.isArray(rawConfig?.periods) ? rawConfig.periods : [];
  const hasSavedPeriods = rawPeriods.length > 0;
  const annualTarget = toFiniteNonNegative(rawConfig?.annualTarget, 250_000_000);

  const findQuarterPeriod = (q: 1 | 2 | 3 | 4) =>
    rawPeriods.find((p) => {
      const key = String(p.periodKey ?? "").toUpperCase();
      const label = String(p.periodLabel ?? "").toUpperCase();
      return key.endsWith(`/Q${q}`) || label.endsWith(`/Q${q}`) || key === `Q${q}`;
    });

  const quarters: TargetConfigPeriodInput[] = ([1, 2, 3, 4] as const).map((q) => {
    const matched = findQuarterPeriod(q);
    const defaultPreset =
      !hasSavedPeriods && selectedYear === 2026
        ? DEFAULT_2026_QUARTER_PRESETS[q]
        : { targetAmount: 60_000_000, manualActual: 0 };

    return {
      periodKey: `${selectedYear}/Q${q}`,
      periodLabel: `${selectedYear}/Q${q}`,
      targetAmount: matched
        ? toFiniteNonNegative(matched.targetAmount, defaultPreset.targetAmount)
        : defaultPreset.targetAmount,
      manualActual: matched
        ? toFiniteNonNegative(matched.manualActual ?? matched.actualAmount, defaultPreset.manualActual)
        : defaultPreset.manualActual,
    };
  });

  const monthKey = `${selectedYear}/${selectedMonth}月`;
  const matchedMonth =
    rawPeriods.find(
      (p) =>
        String(p.periodKey ?? "") === monthKey ||
        String(p.periodLabel ?? "") === monthKey,
    ) ?? rawPeriods.find((p) => Boolean(p.isCurrent));

  const defaultMonthActual = !hasSavedPeriods && selectedYear === 2026 ? 14_900_000 : 0;

  const currentMonthPeriod: TargetConfigPeriodInput = {
    periodKey: monthKey,
    periodLabel: monthKey,
    targetAmount: matchedMonth
      ? toFiniteNonNegative(matchedMonth.targetAmount, 20_000_000)
      : 20_000_000,
    manualActual: matchedMonth
      ? toFiniteNonNegative(matchedMonth.manualActual ?? matchedMonth.actualAmount, defaultMonthActual)
      : defaultMonthActual,
    isCurrent: true,
  };

  return {
    annualYear: selectedYear,
    annualTarget,
    periods: [...quarters, currentMonthPeriod],
  };
}

/**
 * CSV 公式注入防護與 RFC 4180 安全跳脫：
 * - 字串若以空白/控制字元或直接以 `=`、`+`、`-`、`@`、`\t`、`\r` 開頭，自動前綴 `'` 避免 Excel 誤判為公式
 * - 內部雙引號 `"` 轉為 `""`，換行正規化後以外層雙引號包覆
 */
export function escapeCsvCell(value: string | number | null | undefined): string {
  if (value === null || value === undefined) return '""';
  if (typeof value === "number") {
    return Number.isFinite(value) ? String(value) : '""';
  }

  const normalized = String(value).replace(/\r\n/g, "\n").replace(/\r/g, "\n");
  const trimmedLeading = normalized.replace(/^[\t \n\u0000-\u001F]+/, "");
  const isFormulaTrigger =
    /^[=+\-@]/.test(trimmedLeading) || /^[\t\r]/.test(normalized);
  const safeText = isFormulaTrigger ? `'${normalized}` : normalized;
  return `"${safeText.replace(/"/g, '""')}"`;
}

export function formatCsvRow(cells: Array<string | number | null | undefined>): string {
  return cells.map((cell) => escapeCsvCell(cell)).join(",") + "\n";
}

/**
 * 產生經營會議報告 CSV 內容（含 UTF-8 BOM、動態年份與防公式注入處理）
 */
export function buildStatusReportCsv(report: ManagerProjectStatusReportDTO): string {
  const reportYear = report.targetSummary.annualYear || report.year;
  let csv = "\uFEFF";
  csv += formatCsvRow([`${reportYear} 年 ${report.month} 月份系統櫃部經營會議報告`]);
  csv += "\n";

  csv += formatCsvRow([
    `${reportYear}年目標`,
    `NT $${(report.targetSummary.annualTarget / 1_000_000).toFixed(0)}M`,
    "達成率",
    `${report.targetSummary.achievementRate}%`,
    "累積業績",
    `$ ${(report.targetSummary.cumulativeActual / 1_000_000).toFixed(1)}M`,
  ]);
  csv += formatCsvRow(["月份", "目標", "業績/月", "達成率", "累積業績"]);
  for (const p of report.targetSummary.periods) {
    csv += formatCsvRow([
      p.periodLabel,
      `$ ${(p.targetAmount / 1_000_000).toFixed(1)}M`,
      `$ ${(p.actualAmount / 1_000_000).toFixed(1)}M`,
      `${p.achievementRate}%`,
      `$ ${(p.cumulativeActual / 1_000_000).toFixed(1)}M`,
    ]);
  }
  csv += "\n";

  csv += "【已簽約】\n";
  csv += formatCsvRow(["竣工日期", "客戶名稱", "案場名稱", "工程地區", "戶數", "金額", "合計"]);
  for (const g of report.signedSection.yearlyGroups) {
    g.projects.forEach((p, idx) => {
      const subtotal = idx === 0 ? g.subtotalLabel : "";
      csv += formatCsvRow([
        g.year,
        p.customerName,
        p.projectName,
        p.region,
        p.unitCount,
        p.amount || 0,
        subtotal,
      ]);
    });
  }
  csv += "\n";

  csv += "【估價中】\n";
  csv += formatCsvRow(["竣工日期", "客戶名稱", "案場名稱", "工程地區", "戶數", "進度"]);
  for (const g of report.estimatingSection.yearlyGroups) {
    for (const p of g.projects) {
      csv += formatCsvRow([
        g.year,
        p.customerName,
        p.projectName,
        p.region,
        p.unitCount,
        p.progressNotes || "估價中",
      ]);
    }
  }
  csv += "\n";

  csv += "【已報價】\n";
  csv += formatCsvRow(["竣工日期", "客戶名稱", "案場名稱", "工程地區", "戶數", "金額", "合計"]);
  for (const g of report.quotedSection.yearlyGroups) {
    g.projects.forEach((p, idx) => {
      const subtotal = idx === 0 ? g.subtotalLabel : "";
      csv += formatCsvRow([
        g.year,
        p.customerName,
        p.projectName,
        p.region,
        p.unitCount,
        p.amount || 0,
        subtotal,
      ]);
    });
  }

  return csv;
}

/**
 * 判斷里程碑是否屬於「已完成且未略過」之 6-3 收尾進度：
 * - 必須為 stageCode === "6-3" 且 status === "COMPLETED"
 * - 必須具有實際完成日（actualDueDate != null）且備註不含「【已略過】」
 */
export function isNonSkippedWrapUpMilestone(milestone: {
  stageCode: string;
  status: string;
  actualDueDate: Date | string | null;
  notes?: string | null;
}): boolean {
  if (milestone.stageCode !== "6-3" || milestone.status !== "COMPLETED") {
    return false;
  }
  if (!milestone.actualDueDate) {
    return false;
  }
  return !(milestone.notes || "").includes("【已略過】");
}
