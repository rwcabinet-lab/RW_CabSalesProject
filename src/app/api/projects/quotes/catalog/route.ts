import { NextRequest, NextResponse } from "next/server";
import { canUserAccessPath, getUserFromRequest } from "@/lib/access-control";
import { handleApiError } from "@/lib/errors";
import {
  canManageQuoteCatalog,
  getQuoteCatalog,
  saveQuoteCatalog,
} from "@/lib/services/quote-service";
import type {
  QuoteCatalogItem,
  QuoteCompanyHeader,
  QuoteFreightRate,
  QuoteTermTemplate,
} from "@/lib/quote-types";

export const dynamic = "force-dynamic";

export async function GET(req: NextRequest) {
  try {
    const user = await getUserFromRequest(req);
    if (!user) {
      return NextResponse.json({ error: "請先登入" }, { status: 401 });
    }
    const allowed =
      (await canUserAccessPath(user.id, "/api/projects", "GET")) ||
      (await canUserAccessPath(user.id, "/api/dashboard/manager", "GET")) ||
      (await canUserAccessPath(user.id, "/api/dashboard/workbench", "GET"));
    if (!allowed) {
      return NextResponse.json({ error: "您無權查閱報價品項價格表" }, { status: 403 });
    }

    const catalog = await getQuoteCatalog(user.role);
    return NextResponse.json(catalog);
  } catch (err) {
    return handleApiError(err, "讀取報價品項價格表失敗");
  }
}

export async function PUT(req: NextRequest) {
  try {
    const user = await getUserFromRequest(req);
    if (!user) {
      return NextResponse.json({ error: "請先登入" }, { status: 401 });
    }
    if (!canManageQuoteCatalog(user.role)) {
      return NextResponse.json(
        { error: "僅主管以上角色（管理員／理級主管／業務主管）可編輯價格表與標準條款" },
        { status: 403 },
      );
    }

    const body = await req.json();
    if (!body || typeof body !== "object") {
      return NextResponse.json({ error: "請求格式無效" }, { status: 400 });
    }

    const payload: {
      header?: QuoteCompanyHeader;
      items?: QuoteCatalogItem[];
      freightRates?: QuoteFreightRate[];
      terms?: QuoteTermTemplate[];
    } = {};

    if (body.header !== undefined) {
      if (
        typeof body.header !== "object" ||
        !body.header ||
        typeof body.header.companyName !== "string" ||
        !body.header.companyName.trim()
      ) {
        return NextResponse.json({ error: "公司抬頭名稱不可為空" }, { status: 400 });
      }
      payload.header = {
        companyName: body.header.companyName.trim(),
        address: String(body.header.address || "").trim(),
        phone: String(body.header.phone || "").trim(),
        fax: String(body.header.fax || "").trim(),
      };
    }

    if (body.items !== undefined) {
      if (!Array.isArray(body.items)) {
        return NextResponse.json({ error: "品項價格表格式無效" }, { status: 400 });
      }
      for (const item of body.items) {
        if (
          !item ||
          typeof item.id !== "string" ||
          typeof item.name !== "string" ||
          !item.name.trim() ||
          typeof item.listPrice !== "number" ||
          !Number.isFinite(item.listPrice) ||
          item.listPrice < 0
        ) {
          return NextResponse.json({ error: "品項資料不完整或牌價格式無效" }, { status: 400 });
        }
        if (item.customSpecs !== undefined) {
          if (!Array.isArray(item.customSpecs)) {
            return NextResponse.json({ error: "自訂規格格式無效" }, { status: 400 });
          }
          for (const spec of item.customSpecs) {
            if (
              !spec ||
              typeof spec.id !== "string" ||
              typeof spec.label !== "string" ||
              !spec.label.trim() ||
              (spec.mode !== "RANGE" && spec.mode !== "FIXED")
            ) {
              return NextResponse.json({ error: "自訂規格欄位名稱或模式無效" }, { status: 400 });
            }
            if (
              spec.mode === "FIXED" &&
              (typeof spec.fixedValue !== "number" || !Number.isFinite(spec.fixedValue))
            ) {
              return NextResponse.json(
                { error: `「${item.name}」的固定數值規格「${spec.label}」須填入有效數字` },
                { status: 400 },
              );
            }
            if (spec.mode === "RANGE") {
              const hasMin = spec.minValue != null;
              const hasMax = spec.maxValue != null;
              if (
                (hasMin && (typeof spec.minValue !== "number" || !Number.isFinite(spec.minValue))) ||
                (hasMax && (typeof spec.maxValue !== "number" || !Number.isFinite(spec.maxValue))) ||
                (hasMin && hasMax && spec.minValue > spec.maxValue)
              ) {
                return NextResponse.json(
                  { error: `「${item.name}」的範圍規格「${spec.label}」上下限無效` },
                  { status: 400 },
                );
              }
            }
          }
        }
      }
      payload.items = body.items;
    }

    if (body.freightRates !== undefined) {
      if (!Array.isArray(body.freightRates)) {
        return NextResponse.json({ error: "運費價目表格式無效" }, { status: 400 });
      }
      for (const rate of body.freightRates) {
        if (
          !rate ||
          typeof rate.id !== "string" ||
          typeof rate.quotePrice !== "number" ||
          !Number.isFinite(rate.quotePrice) ||
          rate.quotePrice < 0
        ) {
          return NextResponse.json({ error: "運費資料格式無效" }, { status: 400 });
        }
      }
      payload.freightRates = body.freightRates;
    }

    if (body.terms !== undefined) {
      if (!Array.isArray(body.terms)) {
        return NextResponse.json({ error: "標準條款格式無效" }, { status: 400 });
      }
      for (const term of body.terms) {
        if (!term || typeof term.id !== "string" || typeof term.text !== "string") {
          return NextResponse.json({ error: "條款內容格式無效" }, { status: 400 });
        }
      }
      payload.terms = body.terms;
    }

    await saveQuoteCatalog(payload);
    const updated = await getQuoteCatalog(user.role);
    return NextResponse.json({ success: true, catalog: updated });
  } catch (err) {
    return handleApiError(err, "儲存報價品項價格表失敗");
  }
}
