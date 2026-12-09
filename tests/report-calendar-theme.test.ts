import fs from "fs";
import path from "path";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { NextRequest } from "next/server";

const {
  mockGetUserFromRequest,
  mockCanUserAccessPath,
  mockPrismaProjectFindMany,
  mockPrismaAppConfigFindUnique,
  mockPrismaAppConfigUpsert,
} = vi.hoisted(() => ({
  mockGetUserFromRequest: vi.fn(),
  mockCanUserAccessPath: vi.fn(),
  mockPrismaProjectFindMany: vi.fn(),
  mockPrismaAppConfigFindUnique: vi.fn(),
  mockPrismaAppConfigUpsert: vi.fn(),
}));

vi.mock("@/lib/access-control", () => ({
  getUserFromRequest: mockGetUserFromRequest,
  canUserAccessPath: mockCanUserAccessPath,
}));

vi.mock("@/lib/prisma", () => ({
  prisma: {
    project: {
      findMany: mockPrismaProjectFindMany,
    },
    appConfig: {
      findUnique: mockPrismaAppConfigFindUnique,
      upsert: mockPrismaAppConfigUpsert,
    },
  },
}));

import {
  GET as getStatusReport,
  POST as postStatusReport,
} from "@/app/api/dashboard/manager/status-report/route";
import {
  buildStatusReportCsv,
  escapeCsvCell,
  getCurrentTaiwanYearMonth,
  getReportYearOptions,
  normalizeTargetConfig,
} from "@/lib/status-report-utils";
import { getCalendarStaffRoleLabel } from "@/components/views/calendar-events";
import {
  getHierarchyProjectVisualTrafficLight,
  matchesProjectStatusFilter,
  type PhaseRollupInput,
} from "@/lib/project-rollup";
import type { ManagerProjectStatusReportDTO } from "@/types/dto";

describe("報表、行事曆與主題外觀優化測試", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockGetUserFromRequest.mockResolvedValue({
      id: "mgr-1",
      name: "測試主管",
      role: "SALES_MANAGER",
      email: "MGR01",
    });
    mockCanUserAccessPath.mockResolvedValue(true);
    mockPrismaProjectFindMany.mockResolvedValue([]);
    mockPrismaAppConfigFindUnique.mockResolvedValue(null);
    mockPrismaAppConfigUpsert.mockResolvedValue({ key: "k", value: "{}" });
  });

  describe("案件現況統計預設日期、四季配置與 CSV 匯出防呆", () => {
    it("getCurrentTaiwanYearMonth 依台灣時區正確換算跨日與跨年年月", () => {
      // 2026-12-31 16:30 UTC === 2027-01-01 00:30 台灣時間
      const crossNewYear = new Date("2026-12-31T16:30:00.000Z");
      expect(getCurrentTaiwanYearMonth(crossNewYear)).toEqual({
        year: 2027,
        month: 1,
      });

      const normalDate = new Date("2026-12-04T07:00:00.000Z");
      expect(getCurrentTaiwanYearMonth(normalDate)).toEqual({
        year: 2026,
        month: 12,
      });
    });

    it("getReportYearOptions 動態涵蓋當年與未來年度區間", () => {
      expect(getReportYearOptions(2026)).toEqual([2025, 2026, 2027, 2028, 2029]);
      expect(getReportYearOptions(2030)).toContain(2033);
    });

    it("normalizeTargetConfig 補齊 Q1~Q4 與當月結構並相容舊版 4 欄儲存資料", () => {
      const legacyConfig = {
        annualYear: 2026,
        annualTarget: 300_000_000,
        periods: [
          { periodKey: "2026/Q1", periodLabel: "2026/Q1", targetAmount: 70_000_000, manualActual: 50_000_000 },
          { periodKey: "2026/Q2", periodLabel: "2026/Q2", targetAmount: 70_000_000, manualActual: 40_000_000 },
          { periodKey: "2026/Q3", periodLabel: "2026/Q3", targetAmount: 70_000_000, manualActual: 0 },
          { periodKey: "2026/10月", periodLabel: "2026/10月", targetAmount: 25_000_000, manualActual: 12_000_000, isCurrent: true },
        ],
      };

      const normalized = normalizeTargetConfig(legacyConfig, 2026, 12);
      expect(normalized.annualYear).toBe(2026);
      expect(normalized.annualTarget).toBe(300_000_000);
      expect(normalized.periods).toHaveLength(5);
      expect(normalized.periods.map((p) => p.periodKey)).toEqual([
        "2026/Q1",
        "2026/Q2",
        "2026/Q3",
        "2026/Q4",
        "2026/12月",
      ]);
      // 顯式儲存為 0 的實際值不應被預設值覆蓋
      expect(normalized.periods[2].manualActual).toBe(0);
      expect(normalized.periods[4].isCurrent).toBe(true);
      expect(normalized.periods[4].targetAmount).toBe(25_000_000);

      // 非 2026 未設定年度實績預設為 0，避免套用 2026 假數據
      const fresh2027 = normalizeTargetConfig(null, 2027, 3);
      expect(fresh2027.periods.map((p) => p.periodKey)).toEqual([
        "2027/Q1",
        "2027/Q2",
        "2027/Q3",
        "2027/Q4",
        "2027/3月",
      ]);
      expect(fresh2027.periods.every((p) => p.manualActual === 0)).toBe(true);
    });

    it("escapeCsvCell 與 buildStatusReportCsv 應跳脫雙引號、防護公式注入且使用動態年份", () => {
      expect(escapeCsvCell('測試"報價"公司')).toBe('"測試""報價""公司"');
      expect(escapeCsvCell("=CMD|' /C calc'!A0")).toBe('"\'=CMD|\' /C calc\'!A0"');
      expect(escapeCsvCell("+SUM(A1:A2)")).toBe('"\'+SUM(A1:A2)"');
      expect(escapeCsvCell("-100+20")).toBe('"\'-100+20"');
      expect(escapeCsvCell("@evil")).toBe('"\'@evil"');
      expect(escapeCsvCell("  =HYPERLINK()")).toBe('"\'  =HYPERLINK()"');
      expect(escapeCsvCell(125000)).toBe("125000");

      const mockReport: ManagerProjectStatusReportDTO = {
        reportTitle: "12 月份系統櫃部經營會議報告",
        year: 2027,
        month: 12,
        targetSummary: {
          annualYear: 2027,
          annualTarget: 280_000_000,
          cumulativeActual: 150_000_000,
          achievementRate: 54,
          periods: [
            { periodKey: "2027/Q1", periodLabel: "2027/Q1", targetAmount: 70_000_000, actualAmount: 50_000_000, achievementRate: 71, cumulativeActual: 50_000_000 },
            { periodKey: "2027/Q4", periodLabel: "2027/Q4", targetAmount: 70_000_000, actualAmount: 40_000_000, achievementRate: 57, cumulativeActual: 90_000_000 },
          ],
        },
        billingMonthlyStats: {
          availableYears: [2027],
          yearStats: {},
        },
        signedSection: {
          title: "已簽約",
          key: "SIGNED",
          totalAmount: 1_000_000,
          totalAmountLabel: "$ 1.0M",
          totalProjects: 1,
          totalUnits: 10,
          yearlyGroups: [
            {
              year: "2027",
              subtotalAmount: 1_000_000,
              subtotalLabel: "$ 1.0M",
              totalUnits: 10,
              projects: [
                {
                  id: "p1",
                  customerName: '宏盛"A"建設',
                  projectName: "=測試公式案場",
                  region: "台北",
                  unitCount: 10,
                  amount: 1_000_000,
                  year: "2027",
                },
              ],
            },
          ],
        },
        estimatingSection: {
          title: "估價中",
          key: "ESTIMATING",
          totalAmount: 0,
          totalAmountLabel: "$ 0.0M",
          totalProjects: 1,
          totalUnits: 2,
          yearlyGroups: [
            {
              year: "未排定",
              subtotalAmount: 0,
              subtotalLabel: "$ 0.0M",
              totalUnits: 2,
              projects: [
                {
                  id: "p2",
                  customerName: "+危險前綴客戶",
                  projectName: "一般案場",
                  region: "台中",
                  unitCount: 2,
                  amount: null,
                  progressNotes: '3-2 報價單 ("需確認")',
                  year: "未排定",
                },
              ],
            },
          ],
        },
        quotedSection: {
          title: "已報價",
          key: "QUOTED",
          totalAmount: 0,
          totalAmountLabel: "$ 0.0M",
          totalProjects: 0,
          totalUnits: 0,
          yearlyGroups: [],
        },
        wrapUpReviewItems: [],
      };

      const csv = buildStatusReportCsv(mockReport);
      expect(csv.startsWith("\uFEFF")).toBe(true);
      expect(csv).toContain("2027年目標");
      expect(csv).not.toContain("2026年目標");
      expect(csv).toContain('"宏盛""A""建設"');
      expect(csv).toContain('"\'=測試公式案場"');
      expect(csv).toContain('"\'+危險前綴客戶"');
      expect(csv).toContain('"3-2 報價單 (""需確認"")"');
    });

    it("GET 與 POST /api/dashboard/manager/status-report 驗證參數並回傳當下年月與完整四季結構", async () => {
      const expectedPeriod = getCurrentTaiwanYearMonth();

      const getDefaultRes = await getStatusReport(
        new NextRequest("http://localhost/api/dashboard/manager/status-report"),
      );
      expect(getDefaultRes.status).toBe(200);
      const report = await getDefaultRes.json();
      expect(report.year).toBe(expectedPeriod.year);
      expect(report.month).toBe(expectedPeriod.month);
      expect(report.targetSummary.periods).toHaveLength(5);
      expect(report.targetSummary.periods.map((p: { periodKey: string }) => p.periodKey)).toContain(
        `${expectedPeriod.year}/Q4`,
      );

      const badMonthRes = await getStatusReport(
        new NextRequest("http://localhost/api/dashboard/manager/status-report?year=2026&month=13"),
      );
      expect(badMonthRes.status).toBe(400);

      const badPostTargetsRes = await postStatusReport(
        new NextRequest("http://localhost/api/dashboard/manager/status-report", {
          method: "POST",
          body: JSON.stringify({
            action: "UPDATE_TARGETS",
            year: 2026,
            month: 12,
            config: {
              annualTarget: -100,
              periods: [],
            },
          }),
        }),
      );
      expect(badPostTargetsRes.status).toBe(400);

      const badOverrideRes = await postStatusReport(
        new NextRequest("http://localhost/api/dashboard/manager/status-report", {
          method: "POST",
          body: JSON.stringify({
            action: "OVERRIDE_SECTION",
            projectId: "",
            section: "INVALID",
          }),
        }),
      );
      expect(badOverrideRes.status).toBe(400);
    });
  });

  describe("外勤行事曆角色標籤區分", () => {
    it("人員篩選區正確區分工務人員、案場業助、業務與業務主管", () => {
      expect(getCalendarStaffRoleLabel("SALES_MANAGER")).toBe("業務主管");
      expect(getCalendarStaffRoleLabel("SALES")).toBe("業務");
      expect(getCalendarStaffRoleLabel("ASSISTANT")).toBe("案場業助");
      expect(getCalendarStaffRoleLabel("SITE_ENGINEER")).toBe("工務人員");
      expect(getCalendarStaffRoleLabel("OTHER")).toBe("同仁");
    });
  });

  describe("視覺時程狀態燈號篩選（逾期 / 即將到期 / 進度正常 / 需追蹤 / 已結案 / 流標）", () => {
    const fixedNow = new Date("2026-12-04T04:00:00.000Z"); // 台灣 2026-12-04

    const makeViewProject = (
      overrides: Partial<PhaseRollupInput> & { phases?: PhaseRollupInput[] } = {},
    ): PhaseRollupInput & { phases?: PhaseRollupInput[] } => ({
      id: "proj-1",
      currentStage: "PROPOSAL",
      isDelayed: false,
      milestones: [],
      ...overrides,
    });

    it("應將剩餘 1~3 天案場精準歸類為 YELLOW (即將到期)，而不混入 GREEN", () => {
      const dueSoonProj = makeViewProject({
        id: "p-yellow",
        milestones: [
          { stageCode: "3-1", status: "IN_PROGRESS", stageOrder: 7, plannedDueDate: "2026-12-06" },
        ],
      });

      const light = getHierarchyProjectVisualTrafficLight(dueSoonProj, fixedNow);
      expect(light.color).toBe("YELLOW");
      expect(matchesProjectStatusFilter(dueSoonProj, "YELLOW", fixedNow)).toBe(true);
      expect(matchesProjectStatusFilter(dueSoonProj, "GREEN", fixedNow)).toBe(false);
      expect(matchesProjectStatusFilter(dueSoonProj, "RED", fixedNow)).toBe(false);
      expect(matchesProjectStatusFilter(dueSoonProj, "GRAY", fixedNow)).toBe(false);
    });

    it("應將未排定完成日之需追蹤案場歸類為 GRAY (需追蹤 / 未排定)，而不混入 GREEN", () => {
      const pausedProj = makeViewProject({
        id: "p-paused",
        milestones: [
          { stageCode: "4-3", status: "IN_PROGRESS", stageOrder: 15, plannedDueDate: null },
        ],
      });

      const light = getHierarchyProjectVisualTrafficLight(pausedProj, fixedNow);
      expect(light.color).toBe("GRAY");
      expect(light.label).toBe("需追蹤");
      expect(matchesProjectStatusFilter(pausedProj, "GRAY", fixedNow)).toBe(true);
      expect(matchesProjectStatusFilter(pausedProj, "GREEN", fixedNow)).toBe(false);
      expect(matchesProjectStatusFilter(pausedProj, "YELLOW", fixedNow)).toBe(false);
      expect(matchesProjectStatusFilter(pausedProj, "BILLED", fixedNow)).toBe(false);
      expect(matchesProjectStatusFilter(pausedProj, "LOST", fixedNow)).toBe(false);
    });

    it("正常進行 (剩 4 天以上)、逾期、已結案、流標及多期彙總應精準對應各燈號篩選", () => {
      const normalProj = makeViewProject({
        id: "p-green",
        milestones: [
          { stageCode: "3-1", status: "IN_PROGRESS", stageOrder: 7, plannedDueDate: "2026-12-12" },
        ],
      });
      const overdueProj = makeViewProject({
        id: "p-red",
        isDelayed: true,
        milestones: [
          { stageCode: "3-1", status: "OVERDUE", stageOrder: 7, plannedDueDate: "2026-12-01" },
        ],
      });
      const closedProj = makeViewProject({
        id: "p-closed",
        currentStage: "BILLED",
        milestones: [{ stageCode: "7-2", status: "COMPLETED", stageOrder: 27, plannedDueDate: "2026-11-20" }],
      });
      const lostProj = makeViewProject({
        id: "p-lost",
        currentStage: "LOST",
      });
      const multiPhaseDueSoonParent = makeViewProject({
        id: "p-parent-yellow",
        phases: [
          makeViewProject({
            id: "ph-1",
            milestones: [
              { stageCode: "3-1", status: "IN_PROGRESS", stageOrder: 7, plannedDueDate: "2026-12-15" },
            ],
          }),
          makeViewProject({
            id: "ph-2",
            milestones: [
              { stageCode: "4-1", status: "IN_PROGRESS", stageOrder: 13, plannedDueDate: "2026-12-05" },
            ],
          }),
        ],
      });

      expect(matchesProjectStatusFilter(normalProj, "GREEN", fixedNow)).toBe(true);
      expect(matchesProjectStatusFilter(overdueProj, "RED", fixedNow)).toBe(true);
      expect(matchesProjectStatusFilter(closedProj, "BILLED", fixedNow)).toBe(true);
      expect(matchesProjectStatusFilter(closedProj, "GRAY", fixedNow)).toBe(false);
      expect(matchesProjectStatusFilter(lostProj, "LOST", fixedNow)).toBe(true);
      expect(matchesProjectStatusFilter(lostProj, "GRAY", fixedNow)).toBe(false);
      expect(matchesProjectStatusFilter(multiPhaseDueSoonParent, "YELLOW", fixedNow)).toBe(true);
      expect(matchesProjectStatusFilter(multiPhaseDueSoonParent, "GREEN", fixedNow)).toBe(false);
    });
  });

  describe("Spotify 深色主題對比度與列印樣式防護", () => {
    it("globals.css 夜間模式規則應完整覆寫淺色背景、取消按鈕、徽章文字與列印復原", () => {
      const css = fs.readFileSync(
        path.resolve(process.cwd(), "src/app/globals.css"),
        "utf8",
      );

      expect(css).toContain("color-scheme: dark;");
      expect(css).toContain(".theme-dark .bg-slate-200");
      expect(css).toContain(".theme-dark .bg-emerald-50\\/90");
      expect(css).toContain(".theme-dark .bg-amber-50");
      expect(css).toContain(".theme-dark .bg-indigo-5");
      expect(css).toContain(".theme-dark .bg-indigo-100");
      expect(css).toContain(".theme-dark .bg-purple-100");
      expect(css).toContain(".theme-dark .bg-rose-5");
      expect(css).toContain(".theme-dark .bg-\\[\\#eaf0dc\\]");
      expect(css).toContain(".theme-dark .bg-\\[\\#f4f7ec\\]");
      expect(css).toContain(".theme-dark .bg-\\[\\#a8bf7b\\]");
      expect(css).toContain(".theme-dark .text-blue-900");
      expect(css).toContain(".theme-dark .text-emerald-800");
      expect(css).toContain(".theme-dark .text-amber-800");
      expect(css).toContain(".theme-dark .text-red-900");
      expect(css).toContain(".theme-dark option");
      expect(css).toContain("@media print");
      expect(css).toContain("html.theme-dark");
    });
  });
});
