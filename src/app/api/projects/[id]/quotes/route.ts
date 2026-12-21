import { NextRequest, NextResponse } from "next/server";
import { canUserAccessPath, canUserAccessProject, getUserFromRequest } from "@/lib/access-control";
import { handleApiError } from "@/lib/errors";
import { prisma } from "@/lib/prisma";
import {
  deleteProjectQuotation,
  getProjectQuotations,
  getQuoteCatalog,
  saveProjectQuotation,
} from "@/lib/services/quote-service";

function isValidDateStr(v: unknown): v is string {
  return typeof v === "string" && /^\d{4}-\d{2}-\d{2}$/.test(v.trim());
}

export async function GET(
  req: NextRequest,
  { params }: { params: { id: string } },
) {
  try {
    const user = await getUserFromRequest(req);
    if (!user) return NextResponse.json({ error: "請先登入" }, { status: 401 });
    if (!(await canUserAccessPath(user.id, "/api/projects", "GET"))) {
      return NextResponse.json({ error: "目前層級無權存取案場報價資料" }, { status: 403 });
    }

    const access = await canUserAccessProject(user, params.id);
    if (!access.exists) return NextResponse.json({ error: "找不到此案場" }, { status: 404 });
    if (!access.allowed) return NextResponse.json({ error: "您無權存取此案場報價資料" }, { status: 403 });

    const [project, versions, catalog] = await Promise.all([
      prisma.project.findUnique({
        where: { id: params.id },
        select: {
          id: true,
          projectName: true,
          siteAddress: true,
          quoteAmount: true,
          cost: true,
          customer: {
            select: {
              id: true,
              name: true,
              phone: true,
              defaultDiscount: true,
            },
          },
          salesRep: { select: { id: true, name: true } },
        },
      }),
      getProjectQuotations(params.id),
      getQuoteCatalog(user.role),
    ]);

    if (!project) return NextResponse.json({ error: "找不到此案場" }, { status: 404 });

    return NextResponse.json({
      project: {
        id: project.id,
        projectName: project.projectName,
        siteAddress: project.siteAddress,
        quoteAmount: project.quoteAmount != null ? Math.round(Number(project.quoteAmount)) : null,
        cost: project.cost != null ? Math.round(Number(project.cost)) : null,
        customerName: project.customer.name,
        customerPhone: project.customer.phone,
        defaultDiscount: Number(project.customer.defaultDiscount ?? 1),
        salesRepName: project.salesRep.name,
      },
      versions,
      catalog,
    });
  } catch (err) {
    return handleApiError(err, "讀取案場估價單失敗");
  }
}

export async function POST(
  req: NextRequest,
  { params }: { params: { id: string } },
) {
  try {
    const user = await getUserFromRequest(req);
    if (!user) return NextResponse.json({ error: "請先登入" }, { status: 401 });
    if (!(await canUserAccessPath(user.id, "/api/projects", "POST"))) {
      return NextResponse.json({ error: "目前層級無權儲存案場估價單" }, { status: 403 });
    }

    const access = await canUserAccessProject(user, params.id);
    if (!access.exists) return NextResponse.json({ error: "找不到此案場" }, { status: 404 });
    if (!access.allowed) return NextResponse.json({ error: "您無權異動此案場估價單" }, { status: 403 });

    const body = await req.json();
    if (!body || typeof body !== "object") {
      return NextResponse.json({ error: "請求格式無效" }, { status: 400 });
    }
    if (!isValidDateStr(body.quoteDate)) {
      return NextResponse.json({ error: "報價日期格式無效（YYYY-MM-DD）" }, { status: 400 });
    }
    if (!Array.isArray(body.items)) {
      return NextResponse.json({ error: "估價明細格式無效" }, { status: 400 });
    }
    const defaultDiscount = Number(body.defaultDiscount);
    if (!Number.isFinite(defaultDiscount) || defaultDiscount < 0 || defaultDiscount > 2) {
      return NextResponse.json({ error: "折數須介於 0 到 2 之間" }, { status: 400 });
    }
    if (body.freightManualOverride != null && body.freightManualOverride !== "") {
      const ov = Number(body.freightManualOverride);
      if (!Number.isFinite(ov) || ov < 0) {
        return NextResponse.json({ error: "手動運費金額無效" }, { status: 400 });
      }
    }

    const result = await saveProjectQuotation({
      projectId: params.id,
      user: { id: user.id, name: user.name },
      input: {
        id: typeof body.id === "string" && body.id ? body.id : undefined,
        label: typeof body.label === "string" ? body.label : undefined,
        status: body.status === "FINAL" ? "FINAL" : "DRAFT",
        quoteDate: body.quoteDate,
        designCompany: typeof body.designCompany === "string" ? body.designCompany : "",
        contactName: typeof body.contactName === "string" ? body.contactName : "",
        contactPhone: typeof body.contactPhone === "string" ? body.contactPhone : "",
        projectName: typeof body.projectName === "string" ? body.projectName : "",
        siteAddress: typeof body.siteAddress === "string" ? body.siteAddress : "",
        handlerName: typeof body.handlerName === "string" ? body.handlerName : user.name,
        handlerPhone: typeof body.handlerPhone === "string" ? body.handlerPhone : "",
        defaultDiscount,
        includeFreight: Boolean(body.includeFreight),
        freightManualOverride:
          body.freightManualOverride != null && body.freightManualOverride !== ""
            ? Math.round(Number(body.freightManualOverride))
            : null,
        items: body.items,
        terms: Array.isArray(body.terms) ? body.terms : [],
        customNotes: typeof body.customNotes === "string" ? body.customNotes : "",
        applyToProject: Boolean(body.applyToProject),
        applyAmountType: body.applyAmountType === "SUBTOTAL" ? "SUBTOTAL" : "TOTAL",
      },
    });

    return NextResponse.json({ success: true, ...result });
  } catch (err) {
    return handleApiError(err, "儲存估價單失敗");
  }
}

export async function DELETE(
  req: NextRequest,
  { params }: { params: { id: string } },
) {
  try {
    const user = await getUserFromRequest(req);
    if (!user) return NextResponse.json({ error: "請先登入" }, { status: 401 });
    if (!(await canUserAccessPath(user.id, "/api/projects", "DELETE"))) {
      return NextResponse.json({ error: "目前層級無權刪除案場估價單" }, { status: 403 });
    }

    const access = await canUserAccessProject(user, params.id);
    if (!access.exists) return NextResponse.json({ error: "找不到此案場" }, { status: 404 });
    if (!access.allowed) return NextResponse.json({ error: "您無權刪除此案場估價單" }, { status: 403 });

    const body = await req.json();
    const versionId = typeof body?.versionId === "string" ? body.versionId : "";
    if (!versionId) {
      return NextResponse.json({ error: "缺少 versionId" }, { status: 400 });
    }

    const res = await deleteProjectQuotation(params.id, versionId);
    if (!res.deleted) {
      return NextResponse.json({ error: "找不到此估價單版本" }, { status: 404 });
    }
    return NextResponse.json({ success: true, versions: res.versions });
  } catch (err) {
    return handleApiError(err, "刪除估價單版本失敗");
  }
}
