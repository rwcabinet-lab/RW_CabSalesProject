import { PrismaClient } from "@prisma/client";
import {
  DEFAULT_QUOTE_CATALOG_ITEMS,
  DEFAULT_QUOTE_FREIGHT_RATES,
  DEFAULT_QUOTE_TERMS,
} from "../src/lib/quote-default-data";
import { calculateQuotation } from "../src/lib/quote-engine";
import type {
  QuotationVersion,
  QuoteCatalogItem,
  QuoteFreightRate,
  QuoteTermTemplate,
} from "../src/lib/quote-types";

const prisma = new PrismaClient();

function parseJsonSafe<T>(raw: string | null | undefined, fallback: T): T {
  if (!raw) return fallback;
  try {
    const parsed = JSON.parse(raw);
    return parsed ?? fallback;
  } catch {
    return fallback;
  }
}

async function main() {
  console.log("=== 開始搬移估價單資料至 5 張專用資料表 ===");

  const configs = await prisma.appConfig.findMany({
    where: {
      OR: [
        { key: "quote_catalog_items" },
        { key: "quote_freight_rates" },
        { key: "quote_default_terms" },
        { key: { startsWith: "quote_project:" } },
      ],
    },
    select: { key: true, value: true },
  });

  const byKey = new Map(configs.map((c) => [c.key, c.value]));

  // 1. 品項價格表
  const catalogItems = parseJsonSafe<QuoteCatalogItem[]>(
    byKey.get("quote_catalog_items"),
    DEFAULT_QUOTE_CATALOG_ITEMS,
  );
  const existingCatCount = await prisma.quoteCatalogItem.count();
  if (existingCatCount === 0) {
    await prisma.quoteCatalogItem.createMany({
      data: catalogItems.map((item, idx) => ({
        id: item.id,
        category: item.category,
        name: item.name,
        specLabel: item.specLabel || "",
        heightRange: item.heightRange ?? null,
        depthRange: item.depthRange ?? null,
        minQty: item.minQty ?? 1,
        baseUnit: item.baseUnit,
        allowedUnits: item.allowedUnits ?? [item.baseUnit],
        pricingKind: item.pricingKind ?? "COUNT",
        listPrice: item.listPrice ?? 0,
        excludeVolume: Boolean(item.excludeVolume),
        note: item.note ?? null,
        active: item.active !== false,
        sortOrder: item.sortOrder ?? idx + 1,
      })),
      skipDuplicates: true,
    });
    console.log(`已匯入 quote_catalog_items：${catalogItems.length} 筆`);
  } else {
    console.log(`quote_catalog_items 已有 ${existingCatCount} 筆，跳過初始匯入`);
  }

  // 2. 運費價目表
  const freightRates = parseJsonSafe<QuoteFreightRate[]>(
    byKey.get("quote_freight_rates"),
    DEFAULT_QUOTE_FREIGHT_RATES,
  );
  const existingFrCount = await prisma.quoteFreightRate.count();
  if (existingFrCount === 0) {
    await prisma.quoteFreightRate.createMany({
      data: freightRates.map((rate, idx) => ({
        id: rate.id,
        vehicleType: rate.vehicleType || "3.5噸",
        city: rate.city || "",
        district: rate.district || "",
        costPrice: rate.costPrice ?? 0,
        quotePrice: rate.quotePrice ?? 0,
        sortOrder: rate.sortOrder ?? idx + 1,
      })),
      skipDuplicates: true,
    });
    console.log(`已匯入 quote_freight_rates：${freightRates.length} 筆`);
  } else {
    console.log(`quote_freight_rates 已有 ${existingFrCount} 筆，跳過初始匯入`);
  }

  // 3. 標準備註條款範本
  const terms = parseJsonSafe<QuoteTermTemplate[]>(
    byKey.get("quote_default_terms"),
    DEFAULT_QUOTE_TERMS,
  );
  const existingTermCount = await prisma.quoteTermTemplate.count();
  if (existingTermCount === 0) {
    await prisma.quoteTermTemplate.createMany({
      data: terms.map((term, idx) => ({
        id: term.id,
        text: term.text,
        defaultChecked: term.defaultChecked !== false,
        sortOrder: term.sortOrder ?? idx + 1,
      })),
      skipDuplicates: true,
    });
    console.log(`已匯入 quote_term_templates：${terms.length} 筆`);
  } else {
    console.log(`quote_term_templates 已有 ${existingTermCount} 筆，跳過初始匯入`);
  }

  // 4. 搬移各案場既有的估價單版本（不刪除 app_configs 舊資料作為備援）
  let migratedVersions = 0;
  let migratedItems = 0;
  const projectRows = configs.filter((c) => c.key.startsWith("quote_project:"));

  for (const row of projectRows) {
    const projectId = row.key.slice("quote_project:".length);
    const existsProj = await prisma.project.findUnique({
      where: { id: projectId },
      select: { id: true },
    });
    if (!existsProj) {
      console.log(`案場 ${projectId} 不存在，跳過搬移`);
      continue;
    }

    const versions = parseJsonSafe<QuotationVersion[]>(row.value, []);
    if (!Array.isArray(versions) || versions.length === 0) continue;

    for (const v of versions) {
      const existsVer = await prisma.quotation.findUnique({
        where: { id: v.id },
        select: { id: true },
      });
      if (existsVer) continue;

      const calc = calculateQuotation({
        items: v.items || [],
        includeFreight: Boolean(v.includeFreight),
        siteAddress: v.siteAddress || "",
        freightRates,
        freightManualOverride: v.freightManualOverride ?? null,
        catalogItems,
      });

      await prisma.$transaction(async (tx) => {
        await tx.quotation.create({
          data: {
            id: v.id,
            projectId,
            versionNumber: v.versionNumber,
            label: v.label || `v${v.versionNumber} 連工帶料估價單`,
            status: v.status === "FINAL" ? "FINAL" : "DRAFT",
            quoteDate: v.quoteDate,
            designCompany: v.designCompany || "",
            contactName: v.contactName || "",
            contactPhone: v.contactPhone || "",
            projectName: v.projectName || "",
            siteAddress: v.siteAddress || "",
            handlerName: v.handlerName || "",
            handlerPhone: v.handlerPhone || "",
            defaultDiscount: v.defaultDiscount ?? 1,
            includeFreight: Boolean(v.includeFreight),
            freightManualOverride: v.freightManualOverride ?? null,
            termsJson: JSON.stringify(v.terms || []),
            customNotes: v.customNotes || "",
            itemsSubtotal: v.itemsSubtotal ?? calc.itemsSubtotal,
            freightAmount: v.freightAmount ?? calc.freightAmount,
            subtotal: v.subtotal ?? calc.subtotal,
            taxAmount: v.taxAmount ?? calc.taxAmount,
            totalAmount: v.totalAmount ?? calc.totalAmount,
            volumeTotal: v.volumeTotal ?? calc.volumeTotal,
            createdById: v.createdById || "migrated",
            createdByName: v.createdByName || "系統搬移",
          },
        });
        if (v.items && v.items.length > 0) {
          await tx.quotationItem.createMany({
            data: v.items.map((item, idx) => {
              const lc = calc.lineResults[item.id];
              return {
                id: `${v.id}_${item.id}`,
                quotationId: v.id,
                sortOrder: idx + 1,
                kind: item.kind,
                groupCode: item.groupCode ?? null,
                catalogItemId: item.catalogItemId ?? null,
                category: item.category ?? null,
                name: item.name,
                specLabel: item.specLabel ?? null,
                widthMm: item.widthMm ?? null,
                heightMm: item.heightMm ?? null,
                depthMm: item.depthMm ?? null,
                qty: item.qty ?? 1,
                unit: item.unit || "",
                baseUnit: item.baseUnit || "",
                allowedUnits: item.allowedUnits ?? [],
                pricingKind: item.pricingKind || "COUNT",
                listPrice: item.listPrice ?? 0,
                discount: item.discount ?? 1,
                minQty: item.minQty ?? 1,
                excludeVolume: Boolean(item.excludeVolume),
                horizontalDividers: item.horizontalDividers ?? 0,
                verticalDividers: item.verticalDividers ?? 0,
                customUnit: item.customUnit ?? null,
                note: item.note ?? null,
                subtotal: lc?.subtotal ?? 0,
                volumeTotal: lc?.volumeTotal ?? 0,
              };
            }),
            skipDuplicates: true,
          });
          migratedItems += v.items.length;
        }
      });
      migratedVersions++;
    }
  }

  console.log(`已搬移舊版估價單：${migratedVersions} 版、明細 ${migratedItems} 筆`);
  console.log("=== 搬移完成（app_configs 原始資料保留未刪除作為備援）===");
}

main()
  .catch((err) => {
    console.error("搬移失敗：", err);
    process.exit(1);
  })
  .finally(async () => {
    await prisma.$disconnect();
  });
