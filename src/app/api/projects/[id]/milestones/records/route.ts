import { NextRequest, NextResponse } from "next/server";
import { DataService } from "@/lib/data-service";
import { canUserAccessPath, canUserAccessProject, getUserFromRequest } from "@/lib/access-control";
import { QUOTE_STAGE_CODES } from "@/lib/constants";
import { handleApiError } from "@/lib/errors";
import { prisma } from "@/lib/prisma";

export async function GET(
  req: NextRequest,
  { params }: { params: { id: string } }
) {
  try {
    const user = await getUserFromRequest(req);
    if (!user) {
      return NextResponse.json({ error: "請先登入" }, { status: 401 });
    }
    if (!(await canUserAccessPath(user.id, "/api/projects", req.method))) {
      return NextResponse.json({ error: "目前層級無權存取案場與里程碑資料" }, { status: 403 });
    }

    const access = await canUserAccessProject(user, params.id);
    if (!access.exists) {
      return NextResponse.json({ error: "找不到此案場" }, { status: 404 });
    }
    if (!access.allowed) {
      return NextResponse.json({ error: "您無權存取此案場里程碑紀錄" }, { status: 403 });
    }

    const milestoneId = req.nextUrl.searchParams.get("milestoneId");
    if (!milestoneId) {
      return NextResponse.json({ error: "缺少 milestoneId" }, { status: 400 });
    }
    const stageCode = await DataService.getMilestoneStageCode(params.id, milestoneId);
    if (!stageCode) {
      return NextResponse.json({ error: "找不到此里程碑" }, { status: 404 });
    }
    const records = await DataService.getMilestoneRecords(milestoneId);
    return NextResponse.json(records);
  } catch (err) {
    return handleApiError(err, "讀取紀錄失敗");
  }
}

export async function POST(
  req: NextRequest,
  { params }: { params: { id: string } }
) {
  try {
    const user = await getUserFromRequest(req);
    if (!user) {
      return NextResponse.json({ error: "請先登入" }, { status: 401 });
    }
    if (!(await canUserAccessPath(user.id, "/api/projects", req.method))) {
      return NextResponse.json({ error: "目前層級無權存取案場與里程碑資料" }, { status: 403 });
    }

    const access = await canUserAccessProject(user, params.id);
    if (!access.exists) {
      return NextResponse.json({ error: "找不到此案場" }, { status: 404 });
    }
    if (!access.allowed) {
      return NextResponse.json({ error: "您無權新增此案場里程碑紀錄" }, { status: 403 });
    }

    const body = await req.json();
    const { milestoneId, plannedDueDate, actualDueDate, amount, notes, assignedToId } = body;
    if (typeof milestoneId !== "string" || !milestoneId) {
      return NextResponse.json({ error: "缺少 milestoneId" }, { status: 400 });
    }
    const stageCode = await DataService.getMilestoneStageCode(params.id, milestoneId);
    if (!stageCode) return NextResponse.json({ error: "找不到此里程碑" }, { status: 404 });
    if (stageCode === "5-1" && actualDueDate !== undefined && actualDueDate !== "") {
      return NextResponse.json({ error: "「生產」項目歷次紀錄不支援手動填寫實際完成日" }, { status: 400 });
    }
    if (amount !== undefined && amount !== "" && !QUOTE_STAGE_CODES.has(stageCode)) {
      return NextResponse.json({ error: "只有報價相關進度可填寫報價金額" }, { status: 400 });
    }
    if (amount !== undefined && amount !== "" && (typeof amount !== "number" || !Number.isFinite(amount) || amount < 0)) {
      return NextResponse.json({ error: "報價金額格式無效" }, { status: 400 });
    }
    if (
      (plannedDueDate !== undefined && plannedDueDate !== "" && typeof plannedDueDate !== "string") ||
      (actualDueDate !== undefined && actualDueDate !== "" && typeof actualDueDate !== "string") ||
      (notes !== undefined && typeof notes !== "string") ||
      (assignedToId !== undefined && assignedToId !== null && typeof assignedToId !== "string")
    ) {
      return NextResponse.json({ error: "歷次紀錄欄位格式無效" }, { status: 400 });
    }
    if (assignedToId) {
      const assignee = await DataService.getUserById(assignedToId);
      if (!assignee || assignee.role === "ADMIN" || assignee.role === "LEVEL_MANAGER") {
        return NextResponse.json({ error: "負責人員不可為管理者或理級主管" }, { status: 400 });
      }
    }
    const record = await DataService.addMilestoneRecord(milestoneId, {
      plannedDueDate,
      actualDueDate,
      amount: amount !== undefined && amount !== "" ? amount : undefined,
      notes,
      assignedToId: assignedToId || undefined,
    });
    return NextResponse.json({ success: true, record });
  } catch (err) {
    return handleApiError(err, "新增紀錄失敗");
  }
}

export async function DELETE(
  req: NextRequest,
  { params }: { params: { id: string } }
) {
  try {
    const user = await getUserFromRequest(req);
    if (!user) {
      return NextResponse.json({ error: "請先登入" }, { status: 401 });
    }
    if (!(await canUserAccessPath(user.id, "/api/projects", req.method))) {
      return NextResponse.json({ error: "目前層級無權存取案場與里程碑資料" }, { status: 403 });
    }

    const access = await canUserAccessProject(user, params.id);
    if (!access.exists) {
      return NextResponse.json({ error: "找不到此案場" }, { status: 404 });
    }
    if (!access.allowed) {
      return NextResponse.json({ error: "您無權刪除此案場里程碑紀錄" }, { status: 403 });
    }

    const body = await req.json();
    const { recordId } = body;
    if (typeof recordId !== "string" || !recordId) {
      return NextResponse.json({ error: "缺少 recordId" }, { status: 400 });
    }
    const ownedRecord = await prisma.milestoneRecord.findFirst({
      where: { id: recordId, milestone: { projectId: params.id } },
      select: { id: true },
    });
    if (!ownedRecord) {
      return NextResponse.json({ error: "找不到此里程碑紀錄" }, { status: 404 });
    }
    await DataService.deleteMilestoneRecord(recordId);
    return NextResponse.json({ success: true });
  } catch (err) {
    return handleApiError(err, "刪除紀錄失敗");
  }
}
