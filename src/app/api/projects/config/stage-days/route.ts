import { NextRequest, NextResponse } from "next/server";
import { DataService } from "@/lib/data-service";
import { canUserAccessPath, getUserFromRequest } from "@/lib/access-control";
import { handleApiError } from "@/lib/errors";

export const dynamic = "force-dynamic";

/**
 * GET /api/projects/config/stage-days
 * 讀取管理設定之各階段進度預設天數（包含 6-1 安裝天數預設值），開放所有已登入授權同仁同步讀取
 */
export async function GET(req: NextRequest) {
  try {
    const user = await getUserFromRequest(req);
    if (!user) {
      return NextResponse.json({ error: "請先登入" }, { status: 401 });
    }
    const allowed = await canUserAccessPath(user.id, "/api/projects/config/stage-days", "GET");
    if (!allowed) {
      return NextResponse.json({ error: "沒有權限讀取全域預設天數設定" }, { status: 403 });
    }

    const stageDays = await DataService.getMilestoneDefaultDays();
    return NextResponse.json(
      { stageDays },
      { headers: { "Cache-Control": "no-store, max-age=0" } },
    );
  } catch (error) {
    return handleApiError(error, "讀取各階段進度預設天數設定失敗");
  }
}
