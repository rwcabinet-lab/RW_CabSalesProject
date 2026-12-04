import { describe, it, expect, vi, beforeEach } from "vitest";
import { NextRequest } from "next/server";
import {
  DEFAULT_PROJECT_COLUMNS,
  PROJECT_COLUMN_HEADER_LINES,
  normalizeProjectColumns,
  parseInstallDaysInput,
} from "@/lib/constants";

const {
  mockGetUserFromRequest,
  mockCanUserAccessPath,
  mockIsManagerRole,
  mockUpdateProject,
  mockGetProjects,
  mockGetTasks,
  mockGetMilestonesByProjectIds,
  mockGetLoginUsers,
  mockPrismaProjectFindUnique,
} = vi.hoisted(() => ({
  mockGetUserFromRequest: vi.fn(),
  mockCanUserAccessPath: vi.fn(),
  mockIsManagerRole: vi.fn(),
  mockUpdateProject: vi.fn(),
  mockGetProjects: vi.fn(),
  mockGetTasks: vi.fn(),
  mockGetMilestonesByProjectIds: vi.fn(),
  mockGetLoginUsers: vi.fn(),
  mockPrismaProjectFindUnique: vi.fn(),
}));

vi.mock("@/lib/access-control", () => ({
  getUserFromRequest: mockGetUserFromRequest,
  canUserAccessPath: mockCanUserAccessPath,
  isManagerRole: mockIsManagerRole,
}));

vi.mock("@/lib/data-service", () => ({
  DataService: {
    updateProject: mockUpdateProject,
    getProjects: mockGetProjects,
    getTasks: mockGetTasks,
    getMilestonesByProjectIds: mockGetMilestonesByProjectIds,
    getLoginUsers: mockGetLoginUsers,
  },
}));

vi.mock("@/lib/prisma", () => ({
  prisma: {
    project: {
      findUnique: mockPrismaProjectFindUnique,
    },
  },
}));

import { PATCH as patchProject } from "@/app/api/projects/route";
import { GET as getManagerDashboard } from "@/app/api/dashboard/manager/route";

describe("日常畫面操作與資料防呆細節驗證", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockGetUserFromRequest.mockResolvedValue({
      id: "mgr-1",
      name: "業務主管",
      role: "SALES_MANAGER",
    });
    mockCanUserAccessPath.mockResolvedValue(true);
    mockIsManagerRole.mockReturnValue(true);
  });

  describe("1. PATCH /api/projects 清空已填欄位與輸入防呆", () => {
    it("清空戶數、成本、報價、進場日、立帳日與現況說明時應轉為 null 傳入更新", async () => {
      mockPrismaProjectFindUnique.mockResolvedValue({
        currentStage: "PROPOSAL",
        salesRepId: "sales-1",
        salesAssistantId: "asst-1",
        customer: { salesRepId: "sales-1" },
      });
      mockUpdateProject.mockResolvedValue({
        id: "proj-1",
        projectName: "測案A",
      });

      const res = await patchProject(
        new NextRequest("http://localhost/api/projects", {
          method: "PATCH",
          body: JSON.stringify({
            id: "proj-1",
            projectName: "測案A",
            siteAddress: "台中市",
            siteCondition: "",
            expectedDate: "",
            billingDate: "",
            unitCount: null,
            cost: "",
            quoteAmount: null,
          }),
        }),
      );
      expect(res.status).toBe(200);
      expect(mockUpdateProject).toHaveBeenCalledWith("proj-1", {
        projectName: "測案A",
        siteAddress: "台中市",
        siteCondition: null,
        expectedDate: null,
        billingDate: null,
        unitCount: null,
        cost: null,
        quoteAmount: null,
      });
    });

    it("輸入負數金額、小數戶數或無效進場日期格式應回傳 400", async () => {
      const badDateRes = await patchProject(
        new NextRequest("http://localhost/api/projects", {
          method: "PATCH",
          body: JSON.stringify({ id: "proj-1", expectedDate: "2026-13-40" }),
        }),
      );
      expect(badDateRes.status).toBe(400);

      const badUnitsRes = await patchProject(
        new NextRequest("http://localhost/api/projects", {
          method: "PATCH",
          body: JSON.stringify({ id: "proj-1", unitCount: 1.5 }),
        }),
      );
      expect(badUnitsRes.status).toBe(400);

      const badCostRes = await patchProject(
        new NextRequest("http://localhost/api/projects", {
          method: "PATCH",
          body: JSON.stringify({ id: "proj-1", cost: -100 }),
        }),
      );
      expect(badCostRes.status).toBe(400);
    });
  });

  describe("2. 安裝天數數字輸入處理與防呆", () => {
    it("僅保留數字字元時可允許暫時清空為空字串再重打，最終提交須通過大於等於 1 之整數驗證", () => {
      const sanitize = (raw: string) => raw.replace(/[^\d]/g, "");
      expect(sanitize("")).toBe("");
      expect(sanitize("12a")).toBe("12");
      expect(parseInstallDaysInput("").valid).toBe(false);
      expect(parseInstallDaysInput(sanitize("12a"))).toEqual({ valid: true, value: 12 });
    });
  });

  describe("3. 全站表格與主管總控統一顯示「案場業助」", () => {
    it("表格欄位與雙行表頭應統一定義為「業務 案場業助」", () => {
      const col = DEFAULT_PROJECT_COLUMNS.find((c) => c.key === "salesRep");
      expect(col?.label).toBe("業務 案場業助");
      expect(PROJECT_COLUMN_HEADER_LINES.salesRep).toEqual({
        primary: "業務",
        secondary: "案場業助",
      });

      const normalized = normalizeProjectColumns([
        { key: "salesRep", label: "業務 業助", visible: true, order: 3 },
      ]);
      expect(normalized.find((c) => c.key === "salesRep")?.label).toBe("業務 案場業助");
    });

    it("主管總控 allProjectsOverview 應顯示案場業助姓名而非當前里程碑負責人", async () => {
      mockGetProjects.mockResolvedValue([
        {
          id: "p1",
          parentId: null,
          phaseNumber: null,
          phaseName: null,
          customerId: "c1",
          customerName: "客戶甲",
          customerType: "B2B",
          defaultDiscount: 0.85,
          projectName: "案場一",
          siteAddress: "台北市",
          salesRepId: "sales-1",
          salesRepName: "業務甲",
          customerSalesRepId: "sales-1",
          customerSalesRepName: "業務甲",
          salesAssistantId: "asst-1",
          salesAssistantName: "林案場業助",
          currentStage: "INSTALL",
          isDelayed: false,
        },
      ]);
      mockGetTasks.mockResolvedValue([]);
      mockGetLoginUsers.mockResolvedValue([]);
      mockGetMilestonesByProjectIds.mockResolvedValue({
        p1: [
          {
            id: "m-6-1",
            projectId: "p1",
            stageCode: "6-1",
            phase: "INSTALL",
            stageOrder: 22,
            plannedDueDate: "2099-12-20",
            actualDueDate: null,
            status: "IN_PROGRESS",
            priority: "MEDIUM",
            assignedToId: "eng-1",
            assignedToName: "張工務",
          },
        ],
      });

      const res = await getManagerDashboard(
        new NextRequest("http://localhost/api/dashboard/manager"),
      );
      expect(res.status).toBe(200);
      const data = await res.json();
      expect(data.allProjectsOverview[0].salesRepName).toBe("業務甲");
      expect(data.allProjectsOverview[0].salesAssistantName).toBe("林案場業助");
      expect(data.allProjectsOverview[0].activeMilestoneAssignedTo).toBe("張工務");
    });
  });
});
