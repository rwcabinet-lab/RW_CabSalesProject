import { describe, it, expect, vi, beforeEach } from "vitest";
import { NextRequest } from "next/server";
import { TaskPriority } from "@prisma/client";
import { ScheduleEngine } from "@/lib/schedule-engine";
import {
  STANDARD_MILESTONE_STAGE_CODES,
  STAGE_CODE_TO_PHASE,
  extractInstallDays,
  isPreInstallStageCode,
  parseInstallDaysInput,
  withInstallDaysInAttachments,
} from "@/lib/constants";
import type { ProjectMilestoneItem } from "@/lib/constants";

const { mockTx, mockGetUserFromRequest, mockGetRolePages, mockCanUserAccessPath } = vi.hoisted(() => ({
  mockTx: {
    $queryRaw: vi.fn(),
    $executeRaw: vi.fn(),
    project: {
      findUnique: vi.fn(),
      update: vi.fn(),
    },
    projectMilestone: {
      findFirst: vi.fn(),
      findMany: vi.fn(),
      update: vi.fn(),
      updateMany: vi.fn(),
    },
    salesTask: {
      findMany: vi.fn(),
      update: vi.fn(),
      upsert: vi.fn(),
      updateMany: vi.fn(),
      deleteMany: vi.fn(),
    },
  },
  mockGetUserFromRequest: vi.fn(),
  mockGetRolePages: vi.fn(),
  mockCanUserAccessPath: vi.fn(),
}));

vi.mock("@/lib/prisma", () => ({
  prisma: {
    appConfig: {
      findUnique: vi.fn(),
    },
    user: {
      findUnique: vi.fn(),
      findFirst: vi.fn(),
    },
    project: {
      findUnique: vi.fn(),
      update: vi.fn(),
    },
    projectMilestone: {
      findFirst: vi.fn(),
      findMany: vi.fn(),
      update: vi.fn(),
      updateMany: vi.fn(),
    },
    salesTask: {
      findUnique: vi.fn(),
      findMany: vi.fn(),
      update: vi.fn(),
      updateMany: vi.fn(),
      upsert: vi.fn(),
      deleteMany: vi.fn(),
    },
    $transaction: vi.fn((callback) => {
      if (typeof callback === "function") {
        return callback(mockTx);
      }
      return Promise.resolve(callback);
    }),
  },
}));

vi.mock("@/lib/access-control", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@/lib/access-control")>();
  return {
    ...actual,
    getUserFromRequest: mockGetUserFromRequest,
    getRolePages: mockGetRolePages,
    canUserAccessPath: mockCanUserAccessPath,
  };
});

import { prisma } from "@/lib/prisma";
import { MilestoneService } from "@/lib/services/milestone-service";
import { PUT as putProjectMilestones } from "@/app/api/projects/[id]/milestones/route";
import { POST as postProjects } from "@/app/api/projects/route";

function buildMilestones(
  overrides: Partial<Record<string, Partial<ProjectMilestoneItem>>> = {},
): ProjectMilestoneItem[] {
  return STANDARD_MILESTONE_STAGE_CODES.map((code, idx) => {
    const base: ProjectMilestoneItem = {
      id: `m-${code}`,
      projectId: "proj-inst-1",
      stageCode: code,
      phase: STAGE_CODE_TO_PHASE[code],
      stageOrder: idx + 1,
      status: idx < 15 ? "COMPLETED" : idx === 15 ? "IN_PROGRESS" : "PENDING",
      priority: "MEDIUM",
      plannedDueDate: isPreInstallStageCode(code) ? "2026-12-01" : null,
      actualDueDate: idx < 15 ? "2026-11-28" : null,
      notes: null,
      attachments: null,
      assignedToId: "user-rep",
      assignedToName: "王業務",
    };
    return { ...base, ...(overrides[code] || {}) };
  });
}

function toDbRows(list: ProjectMilestoneItem[]) {
  return list.map((m) => ({
    ...m,
    plannedDueDate: m.plannedDueDate ? new Date(`${m.plannedDueDate}T00:00:00.000Z`) : null,
    actualDueDate: m.actualDueDate ? new Date(`${m.actualDueDate}T00:00:00.000Z`) : null,
    priority: TaskPriority.MEDIUM,
    assignedTo: m.assignedToName ? { name: m.assignedToName } : null,
    salesTask: null,
  }));
}

describe("6-1 進場安裝「安裝天數」推算與同步平移驗證", () => {
  const fixedToday = new Date("2026-12-12T10:00:00+08:00");

  beforeEach(() => {
    vi.clearAllMocks();
    vi.mocked(prisma.project.update).mockResolvedValue({} as any);
    mockTx.$queryRaw.mockResolvedValue([{ id: "proj-inst-1" }]);
    mockTx.project.findUnique.mockResolvedValue({
      salesRepId: "user-rep",
      expectedDate: new Date("2026-12-10T00:00:00.000Z"),
    });
    mockTx.project.update.mockResolvedValue({});
    mockTx.projectMilestone.update.mockImplementation(async (args: any) => ({
      id: args?.where?.id || "m-6-1",
      plannedDueDate: args?.data?.plannedDueDate ?? null,
      actualDueDate: args?.data?.actualDueDate ?? null,
      status: args?.data?.status ?? "IN_PROGRESS",
      priority: args?.data?.priority ?? TaskPriority.MEDIUM,
      assignedToId: args?.data?.assignedToId ?? "user-rep",
      assignedTo: { name: "王業務" },
      attachments: args?.data?.attachments ?? null,
      notes: args?.data?.notes ?? null,
    }));
    mockTx.projectMilestone.updateMany.mockResolvedValue({ count: 1 });
    mockTx.salesTask.findMany.mockResolvedValue([]);
    mockTx.salesTask.upsert.mockResolvedValue({});
    mockTx.salesTask.updateMany.mockResolvedValue({ count: 1 });
    mockTx.salesTask.deleteMany.mockResolvedValue({ count: 1 });
    mockGetRolePages.mockResolvedValue(["workbench", "projects", "milestone_reorder"]);
    mockCanUserAccessPath.mockResolvedValue(true);
  });

  it("parseInstallDaysInput 應拒絕空白、0、負數與小數，僅接受正整數", () => {
    expect(parseInstallDaysInput("").valid).toBe(false);
    expect(parseInstallDaysInput(null).valid).toBe(false);
    expect(parseInstallDaysInput(0).valid).toBe(false);
    expect(parseInstallDaysInput(-2).valid).toBe(false);
    expect(parseInstallDaysInput(3.5).valid).toBe(false);
    expect(parseInstallDaysInput("5")).toEqual({ valid: true, value: 5 });
    expect(parseInstallDaysInput(7)).toEqual({ valid: true, value: 7 });
  });

  it("withInstallDaysInAttachments 應安全共存既有資料並正確萃取", () => {
    const raw = withInstallDaysInAttachments(null, 6);
    expect(extractInstallDays(raw)).toBe(6);
    const updated = withInstallDaysInAttachments(raw, 4);
    expect(extractInstallDays(updated)).toBe(4);
  });

  it("完成 4-3 派工並指定進場日期與安裝天數時，6-1 以「進場日期 ＋ 安裝天數」為預定完工日並推算 6-2~6-5，且以此基準判定燈號", () => {
    const list = buildMilestones(); // 4-3 IN_PROGRESS
    const res = ScheduleEngine.advanceMilestone(list, "m-4-3", {
      installationDate: "2026-12-10",
      installDays: 5,
      currentDate: fixedToday,
    });

    const m61 = res.updatedMilestones.find((m) => m.stageCode === "6-1")!;
    const m62 = res.updatedMilestones.find((m) => m.stageCode === "6-2")!;
    const m63 = res.updatedMilestones.find((m) => m.stageCode === "6-3")!;
    const m64 = res.updatedMilestones.find((m) => m.stageCode === "6-4")!;
    const m65 = res.updatedMilestones.find((m) => m.stageCode === "6-5")!;

    expect(m61.plannedDueDate).toBe("2026-12-15"); // 12/10 + 5 天
    expect(m61.installDays).toBe(5);
    expect(m62.plannedDueDate).toBe("2026-12-18"); // 12/15 + 3 天
    expect(m63.plannedDueDate).toBe("2026-12-20"); // + 2 天
    expect(m64.plannedDueDate).toBe("2026-12-22"); // + 2 天
    expect(m65.plannedDueDate).toBe("2026-12-24"); // + 2 天

    // 於 2026-12-12 檢查 6-1 燈號：距 12/15 尚餘 3 天，應為黃燈「剩 3 天」而非誤報逾期
    const light = ScheduleEngine.getTrafficLight({ ...m61, status: "IN_PROGRESS" }, fixedToday);
    expect(light.color).toBe("YELLOW");
    expect(light.label).toBe("剩 3 天");
  });

  it("6-1 卡片修改「安裝天數」時：勾選同步平移則重算 6-2~6-5，未勾選則僅更新 6-1 自身", async () => {
    const list = buildMilestones({
      "6-1": {
        status: "IN_PROGRESS",
        plannedDueDate: "2026-12-15",
        attachments: withInstallDaysInAttachments(null, 5),
        installDays: 5,
      },
      "6-2": { plannedDueDate: "2026-12-18" },
      "6-3": { plannedDueDate: "2026-12-20" },
    });

    // 1. 未勾選 cascadeShift=false：修改 installDays 為 8 -> 6-1 變成 12/18，但 6-2/6-3 維持不變
    mockTx.projectMilestone.findMany.mockResolvedValueOnce(toDbRows(list));
    const resNoCascade = await MilestoneService.updateMilestone(
      "proj-inst-1",
      "m-6-1",
      { plannedDueDate: "2026-12-10", installDays: 8 },
      list,
      undefined,
      false,
    );
    expect(resNoCascade.milestone.plannedDueDate).toBe("2026-12-18");
    expect(resNoCascade.milestone.installDays).toBe(8);
    expect(resNoCascade.allMilestones.find((m) => m.stageCode === "6-2")?.plannedDueDate).toBe("2026-12-18");

    // 2. 有勾選 cascadeShift=true：修改 installDays 為 8 -> 6-1 變成 12/18，且 6-2 重算為 12/21、6-3 重算為 12/23
    mockTx.projectMilestone.findMany.mockResolvedValueOnce(toDbRows(list));
    const resCascade = await MilestoneService.updateMilestone(
      "proj-inst-1",
      "m-6-1",
      { plannedDueDate: "2026-12-10", installDays: 8 },
      list,
      undefined,
      true,
    );
    expect(resCascade.milestone.plannedDueDate).toBe("2026-12-18");
    expect(resCascade.milestone.installDays).toBe(8);
    expect(resCascade.allMilestones.find((m) => m.stageCode === "6-2")?.plannedDueDate).toBe("2026-12-21");
    expect(resCascade.allMilestones.find((m) => m.stageCode === "6-3")?.plannedDueDate).toBe("2026-12-23");
  });

  it("API 輸入防呆：新增案場與編輯 6-1 若安裝天數留白或小於 1 應回傳 400", async () => {
    mockGetUserFromRequest.mockResolvedValue({ id: "user-mgr", role: "ADMIN", name: "管理員" });

    // POST /api/projects 傳入空白 installDays -> 400
    const reqProj = new NextRequest("http://localhost/api/projects", {
      method: "POST",
      body: JSON.stringify({
        projectName: "測試案場",
        customerId: "cust-1",
        siteAddress: "台中市",
        installDays: "",
      }),
    });
    const resProj = await postProjects(reqProj);
    expect(resProj.status).toBe(400);

    // PUT /api/projects/[id]/milestones 編輯 6-1 傳入 installDays: 0 -> 400
    const list = buildMilestones({
      "6-1": { status: "IN_PROGRESS", plannedDueDate: "2026-12-15" },
    });
    vi.mocked(prisma.project.findUnique).mockResolvedValueOnce({
      id: "proj-inst-1",
      projectName: "測試案場",
      customerId: "cust-1",
      siteAddress: "台中市",
      siteCondition: null,
      salesRepId: "user-rep",
      salesAssistantId: null,
      currentStage: "INSTALL",
      isDelayed: false,
      expectedDate: new Date("2026-12-10T00:00:00.000Z"),
      estimatedBudget: null,
      unitCount: null,
      cost: null,
      quoteAmount: null,
      parentId: null,
      phaseNumber: null,
      phaseName: null,
      customer: { name: "客戶A", customerType: "INDIVIDUAL", defaultDiscount: 1, salesRepId: "user-rep", salesRep: { name: "王業務" } },
      salesRep: { name: "王業務" },
      salesAssistant: null,
      milestones: toDbRows(list),
    } as any);

    const reqMs = new NextRequest("http://localhost/api/projects/proj-inst-1/milestones", {
      method: "PUT",
      body: JSON.stringify({
        milestoneId: "m-6-1",
        updates: { installDays: 0 },
      }),
    });
    const resMs = await putProjectMilestones(reqMs, { params: { id: "proj-inst-1" } });
    expect(resMs.status).toBe(400);
  });
});
