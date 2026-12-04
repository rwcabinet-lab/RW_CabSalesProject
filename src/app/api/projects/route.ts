import { NextRequest, NextResponse } from "next/server";
import { DataService } from "@/lib/data-service";
import { canUserAccessPath, getUserFromRequest } from "@/lib/access-control";
import { parseInstallDaysInput } from "@/lib/constants";
import { handleApiError } from "@/lib/errors";
import { prisma } from "@/lib/prisma";

// GET /api/projects — 主管取得所有案場，業務與業助僅取得相關案場
export async function GET(req: NextRequest) {
  try {
    const user = await getUserFromRequest(req);
    if (!user) {
      return NextResponse.json({ error: "請先登入" }, { status: 401 });
    }
    if (!(await canUserAccessPath(user.id, "/api/projects", "GET"))) {
      return NextResponse.json({ error: "目前層級無權查閱案場清單" }, { status: 403 });
    }

    const filter =
      user.role === "SALES"
        ? {
            where: {
              salesRepId: user.id,
            },
          }
        : user.role === "ASSISTANT"
          ? {
              where: {
                OR: [
                  { salesRepId: user.id },
                  { salesAssistantId: user.id },
                  { customer: { salesRepId: user.id } },
                  { milestones: { some: { assignedToId: user.id } } },
                  { tasks: { some: { assignedToId: user.id } } },
                ],
              },
            }
          : undefined;

    // 輕量化下拉選單查詢：僅撈取 id 與 projectName，大幅縮短響應時間（從 1.1s 降至 <20ms）
    const fields = req.nextUrl.searchParams.get("fields");
    if (fields === "options") {
      const options = await prisma.project.findMany({
        ...(filter ? { where: filter.where } : {}),
        select: { id: true, projectName: true },
        orderBy: { projectName: "asc" },
      });
      return NextResponse.json(options);
    }

    const projects = await DataService.getProjects(filter);
    return NextResponse.json(projects);
  } catch (error) {
    return handleApiError(error, "無法取得案場清單");
  }
}

// 日期字串格式檢查 (YYYY-MM-DD)
function isValidDateOnly(value: string): boolean {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const date = new Date(`${value}T00:00:00.000Z`);
  return !Number.isNaN(date.getTime()) && date.toISOString().slice(0, 10) === value;
}

// POST /api/projects — 新增案場
export async function POST(req: NextRequest) {
  try {
    const user = await getUserFromRequest(req);
    if (!user) return NextResponse.json({ error: "請先登入" }, { status: 401 });
    if (!(await canUserAccessPath(user.id, "/api/projects", "POST"))) {
      return NextResponse.json({ error: "目前層級無權新增案場" }, { status: 403 });
    }

    const body = await req.json();
    const { projectName, customerId, siteAddress, siteCondition, expectedDate, installDays, billingDate, unitCount, cost, quoteAmount, salesRepId, startStageCode } = body;

    if (!projectName || !customerId || !siteAddress) {
      return NextResponse.json({ error: "案場名稱、關聯客戶、施工地址為必填欄位" }, { status: 400 });
    }
    let parsedInstallDays: number | undefined;
    if (installDays !== undefined) {
      const parsed = parseInstallDaysInput(installDays);
      if (!parsed.valid) {
        return NextResponse.json({ error: "安裝天數須為大於等於 1 的整數，不可留白" }, { status: 400 });
      }
      parsedInstallDays = parsed.value;
    }
    if (billingDate !== undefined && billingDate !== null && billingDate !== "") {
      if (typeof billingDate !== "string" || !isValidDateOnly(billingDate.slice(0, 10))) {
        return NextResponse.json({ error: "立帳日期格式無效" }, { status: 400 });
      }
    }

    const project = await DataService.addProject({
      projectName,
      customerId,
      siteAddress,
      siteCondition,
      expectedDate,
      installDays: parsedInstallDays,
      billingDate: typeof billingDate === "string" && billingDate.trim() ? billingDate.slice(0, 10) : undefined,
      unitCount: unitCount ? Number(unitCount) : undefined,
      cost: cost ? Number(cost) : undefined,
      quoteAmount: quoteAmount ? Number(quoteAmount) : undefined,
      salesRepId: salesRepId || undefined,
      startStageCode: typeof startStageCode === "string" ? startStageCode : undefined,
    });

    return NextResponse.json({ project }, { status: 201 });
  } catch (err) {
    return handleApiError(err, "新增案場失敗");
  }
}

// PATCH /api/projects — 修改案場資料
export async function PATCH(req: NextRequest) {
  try {
    const user = await getUserFromRequest(req);
    if (!user) return NextResponse.json({ error: "請先登入" }, { status: 401 });
    if (!(await canUserAccessPath(user.id, "/api/projects", "PATCH"))) {
      return NextResponse.json({ error: "目前層級無權修改案場" }, { status: 403 });
    }
    const isManager = ["ADMIN", "LEVEL_MANAGER", "SALES_MANAGER"].includes(user.role);

    const body = await req.json();
    const { id, ...data } = body;
    if (!id) return NextResponse.json({ error: "缺少 id" }, { status: 400 });

    if (data.installDays !== undefined) {
      const parsed = parseInstallDaysInput(data.installDays);
      if (!parsed.valid) {
        return NextResponse.json({ error: "安裝天數須為大於等於 1 的整數，不可留白" }, { status: 400 });
      }
      data.installDays = parsed.value;
    }

    if (data.expectedDate !== undefined && data.expectedDate !== null && data.expectedDate !== "") {
      if (typeof data.expectedDate !== "string" || !isValidDateOnly(data.expectedDate.slice(0, 10))) {
        return NextResponse.json({ error: "進場日期格式無效" }, { status: 400 });
      }
      data.expectedDate = data.expectedDate.slice(0, 10);
    } else if (data.expectedDate === "") {
      data.expectedDate = null;
    }

    if (data.billingDate !== undefined && data.billingDate !== null && data.billingDate !== "") {
      if (typeof data.billingDate !== "string" || !isValidDateOnly(data.billingDate.slice(0, 10))) {
        return NextResponse.json({ error: "立帳日期格式無效" }, { status: 400 });
      }
      data.billingDate = data.billingDate.slice(0, 10);
    } else if (data.billingDate === "") {
      data.billingDate = null;
    }

    if (data.siteCondition !== undefined) {
      if (data.siteCondition === null || data.siteCondition === "") {
        data.siteCondition = null;
      } else if (typeof data.siteCondition !== "string") {
        return NextResponse.json({ error: "現況說明格式無效" }, { status: 400 });
      } else {
        data.siteCondition = data.siteCondition.trim() || null;
      }
    }

    if (data.unitCount !== undefined) {
      if (data.unitCount === null || data.unitCount === "") {
        data.unitCount = null;
      } else {
        const parsedUnits = Number(data.unitCount);
        if (!Number.isInteger(parsedUnits) || parsedUnits < 0) {
          return NextResponse.json({ error: "戶數須為大於等於 0 的整數" }, { status: 400 });
        }
        data.unitCount = parsedUnits;
      }
    }

    if (data.cost !== undefined) {
      if (data.cost === null || data.cost === "") {
        data.cost = null;
      } else {
        const parsedCost = Number(data.cost);
        if (!Number.isFinite(parsedCost) || parsedCost < 0) {
          return NextResponse.json({ error: "成本金額格式無效，不可為負數" }, { status: 400 });
        }
        data.cost = Math.round(parsedCost);
      }
    }

    if (data.quoteAmount !== undefined) {
      if (data.quoteAmount === null || data.quoteAmount === "") {
        data.quoteAmount = null;
      } else {
        const parsedQuote = Number(data.quoteAmount);
        if (!Number.isFinite(parsedQuote) || parsedQuote < 0) {
          return NextResponse.json({ error: "報價金額格式無效，不可為負數" }, { status: 400 });
        }
        data.quoteAmount = Math.round(parsedQuote);
      }
    }

    if (data.salesAssistantId !== undefined) {
      if (data.salesAssistantId === null || data.salesAssistantId === "") {
        data.salesAssistantId = null;
      } else if (typeof data.salesAssistantId !== "string") {
        return NextResponse.json({ error: "案場業助格式無效" }, { status: 400 });
      }
    }

    const existing = await prisma.project.findUnique({
      where: { id },
      select: {
        currentStage: true,
        salesRepId: true,
        salesAssistantId: true,
        customer: { select: { salesRepId: true } },
      },
    });
    if (!existing) return NextResponse.json({ error: "找不到案場" }, { status: 404 });
    if (existing.currentStage === "LOST" && !isManager) {
      return NextResponse.json({ error: "此案場已流標，僅主管可調整資料" }, { status: 409 });
    }

    if (!isManager) {
      const canEdit =
        existing.salesRepId === user.id ||
        existing.salesAssistantId === user.id ||
        existing.customer.salesRepId === user.id;
      if (!canEdit) {
        return NextResponse.json({ error: "僅主管或負責業務/業助可修改此案場資料" }, { status: 403 });
      }
    }

    const updated = await DataService.updateProject(id, data);
    if (!updated) return NextResponse.json({ error: "找不到案場" }, { status: 404 });
    return NextResponse.json({ project: updated });
  } catch (err) {
    return handleApiError(err, "修改案場失敗");
  }
}

export async function DELETE(req: NextRequest) {
  try {
    const user = await getUserFromRequest(req);
    if (!user) return NextResponse.json({ error: "請先登入" }, { status: 401 });
    if (!(await canUserAccessPath(user.id, "/api/projects", "DELETE"))) {
      return NextResponse.json({ error: "目前層級無權刪除案場" }, { status: 403 });
    }

    const body = await req.json();
    if (typeof body.id !== "string" || !body.id) {
      return NextResponse.json({ error: "缺少案件識別碼" }, { status: 400 });
    }

    const targetProject = await prisma.project.findUnique({
      where: { id: body.id },
      include: { parent: true },
    });
    if (!targetProject) return NextResponse.json({ error: "找不到案件" }, { status: 404 });

    const isSubPhase = Boolean(targetProject.parentId);
    const isOwner =
      targetProject.salesRepId === user.id ||
      targetProject.salesAssistantId === user.id ||
      targetProject.parent?.salesRepId === user.id ||
      targetProject.parent?.salesAssistantId === user.id;
    const isManagerOrAdmin =
      user.role === "ADMIN" ||
      user.role === "LEVEL_MANAGER" ||
      user.role === "SALES_MANAGER";

    if (!isSubPhase && user.role !== "ADMIN") {
      return NextResponse.json({ error: "僅管理員可刪除案件" }, { status: 403 });
    }

    if (isSubPhase && !isManagerOrAdmin && !isOwner) {
      return NextResponse.json({ error: "僅所屬業務、業務助理或主管可刪除此分期" }, { status: 403 });
    }

    const result = await DataService.deleteProject(body.id);
    if (!result.deleted) return NextResponse.json({ error: "找不到案件" }, { status: 404 });
    return NextResponse.json({
      success: true,
      revertedToSingle: result.revertedToSingle,
      parentId: result.parentId ?? null,
    });
  } catch (error) {
    return handleApiError(error, "刪除案場失敗");
  }
}