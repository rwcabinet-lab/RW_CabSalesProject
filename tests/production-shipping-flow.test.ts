import { describe, it, expect, vi, beforeEach } from "vitest";
import { NextRequest } from "next/server";
import { MilestoneStatus, TaskPriority } from "@prisma/client";
import { ScheduleEngine } from "@/lib/schedule-engine";
import {
  MILESTONE_STAGE_HINTS,
  STANDARD_MILESTONE_STAGE_CODES,
  STAGE_CODE_TO_PHASE,
  getMilestonePlannedDateLabel,
  isAutoTransitionStageCode,
  isPreInstallStageCode,
} from "@/lib/constants";
import type { ProjectMilestoneItem } from "@/lib/constants";
import { BadRequestError, ConflictError } from "@/lib/errors";

const { mockTx, mockGetUserFromRequest, mockGetRolePages, mockCanUserAccessPath } = vi.hoisted(() => ({
  mockTx: {
    $queryRaw: vi.fn(),
    $executeRaw: vi.fn(),
    project: {
      findUnique: vi.fn(),
      update: vi.fn(),
    },
    projectMilestone: {
      findUnique: vi.fn(),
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
    milestoneRecord: {
      aggregate: vi.fn(),
      create: vi.fn(),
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
      findUnique: vi.fn(),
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
    milestoneRecord: {
      aggregate: vi.fn(),
      create: vi.fn(),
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
import { POST as postMilestoneRecords } from "@/app/api/projects/[id]/milestones/records/route";

function buildMilestonesAtStage(
  activeCode: string,
  overrides: Partial<Record<string, Partial<ProjectMilestoneItem>>> = {},
): ProjectMilestoneItem[] {
  const activeIdx = STANDARD_MILESTONE_STAGE_CODES.indexOf(activeCode as any);
  return STANDARD_MILESTONE_STAGE_CODES.map((code, idx) => {
    const status =
      idx < activeIdx ? "COMPLETED" : idx === activeIdx ? "IN_PROGRESS" : "PENDING";
    const base: ProjectMilestoneItem = {
      id: `m-${code}`,
      projectId: "proj-prod-1",
      stageCode: code,
      phase: STAGE_CODE_TO_PHASE[code],
      stageOrder: idx + 1,
      status,
      priority: "MEDIUM",
      plannedDueDate: isPreInstallStageCode(code) ? "2026-12-15" : null,
      actualDueDate: idx < activeIdx ? "2026-12-01" : null,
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

function mockProjectRecord(milestones: ProjectMilestoneItem[], currentStage = "PRE_PROD") {
  return {
    id: "proj-prod-1",
    projectName: "生產自動轉入測試案",
    customerId: "cust-1",
    siteAddress: "台中市西屯區",
    siteCondition: null,
    salesRepId: "user-rep",
    salesAssistantId: "user-asst",
    currentStage,
    isDelayed: false,
    expectedDate: null,
    estimatedBudget: null,
    unitCount: 10,
    cost: 100000,
    quoteAmount: 150000,
    parentId: null,
    phaseNumber: null,
    phaseName: null,
    customer: {
      name: "測試建設",
      customerType: "CONSTRUCTION",
      defaultDiscount: 1,
      salesRepId: "user-rep",
      salesRep: { name: "王業務" },
    },
    salesRep: { name: "王業務" },
    salesAssistant: { name: "林業助" },
    milestones: toDbRows(milestones),
  };
}

describe("對圖強制設定預定出貨、生產自動轉入出貨與回退邊界機制", () => {
  const fixedToday = new Date("2026-12-01T10:00:00+08:00");

  beforeEach(() => {
    vi.clearAllMocks();
    vi.mocked(prisma.project.update).mockResolvedValue({} as any);
    mockTx.$queryRaw.mockResolvedValue([{ id: "proj-prod-1" }]);
    mockTx.$executeRaw.mockResolvedValue(1);
    mockTx.project.findUnique.mockResolvedValue({ salesRepId: "user-rep", currentStage: "PROD_SHIP" });
    mockTx.project.update.mockResolvedValue({});
    mockTx.projectMilestone.update.mockResolvedValue({});
    mockTx.projectMilestone.updateMany.mockResolvedValue({ count: 1 });
    mockTx.salesTask.findMany.mockResolvedValue([]);
    mockTx.salesTask.upsert.mockResolvedValue({});
    mockTx.salesTask.updateMany.mockResolvedValue({ count: 1 });
    mockTx.salesTask.deleteMany.mockResolvedValue({ count: 1 });
    mockGetRolePages.mockResolvedValue(["workbench", "projects", "milestone_reorder"]);
    mockCanUserAccessPath.mockResolvedValue(true);
  });

  it("標籤與常數定義：5-1 顯示為「預定出貨」、4-5 提示指定預定出貨日期、5-2 維持「預定完成」", () => {
    expect(getMilestonePlannedDateLabel("5-1", "short")).toBe("預定出貨");
    expect(getMilestonePlannedDateLabel("5-1", "input")).toBe("預定出貨");
    expect(getMilestonePlannedDateLabel("6-1", "short")).toBe("進場日期");
    expect(getMilestonePlannedDateLabel("5-2", "short")).toBe("預定完成");
    expect(getMilestonePlannedDateLabel("5-2", "input")).toBe("預定完成日");
    expect(MILESTONE_STAGE_HINTS["4-5"]).toBe("請指定預定出貨日期");
    expect(isAutoTransitionStageCode("5-1")).toBe(true);
    expect(isAutoTransitionStageCode("5-2")).toBe(false);
  });

  it("4-5 對圖推進（正常與單項略過）皆強制必填預定出貨日，並對 5-2 執行防倒掛與保留多天出貨設定", () => {
    const list = buildMilestonesAtStage("4-5", {
      "5-1": { plannedDueDate: "2026-12-13" },
      "5-2": { plannedDueDate: "2026-12-14" }, // 預設估算 5-1 + 1 天
      "6-1": { plannedDueDate: "2026-12-28" },
      "7-2": { plannedDueDate: "2027-01-15" },
    });

    expect(() =>
      ScheduleEngine.advanceMilestone(list, "m-4-5", { currentDate: fixedToday }),
    ).toThrowError(BadRequestError);
    expect(() =>
      ScheduleEngine.advanceMilestone(list, "m-4-5", { skip: true, currentDate: fixedToday }),
    ).toThrowError(BadRequestError);

    // 1. 初期估算狀態下設定預定出貨為 2026-12-10 -> 5-1 為 12/10，5-2 自動更新為 12/11，不動 6-1 與 7-2
    const res1 = ScheduleEngine.advanceMilestone(list, "m-4-5", {
      shippingDate: "2026-12-10",
      currentDate: fixedToday,
    });
    expect(res1.updatedMilestones.find((m) => m.stageCode === "4-5")?.status).toBe("COMPLETED");
    expect(res1.updatedMilestones.find((m) => m.stageCode === "5-1")?.status).toBe("IN_PROGRESS");
    expect(res1.updatedMilestones.find((m) => m.stageCode === "5-1")?.plannedDueDate).toBe("2026-12-10");
    expect(res1.updatedMilestones.find((m) => m.stageCode === "5-2")?.plannedDueDate).toBe("2026-12-11");
    expect(res1.updatedMilestones.find((m) => m.stageCode === "6-1")?.plannedDueDate).toBe("2026-12-28");
    expect(res1.updatedMilestones.find((m) => m.stageCode === "7-2")?.plannedDueDate).toBe("2027-01-15");

    // 2. 若案場出貨不只一天（人員已預先將 5-2 設為 2026-12-18），設定預定出貨 2026-12-10 時保留 5-2 = 2026-12-18
    const multiDayList = buildMilestonesAtStage("4-5", {
      "5-1": { plannedDueDate: "2026-12-13" },
      "5-2": { plannedDueDate: "2026-12-18" },
    });
    const resMulti = ScheduleEngine.advanceMilestone(multiDayList, "m-4-5", {
      shippingDate: "2026-12-10",
      currentDate: fixedToday,
    });
    expect(resMulti.updatedMilestones.find((m) => m.stageCode === "5-1")?.plannedDueDate).toBe("2026-12-10");
    expect(resMulti.updatedMilestones.find((m) => m.stageCode === "5-2")?.plannedDueDate).toBe("2026-12-18");

    // 3. 防倒掛：若預定出貨延至 2026-12-22（晚於原 5-2 的 12/18），5-2 自動順推為 2026-12-23
    const resDelayed = ScheduleEngine.advanceMilestone(multiDayList, "m-4-5", {
      shippingDate: "2026-12-22",
      currentDate: fixedToday,
    });
    expect(resDelayed.updatedMilestones.find((m) => m.stageCode === "5-1")?.plannedDueDate).toBe("2026-12-22");
    expect(resDelayed.updatedMilestones.find((m) => m.stageCode === "5-2")?.plannedDueDate).toBe("2026-12-23");
  });

  it("5-1 生產禁止手動推進與略過；到達預定出貨日台灣時間 00:00 準時自動轉入 5-2 出貨並派發待辦", async () => {
    const prodList = buildMilestonesAtStage("5-1", {
      "5-1": { plannedDueDate: "2026-12-10" },
      "5-2": { plannedDueDate: "2026-12-12", assignedToId: "user-asst" },
    });

    // 禁止手動推進或略過 5-1
    expect(() =>
      ScheduleEngine.advanceMilestone(prodList, "m-5-1", { currentDate: fixedToday }),
    ).toThrowError(BadRequestError);
    expect(() =>
      ScheduleEngine.advanceMilestone(prodList, "m-5-1", { skip: true, currentDate: fixedToday }),
    ).toThrowError(BadRequestError);

    // 2026-12-09 23:59 +08:00 尚未到達 12/10 00:00 -> 維持 5-1 進行中
    const beforeMidnight = new Date("2026-12-09T23:59:59+08:00");
    const notYet = ScheduleEngine.applyDueProductionTransition(prodList, { currentDate: beforeMidnight });
    expect(notYet.transitioned).toBe(false);
    expect(notYet.milestones.find((m) => m.stageCode === "5-1")?.status).toBe("IN_PROGRESS");

    // 2026-12-10 00:00 +08:00 換日到達 -> 自動完成 5-1 並啟動 5-2（保留 5-2 獨立預定完成日 12/12）
    const atMidnight = new Date("2026-12-10T00:00:00+08:00");
    mockTx.projectMilestone.findMany.mockResolvedValueOnce(toDbRows(prodList));

    const settled = await MilestoneService.settleSingleProjectDueProduction(
      "proj-prod-1",
      prodList,
      atMidnight,
      "user-rep",
    );

    expect(settled.transitioned).toBe(true);
    expect(settled.newCurrentStage).toBe("PROD_SHIP");
    const m51 = settled.milestones.find((m) => m.stageCode === "5-1")!;
    const m52 = settled.milestones.find((m) => m.stageCode === "5-2")!;
    expect(m51.status).toBe("COMPLETED");
    expect(m51.actualDueDate).toBe("2026-12-10");
    expect(m52.status).toBe("IN_PROGRESS");
    expect(m52.plannedDueDate).toBe("2026-12-12");

    // 為 5-2 出貨派發待辦任務
    expect(mockTx.salesTask.upsert).toHaveBeenCalledWith(
      expect.objectContaining({
        where: { milestoneId: "m-5-2" },
        create: expect.objectContaining({
          subject: "出貨",
          assignedToId: "user-asst",
        }),
      }),
    );
  });

  it("4-5 對圖推進至 5-1 生產時不派發 5-1 手動待辦任務", async () => {
    const list = buildMilestonesAtStage("4-5", {
      "5-1": { plannedDueDate: "2026-12-13" },
      "5-2": { plannedDueDate: "2026-12-14" },
    });
    mockTx.projectMilestone.findMany.mockResolvedValueOnce(toDbRows(list));

    const res = await MilestoneService.advanceMilestone("proj-prod-1", "m-4-5", {
      shippingDate: "2099-12-20",
    });

    expect(res.updatedMilestones.find((m) => m.stageCode === "5-1")?.status).toBe("IN_PROGRESS");
    // 5-1 不應建立 salesTask，而應清理未完成任務
    expect(mockTx.salesTask.upsert).not.toHaveBeenCalled();
    expect(mockTx.salesTask.deleteMany).toHaveBeenCalledWith({
      where: { milestoneId: "m-5-1", isCompleted: false },
    });
  });

  it("回退邊界：生產中回退對圖、出貨進行中跨過生產直接回退對圖、出貨完成後保留先回退至出貨空間", async () => {
    // 1. 禁止單獨回退 5-1 生產
    const inShipList = buildMilestonesAtStage("5-2", {
      "4-5": { plannedDueDate: "2099-12-05", actualDueDate: "2026-12-01" },
      "5-1": { plannedDueDate: "2026-12-10", actualDueDate: "2026-12-10" },
      "5-2": { plannedDueDate: "2026-12-12" },
    });
    mockTx.projectMilestone.findMany.mockResolvedValueOnce(toDbRows(inShipList));
    await expect(MilestoneService.rollbackMilestone("proj-prod-1", "m-5-1")).rejects.toThrowError(
      BadRequestError,
    );

    // 2. 處於 5-2 出貨進行中時，可直接回退至 4-5 對圖（將 5-1 與 5-2 一併重置為 PENDING）
    mockTx.projectMilestone.findMany.mockResolvedValueOnce(toDbRows(inShipList));
    const rolledTo45 = await MilestoneService.rollbackMilestone("proj-prod-1", "m-4-5");
    expect(rolledTo45.find((m) => m.stageCode === "4-5")?.status).toBe("IN_PROGRESS");
    expect(rolledTo45.find((m) => m.stageCode === "5-1")?.status).toBe("PENDING");
    expect(rolledTo45.find((m) => m.stageCode === "5-1")?.actualDueDate).toBeNull();
    expect(rolledTo45.find((m) => m.stageCode === "5-2")?.status).toBe("PENDING");

    // 3. 當 5-2 出貨已完成（進入 6-1 進場安裝）時：
    //    - 禁止直接跳過已完成的 5-2 回退至 4-5
    //    - 允許先回退至 5-2 出貨（保留出貨完成後可回退的空間）
    const inInstallList = buildMilestonesAtStage("6-1", {
      "5-1": { plannedDueDate: "2026-12-10", actualDueDate: "2026-12-10" },
      "5-2": { plannedDueDate: "2099-12-12", actualDueDate: "2026-12-12" },
      "6-1": { plannedDueDate: "2026-12-20" },
    });
    mockTx.projectMilestone.findMany.mockResolvedValueOnce(toDbRows(inInstallList));
    await expect(MilestoneService.rollbackMilestone("proj-prod-1", "m-4-5")).rejects.toThrowError(
      ConflictError,
    );

    mockTx.projectMilestone.findMany.mockResolvedValueOnce(toDbRows(inInstallList));
    const rolledTo52 = await MilestoneService.rollbackMilestone("proj-prod-1", "m-5-2");
    expect(rolledTo52.find((m) => m.stageCode === "5-2")?.status).toBe("IN_PROGRESS");
    expect(rolledTo52.find((m) => m.stageCode === "5-2")?.actualDueDate).toBeNull();
    expect(rolledTo52.find((m) => m.stageCode === "5-1")?.status).toBe("COMPLETED");
    expect(rolledTo52.find((m) => m.stageCode === "6-1")?.status).toBe("PENDING");
    expect(rolledTo52.find((m) => m.stageCode === "6-1")?.plannedDueDate).toBe("2026-12-20");
  });

  it("固定工序鎖定：禁止拖曳對調 4-5 對圖、5-1 生產、5-2 出貨之順序", async () => {
    mockTx.projectMilestone.findMany.mockResolvedValueOnce([
      { id: "m-44", stageCode: "4-4", phase: "PRE_PROD", stageOrder: 17, status: MilestoneStatus.PENDING, plannedDueDate: null },
      { id: "m-45", stageCode: "4-5", phase: "PRE_PROD", stageOrder: 18, status: MilestoneStatus.PENDING, plannedDueDate: null },
      { id: "m-51", stageCode: "5-1", phase: "PROD_SHIP", stageOrder: 19, status: MilestoneStatus.PENDING, plannedDueDate: null },
      { id: "m-52", stageCode: "5-2", phase: "PROD_SHIP", stageOrder: 20, status: MilestoneStatus.PENDING, plannedDueDate: null },
    ]);

    await expect(
      MilestoneService.reorderMilestones("proj-prod-1", ["m-45", "m-44", "m-51", "m-52"]),
    ).rejects.toThrowError(ConflictError);

    mockTx.projectMilestone.findMany.mockResolvedValueOnce([
      { id: "m-44", stageCode: "4-4", phase: "PRE_PROD", stageOrder: 17, status: MilestoneStatus.PENDING, plannedDueDate: null },
      { id: "m-45", stageCode: "4-5", phase: "PRE_PROD", stageOrder: 18, status: MilestoneStatus.PENDING, plannedDueDate: null },
      { id: "m-51", stageCode: "5-1", phase: "PROD_SHIP", stageOrder: 19, status: MilestoneStatus.PENDING, plannedDueDate: null },
      { id: "m-52", stageCode: "5-2", phase: "PROD_SHIP", stageOrder: 20, status: MilestoneStatus.PENDING, plannedDueDate: null },
    ]);

    await expect(
      MilestoneService.reorderMilestones("proj-prod-1", ["m-44", "m-45", "m-52", "m-51"]),
    ).rejects.toThrowError(ConflictError);
  });

  it("API 路由安全與防呆：驗證 4-5 缺預定出貨日、5-1 手動完成/清空預定出貨日/歷次實際日皆回傳 400", async () => {
    mockGetUserFromRequest.mockResolvedValue({ id: "user-rep", role: "SALES", name: "王業務" });

    // 1. 4-5 對圖未填預定出貨日 -> 400
    const at45 = buildMilestonesAtStage("4-5", {
      "4-5": { plannedDueDate: "2099-12-05" },
      "5-1": { plannedDueDate: "2099-12-17" },
    });
    vi.mocked(prisma.project.findUnique).mockResolvedValueOnce(mockProjectRecord(at45, "PRE_PROD") as any);
    const reqMissingShip = new NextRequest("http://localhost/api/projects/proj-prod-1/milestones", {
      method: "PUT",
      body: JSON.stringify({ action: "advance", milestoneId: "m-4-5" }),
    });
    const resMissingShip = await putProjectMilestones(reqMissingShip, { params: { id: "proj-prod-1" } });
    expect(resMissingShip.status).toBe(400);

    // 2. 5-1 生產進行中企圖呼叫 advance -> 400
    const at51 = buildMilestonesAtStage("5-1", {
      "5-1": { plannedDueDate: "2099-12-20" },
    });
    vi.mocked(prisma.project.findUnique).mockResolvedValueOnce(mockProjectRecord(at51, "PROD_SHIP") as any);
    const reqAdv51 = new NextRequest("http://localhost/api/projects/proj-prod-1/milestones", {
      method: "PUT",
      body: JSON.stringify({ action: "advance", milestoneId: "m-5-1" }),
    });
    const resAdv51 = await putProjectMilestones(reqAdv51, { params: { id: "proj-prod-1" } });
    expect(resAdv51.status).toBe(400);

    // 3. 5-1 生產進行中企圖透過鉛筆編輯清空預定出貨日 -> 400
    vi.mocked(prisma.project.findUnique).mockResolvedValueOnce(mockProjectRecord(at51, "PROD_SHIP") as any);
    const reqClear51 = new NextRequest("http://localhost/api/projects/proj-prod-1/milestones", {
      method: "PUT",
      body: JSON.stringify({ milestoneId: "m-5-1", updates: { plannedDueDate: null } }),
    });
    const resClear51 = await putProjectMilestones(reqClear51, { params: { id: "proj-prod-1" } });
    expect(resClear51.status).toBe(400);

    // 4. 5-1 生產歷次紀錄企圖傳入 actualDueDate -> 400
    vi.mocked(prisma.project.findUnique).mockResolvedValueOnce({
      id: "proj-prod-1",
      salesRepId: "user-rep",
      salesAssistantId: null,
      customer: { salesRepId: "user-rep" },
      milestones: [],
      tasks: [],
    } as any);
    vi.mocked(prisma.projectMilestone.findFirst).mockResolvedValueOnce({ stageCode: "5-1" } as any);
    const reqRec51 = new NextRequest("http://localhost/api/projects/proj-prod-1/milestones/records", {
      method: "POST",
      body: JSON.stringify({
        milestoneId: "m-5-1",
        plannedDueDate: "2099-12-25",
        actualDueDate: "2099-12-25",
      }),
    });
    const resRec51 = await postMilestoneRecords(reqRec51, { params: { id: "proj-prod-1" } });
    expect(resRec51.status).toBe(400);
  });
});
