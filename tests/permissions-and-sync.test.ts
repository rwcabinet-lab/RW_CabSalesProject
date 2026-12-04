import { describe, it, expect, vi, beforeEach } from "vitest";
import { NextRequest } from "next/server";
import { MilestoneStatus, TaskPriority } from "@prisma/client";
import { canPagesAccessPath, type PageAccessKey } from "@/lib/page-access";

const {
  mockGetUserFromRequest,
  mockCanUserAccessPath,
  mockGetRolePages,
  mockIsManagerRole,
  mockGetMilestoneDefaultDays,
  mockGetProjects,
  mockGetTasks,
  mockGetMilestonesByProjectIds,
  mockGetLoginUsers,
  mockGetProjectWithMilestones,
  mockReorderMilestones,
  mockUpdateMilestone,
  mockPrismaProjectFindMany,
  mockPrismaAppConfigFindUnique,
  mockPrismaCustomerFindMany,
} = vi.hoisted(() => ({
  mockGetUserFromRequest: vi.fn(),
  mockCanUserAccessPath: vi.fn(),
  mockGetRolePages: vi.fn(),
  mockIsManagerRole: vi.fn(),
  mockGetMilestoneDefaultDays: vi.fn(),
  mockGetProjects: vi.fn(),
  mockGetTasks: vi.fn(),
  mockGetMilestonesByProjectIds: vi.fn(),
  mockGetLoginUsers: vi.fn(),
  mockGetProjectWithMilestones: vi.fn(),
  mockReorderMilestones: vi.fn(),
  mockUpdateMilestone: vi.fn(),
  mockPrismaProjectFindMany: vi.fn(),
  mockPrismaAppConfigFindUnique: vi.fn(),
  mockPrismaCustomerFindMany: vi.fn(),
}));

vi.mock("@/lib/access-control", () => ({
  getUserFromRequest: mockGetUserFromRequest,
  canUserAccessPath: mockCanUserAccessPath,
  getRolePages: mockGetRolePages,
  isManagerRole: mockIsManagerRole,
}));

vi.mock("@/lib/data-service", () => ({
  DataService: {
    getMilestoneDefaultDays: mockGetMilestoneDefaultDays,
    getProjects: mockGetProjects,
    getTasks: mockGetTasks,
    getMilestonesByProjectIds: mockGetMilestonesByProjectIds,
    getLoginUsers: mockGetLoginUsers,
    getProjectWithMilestones: mockGetProjectWithMilestones,
    reorderMilestones: mockReorderMilestones,
    updateMilestone: mockUpdateMilestone,
    getCustomers: vi.fn().mockResolvedValue([]),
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
      findMany: vi.fn().mockResolvedValue([]),
    },
  },
}));

import { GET as getStageDaysConfig } from "@/app/api/projects/config/stage-days/route";
import { GET as getManagerDashboard, POST as postManagerDashboard } from "@/app/api/dashboard/manager/route";
import { GET as getManagerCustomers } from "@/app/api/dashboard/manager/customers/route";
import { GET as getManagerStatusReport } from "@/app/api/dashboard/manager/status-report/route";
import { GET as getWorkbenchDashboard } from "@/app/api/dashboard/workbench/route";
import { GET as getCustomers } from "@/app/api/customers/route";
import { GET as getProjects } from "@/app/api/projects/route";
import { GET as getViewsData } from "@/app/api/views/data/route";
import { PUT as putMilestones } from "@/app/api/projects/[id]/milestones/route";
import { middleware } from "@/middleware";
import { signSessionToken } from "@/lib/session";

describe("權限控管、安裝天數同步與視覺時程可視範圍測試", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockIsManagerRole.mockImplementation((role?: string | null) =>
      Boolean(role && ["ADMIN", "LEVEL_MANAGER", "SALES_MANAGER"].includes(role)),
    );
    mockCanUserAccessPath.mockResolvedValue(true);
    mockGetRolePages.mockResolvedValue(["workbench", "projects", "milestone_reorder"]);
    mockGetMilestoneDefaultDays.mockResolvedValue({ "6-1": 8, "5-1": 12 });
    mockGetProjects.mockResolvedValue([]);
    mockGetTasks.mockResolvedValue([]);
    mockGetMilestonesByProjectIds.mockResolvedValue({});
    mockGetLoginUsers.mockResolvedValue([]);
    mockPrismaProjectFindMany.mockResolvedValue([]);
    mockPrismaAppConfigFindUnique.mockResolvedValue(null);
    mockPrismaCustomerFindMany.mockResolvedValue([]);
  });

  describe("1. 管理設定「安裝天數預設值」同步給一般同仁", () => {
    it("未登入存取 /api/projects/config/stage-days 應回傳 401", async () => {
      mockGetUserFromRequest.mockResolvedValue(null);
      const res = await getStageDaysConfig(
        new NextRequest("http://localhost/api/projects/config/stage-days"),
      );
      expect(res.status).toBe(401);
    });

    it("一般業務／業助／工務同仁應可讀取管理設定儲存的 6-1 安裝天數預設值", async () => {
      for (const role of ["SALES", "ASSISTANT", "SITE_ENGINEER"] as const) {
        mockGetUserFromRequest.mockResolvedValue({
          id: `u-${role}`,
          name: role,
          role,
        });
        mockCanUserAccessPath.mockResolvedValue(true);

        const res = await getStageDaysConfig(
          new NextRequest("http://localhost/api/projects/config/stage-days"),
        );
        expect(res.status).toBe(200);
        const data = await res.json();
        expect(data.stageDays["6-1"]).toBe(8);
      }
    });

    it("無任何案場相關瀏覽權限時讀取 stage-days 應回傳 403", async () => {
      mockGetUserFromRequest.mockResolvedValue({
        id: "u-sales",
        name: "一般業務",
        role: "SALES",
      });
      mockCanUserAccessPath.mockResolvedValue(false);

      const res = await getStageDaysConfig(
        new NextRequest("http://localhost/api/projects/config/stage-days"),
      );
      expect(res.status).toBe(403);
    });
  });

  describe("2. 貫徹「各層級可瀏覽頁面」的自訂授權與 Middleware 配合", () => {
    it("canPagesAccessPath 應精準依據傳入授權清單判定，不受預設角色表限制", () => {
      // 1) 一般業務被管理員加開 manager 權限 -> 可進主管總控與統計 API
      const grantedSalesPages: PageAccessKey[] = ["workbench", "manager", "projects"];
      expect(canPagesAccessPath("SALES", grantedSalesPages, "/dashboard/manager")).toBe(true);
      expect(canPagesAccessPath("SALES", grantedSalesPages, "/api/dashboard/manager")).toBe(true);
      expect(
        canPagesAccessPath("SALES", grantedSalesPages, "/api/dashboard/manager/status-report"),
      ).toBe(true);

      // 2) 業務主管被管理員關閉 manager 與 views -> 不得存取主管總控與視覺時程
      const restrictedMgrPages: PageAccessKey[] = ["workbench", "projects"];
      expect(canPagesAccessPath("SALES_MANAGER", restrictedMgrPages, "/dashboard/manager")).toBe(false);
      expect(canPagesAccessPath("SALES_MANAGER", restrictedMgrPages, "/api/dashboard/manager")).toBe(false);
      expect(canPagesAccessPath("SALES_MANAGER", restrictedMgrPages, "/views")).toBe(false);
      expect(canPagesAccessPath("SALES_MANAGER", restrictedMgrPages, "/api/views/data")).toBe(false);

      // 3) 非 ADMIN 即使誤傳 admin 仍不得存取 /admin 與 /api/admin
      expect(canPagesAccessPath("LEVEL_MANAGER", ["admin", "manager"], "/admin")).toBe(false);
      expect(canPagesAccessPath("SALES", ["admin"], "/api/admin/users")).toBe(false);

      // 4) 共用設定端點 stage-days / pinned 對授權工作台或案場角色皆可使用
      expect(canPagesAccessPath("SALES", ["workbench"], "/api/projects/config/stage-days")).toBe(true);
      expect(canPagesAccessPath("SALES", ["manager"], "/api/projects/pinned")).toBe(true);
      expect(canPagesAccessPath("SALES", ["customers"], "/api/projects/pinned")).toBe(false);
    });

    it("Middleware 應攔截非 ADMIN 存取 /admin，並放行自訂頁面交由即時資料庫權限判斷", async () => {
      process.env.SESSION_SECRET = "test-secret-for-middleware-unit-test";
      const salesToken = await signSessionToken("u-sales-1", "SALES");

      const adminReq = new NextRequest("http://localhost:3000/admin", {
        headers: { cookie: `cab_sales_user_id=${salesToken}` },
      });
      const adminRes = await middleware(adminReq);
      expect(adminRes.status).toBe(307);
      expect(adminRes.headers.get("location")).toContain("/forbidden");

      const adminApiReq = new NextRequest("http://localhost:3000/api/admin/config?key=stageDays", {
        headers: { cookie: `cab_sales_user_id=${salesToken}` },
      });
      const adminApiRes = await middleware(adminApiReq);
      expect(adminApiRes.status).toBe(403);

      // 自訂開放給 SALES 的主管總控頁面在 Edge Middleware 不應被靜態預設清單提前攔截
      const mgrPageReq = new NextRequest("http://localhost:3000/dashboard/manager", {
        headers: { cookie: `cab_sales_user_id=${salesToken}` },
      });
      const mgrPageRes = await middleware(mgrPageReq);
      expect(mgrPageRes.status).toBe(200);
    });

    it("開放 SALES 瀏覽主管總控後，可正常呼叫 /api/dashboard/manager 與相關報表 API", async () => {
      mockGetUserFromRequest.mockResolvedValue({
        id: "u-sales-mgr",
        name: "授權業務",
        role: "SALES",
      });
      mockCanUserAccessPath.mockResolvedValue(true);

      const mgrRes = await getManagerDashboard(
        new NextRequest("http://localhost/api/dashboard/manager"),
      );
      expect(mgrRes.status).toBe(200);

      const custStatsRes = await getManagerCustomers(
        new NextRequest("http://localhost/api/dashboard/manager/customers"),
      );
      expect(custStatsRes.status).toBe(200);

      const reportRes = await getManagerStatusReport(
        new NextRequest("http://localhost/api/dashboard/manager/status-report"),
      );
      expect(reportRes.status).toBe(200);
    });

    it("關閉 SALES_MANAGER 或其他角色頁面權限時，對應 API 應一律回傳 403", async () => {
      mockGetUserFromRequest.mockResolvedValue({
        id: "u-mgr",
        name: "業務主管",
        role: "SALES_MANAGER",
      });
      mockCanUserAccessPath.mockResolvedValue(false);

      expect(
        (await getManagerDashboard(new NextRequest("http://localhost/api/dashboard/manager"))).status,
      ).toBe(403);
      expect(
        (
          await postManagerDashboard(
            new NextRequest("http://localhost/api/dashboard/manager", {
              method: "POST",
              body: JSON.stringify({}),
            }),
          )
        ).status,
      ).toBe(403);
      expect(
        (
          await getManagerCustomers(
            new NextRequest("http://localhost/api/dashboard/manager/customers"),
          )
        ).status,
      ).toBe(403);
      expect(
        (
          await getManagerStatusReport(
            new NextRequest("http://localhost/api/dashboard/manager/status-report"),
          )
        ).status,
      ).toBe(403);
      expect(
        (
          await getWorkbenchDashboard(
            new NextRequest("http://localhost/api/dashboard/workbench"),
          )
        ).status,
      ).toBe(403);
      expect(
        (await getViewsData(new NextRequest("http://localhost/api/views/data"))).status,
      ).toBe(403);
      expect(
        (await getCustomers(new NextRequest("http://localhost/api/customers"))).status,
      ).toBe(403);
      expect(
        (await getProjects(new NextRequest("http://localhost/api/projects"))).status,
      ).toBe(403);
    });

    it("關閉主管的「里程碑項目內容順序變更/日期平移」權限時，不得進行拖曳調序或後續日期平移 (403)", async () => {
      mockGetUserFromRequest.mockResolvedValue({
        id: "u-mgr",
        name: "業務主管",
        role: "SALES_MANAGER",
      });
      // 已保留 projects 權限，但移除 milestone_reorder
      mockGetRolePages.mockResolvedValue(["workbench", "manager", "projects"]);
      mockGetProjectWithMilestones.mockResolvedValue({
        project: {
          id: "proj-1",
          projectName: "權限測試案",
          salesRepId: "u-sales-1",
          salesAssistantId: null,
          customerSalesRepId: "u-sales-1",
          currentStage: "PROPOSAL",
          isDelayed: false,
        },
        milestones: [
          {
            id: "m-3-1",
            projectId: "proj-1",
            stageCode: "3-1",
            phase: "PROPOSAL",
            stageOrder: 6,
            status: MilestoneStatus.PENDING,
            priority: TaskPriority.MEDIUM,
            plannedDueDate: "2026-12-10",
            actualDueDate: null,
            assignedToId: "u-sales-1",
            assignedToName: "業務甲",
            attachments: null,
            notes: null,
          },
        ],
      });

      const reorderRes = await putMilestones(
        new NextRequest("http://localhost/api/projects/proj-1/milestones", {
          method: "PUT",
          body: JSON.stringify({
            action: "reorder",
            orderedMilestoneIds: ["m-3-1"],
          }),
        }),
        { params: { id: "proj-1" } },
      );
      expect(reorderRes.status).toBe(403);

      const cascadeRes = await putMilestones(
        new NextRequest("http://localhost/api/projects/proj-1/milestones", {
          method: "PUT",
          body: JSON.stringify({
            milestoneId: "m-3-1",
            updates: { plannedDueDate: "2026-12-15" },
            cascadeShift: true,
          }),
        }),
        { params: { id: "proj-1" } },
      );
      expect(cascadeRes.status).toBe(403);

      // 若管理員授與一般業務 milestone_reorder 權限，即可使用順序調整與日期平移
      mockGetUserFromRequest.mockResolvedValue({
        id: "u-sales-1",
        name: "業務甲",
        role: "SALES",
      });
      mockGetRolePages.mockResolvedValue(["workbench", "projects", "milestone_reorder"]);
      mockReorderMilestones.mockResolvedValue([
        {
          id: "m-3-1",
          projectId: "proj-1",
          stageCode: "3-1",
          phase: "PROPOSAL",
          stageOrder: 6,
          status: MilestoneStatus.PENDING,
          priority: TaskPriority.MEDIUM,
          plannedDueDate: "2026-12-10",
          actualDueDate: null,
          assignedToId: "u-sales-1",
          assignedToName: "業務甲",
          attachments: null,
          notes: null,
        },
      ]);

      const allowedReorderRes = await putMilestones(
        new NextRequest("http://localhost/api/projects/proj-1/milestones", {
          method: "PUT",
          body: JSON.stringify({
            action: "reorder",
            orderedMilestoneIds: ["m-3-1"],
          }),
        }),
        { params: { id: "proj-1" } },
      );
      expect(allowedReorderRes.status).toBe(200);
    });
  });

  describe("3. 「視覺時程」對一般業務的可視範圍限制", () => {
    it("一般業務 (SALES) 查詢 /api/views/data 應僅撈取本人相關案場，並過濾空白母案容器、他人任務與無關人員", async () => {
      mockGetUserFromRequest.mockResolvedValue({
        id: "sales-a",
        name: "業務甲",
        role: "SALES",
      });
      mockCanUserAccessPath.mockResolvedValue(true);

      const baseProject = {
        customerId: "c1",
        customerName: "客戶A",
        customerType: "B2B",
        defaultDiscount: 0.8,
        siteAddress: "台北市",
        salesAssistantId: null,
        salesAssistantName: null,
        currentStage: "PROPOSAL",
        isDelayed: false,
        progressPercentage: 20,
        hasCustomOrder: false,
        notes: "",
      };

      // DB 回傳：1) 甲自己的單期案、2) 甲有參與的一期、3) 雖掛甲為舊母案負責人但子分期全數已移轉給乙的空母案
      mockGetProjects
        .mockResolvedValueOnce([
          {
            ...baseProject,
            id: "single-a",
            parentId: null,
            phaseNumber: null,
            phaseName: null,
            projectName: "甲單期案",
            salesRepId: "sales-a",
            salesRepName: "業務甲",
            quoteAmount: 100000,
          },
          {
            ...baseProject,
            id: "phase-mix-1",
            parentId: "parent-mix",
            phaseNumber: 1,
            phaseName: "第一期",
            projectName: "合作多期案",
            salesRepId: "sales-a",
            salesRepName: "業務甲",
            quoteAmount: 250000,
          },
          {
            ...baseProject,
            id: "parent-transferred",
            parentId: null,
            phaseNumber: null,
            phaseName: null,
            projectName: "已轉手多期案",
            salesRepId: "sales-a",
            salesRepName: "業務甲",
            quoteAmount: null,
          },
        ])
        // 補撈遺漏父案 parent-mix
        .mockResolvedValueOnce([
          {
            ...baseProject,
            id: "parent-mix",
            parentId: null,
            phaseNumber: null,
            phaseName: null,
            projectName: "合作多期案",
            salesRepId: "sales-b",
            salesRepName: "業務乙",
            quoteAmount: null,
          },
        ]);

      // parent-transferred 在 DB 中有子分期（屬於其他業務），應被視為無可見子期的幽靈母案而剔除
      mockPrismaProjectFindMany.mockResolvedValue([{ parentId: "parent-transferred" }]);

      mockGetLoginUsers.mockResolvedValue([
        { id: "sales-a", name: "業務甲", role: "SALES" },
        { id: "sales-b", name: "業務乙", role: "SALES" },
        { id: "sales-c", name: "業務丙", role: "SALES" },
        { id: "asst-1", name: "協作業助", role: "ASSISTANT" },
      ]);
      mockGetMilestonesByProjectIds.mockResolvedValue({
        "phase-mix-1": [
          {
            id: "m-1",
            projectId: "phase-mix-1",
            stageCode: "3-1",
            phase: "PROPOSAL",
            stageOrder: 6,
            plannedDueDate: "2026-12-20",
            actualDueDate: null,
            status: "IN_PROGRESS",
            priority: "MEDIUM",
            assignedToId: "asst-1",
            assignedToName: "協作業助",
            attachments: null,
            notes: null,
          },
        ],
      });
      mockGetTasks.mockResolvedValue([
        {
          id: "t-a",
          projectId: "single-a",
          assignedToId: "sales-a",
          subject: "甲的待辦",
        },
        {
          id: "t-other",
          projectId: "parent-mix",
          assignedToId: "sales-b",
          subject: "乙在母案上的待辦",
        },
      ]);

      const res = await getViewsData(new NextRequest("http://localhost/api/views/data"));
      expect(res.status).toBe(200);

      // 確認初次查詢有套用 SALES 本人相關篩選條件
      expect(mockGetProjects).toHaveBeenNthCalledWith(1, {
        where: {
          OR: [
            { salesRepId: "sales-a" },
            { salesAssistantId: "sales-a" },
            { milestones: { some: { assignedToId: "sales-a" } } },
            { tasks: { some: { assignedToId: "sales-a" } } },
          ],
        },
      });

      const data = await res.json();
      expect(data.projects.map((p: { id: string }) => p.id)).toEqual(["single-a", "parent-mix"]);
      // parent-mix 僅納入業務甲的 phase-mix-1，金額彙總應只算 250,000
      const parentMix = data.projects.find((p: { id: string }) => p.id === "parent-mix");
      expect(parentMix.phases.map((ph: { id: string }) => ph.id)).toEqual(["phase-mix-1"]);
      expect(parentMix.quoteAmount).toBe(250000);

      // 他人待辦應被過濾，只留自己待辦或自己負責案場內的待辦
      expect(data.tasks.map((t: { id: string }) => t.id)).toEqual(["t-a"]);

      // 無關業務丙不得出現在員工行程清單
      expect(data.staff.map((s: { id: string }) => s.id)).not.toContain("sales-c");
      expect(data.staff.map((s: { id: string }) => s.id)).toContain("sales-a");
      expect(data.staff.map((s: { id: string }) => s.id)).toContain("asst-1");
    });

    it("主管角色查詢 /api/views/data 應維持全公司檢視範圍（不加 SALES 篩選條件）", async () => {
      mockGetUserFromRequest.mockResolvedValue({
        id: "mgr-1",
        name: "業務主管",
        role: "SALES_MANAGER",
      });
      mockCanUserAccessPath.mockResolvedValue(true);

      const res = await getViewsData(new NextRequest("http://localhost/api/views/data"));
      expect(res.status).toBe(200);
      expect(mockGetProjects).toHaveBeenCalledWith(undefined);
    });
  });
});
