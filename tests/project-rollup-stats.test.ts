import { describe, it, expect, vi, beforeEach } from "vitest";
import { NextRequest } from "next/server";
import {
  getConcreteProjects,
  isHierarchyProjectLost,
  isHierarchyProjectClosed,
  isHierarchyProjectDelayed,
  getEffectiveProjectQuote,
  rollupParentProjectFields,
  matchesProjectStageFilter,
  matchesProjectSearchQuery,
  matchesProjectSalesFilter,
} from "@/lib/project-rollup";

const {
  mockGetUserFromRequest,
  mockIsManagerRole,
  mockCanUserAccessPath,
  mockGetProjects,
  mockGetTasks,
  mockGetMilestonesByProjectIds,
  mockGetLoginUsers,
  mockPrismaProjectFindMany,
  mockPrismaAppConfigFindUnique,
  mockPrismaCustomerFindMany,
  mockPrismaMilestoneFindMany,
} = vi.hoisted(() => ({
  mockGetUserFromRequest: vi.fn(),
  mockIsManagerRole: vi.fn(),
  mockCanUserAccessPath: vi.fn(),
  mockGetProjects: vi.fn(),
  mockGetTasks: vi.fn(),
  mockGetMilestonesByProjectIds: vi.fn(),
  mockGetLoginUsers: vi.fn(),
  mockPrismaProjectFindMany: vi.fn(),
  mockPrismaAppConfigFindUnique: vi.fn(),
  mockPrismaCustomerFindMany: vi.fn(),
  mockPrismaMilestoneFindMany: vi.fn(),
}));

vi.mock("@/lib/access-control", () => ({
  getUserFromRequest: mockGetUserFromRequest,
  isManagerRole: mockIsManagerRole,
  canUserAccessPath: mockCanUserAccessPath,
}));

vi.mock("@/lib/data-service", () => ({
  DataService: {
    getProjects: mockGetProjects,
    getTasks: mockGetTasks,
    getMilestonesByProjectIds: mockGetMilestonesByProjectIds,
    getLoginUsers: mockGetLoginUsers,
  },
}));

vi.mock("@/lib/prisma", () => ({
  prisma: {
    project: {
      findMany: mockPrismaProjectFindMany,
    },
    appConfig: {
      findUnique: mockPrismaAppConfigFindUnique,
    },
    customer: {
      findMany: mockPrismaCustomerFindMany,
    },
    projectMilestone: {
      findMany: mockPrismaMilestoneFindMany,
    },
  },
}));

import { GET as getManagerDashboard } from "@/app/api/dashboard/manager/route";
import { GET as getManagerStatusReport } from "@/app/api/dashboard/manager/status-report/route";
import { GET as getManagerCustomers } from "@/app/api/dashboard/manager/customers/route";
import { GET as getViewsData } from "@/app/api/views/data/route";
import { GET as getWorkbenchDashboard } from "@/app/api/dashboard/workbench/route";

describe("多期專案彙整與統計口徑純函式", () => {
  it("getConcreteProjects 應過濾母案容器並保留單期案與所有子分期", () => {
    const items = [
      { id: "parent-1", parentId: null, name: "母案" },
      { id: "phase-1", parentId: "parent-1", name: "一期" },
      { id: "phase-2", parentId: "parent-1", name: "二期" },
      { id: "single-1", parentId: null, name: "單期案" },
    ];
    const concrete = getConcreteProjects(items);
    expect(concrete.map((p) => p.id)).toEqual(["phase-1", "phase-2", "single-1"]);
  });

  it("rollupParentProjectFields 應依進行中分期判定紅黃綠燈號，並區分流標、已結案與需追蹤", () => {
    const allLost = rollupParentProjectFields(
      { currentStage: "CONTRACT" },
      [
        {
          id: "p1",
          currentStage: "LOST",
          isDelayed: false,
          quoteAmount: 100000,
          trafficLight: { color: "GRAY", label: "流標", daysDiff: 0 },
        },
      ],
    );
    expect(allLost.trafficLight).toEqual({ color: "GRAY", label: "流標", daysDiff: 0 });
    expect(allLost.currentStage).toBe("LOST");
    expect(allLost.isClosed).toBe(false);

    const mixedClosedAndLost = rollupParentProjectFields(
      { currentStage: "CONTRACT" },
      [
        {
          id: "p1",
          currentStage: "BILLED",
          isDelayed: true,
          isClosed: true,
          quoteAmount: 200000,
          isBillingCompleted: true,
          trafficLight: { color: "GRAY", label: "已結案", daysDiff: 0 },
        },
        {
          id: "p2",
          currentStage: "LOST",
          isDelayed: false,
          quoteAmount: 50000,
          trafficLight: { color: "GRAY", label: "流標", daysDiff: 0 },
        },
      ],
    );
    expect(mixedClosedAndLost.trafficLight).toEqual({
      color: "GRAY",
      label: "已結案",
      daysDiff: 0,
    });
    expect(mixedClosedAndLost.currentStage).toBe("BILLED");
    expect(mixedClosedAndLost.isClosed).toBe(true);
    expect(mixedClosedAndLost.isDelayed).toBe(false);
    expect(mixedClosedAndLost.isBillingCompleted).toBe(true);
    expect(mixedClosedAndLost.quoteAmount).toBe(250000);

    // 一期已結案（即使帶有紅燈或 7-3 未過），另一期為進行中待設定進場日灰燈 -> 應顯示「需追蹤」而非誤報紅燈或已結案
    const closedPlusGrayActive = rollupParentProjectFields(
      { currentStage: "INSTALL" },
      [
        {
          id: "p1",
          currentStage: "BILLED",
          isDelayed: true,
          isClosed: true,
          quoteAmount: 300000,
          trafficLight: { color: "RED", label: "逾", daysDiff: -5 },
        },
        {
          id: "p2",
          currentStage: "INSTALL",
          isDelayed: false,
          quoteAmount: 400000,
          expectedDate: "2026-12-20",
          trafficLight: { color: "GRAY", label: "需追蹤", daysDiff: 999 },
        },
      ],
    );
    expect(closedPlusGrayActive.trafficLight).toEqual({
      color: "GRAY",
      label: "需追蹤",
      daysDiff: 0,
    });
    expect(closedPlusGrayActive.isClosed).toBe(false);
    expect(closedPlusGrayActive.isDelayed).toBe(false);
    expect(closedPlusGrayActive.currentStage).toBe("INSTALL");
    expect(closedPlusGrayActive.expectedDate).toBe("2026-12-20");
  });

  it("hierarchy 輔助函式與篩選函式應支援多期子分期比對", () => {
    const parent = {
      id: "m1",
      projectName: "總部大樓案",
      currentStage: "CONTRACT",
      isDelayed: true, // 母案殘留旗標應被分期狀態覆蓋
      salesRepName: "業務甲",
      phases: [
        {
          id: "c1",
          projectName: "總部大樓案",
          phaseName: "第一期大廳",
          currentStage: "BILLED",
          isClosed: true,
          isDelayed: true,
          quoteAmount: 100000,
          salesRepName: "業務甲",
        },
        {
          id: "c2",
          projectName: "總部大樓案",
          phaseName: "第二期辦公室",
          currentStage: "QUOTE",
          isClosed: false,
          isDelayed: false,
          quoteAmount: 250000,
          salesRepName: "業務乙",
        },
      ],
    };

    expect(isHierarchyProjectLost(parent)).toBe(false);
    expect(isHierarchyProjectClosed(parent)).toBe(false);
    expect(isHierarchyProjectDelayed(parent)).toBe(false);
    expect(getEffectiveProjectQuote(parent)).toBe(350000);

    expect(matchesProjectStageFilter(parent, "ACTIVE")).toBe(true);
    expect(matchesProjectStageFilter(parent, "BILLED")).toBe(false);
    expect(matchesProjectStageFilter(parent, "QUOTE")).toBe(true);
    expect(matchesProjectSearchQuery(parent, "第二期辦公室")).toBe(true);
    expect(matchesProjectSalesFilter(parent, "業務乙")).toBe(true);
    expect(matchesProjectSalesFilter(parent, "業務丙")).toBe(false);
  });
});

describe("多期統計 API 口徑整合測試", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockGetUserFromRequest.mockResolvedValue({
      id: "mgr-1",
      name: "系統主管",
      email: "mgr@example.com",
      role: "SALES_MANAGER",
    });
    mockIsManagerRole.mockImplementation((role?: string | null) =>
      Boolean(role && ["ADMIN", "LEVEL_MANAGER", "SALES_MANAGER"].includes(role)),
    );
    mockCanUserAccessPath.mockResolvedValue(true);
  });

  it("GET /api/dashboard/manager 應排除多期母案容器於 KPI、警示清單與階段瓶頸外，並正確彙整列表母案", async () => {
    const parent = {
      id: "parent-1",
      parentId: null,
      phaseNumber: null,
      phaseName: null,
      customerId: "cust-1",
      customerName: "測試建商",
      customerType: "B2B",
      defaultDiscount: 0.7,
      projectName: "大型多期建案",
      siteAddress: "台北市信義區",
      salesRepId: "sales-1",
      salesRepName: "業務甲",
      salesAssistantId: null,
      salesAssistantName: null,
      currentStage: "MEASUREMENT",
      expectedDate: "",
      billingDate: "",
      isBillingCompleted: false,
      quoteAmount: 9999999, // 殘留母案金額不應重複計算
      totalAmount: 9999999,
      estimatedBudget: null,
      cost: 500000,
      unitCount: 99,
      isDelayed: true, // 殘留母案逾期旗標不應計入延誤數
      progressPercentage: 10,
      hasCustomOrder: false,
      notes: "",
    };

    const phase1 = {
      ...parent,
      id: "phase-1",
      parentId: "parent-1",
      phaseNumber: 1,
      phaseName: "一期住宅",
      currentStage: "BILLED",
      quoteAmount: 200000,
      totalAmount: 200000,
      cost: 120000,
      unitCount: 2,
      isDelayed: true, // 已結案分期不應計入延誤
      billingDate: "2026-10-15",
      isBillingCompleted: true,
    };

    const phase2 = {
      ...parent,
      id: "phase-2",
      parentId: "parent-1",
      phaseNumber: 2,
      phaseName: "二期商辦",
      currentStage: "PRE_PROD",
      quoteAmount: 300000,
      totalAmount: 300000,
      cost: 180000,
      unitCount: 3,
      expectedDate: "2026-11-30",
      isDelayed: true,
    };

    mockGetProjects.mockResolvedValue([parent, phase1, phase2]);
    mockGetTasks.mockResolvedValue([]);
    mockGetLoginUsers.mockResolvedValue([
      { id: "sales-1", name: "業務甲", role: "SALES" },
    ]);
    mockGetMilestonesByProjectIds.mockResolvedValue({
      "phase-1": [
        {
          id: "m-p1-35",
          projectId: "phase-1",
          stageCode: "3-5",
          phase: "PROPOSAL",
          stageOrder: 10,
          plannedDueDate: "2026-09-01",
          actualDueDate: "2026-09-01",
          status: "COMPLETED",
          priority: "NORMAL",
          assignedToId: "sales-1",
          assignedToName: "業務甲",
          attachments: null,
          notes: null,
        },
        {
          id: "m-p1-72",
          projectId: "phase-1",
          stageCode: "7-2",
          phase: "CLOSURE",
          stageOrder: 27,
          plannedDueDate: "2026-10-15",
          actualDueDate: "2026-10-15",
          status: "COMPLETED",
          priority: "NORMAL",
          assignedToId: "sales-1",
          assignedToName: "業務甲",
          attachments: null,
          notes: null,
        },
      ],
      "phase-2": [
        {
          id: "m-p2-35",
          projectId: "phase-2",
          stageCode: "3-5",
          phase: "PROPOSAL",
          stageOrder: 10,
          plannedDueDate: "2026-10-01",
          actualDueDate: "2026-10-01",
          status: "COMPLETED",
          priority: "NORMAL",
          assignedToId: "sales-1",
          assignedToName: "業務甲",
          attachments: null,
          notes: null,
        },
        {
          id: "m-p2-41",
          projectId: "phase-2",
          stageCode: "4-1",
          phase: "PRE_PROD",
          stageOrder: 11,
          plannedDueDate: "2020-01-01",
          actualDueDate: null,
          status: "OVERDUE",
          priority: "HIGH",
          assignedToId: "sales-1",
          assignedToName: "業務甲",
          attachments: null,
          notes: null,
        },
      ],
    });

    const res = await getManagerDashboard(
      new NextRequest("http://localhost/api/dashboard/manager"),
    );
    expect(res.status).toBe(200);
    const data = await res.json();

    // 總進行中案數僅計 1 個進行中分期（phase-1 已結案，母案容器被排除）
    expect(data.kpi.totalProjects).toBe(1);
    // 已簽約金額僅加總兩期（200,000 + 300,000），不可納入母案殘留金額 9,999,999
    expect(data.kpi.signedTotal).toBe(500000);
    // 轉換率僅計實際子案（兩期皆已完成 3-5 簽約 -> 100%，不被母案 MEASURMENT 拉低）
    expect(data.kpi.conversionRate).toBe(100);
    // 僅進行中且逾期的 phase-2 計入延誤數
    expect(data.kpi.delayedCount).toBe(1);

    // 警示清單不可出現母案容器或已結案分期
    expect(data.alertList.map((a: { id: string }) => a.id)).toEqual(["phase-2"]);

    // 階段瓶頸：母案所在「二、現況及需求確認」不計數；phase-2 計入「四、生產前確認/拆單」；phase-1 計入「七、立帳/結案」不計延誤
    const byStage = Object.fromEntries(
      data.stageBottlenecks.map((s: { stage: string; projectCount: number; delayedCount: number }) => [
        s.stage,
        s,
      ]),
    );
    expect(byStage.REQUIREMENT).toMatchObject({ projectCount: 0, delayedCount: 0 });
    expect(byStage.PRE_PROD).toMatchObject({ projectCount: 1, delayedCount: 1 });
    expect(byStage.CLOSURE).toMatchObject({ projectCount: 1, delayedCount: 0 });

    // 案場總覽母案列應彙整子分期金額、戶數與進行中紅燈
    expect(data.allProjectsOverview).toHaveLength(1);
    expect(data.allProjectsOverview[0]).toMatchObject({
      id: "parent-1",
      quoteAmount: 500000,
      cost: 300000,
      unitCount: 5,
      currentStage: "PRE_PROD",
      isDelayed: true,
      isClosed: false,
      trafficLight: { color: "RED", label: "逾", daysDiff: 0 },
    });
  });

  it("GET /api/dashboard/manager 當母案殘留 isDelayed=true 且僅存進行中分期皆正常時，延誤數應為 0 且燈號為綠燈", async () => {
    const parent = {
      id: "parent-2",
      parentId: null,
      phaseNumber: null,
      phaseName: null,
      customerId: "cust-1",
      customerName: "測試建商",
      customerType: "B2B",
      defaultDiscount: 0.7,
      projectName: "綠燈多期案",
      siteAddress: "新北市板橋區",
      salesRepId: "sales-1",
      salesRepName: "業務甲",
      salesAssistantId: null,
      salesAssistantName: null,
      currentStage: "MEASUREMENT",
      expectedDate: "",
      billingDate: "",
      isBillingCompleted: false,
      quoteAmount: null,
      totalAmount: null,
      estimatedBudget: null,
      cost: null,
      unitCount: null,
      isDelayed: true,
      progressPercentage: 0,
      hasCustomOrder: false,
      notes: "",
    };
    const closedPhase = {
      ...parent,
      id: "p2-closed",
      parentId: "parent-2",
      phaseNumber: 1,
      phaseName: "一期已完成",
      currentStage: "BILLED",
      quoteAmount: 100000,
      totalAmount: 100000,
      cost: 60000,
      unitCount: 1,
      isDelayed: true,
      billingDate: "2026-10-01",
      isBillingCompleted: true,
    };
    const healthyPhase = {
      ...parent,
      id: "p2-healthy",
      parentId: "parent-2",
      phaseNumber: 2,
      phaseName: "二期準時進行",
      currentStage: "PROPOSAL",
      quoteAmount: 150000,
      totalAmount: 150000,
      cost: 90000,
      unitCount: 2,
      isDelayed: false,
    };

    mockGetProjects.mockResolvedValue([parent, closedPhase, healthyPhase]);
    mockGetTasks.mockResolvedValue([]);
    mockGetLoginUsers.mockResolvedValue([{ id: "sales-1", name: "業務甲", role: "SALES" }]);
    mockGetMilestonesByProjectIds.mockResolvedValue({
      "p2-closed": [
        {
          id: "m-c-72",
          projectId: "p2-closed",
          stageCode: "7-2",
          phase: "CLOSURE",
          stageOrder: 27,
          plannedDueDate: "2026-10-01",
          actualDueDate: "2026-10-01",
          status: "COMPLETED",
          priority: "NORMAL",
          assignedToId: "sales-1",
          assignedToName: "業務甲",
          attachments: null,
          notes: null,
        },
      ],
      "p2-healthy": [
        {
          id: "m-h-31",
          projectId: "p2-healthy",
          stageCode: "3-1",
          phase: "PROPOSAL",
          stageOrder: 6,
          plannedDueDate: "2099-12-31",
          actualDueDate: null,
          status: "IN_PROGRESS",
          priority: "NORMAL",
          assignedToId: "sales-1",
          assignedToName: "業務甲",
          attachments: null,
          notes: null,
        },
      ],
    });

    const res = await getManagerDashboard(
      new NextRequest("http://localhost/api/dashboard/manager"),
    );
    expect(res.status).toBe(200);
    const data = await res.json();

    expect(data.kpi.totalProjects).toBe(1);
    expect(data.kpi.delayedCount).toBe(0);
    expect(data.alertList).toHaveLength(0);
    expect(data.allProjectsOverview[0]).toMatchObject({
      id: "parent-2",
      isDelayed: false,
      isClosed: false,
      currentStage: "PROPOSAL",
      trafficLight: { color: "GREEN", label: "正常", daysDiff: 0 },
    });
  });

  it("GET /api/dashboard/manager/status-report 應排除多期母案容器 (_count.phases > 0)", async () => {
    mockPrismaAppConfigFindUnique.mockResolvedValue(null);
    mockPrismaProjectFindMany.mockResolvedValue([
      {
        id: "parent-1",
        projectName: "多期母案",
        phaseNumber: null,
        phaseName: null,
        currentStage: "QUOTE",
        quoteAmount: 8888888,
        totalAmount: 8888888,
        estimatedBudget: null,
        expectedDate: null,
        billingDate: new Date("2026-10-15T00:00:00Z"),
        unitCount: 10,
        notes: "",
        updatedAt: new Date("2026-11-01T00:00:00Z"),
        customer: { name: "建商A" },
        salesRep: { name: "業務甲" },
        milestones: [
          { stageCode: "7-2", status: "COMPLETED", plannedDueDate: null, actualDueDate: new Date("2026-10-15T00:00:00Z") },
        ],
        _count: { phases: 2 },
      },
      {
        id: "phase-1",
        projectName: "多期母案",
        phaseNumber: 1,
        phaseName: "第一期",
        currentStage: "CONTRACT",
        quoteAmount: 450000,
        totalAmount: 450000,
        estimatedBudget: null,
        expectedDate: new Date("2026-12-10T00:00:00Z"),
        billingDate: null,
        unitCount: 4,
        notes: "",
        updatedAt: new Date("2026-11-02T00:00:00Z"),
        customer: { name: "建商A" },
        salesRep: { name: "業務甲" },
        milestones: [
          { stageCode: "3-5", status: "COMPLETED", plannedDueDate: null, actualDueDate: new Date("2026-11-01T00:00:00Z") },
        ],
        _count: { phases: 0 },
      },
      {
        id: "phase-2",
        projectName: "多期母案",
        phaseNumber: 2,
        phaseName: "第二期",
        currentStage: "QUOTE",
        quoteAmount: 200000,
        totalAmount: 200000,
        estimatedBudget: null,
        expectedDate: null,
        billingDate: null,
        unitCount: 2,
        notes: "",
        updatedAt: new Date("2026-11-03T00:00:00Z"),
        customer: { name: "建商A" },
        salesRep: { name: "業務甲" },
        milestones: [],
        _count: { phases: 0 },
      },
    ]);

    const res = await getManagerStatusReport(
      new NextRequest("http://localhost/api/dashboard/manager/status-report"),
    );
    expect(res.status).toBe(200);
    const data = await res.json();

    expect(data.signedSection.totalProjects).toBe(1);
    expect(data.signedSection.totalAmount).toBe(450000);
    expect(data.signedSection.totalUnits).toBe(4);
    expect(
      data.signedSection.yearlyGroups.flatMap((g: { projects: Array<{ id: string }> }) =>
        g.projects.map((p) => p.id),
      ),
    ).toEqual(["phase-1"]);
    // 估價/報價區塊同樣不可納入母案 8,888,888 與 10 戶
    expect(data.quotedSection.totalAmount + data.estimatingSection.totalAmount).toBe(200000);
    expect(data.quotedSection.totalProjects + data.estimatingSection.totalProjects).toBe(1);
    // 月度立帳統計不可計入母案容器
    expect(data.billingMonthlyStats.yearStats[2026].totalCount).toBe(0);
    expect(data.billingMonthlyStats.yearStats[2026].totalAmount).toBe(0);
  });

  it("GET /api/dashboard/manager/customers 應於查詢客戶專案時排除多期母案容器", async () => {
    mockPrismaCustomerFindMany.mockResolvedValue([
      {
        id: "cust-1",
        name: "建商A",
        customerType: "B2B",
        defaultDiscount: 0.7,
        paymentTerms: "月結30天",
        salesRep: { id: "sales-1", name: "業務甲" },
        projects: [
          {
            id: "phase-1",
            projectName: "多期建案",
            phaseName: "一期",
            currentStage: "CONTRACT",
            quoteAmount: 300000,
            totalAmount: 300000,
            estimatedBudget: null,
            updatedAt: new Date("2026-11-05T00:00:00Z"),
          },
          {
            id: "phase-2",
            projectName: "多期建案",
            phaseName: "二期",
            currentStage: "BILLED",
            quoteAmount: 200000,
            totalAmount: 200000,
            estimatedBudget: null,
            updatedAt: new Date("2026-10-01T00:00:00Z"),
          },
        ],
      },
    ]);
    mockPrismaMilestoneFindMany.mockResolvedValue([
      { projectId: "phase-2", stageCode: "7-2", status: "COMPLETED" },
    ]);

    const res = await getManagerCustomers(
      new NextRequest("http://localhost/api/dashboard/manager/customers"),
    );
    expect(res.status).toBe(200);
    const data = await res.json();

    expect(mockPrismaCustomerFindMany).toHaveBeenCalledWith(
      expect.objectContaining({
        include: expect.objectContaining({
          projects: expect.objectContaining({
            where: { phases: { none: {} } },
          }),
        }),
      }),
    );

    expect(data.kpi.totalCustomers).toBe(1);
    expect(data.kpi.activeCustomerCount).toBe(1);
    expect(data.kpi.totalQuoteSum).toBe(500000);
    expect(data.customers[0].totalProjects).toBe(2);
    expect(data.customers[0].activeProjects).toBe(1);
    expect(data.customers[0].closedProjects).toBe(1);
  });

  it("GET /api/views/data 與 GET /api/dashboard/workbench 應正確彙總多期母案金額、進度與燈號", async () => {
    const parent = {
      id: "parent-1",
      parentId: null,
      phaseNumber: null,
      phaseName: null,
      customerId: "cust-1",
      customerName: "客戶A",
      customerType: "B2B",
      defaultDiscount: 0.75,
      projectName: "景觀社區",
      siteAddress: "台中市西屯區",
      salesRepId: "mgr-1",
      salesRepName: "系統主管",
      salesAssistantId: null,
      salesAssistantName: null,
      currentStage: "MEASUREMENT",
      expectedDate: "",
      billingDate: "",
      isBillingCompleted: false,
      quoteAmount: null,
      totalAmount: null,
      estimatedBudget: null,
      cost: null,
      unitCount: null,
      isDelayed: true,
      progressPercentage: 0,
      hasCustomOrder: false,
      notes: "",
    };
    const phase1 = {
      ...parent,
      id: "phase-1",
      parentId: "parent-1",
      phaseNumber: 1,
      phaseName: "一期A棟",
      currentStage: "BILLED",
      quoteAmount: 180000,
      totalAmount: 180000,
      cost: 100000,
      unitCount: 2,
      expectedDate: "2026-10-20",
      billingDate: "2026-11-01",
      isBillingCompleted: true,
      isDelayed: false,
    };
    const phase2 = {
      ...parent,
      id: "phase-2",
      parentId: "parent-1",
      phaseNumber: 2,
      phaseName: "二期B棟",
      currentStage: "BILLED",
      quoteAmount: 220000,
      totalAmount: 220000,
      cost: 130000,
      unitCount: 3,
      expectedDate: "2026-11-10",
      billingDate: "2026-11-25",
      isBillingCompleted: true,
      isDelayed: false,
    };

    mockGetProjects.mockResolvedValue([parent, phase1, phase2]);
    mockGetLoginUsers.mockResolvedValue([]);
    mockGetTasks.mockResolvedValue([]);
    mockGetMilestonesByProjectIds.mockResolvedValue({
      "phase-1": [
        {
          id: "m1",
          projectId: "phase-1",
          stageCode: "7-2",
          phase: "CLOSURE",
          stageOrder: 27,
          plannedDueDate: "2026-11-01",
          actualDueDate: "2026-11-01",
          status: "COMPLETED",
          priority: "NORMAL",
          assignedToId: "mgr-1",
          assignedToName: "系統主管",
          attachments: null,
          notes: null,
        },
      ],
      "phase-2": [
        {
          id: "m2",
          projectId: "phase-2",
          stageCode: "7-2",
          phase: "CLOSURE",
          stageOrder: 27,
          plannedDueDate: "2026-11-25",
          actualDueDate: "2026-11-25",
          status: "COMPLETED",
          priority: "NORMAL",
          assignedToId: "mgr-1",
          assignedToName: "系統主管",
          attachments: null,
          notes: null,
        },
      ],
    });

    const viewsRes = await getViewsData(
      new NextRequest("http://localhost/api/views/data"),
    );
    expect(viewsRes.status).toBe(200);
    const viewsData = await viewsRes.json();
    expect(viewsData.projects).toHaveLength(1);
    expect(viewsData.projects[0].quoteAmount).toBe(400000);
    expect(viewsData.projects[0].cost).toBe(230000);
    expect(viewsData.projects[0].unitCount).toBe(5);
    expect(viewsData.projects[0].isDelayed).toBe(false);
    expect(viewsData.projects[0].currentStage).toBe("BILLED");
    expect(viewsData.projects[0].expectedDate).toBe("2026-10-20");

    const wbRes = await getWorkbenchDashboard(
      new NextRequest("http://localhost/api/dashboard/workbench"),
    );
    expect(wbRes.status).toBe(200);
    const wbData = await wbRes.json();
    expect(wbData.myProjects).toHaveLength(1);
    expect(wbData.myProjects[0].quoteAmount).toBe(400000);
    expect(wbData.myProjects[0].trafficLight).toEqual({
      color: "GRAY",
      label: "已結案",
      daysDiff: 0,
    });
    expect(wbData.myProjects[0].currentStage).toBe("BILLED");
  });
});
