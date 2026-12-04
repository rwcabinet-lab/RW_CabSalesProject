import { NextRequest, NextResponse } from "next/server";
import { DataService } from "@/lib/data-service";
import { ScheduleEngine } from "@/lib/schedule-engine";
import { canUserAccessPath, getUserFromRequest } from "@/lib/access-control";
import { handleApiError } from "@/lib/errors";
import { rollupParentProjectFields } from "@/lib/project-rollup";
import { prisma } from "@/lib/prisma";

export const dynamic = "force-dynamic";

export async function GET(req: NextRequest) {
  try {
    const user = await getUserFromRequest(req);
    if (!user) {
      return NextResponse.json({ error: "請先登入" }, { status: 401 });
    }
    if (!(await canUserAccessPath(user.id, "/api/views/data", "GET"))) {
      return NextResponse.json({ error: "目前層級無權存取視覺時程" }, { status: 403 });
    }

    const isSalesRep = user.role === "SALES";
    const salesScopeWhere = {
      OR: [
        { salesRepId: user.id },
        { salesAssistantId: user.id },
        { milestones: { some: { assignedToId: user.id } } },
        { tasks: { some: { assignedToId: user.id } } },
      ],
    };

    // 1. 並行取得專案與登入使用者清單（一般業務僅撈取本人相關案場）
    const [initialProjects, users] = await Promise.all([
      DataService.getProjects(isSalesRep ? { where: salesScopeWhere } : undefined),
      DataService.getLoginUsers(),
    ]);

    let projects = initialProjects;
    if (isSalesRep && initialProjects.length > 0) {
      const matchedParentIdsWithPhases = new Set(
        initialProjects.map((p) => p.parentId).filter((id): id is string => Boolean(id)),
      );
      const matchedIds = new Set(initialProjects.map((p) => p.id));
      const missingParentIds = Array.from(matchedParentIdsWithPhases).filter(
        (pid) => !matchedIds.has(pid),
      );
      const topLevelMatchedIds = initialProjects
        .filter((p) => !p.parentId)
        .map((p) => p.id);

      const [extraParents, dbChildParents] = await Promise.all([
        missingParentIds.length > 0
          ? DataService.getProjects({ where: { id: { in: missingParentIds } } })
          : Promise.resolve([]),
        topLevelMatchedIds.length > 0
          ? prisma.project.findMany({
              where: { parentId: { in: topLevelMatchedIds } },
              select: { parentId: true },
              distinct: ["parentId"],
            })
          : Promise.resolve([]),
      ]);

      const parentsWithAnyDbPhases = new Set(
        dbChildParents.map((r) => r.parentId).filter((id): id is string => Boolean(id)),
      );

      // 僅保留單期案、有可見子分期的母案容器與本人相關之子分期，避免外洩他人的子分期或產生空白幽靈母案
      projects = [
        ...initialProjects.filter(
          (p) =>
            Boolean(p.parentId) ||
            !parentsWithAnyDbPhases.has(p.id) ||
            matchedParentIdsWithPhases.has(p.id),
        ),
        ...extraParents,
      ];
    }

    const projectIds = projects.map((p) => p.id);

    // 2. 僅針對可視專案批次查詢里程碑與關聯待辦，避免全表無限制掃描
    const [milestonesByProject, rawTasks] =
      projectIds.length > 0
        ? await Promise.all([
            DataService.getMilestonesByProjectIds(projectIds),
            DataService.getTasks({ projectIds }),
          ])
        : [{} as Awaited<ReturnType<typeof DataService.getMilestonesByProjectIds>>, []];

    const ownOrAssistedProjectIds = new Set(
      projects
        .filter((p) => p.salesRepId === user.id || p.salesAssistantId === user.id)
        .map((p) => p.id),
    );
    const tasks = isSalesRep
      ? rawTasks.filter(
          (t) => ownOrAssistedProjectIds.has(t.projectId) || t.assignedToId === user.id,
        )
      : rawTasks;

    const allAssignableStaff = users
      .filter((u): u is typeof u & { role: "SALES_MANAGER" | "SALES" | "ASSISTANT" | "SITE_ENGINEER" } =>
        u.role === "SALES_MANAGER" || u.role === "SALES" || u.role === "ASSISTANT" || u.role === "SITE_ENGINEER"
      )
      .map(({ id, name, role }) => ({ id, name, role }));

    const staff = isSalesRep
      ? (() => {
          const visibleStaffIds = new Set<string>([user.id]);
          for (const p of projects) {
            if (p.salesRepId) visibleStaffIds.add(p.salesRepId);
            if (p.salesAssistantId) visibleStaffIds.add(p.salesAssistantId);
            for (const m of milestonesByProject[p.id] || []) {
              if (m.assignedToId) visibleStaffIds.add(m.assignedToId);
            }
          }
          for (const t of tasks) {
            if (t.assignedToId) visibleStaffIds.add(t.assignedToId);
          }
          return allAssignableStaff.filter((s) => visibleStaffIds.has(s.id));
        })()
      : allAssignableStaff;

    const now = new Date();
    const projectsWithMilestones = projects.map((p) => {
      const milestones = milestonesByProject[p.id] || [];
      const { milestones: evaluatedMilestones, isDelayed: evaluatedDelayed } =
        ScheduleEngine.evaluateMilestones(milestones, now, p.currentStage === "LOST");

      const milestonesWithLights = evaluatedMilestones.map((m) => ({
        ...m,
        trafficLight: ScheduleEngine.getTrafficLight(m, now, p.currentStage === "LOST"),
      }));

      const isClosed = ScheduleEngine.isProjectClosed(p, evaluatedMilestones);
      const isDelayed =
        p.currentStage === "LOST" || isClosed
          ? false
          : evaluatedDelayed || ScheduleEngine.isProjectDelayed(p, evaluatedMilestones, now);

      const activeMilestone =
        p.currentStage === "LOST"
          ? null
          : p.currentStage === "WRAP_UP"
            ? milestonesWithLights.find((m) => m.stageCode === "X-1")
            : milestonesWithLights.find((m) => m.status === "OVERDUE") ||
              milestonesWithLights.find((m) => m.status === "IN_PROGRESS") ||
              milestonesWithLights.find((m) => m.status === "PENDING") ||
              milestonesWithLights[milestonesWithLights.length - 1];

      const trafficLight =
        p.currentStage === "LOST"
          ? { color: "GRAY" as const, label: "流標", daysDiff: 0 }
          : isClosed
            ? { color: "GRAY" as const, label: "已結案", daysDiff: 0 }
            : activeMilestone
              ? ScheduleEngine.getTrafficLight(activeMilestone, now, false)
              : { color: "GREEN" as const, label: "正常", daysDiff: 0 };

      return {
        ...p,
        isDelayed,
        isClosed,
        trafficLight,
        milestones: milestonesWithLights,
      };
    });

    const phasesByParent = new Map<string, typeof projectsWithMilestones>();
    for (const p of projectsWithMilestones) {
      if (p.parentId) {
        const list = phasesByParent.get(p.parentId) || [];
        list.push(p);
        phasesByParent.set(p.parentId, list);
      }
    }

    const hierarchicalProjects = projectsWithMilestones
      .filter((p) => !p.parentId)
      .map((parent) => {
        const childPhases = phasesByParent.get(parent.id) || [];
        childPhases.sort((a, b) => (a.phaseNumber || 0) - (b.phaseNumber || 0));
        if (childPhases.length > 0) {
          const rolled = rollupParentProjectFields(
            parent,
            childPhases.map((c) => ({
              ...c,
              isClosed: ScheduleEngine.isProjectClosed(c, c.milestones),
            })),
          );
          return {
            ...parent,
            quoteAmount: rolled.quoteAmount,
            totalAmount: rolled.totalAmount,
            cost: rolled.cost,
            unitCount: rolled.unitCount,
            expectedDate: rolled.expectedDate || undefined,
            billingDate: rolled.billingDate || undefined,
            isBillingCompleted: rolled.isBillingCompleted,
            isDelayed: rolled.isDelayed,
            isClosed: rolled.isClosed,
            trafficLight: rolled.trafficLight,
            currentStage: rolled.currentStage,
            phases: childPhases,
          };
        }
        return {
          ...parent,
          phases: childPhases,
        };
      });

    return NextResponse.json({
      projects: hierarchicalProjects,
      tasks,
      staff,
    });
  } catch (error) {
    return handleApiError(error, "無法取得可視化資料");
  }
}
