import { NextRequest, NextResponse } from "next/server";
import { canUserAccessPath, getUserFromRequest } from "@/lib/access-control";
import { prisma } from "@/lib/prisma";
import type { CustomerStatsDashboardDTO } from "@/types/dto";
import { handleApiError } from "@/lib/errors";
import { CUSTOMER_TYPE_LABELS } from "@/lib/constants";

export const dynamic = "force-dynamic";

export async function GET(req: NextRequest) {
  try {
    const user = await getUserFromRequest(req);
    if (!user) {
      return NextResponse.json({ error: "請先登入" }, { status: 401 });
    }
    const allowed = await canUserAccessPath(user.id, "/api/dashboard/manager/customers", "GET");
    if (!allowed) {
      return NextResponse.json({ error: "目前權限無法查閱客戶營運統計" }, { status: 403 });
    }

    // 利用 SQL 關聯查詢一次性取得客戶與案場摘要，並僅單獨撈取簽約里程碑 ID，徹底消除全資料表里程碑載入至記憶體的 OOM 隱患
    const [customers, signedMilestoneRows, closedMilestoneRows] = await Promise.all([
      prisma.customer.findMany({
        relationLoadStrategy: "join",
        include: {
          salesRep: { select: { id: true, name: true } },
          projects: {
            where: { phases: { none: {} } },
            select: {
              id: true,
              projectName: true,
              currentStage: true,
              quoteAmount: true,
              estimatedBudget: true,
              createdAt: true,
            },
            orderBy: { createdAt: "desc" },
          },
        },
        orderBy: { createdAt: "desc" },
      }),
      prisma.projectMilestone.findMany({
        where: {
          stageCode: { in: ["3-6", "3-5", "1-5"] },
          status: "COMPLETED",
        },
        select: { projectId: true },
      }),
      prisma.projectMilestone.findMany({
        where: {
          stageCode: "7-2",
          status: "COMPLETED",
        },
        select: { projectId: true },
      }),
    ]);

    const signedProjectIds = new Set(signedMilestoneRows.map((m) => m.projectId));
    const closedProjectIds = new Set(closedMilestoneRows.map((m) => m.projectId));

    // Helper to check if project has contract signed / won
    const isProjectContractSigned = (p: { id: string; currentStage: string }) => {
      const isPastContractStage = ["PRE_PROD", "PROD_SHIP", "INSTALL", "CLOSURE", "CLOSED", "BILLED"].includes(p.currentStage);
      return signedProjectIds.has(p.id) || isPastContractStage;
    };

    // Helper to check if project is closed (依據 [立帳] 里程碑是否完成)
    const isProjectClosed = (p: { id: string; currentStage: string }) => {
      return closedProjectIds.has(p.id) || p.currentStage === "CLOSED" || p.currentStage === "BILLED";
    };

    const customerList = customers.map((c) => {
      const cProjects = c.projects;
      const totalProjects = cProjects.length;
      const activeProjects = cProjects.filter(
        (p) => p.currentStage !== "LOST" && !isProjectClosed(p)
      ).length;
      const closedProjects = cProjects.filter(isProjectClosed).length;
      const lostProjects = cProjects.filter((p) => p.currentStage === "LOST").length;
      const totalQuoteAmount = cProjects.reduce(
        (sum, p) => sum + (Number(p.quoteAmount) || Number(p.estimatedBudget) || 0),
        0
      );
      const signedProjects = cProjects.filter(isProjectContractSigned);
      const totalSignedAmount = signedProjects.reduce(
        (sum, p) => sum + (Number(p.quoteAmount) || Number(p.estimatedBudget) || 0),
        0
      );
      const latestProject = cProjects[0]; // ordered by createdAt desc

      return {
        id: c.id,
        name: c.name,
        customerType: c.customerType,
        customerTypeLabel: CUSTOMER_TYPE_LABELS[c.customerType] || c.customerType,
        taxId: c.taxId || "",
        phone: c.phone || "",
        address: c.address || "",
        defaultDiscount: Number(c.defaultDiscount),
        paymentTerms: c.paymentTerms,
        salesRepId: c.salesRepId,
        salesRepName: c.salesRep?.name || "",
        totalProjects,
        activeProjects,
        closedProjects,
        lostProjects,
        totalQuoteAmount,
        totalSignedAmount,
        latestProjectName: latestProject?.projectName || "",
        latestProjectStage: latestProject?.currentStage || "",
      };
    });

    // KPI Summary
    const totalCustomers = customerList.length;
    const activeCustomerCount = customerList.filter((c) => c.activeProjects > 0).length;
    const totalQuoteSum = customerList.reduce((sum, c) => sum + c.totalQuoteAmount, 0);
    const totalSignedSum = customerList.reduce((sum, c) => sum + c.totalSignedAmount, 0);

    const typeCountMap: Record<string, { label: string; count: number; totalAmount: number }> = {};
    for (const c of customerList) {
      const typeKey = c.customerType;
      const label = c.customerTypeLabel;
      if (!typeCountMap[typeKey]) {
        typeCountMap[typeKey] = { label, count: 0, totalAmount: 0 };
      }
      typeCountMap[typeKey].count++;
      typeCountMap[typeKey].totalAmount += c.totalQuoteAmount;
    }

    const customerTypeDistribution = Object.entries(typeCountMap).map(([type, data]) => ({
      type,
      label: data.label,
      count: data.count,
      totalAmount: data.totalAmount,
    }));

    const responseData: CustomerStatsDashboardDTO = {
      kpi: {
        totalCustomers,
        activeCustomerCount,
        totalQuoteSum,
        totalSignedSum,
      },
      customerTypeDistribution,
      customers: customerList,
    };

    return NextResponse.json(responseData);
  } catch (error) {
    return handleApiError(error, "無法取得客戶資料統計");
  }
}
