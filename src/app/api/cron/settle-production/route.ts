import { createHash, timingSafeEqual } from "crypto";
import { NextRequest, NextResponse } from "next/server";
import { getUserFromRequest } from "@/lib/access-control";
import { handleApiError } from "@/lib/errors";
import { MilestoneService } from "@/lib/services/milestone-service";

export const dynamic = "force-dynamic";

function constantTimeSecretEqual(a: string, b: string): boolean {
  const hashA = createHash("sha256").update(a).digest();
  const hashB = createHash("sha256").update(b).digest();
  return timingSafeEqual(hashA, hashB);
}

function hasValidCronSecret(req: NextRequest): boolean {
  const secret = process.env.CRON_SECRET?.trim();
  if (!secret) return false;

  const authHeader = req.headers.get("authorization") || "";
  const bearerToken = authHeader.toLowerCase().startsWith("bearer ")
    ? authHeader.slice(7).trim()
    : "";
  const customHeaderToken = req.headers.get("x-cron-secret")?.trim() || "";

  if (bearerToken && constantTimeSecretEqual(bearerToken, secret)) {
    return true;
  }
  if (customHeaderToken && constantTimeSecretEqual(customHeaderToken, secret)) {
    return true;
  }
  return false;
}

async function handleSettleCron(req: NextRequest) {
  try {
    let source: "cron" | "manual" = "cron";

    if (!hasValidCronSecret(req)) {
      const user = await getUserFromRequest(req);
      if (!user) {
        return NextResponse.json(
          { error: "未授權呼叫排程結算介面" },
          { status: 401 },
        );
      }
      if (user.role !== "ADMIN") {
        return NextResponse.json(
          { error: "僅系統管理員或授權排程服務可執行結算" },
          { status: 403 },
        );
      }
      source = "manual";
    }

    const result = await MilestoneService.settleAllDueProductionMilestones(
      new Date(),
      source,
    );

    return NextResponse.json({
      success: true,
      source,
      ...result,
    });
  } catch (error) {
    return handleApiError(error, "自動結算生產出貨排程失敗");
  }
}

export async function GET(req: NextRequest) {
  return handleSettleCron(req);
}

export async function POST(req: NextRequest) {
  return handleSettleCron(req);
}
