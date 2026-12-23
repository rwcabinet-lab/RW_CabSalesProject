import { randomUUID } from "crypto";
import { BadRequestError } from "@/lib/errors";
import { prisma } from "@/lib/prisma";
import {
  DEFAULT_QUOTE_CATALOG_ITEMS,
  DEFAULT_QUOTE_COMPANY_HEADER,
  DEFAULT_QUOTE_FREIGHT_RATES,
  DEFAULT_QUOTE_TERMS,
} from "@/lib/quote-default-data";
import { calculateQuotation } from "@/lib/quote-engine";
import type {
  QuotationVersion,
  QuoteCatalogItem,
  QuoteCatalogPayload,
  QuoteCompanyHeader,
  QuoteCustomSpec,
  QuoteFreightRate,
  QuoteLineItem,
  QuotePricingKind,
  QuoteTermSelection,
  QuoteTermTemplate,
} from "@/lib/quote-types";

export const QUOTE_HEADER_KEY = "quote_company_header";
export const QUOTE_CATALOG_KEY = "quote_catalog_items";
export const QUOTE_FREIGHT_KEY = "quote_freight_rates";
export const QUOTE_TERMS_KEY = "quote_default_terms";

export function projectQuotesKey(projectId: string): string {
  return `quote_project:${projectId}`;
}

export const QUOTE_CATALOG_MANAGER_ROLES = new Set<string>([
  "ADMIN",
  "LEVEL_MANAGER",
  "SALES_MANAGER",
]);

export function canManageQuoteCatalog(role?: string | null): boolean {
  return Boolean(role && QUOTE_CATALOG_MANAGER_ROLES.has(role));
}

/** 依角色過濾敏感欄位：非主管取得運費表時隱藏內部成本金額 */
export function sanitizeFreightRatesForRole(
  rates: QuoteFreightRate[],
  role?: string | null,
): QuoteFreightRate[] {
  if (canManageQuoteCatalog(role)) return rates;
  return rates.map((r) => ({ ...r, costPrice: 0 }));
}

function parseJsonSafe<T>(raw: string | null | undefined, fallback: T): T {
  if (!raw) return fallback;
  try {
    const parsed = JSON.parse(raw);
    return parsed ?? fallback;
  } catch {
    return fallback;
  }
}

async function upsertAppConfig(key: string, value: unknown): Promise<void> {
  const serialized = JSON.stringify(value);
  await prisma.appConfig.upsert({
    where: { key },
    create: {
      id: `cfg_${randomUUID()}`,
      key,
      value: serialized,
    },
    update: {
      value: serialized,
    },
  });
}

function mapCatalogRow(row: {
  id: string;
  category: string;
  name: string;
  specLabel: string;
  heightRange: string | null;
  depthRange: string | null;
  minQty: unknown;
  baseUnit: string;
  allowedUnits: string[];
  pricingKind: string;
  listPrice: unknown;
  excludeVolume: boolean;
  note: string | null;
  active: boolean;
  sortOrder: number;
  customSpecsJson?: string;
}): QuoteCatalogItem {
  const customSpecs = parseJsonSafe<QuoteCustomSpec[]>(row.customSpecsJson, []);
  return {
    id: row.id,
    category: row.category,
    name: row.name,
    specLabel: row.specLabel || "",
    heightRange: row.heightRange || undefined,
    depthRange: row.depthRange || undefined,
    minQty: Number(row.minQty ?? 1),
    baseUnit: row.baseUnit,
    allowedUnits: row.allowedUnits.length > 0 ? row.allowedUnits : [row.baseUnit],
    pricingKind: (row.pricingKind as QuotePricingKind) || "COUNT",
    listPrice: Number(row.listPrice ?? 0),
    excludeVolume: Boolean(row.excludeVolume),
    note: row.note || undefined,
    active: Boolean(row.active),
    sortOrder: row.sortOrder,
    customSpecs: Array.isArray(customSpecs) ? customSpecs : [],
  };
}

function mapFreightRow(row: {
  id: string;
  vehicleType: string;
  city: string;
  district: string;
  costPrice: unknown;
  quotePrice: unknown;
  sortOrder: number;
}): QuoteFreightRate {
  return {
    id: row.id,
    vehicleType: row.vehicleType,
    city: row.city,
    district: row.district,
    costPrice: Math.round(Number(row.costPrice ?? 0)),
    quotePrice: Math.round(Number(row.quotePrice ?? 0)),
    sortOrder: row.sortOrder,
  };
}

function mapTermRow(row: {
  id: string;
  text: string;
  defaultChecked: boolean;
  sortOrder: number;
}): QuoteTermTemplate {
  return {
    id: row.id,
    text: row.text,
    defaultChecked: Boolean(row.defaultChecked),
    sortOrder: row.sortOrder,
  };
}

/** 確保 3 張價格表至少有初始資料（若為空表，優先自舊版 app_configs 搬入，否則載入預設值） */
async function ensureCatalogSeeded() {
  const [catCount, frCount, termCount] = await Promise.all([
    prisma.quoteCatalogItem.count(),
    prisma.quoteFreightRate.count(),
    prisma.quoteTermTemplate.count(),
  ]);

  if (catCount > 0 && frCount > 0 && termCount > 0) return;

  const legacyConfigs = await prisma.appConfig.findMany({
    where: {
      key: { in: [QUOTE_CATALOG_KEY, QUOTE_FREIGHT_KEY, QUOTE_TERMS_KEY] },
    },
    select: { key: true, value: true },
  });
  const byKey = new Map(legacyConfigs.map((c) => [c.key, c.value]));

  const seedOps: Promise<unknown>[] = [];
  if (catCount === 0) {
    const items = parseJsonSafe<QuoteCatalogItem[]>(
      byKey.get(QUOTE_CATALOG_KEY),
      DEFAULT_QUOTE_CATALOG_ITEMS,
    );
    seedOps.push(
      prisma.quoteCatalogItem.createMany({
        data: items.map((item, idx) => ({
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
      }),
    );
  }
  if (frCount === 0) {
    const rates = parseJsonSafe<QuoteFreightRate[]>(
      byKey.get(QUOTE_FREIGHT_KEY),
      DEFAULT_QUOTE_FREIGHT_RATES,
    );
    seedOps.push(
      prisma.quoteFreightRate.createMany({
        data: rates.map((rate, idx) => ({
          id: rate.id,
          vehicleType: rate.vehicleType || "3.5噸",
          city: rate.city || "",
          district: rate.district || "",
          costPrice: rate.costPrice ?? 0,
          quotePrice: rate.quotePrice ?? 0,
          sortOrder: rate.sortOrder ?? idx + 1,
        })),
        skipDuplicates: true,
      }),
    );
  }
  if (termCount === 0) {
    const terms = parseJsonSafe<QuoteTermTemplate[]>(
      byKey.get(QUOTE_TERMS_KEY),
      DEFAULT_QUOTE_TERMS,
    );
    seedOps.push(
      prisma.quoteTermTemplate.createMany({
        data: terms.map((term, idx) => ({
          id: term.id,
          text: term.text,
          defaultChecked: term.defaultChecked !== false,
          sortOrder: term.sortOrder ?? idx + 1,
        })),
        skipDuplicates: true,
      }),
    );
  }
  await Promise.all(seedOps);
}

export async function getQuoteCatalog(role?: string | null): Promise<QuoteCatalogPayload> {
  await ensureCatalogSeeded();

  const [headerCfg, itemRows, freightRows, termRows] = await Promise.all([
    prisma.appConfig.findUnique({
      where: { key: QUOTE_HEADER_KEY },
      select: { value: true },
    }),
    prisma.quoteCatalogItem.findMany({ orderBy: [{ sortOrder: "asc" }, { id: "asc" }] }),
    prisma.quoteFreightRate.findMany({ orderBy: [{ sortOrder: "asc" }, { id: "asc" }] }),
    prisma.quoteTermTemplate.findMany({ orderBy: [{ sortOrder: "asc" }, { id: "asc" }] }),
  ]);

  const header = parseJsonSafe<QuoteCompanyHeader>(
    headerCfg?.value,
    DEFAULT_QUOTE_COMPANY_HEADER,
  );
  const items = itemRows.map(mapCatalogRow);
  const rawFreightRates = freightRows.map(mapFreightRow);
  const terms = termRows.map(mapTermRow);

  return {
    header,
    items,
    freightRates: sanitizeFreightRatesForRole(rawFreightRates, role),
    terms,
    canEdit: canManageQuoteCatalog(role),
  };
}

/** 逐筆差異比對儲存價格表：僅寫入新增、異動與刪除之資料列，避免多人維護空轉覆寫 */
export async function saveQuoteCatalog(input: {
  header?: QuoteCompanyHeader;
  items?: QuoteCatalogItem[];
  freightRates?: QuoteFreightRate[];
  terms?: QuoteTermTemplate[];
}): Promise<void> {
  if (input.header) {
    await upsertAppConfig(QUOTE_HEADER_KEY, input.header);
  }

  await prisma.$transaction(async (tx) => {
    if (input.items) {
      const existing = await tx.quoteCatalogItem.findMany();
      const existingById = new Map(existing.map((r) => [r.id, r]));
      const incomingIds = new Set(input.items.map((i) => i.id));
      const toDelete = existing.filter((r) => !incomingIds.has(r.id)).map((r) => r.id);
      const toCreate: Array<{
        id: string;
        category: string;
        name: string;
        specLabel: string;
        heightRange: string | null;
        depthRange: string | null;
        minQty: number;
        baseUnit: string;
        allowedUnits: string[];
        pricingKind: string;
        listPrice: number;
        excludeVolume: boolean;
        note: string | null;
        active: boolean;
        sortOrder: number;
        customSpecsJson: string;
      }> = [];
      const toUpdate: Promise<unknown>[] = [];

      input.items.forEach((item, idx) => {
        const nextSort = item.sortOrder ?? idx + 1;
        const customSpecsJson = JSON.stringify(
          Array.isArray(item.customSpecs) ? item.customSpecs : [],
        );
        const normalized = {
          category: item.category,
          name: item.name.trim(),
          specLabel: item.specLabel || "",
          heightRange: item.heightRange ?? null,
          depthRange: item.depthRange ?? null,
          minQty: Number(item.minQty ?? 1),
          baseUnit: item.baseUnit,
          allowedUnits: item.allowedUnits ?? [item.baseUnit],
          pricingKind: item.pricingKind ?? "COUNT",
          listPrice: Number(item.listPrice ?? 0),
          excludeVolume: Boolean(item.excludeVolume),
          note: item.note ?? null,
          active: item.active !== false,
          sortOrder: nextSort,
          customSpecsJson,
        };
        const prev = existingById.get(item.id);
        if (!prev) {
          toCreate.push({ id: item.id, ...normalized });
        } else {
          const changed =
            prev.category !== normalized.category ||
            prev.name !== normalized.name ||
            prev.specLabel !== normalized.specLabel ||
            (prev.heightRange ?? null) !== normalized.heightRange ||
            (prev.depthRange ?? null) !== normalized.depthRange ||
            Number(prev.minQty) !== normalized.minQty ||
            prev.baseUnit !== normalized.baseUnit ||
            prev.allowedUnits.join("|") !== normalized.allowedUnits.join("|") ||
            prev.pricingKind !== normalized.pricingKind ||
            Number(prev.listPrice) !== normalized.listPrice ||
            prev.excludeVolume !== normalized.excludeVolume ||
            (prev.note ?? null) !== normalized.note ||
            prev.active !== normalized.active ||
            prev.sortOrder !== normalized.sortOrder ||
            (prev.customSpecsJson || "[]") !== normalized.customSpecsJson;
          if (changed) {
            toUpdate.push(
              tx.quoteCatalogItem.update({
                where: { id: item.id },
                data: normalized,
              }),
            );
          }
        }
      });

      const ops: Promise<unknown>[] = [...toUpdate];
      if (toDelete.length > 0) {
        ops.push(tx.quoteCatalogItem.deleteMany({ where: { id: { in: toDelete } } }));
      }
      if (toCreate.length > 0) {
        ops.push(tx.quoteCatalogItem.createMany({ data: toCreate, skipDuplicates: true }));
      }
      if (ops.length > 0) await Promise.all(ops);
    }

    if (input.freightRates) {
      const existing = await tx.quoteFreightRate.findMany();
      const existingById = new Map(existing.map((r) => [r.id, r]));
      const incomingIds = new Set(input.freightRates.map((r) => r.id));
      const toDelete = existing.filter((r) => !incomingIds.has(r.id)).map((r) => r.id);
      const toCreate: Array<{
        id: string;
        vehicleType: string;
        city: string;
        district: string;
        costPrice: number;
        quotePrice: number;
        sortOrder: number;
      }> = [];
      const toUpdate: Promise<unknown>[] = [];

      input.freightRates.forEach((rate, idx) => {
        const normalized = {
          vehicleType: rate.vehicleType || "3.5噸",
          city: rate.city || "",
          district: rate.district || "",
          costPrice: Math.round(Number(rate.costPrice ?? 0)),
          quotePrice: Math.round(Number(rate.quotePrice ?? 0)),
          sortOrder: rate.sortOrder ?? idx + 1,
        };
        const prev = existingById.get(rate.id);
        if (!prev) {
          toCreate.push({ id: rate.id, ...normalized });
        } else {
          const changed =
            prev.vehicleType !== normalized.vehicleType ||
            prev.city !== normalized.city ||
            prev.district !== normalized.district ||
            Number(prev.costPrice) !== normalized.costPrice ||
            Number(prev.quotePrice) !== normalized.quotePrice ||
            prev.sortOrder !== normalized.sortOrder;
          if (changed) {
            toUpdate.push(
              tx.quoteFreightRate.update({
                where: { id: rate.id },
                data: normalized,
              }),
            );
          }
        }
      });

      const ops: Promise<unknown>[] = [...toUpdate];
      if (toDelete.length > 0) {
        ops.push(tx.quoteFreightRate.deleteMany({ where: { id: { in: toDelete } } }));
      }
      if (toCreate.length > 0) {
        ops.push(tx.quoteFreightRate.createMany({ data: toCreate, skipDuplicates: true }));
      }
      if (ops.length > 0) await Promise.all(ops);
    }

    if (input.terms) {
      const existing = await tx.quoteTermTemplate.findMany();
      const existingById = new Map(existing.map((r) => [r.id, r]));
      const incomingIds = new Set(input.terms.map((t) => t.id));
      const toDelete = existing.filter((r) => !incomingIds.has(r.id)).map((r) => r.id);
      const toCreate: Array<{
        id: string;
        text: string;
        defaultChecked: boolean;
        sortOrder: number;
      }> = [];
      const toUpdate: Promise<unknown>[] = [];

      input.terms.forEach((term, idx) => {
        const normalized = {
          text: term.text,
          defaultChecked: term.defaultChecked !== false,
          sortOrder: term.sortOrder ?? idx + 1,
        };
        const prev = existingById.get(term.id);
        if (!prev) {
          toCreate.push({ id: term.id, ...normalized });
        } else {
          const changed =
            prev.text !== normalized.text ||
            prev.defaultChecked !== normalized.defaultChecked ||
            prev.sortOrder !== normalized.sortOrder;
          if (changed) {
            toUpdate.push(
              tx.quoteTermTemplate.update({
                where: { id: term.id },
                data: normalized,
              }),
            );
          }
        }
      });

      const ops: Promise<unknown>[] = [...toUpdate];
      if (toDelete.length > 0) {
        ops.push(tx.quoteTermTemplate.deleteMany({ where: { id: { in: toDelete } } }));
      }
      if (toCreate.length > 0) {
        ops.push(tx.quoteTermTemplate.createMany({ data: toCreate, skipDuplicates: true }));
      }
      if (ops.length > 0) await Promise.all(ops);
    }
  });
}

function mapQuotationRecord(row: {
  id: string;
  projectId: string;
  versionNumber: number;
  label: string;
  status: string;
  quoteDate: string;
  designCompany: string;
  contactName: string;
  contactPhone: string;
  projectName: string;
  siteAddress: string;
  handlerName: string;
  handlerPhone: string;
  defaultDiscount: unknown;
  includeFreight: boolean;
  freightManualOverride: unknown;
  termsJson: string;
  customNotes: string;
  itemsSubtotal: unknown;
  freightAmount: unknown;
  subtotal: unknown;
  taxAmount: unknown;
  totalAmount: unknown;
  volumeTotal: unknown;
  createdById: string;
  createdByName: string;
  createdAt: Date;
  updatedAt: Date;
  items: Array<{
    id: string;
    kind: string;
    groupCode: string | null;
    catalogItemId: string | null;
    category: string | null;
    name: string;
    specLabel: string | null;
    widthMm: unknown;
    heightMm: unknown;
    depthMm: unknown;
    qty: unknown;
    unit: string;
    baseUnit: string;
    allowedUnits: string[];
    pricingKind: string;
    listPrice: unknown;
    discount: unknown;
    minQty: unknown;
    excludeVolume: boolean;
    horizontalDividers: number;
    verticalDividers: number;
    customUnit: string | null;
    note: string | null;
  }>;
}): QuotationVersion {
  return {
    id: row.id,
    projectId: row.projectId,
    versionNumber: row.versionNumber,
    label: row.label,
    status: row.status === "FINAL" ? "FINAL" : "DRAFT",
    quoteDate: row.quoteDate,
    designCompany: row.designCompany,
    contactName: row.contactName,
    contactPhone: row.contactPhone,
    projectName: row.projectName,
    siteAddress: row.siteAddress,
    handlerName: row.handlerName,
    handlerPhone: row.handlerPhone,
    defaultDiscount: Number(row.defaultDiscount ?? 1),
    includeFreight: row.includeFreight,
    freightManualOverride:
      row.freightManualOverride != null ? Math.round(Number(row.freightManualOverride)) : null,
    items: row.items.map((it) => ({
      id: it.id,
      kind: it.kind as QuoteLineItem["kind"],
      groupCode: it.groupCode || undefined,
      catalogItemId: it.catalogItemId,
      category: it.category || undefined,
      name: it.name,
      specLabel: it.specLabel || undefined,
      widthMm: it.widthMm != null ? Number(it.widthMm) : null,
      heightMm: it.heightMm != null ? Number(it.heightMm) : null,
      depthMm: it.depthMm != null ? Number(it.depthMm) : null,
      qty: Number(it.qty ?? 1),
      unit: it.unit,
      baseUnit: it.baseUnit,
      allowedUnits: it.allowedUnits,
      pricingKind: (it.pricingKind as QuotePricingKind) || "COUNT",
      listPrice: Number(it.listPrice ?? 0),
      discount: Number(it.discount ?? 1),
      minQty: Number(it.minQty ?? 1),
      excludeVolume: it.excludeVolume,
      horizontalDividers: it.horizontalDividers,
      verticalDividers: it.verticalDividers,
      customUnit: it.customUnit || undefined,
      note: it.note || undefined,
    })),
    terms: parseJsonSafe<QuoteTermSelection[]>(row.termsJson, []),
    customNotes: row.customNotes,
    itemsSubtotal: Math.round(Number(row.itemsSubtotal ?? 0)),
    freightAmount: Math.round(Number(row.freightAmount ?? 0)),
    subtotal: Math.round(Number(row.subtotal ?? 0)),
    taxAmount: Math.round(Number(row.taxAmount ?? 0)),
    totalAmount: Math.round(Number(row.totalAmount ?? 0)),
    volumeTotal: Number(row.volumeTotal ?? 0),
    createdById: row.createdById,
    createdByName: row.createdByName,
    createdAt: row.createdAt.toISOString(),
    updatedAt: row.updatedAt.toISOString(),
  };
}

export async function getProjectQuotations(projectId: string): Promise<QuotationVersion[]> {
  const rows = await prisma.quotation.findMany({
    where: { projectId },
    include: { items: { orderBy: { sortOrder: "asc" } } },
    orderBy: { versionNumber: "desc" },
  });
  return rows.map(mapQuotationRecord);
}

export interface SaveQuotationInput {
  id?: string;
  label?: string;
  status?: "DRAFT" | "FINAL";
  quoteDate: string;
  designCompany?: string;
  contactName?: string;
  contactPhone?: string;
  projectName?: string;
  siteAddress?: string;
  handlerName?: string;
  handlerPhone?: string;
  defaultDiscount: number;
  includeFreight: boolean;
  freightManualOverride?: number | null;
  items: QuoteLineItem[];
  terms: QuoteTermSelection[];
  customNotes?: string;
  applyToProject?: boolean;
  applyAmountType?: "SUBTOTAL" | "TOTAL";
}

export async function saveProjectQuotation(params: {
  projectId: string;
  user: { id: string; name: string };
  input: SaveQuotationInput;
}): Promise<{ version: QuotationVersion; versions: QuotationVersion[]; appliedQuoteAmount?: number }> {
  const { projectId, user, input } = params;
  // 內部運算取完整價格表與運費（不受前端角色隱藏欄位影響）
  const catalog = await getQuoteCatalog("ADMIN");

  const calc = calculateQuotation({
    items: input.items,
    includeFreight: input.includeFreight,
    siteAddress: input.siteAddress || "",
    freightRates: catalog.freightRates,
    freightManualOverride: input.freightManualOverride ?? null,
    catalogItems: catalog.items,
  });

  if (calc.specViolations.length > 0) {
    const preview = calc.specViolations
      .slice(0, 3)
      .map((v) => `「${v.itemName}」${v.message}`)
      .join("；");
    const more = calc.specViolations.length > 3 ? ` 等共 ${calc.specViolations.length} 項` : "";
    throw new BadRequestError(`規格防呆檢核未通過，請修正後再儲存：${preview}${more}`);
  }

  const existing = input.id
    ? await prisma.quotation.findFirst({
        where: { id: input.id, projectId },
        select: { id: true, versionNumber: true, label: true, status: true },
      })
    : null;

  let quotationId: string;
  let appliedQuoteAmount: number | undefined;

  await prisma.$transaction(async (tx) => {
    if (existing) {
      quotationId = existing.id;
      await tx.quotation.update({
        where: { id: existing.id },
        data: {
          label: (input.label || existing.label).trim(),
          status: input.status || existing.status,
          quoteDate: input.quoteDate,
          designCompany: (input.designCompany || "").trim(),
          contactName: (input.contactName || "").trim(),
          contactPhone: (input.contactPhone || "").trim(),
          projectName: (input.projectName || "").trim(),
          siteAddress: (input.siteAddress || "").trim(),
          handlerName: (input.handlerName || user.name).trim(),
          handlerPhone: (input.handlerPhone || "").trim(),
          defaultDiscount: input.defaultDiscount,
          includeFreight: input.includeFreight,
          freightManualOverride: input.freightManualOverride ?? null,
          termsJson: JSON.stringify(input.terms || []),
          customNotes: input.customNotes || "",
          itemsSubtotal: calc.itemsSubtotal,
          freightAmount: calc.freightAmount,
          subtotal: calc.subtotal,
          taxAmount: calc.taxAmount,
          totalAmount: calc.totalAmount,
          volumeTotal: calc.volumeTotal,
        },
      });
      await tx.quotationItem.deleteMany({ where: { quotationId: existing.id } });
    } else {
      const latest = await tx.quotation.findFirst({
        where: { projectId },
        orderBy: { versionNumber: "desc" },
        select: { versionNumber: true },
      });
      const nextVer = (latest?.versionNumber ?? 0) + 1;
      quotationId = `qv_${randomUUID()}`;
      await tx.quotation.create({
        data: {
          id: quotationId,
          projectId,
          versionNumber: nextVer,
          label: (input.label || `v${nextVer} 連工帶料估價單`).trim(),
          status: input.status || "DRAFT",
          quoteDate: input.quoteDate,
          designCompany: (input.designCompany || "").trim(),
          contactName: (input.contactName || "").trim(),
          contactPhone: (input.contactPhone || "").trim(),
          projectName: (input.projectName || "").trim(),
          siteAddress: (input.siteAddress || "").trim(),
          handlerName: (input.handlerName || user.name).trim(),
          handlerPhone: (input.handlerPhone || "").trim(),
          defaultDiscount: input.defaultDiscount,
          includeFreight: input.includeFreight,
          freightManualOverride: input.freightManualOverride ?? null,
          termsJson: JSON.stringify(input.terms || []),
          customNotes: input.customNotes || "",
          itemsSubtotal: calc.itemsSubtotal,
          freightAmount: calc.freightAmount,
          subtotal: calc.subtotal,
          taxAmount: calc.taxAmount,
          totalAmount: calc.totalAmount,
          volumeTotal: calc.volumeTotal,
          createdById: user.id,
          createdByName: user.name,
        },
      });
    }

    if (input.items.length > 0) {
      await tx.quotationItem.createMany({
        data: input.items.map((item, idx) => {
          const lc = calc.lineResults[item.id];
          return {
            id: `${quotationId}_${idx}_${randomUUID().slice(0, 6)}`,
            quotationId,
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
      });
    }

    if (input.applyToProject) {
      // 僅更新案場報價金額（3-2 報價單用途），不干擾 7-1 加減帳
      const amount = Math.round(
        input.applyAmountType === "SUBTOTAL" ? calc.subtotal : calc.totalAmount,
      );
      appliedQuoteAmount = amount;
      await tx.project.update({
        where: { id: projectId },
        data: { quoteAmount: amount },
      });
    }
  });

  const versions = await getProjectQuotations(projectId);
  const version = versions.find((v) => v.id === quotationId!) || versions[0];
  return { version, versions, appliedQuoteAmount };
}

export async function deleteProjectQuotation(
  projectId: string,
  versionId: string,
): Promise<{ deleted: boolean; versions: QuotationVersion[] }> {
  const res = await prisma.quotation.deleteMany({
    where: { id: versionId, projectId },
  });
  const versions = await getProjectQuotations(projectId);
  return { deleted: res.count > 0, versions };
}
