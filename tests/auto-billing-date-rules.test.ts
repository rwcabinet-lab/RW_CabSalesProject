import { describe, it, expect, vi, beforeEach } from "vitest";
import { MilestoneStatus, TaskPriority } from "@prisma/client";
import {
  STANDARD_MILESTONE_STAGE_CODES,
  STAGE_CODE_TO_PHASE,
} from "@/lib/constants";
import type { ProjectMilestoneItem } from "@/lib/constants";

const { mockTx } = vi.hoisted(() => ({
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
}));

vi.mock("@/lib/prisma", () => ({
  prisma: {
    appConfig: {
      findUnique: vi.fn(),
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

import { prisma } from "@/lib/prisma";
import { MilestoneService } from "@/lib/services/milestone-service";
import { TaskService } from "@/lib/services/task-service";
import { ScheduleEngine } from "@/lib/schedule-engine";

function buildMilestones(
  activeCode: string,
  overrides: Partial<Record<string, Partial<ProjectMilestoneItem>>> = {},
): ProjectMilestoneItem[] {
  const activeIdx = STANDARD_MILESTONE_STAGE_CODES.indexOf(activeCode as any);
  return STANDARD_MILESTONE_STAGE_CODES.map((code, idx) => {
    const status =
      idx < activeIdx ? "COMPLETED" : idx === activeIdx ? "IN_PROGRESS" : "PENDING";
    const base: ProjectMilestoneItem = {
      id: `m-${code}`,
      projectId: "proj-auto-billing",
      stageCode: code,
      phase: STAGE_CODE_TO_PHASE[code],
      stageOrder: idx + 1,
      status,
      priority: "MEDIUM",
      plannedDueDate: null,
      actualDueDate: idx < activeIdx ? "2099-01-01" : null,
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
    assignedTo: { name: "王業務" },
    salesTask: null,
  }));
}

describe("立帳日自動推算、7-1 同步平移與回退清除規則", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockTx.$queryRaw.mockResolvedValue([{ id: "proj-auto-billing" }]);
    mockTx.$executeRaw.mockResolvedValue(1);
    mockTx.project.findUnique.mockResolvedValue({ salesRepId: "user-rep", expectedDate: new Date("2099-01-10T00:00:00.000Z") });
    mockTx.project.update.mockResolvedValue({});
    mockTx.projectMilestone.update.mockImplementation(async ({ where, data }: any) => ({
      id: where.id,
      plannedDueDate: data.plannedDueDate ?? null,
      actualDueDate: data.actualDueDate ?? null,
      status: data.status ?? MilestoneStatus.IN_PROGRESS,
      priority: data.priority ?? TaskPriority.MEDIUM,
      assignedToId: data.assignedToId ?? "user-rep",
      assignedTo: { name: "王業務" },
      attachments: data.attachments ?? null,
      notes: data.notes ?? null,
    }));
    mockTx.projectMilestone.updateMany.mockResolvedValue({ count: 1 });
    mockTx.salesTask.findMany.mockResolvedValue([]);
    mockTx.salesTask.upsert.mockResolvedValue({});
    mockTx.salesTask.update.mockResolvedValue({});
    mockTx.salesTask.updateMany.mockResolvedValue({ count: 1 });
    mockTx.salesTask.deleteMany.mockResolvedValue({ count: 1 });
    vi.mocked(prisma.project.update).mockResolvedValue({} as any);
  });

  it("完成 6-5 提交成果驗收時（當月 5 日含前 ➔ 當月 15 日；5 日後 ➔ 次月 15 日），強制覆寫原本手填的 7-2 立帳日", async () => {
    const listBefore5 = buildMilestones("6-5", {
      "6-5": { plannedDueDate: "2026-12-20" },
      "7-2": { plannedDueDate: "2027-02-28" }, // 原手填立帳日
    });
    mockTx.projectMilestone.findMany.mockResolvedValueOnce(toDbRows(listBefore5));

    const resBefore5 = await MilestoneService.advanceMilestone("proj-auto-billing", "m-6-5", {
      completedDate: "2026-12-05",
    });
    expect(resBefore5.updatedMilestones.find((m) => m.stageCode === "7-2")?.plannedDueDate).toBe("2026-12-15");
    expect(mockTx.projectMilestone.update).toHaveBeenCalledWith(
      expect.objectContaining({
        where: { id: "m-7-2" },
        data: expect.objectContaining({
          plannedDueDate: new Date("2026-12-15T00:00:00.000Z"),
        }),
      }),
    );

    vi.clearAllMocks();
    mockTx.$queryRaw.mockResolvedValue([{ id: "proj-auto-billing" }]);
    mockTx.project.findUnique.mockResolvedValue({ salesRepId: "user-rep" });
    mockTx.project.update.mockResolvedValue({});
    mockTx.projectMilestone.update.mockResolvedValue({});
    mockTx.salesTask.upsert.mockResolvedValue({});
    mockTx.salesTask.updateMany.mockResolvedValue({ count: 1 });

    const listAfter5 = buildMilestones("6-5", {
      "6-5": { plannedDueDate: "2026-12-04" },
      "7-2": { plannedDueDate: "2026-12-15" },
    });
    mockTx.projectMilestone.findMany.mockResolvedValueOnce(toDbRows(listAfter5));

    const resAfter5 = await MilestoneService.advanceMilestone("proj-auto-billing", "m-6-5", {
      completedDate: "2026-12-06",
    });
    expect(resAfter5.updatedMilestones.find((m) => m.stageCode === "7-2")?.plannedDueDate).toBe("2027-01-15");
  });

  it("透過待辦任務勾選完成 6-5 時，同步依 5 日/15 日規則設定 7-2 立帳日", async () => {
    const list = buildMilestones("6-5", {
      "6-5": { plannedDueDate: "2026-12-02" },
      "7-2": { plannedDueDate: null },
    });
    mockTx.projectMilestone.findMany.mockResolvedValueOnce(toDbRows(list));

    await TaskService.toggleTaskComplete(
      "task-6-5",
      true,
      "業主已驗收簽章",
      "2026-12-08",
      { id: "task-6-5", projectId: "proj-auto-billing", milestoneId: "m-6-5", isCompleted: false },
      { id: "proj-auto-billing", currentStage: "INSTALL" } as any,
      list,
    );

    expect(mockTx.projectMilestone.update).toHaveBeenCalledWith(
      expect.objectContaining({
        where: { id: "m-7-2" },
        data: expect.objectContaining({
          plannedDueDate: new Date("2027-01-15T00:00:00.000Z"),
        }),
      }),
    );
  });

  it("若 7-2 立帳已完成鎖定，完成 6-5 不得覆寫既有已鎖定立帳日", () => {
    const list = buildMilestones("6-5", {
      "7-2": { status: "COMPLETED", plannedDueDate: "2026-11-15", actualDueDate: "2026-11-18" },
    });
    const res = ScheduleEngine.advanceMilestone(list, "m-6-5", {
      completedDate: "2026-12-08",
    });
    const m72 = res.updatedMilestones.find((m) => m.stageCode === "7-2")!;
    expect(m72.plannedDueDate).toBe("2026-11-15");
    expect(m72.actualDueDate).toBe("2026-11-18");
  });

  it("編輯 6-2 並勾選後續日期同步平移時，平移範圍延伸至 7-1 加減帳，並依新 6-5 預定日預排 7-2 立帳日", async () => {
    const list = buildMilestones("6-2", {
      "6-1": { status: "COMPLETED", plannedDueDate: "2099-01-10", actualDueDate: "2099-01-10" },
      "6-2": { plannedDueDate: "2099-01-13" },
      "6-3": { plannedDueDate: "2099-01-15" },
      "6-4": { plannedDueDate: "2099-01-17" },
      "6-5": { plannedDueDate: "2099-01-19" },
      "7-1": { plannedDueDate: "2099-01-22" },
      "7-2": { plannedDueDate: "2099-02-15" },
    });
    mockTx.projectMilestone.findMany.mockResolvedValueOnce(toDbRows(list));

    // 將 6-2 從 2099-01-13 往後延 17 天到 2099-01-30：
    // 6-5 從 2099-01-19 延後 17 天 ➔ 2099-02-05 (<=5日 ➔ 2099-02-15)
    // 再試延後 18 天到 2099-01-31：6-5 變為 2099-02-06 (>5日 ➔ 2099-03-15)，7-1 變為 2099-02-09
    const updated = await MilestoneService.updateMilestone(
      "proj-auto-billing",
      "m-6-2",
      { plannedDueDate: "2099-01-31" },
      list,
      undefined,
      true,
    );

    expect(updated.allMilestones.find((m) => m.stageCode === "6-5")?.plannedDueDate).toBe("2099-02-06");
    expect(updated.allMilestones.find((m) => m.stageCode === "7-1")?.plannedDueDate).toBe("2099-02-09");
    expect(updated.allMilestones.find((m) => m.stageCode === "7-2")?.plannedDueDate).toBe("2099-03-15");
  });

  it("人員直接編輯 7-2 立帳預定日時，允許手動微調且不覆寫", async () => {
    const list = buildMilestones("7-2", {
      "6-5": { status: "COMPLETED", plannedDueDate: "2099-01-05", actualDueDate: "2099-01-05" },
      "7-1": { status: "COMPLETED", plannedDueDate: "2099-01-08", actualDueDate: "2099-01-08" },
      "7-2": { plannedDueDate: "2099-01-15" },
    });
    mockTx.projectMilestone.findMany.mockResolvedValueOnce(toDbRows(list));

    const updated = await MilestoneService.updateMilestone(
      "proj-auto-billing",
      "m-7-2",
      { plannedDueDate: "2099-01-16" },
      list,
      undefined,
      true,
    );

    expect(updated.milestone.plannedDueDate).toBe("2099-01-16");
    expect(updated.allMilestones.find((m) => m.stageCode === "7-2")?.plannedDueDate).toBe("2099-01-16");
  });

  it("執行回退退回至 6-5 提交成果驗收時，應一併清除自動設定的 7-2 預定立帳日", async () => {
    const list = buildMilestones("7-1", {
      "6-5": { plannedDueDate: "2099-01-05", actualDueDate: "2099-01-05" },
      "7-1": { plannedDueDate: "2099-01-08" },
      "7-2": { plannedDueDate: "2099-01-15" },
    });
    mockTx.projectMilestone.findMany.mockResolvedValueOnce(toDbRows(list));

    const rolled = await MilestoneService.rollbackMilestone("proj-auto-billing", "m-6-5");
    expect(rolled.find((m) => m.stageCode === "6-5")?.status).toBe("IN_PROGRESS");
    expect(rolled.find((m) => m.stageCode === "7-2")?.plannedDueDate).toBeNull();
    expect(mockTx.projectMilestone.update).toHaveBeenCalledWith(
      expect.objectContaining({
        where: { id: "m-7-2" },
        data: expect.objectContaining({
          status: MilestoneStatus.PENDING,
          plannedDueDate: null,
        }),
      }),
    );
  });

  it("清空 6-1 進場日時，應同步清空未完成的 6-1~6-5、7-1 與 7-2 預定立帳日", () => {
    const list = buildMilestones("6-1", {
      "6-1": { plannedDueDate: "2099-01-15" },
      "6-2": { plannedDueDate: "2099-01-18" },
      "6-3": { plannedDueDate: "2099-01-20" },
      "6-4": { plannedDueDate: "2099-01-22" },
      "6-5": { plannedDueDate: "2099-01-24" },
      "7-1": { plannedDueDate: "2099-01-27" },
      "7-2": { plannedDueDate: "2099-02-15" },
    });

    const cleared = ScheduleEngine.applyInstallDateToMilestones(list, null);
    for (const code of ["6-1", "6-2", "6-3", "6-4", "6-5", "7-1", "7-2"]) {
      expect(cleared.find((m) => m.stageCode === code)?.plannedDueDate).toBeNull();
    }
  });
});
