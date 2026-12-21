import { randomUUID } from "crypto";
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
  QuoteFreightRate,
  QuoteLineItem,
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

export async function getQuoteCatalog(role?: string | null): Promise<QuoteCatalogPayload> {
  const configs = await prisma.appConfig.findMany({
    where: {
      key: { in: [QUOTE_HEADER_KEY, QUOTE_CATALOG_KEY, QUOTE_FREIGHT_KEY, QUOTE_TERMS_KEY] },
    },
    select: { key: true, value: true },
  });
  const byKey = new Map(configs.map((c) => [c.key, c.value]));

  const header = parseJsonSafe<QuoteCompanyHeader>(
    byKey.get(QUOTE_HEADER_KEY),
    DEFAULT_QUOTE_COMPANY_HEADER,
  );
  const items = parseJsonSafe<QuoteCatalogItem[]>(
    byKey.get(QUOTE_CATALOG_KEY),
    DEFAULT_QUOTE_CATALOG_ITEMS,
  );
  const freightRates = parseJsonSafe<QuoteFreightRate[]>(
    byKey.get(QUOTE_FREIGHT_KEY),
    DEFAULT_QUOTE_FREIGHT_RATES,
  );
  const terms = parseJsonSafe<QuoteTermTemplate[]>(
    byKey.get(QUOTE_TERMS_KEY),
    DEFAULT_QUOTE_TERMS,
  );

  return {
    header,
    items: Array.isArray(items) && items.length > 0 ? items : DEFAULT_QUOTE_CATALOG_ITEMS,
    freightRates: Array.isArray(freightRates) && freightRates.length > 0 ? freightRates : DEFAULT_QUOTE_FREIGHT_RATES,
    terms: Array.isArray(terms) && terms.length > 0 ? terms : DEFAULT_QUOTE_TERMS,
    canEdit: canManageQuoteCatalog(role),
  };
}

export async function saveQuoteCatalog(input: {
  header?: QuoteCompanyHeader;
  items?: QuoteCatalogItem[];
  freightRates?: QuoteFreightRate[];
  terms?: QuoteTermTemplate[];
}): Promise<void> {
  const ops: Promise<void>[] = [];
  if (input.header) ops.push(upsertAppConfig(QUOTE_HEADER_KEY, input.header));
  if (input.items) ops.push(upsertAppConfig(QUOTE_CATALOG_KEY, input.items));
  if (input.freightRates) ops.push(upsertAppConfig(QUOTE_FREIGHT_KEY, input.freightRates));
  if (input.terms) ops.push(upsertAppConfig(QUOTE_TERMS_KEY, input.terms));
  await Promise.all(ops);
}

export async function getProjectQuotations(projectId: string): Promise<QuotationVersion[]> {
  const row = await prisma.appConfig.findUnique({
    where: { key: projectQuotesKey(projectId) },
    select: { value: true },
  });
  const list = parseJsonSafe<QuotationVersion[]>(row?.value, []);
  if (!Array.isArray(list)) return [];
  return list.sort((a, b) => b.versionNumber - a.versionNumber);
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
  const [catalog, existingList] = await Promise.all([
    getQuoteCatalog(null),
    getProjectQuotations(projectId),
  ]);

  const calc = calculateQuotation({
    items: input.items,
    includeFreight: input.includeFreight,
    siteAddress: input.siteAddress || "",
    freightRates: catalog.freightRates,
    freightManualOverride: input.freightManualOverride ?? null,
    catalogItems: catalog.items,
  });

  const nowIso = new Date().toISOString();
  const existingIdx = input.id ? existingList.findIndex((v) => v.id === input.id) : -1;
  let version: QuotationVersion;
  let nextList: QuotationVersion[];

  if (existingIdx >= 0) {
    const prev = existingList[existingIdx];
    version = {
      ...prev,
      label: (input.label || prev.label).trim(),
      status: input.status || prev.status,
      quoteDate: input.quoteDate,
      designCompany: (input.designCompany ?? prev.designCompany).trim(),
      contactName: (input.contactName ?? prev.contactName).trim(),
      contactPhone: (input.contactPhone ?? prev.contactPhone).trim(),
      projectName: (input.projectName ?? prev.projectName).trim(),
      siteAddress: (input.siteAddress ?? prev.siteAddress).trim(),
      handlerName: (input.handlerName ?? prev.handlerName).trim(),
      handlerPhone: (input.handlerPhone ?? prev.handlerPhone).trim(),
      defaultDiscount: input.defaultDiscount,
      includeFreight: input.includeFreight,
      freightManualOverride: input.freightManualOverride ?? null,
      items: input.items,
      terms: input.terms,
      customNotes: input.customNotes ?? prev.customNotes,
      itemsSubtotal: calc.itemsSubtotal,
      freightAmount: calc.freightAmount,
      subtotal: calc.subtotal,
      taxAmount: calc.taxAmount,
      totalAmount: calc.totalAmount,
      volumeTotal: calc.volumeTotal,
      updatedAt: nowIso,
    };
    nextList = existingList.map((v, i) => (i === existingIdx ? version : v));
  } else {
    const maxVer = existingList.reduce((acc, v) => Math.max(acc, v.versionNumber), 0);
    const nextVer = maxVer + 1;
    version = {
      id: `qv_${randomUUID()}`,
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
      items: input.items,
      terms: input.terms,
      customNotes: input.customNotes || "",
      itemsSubtotal: calc.itemsSubtotal,
      freightAmount: calc.freightAmount,
      subtotal: calc.subtotal,
      taxAmount: calc.taxAmount,
      totalAmount: calc.totalAmount,
      volumeTotal: calc.volumeTotal,
      createdById: user.id,
      createdByName: user.name,
      createdAt: nowIso,
      updatedAt: nowIso,
    };
    nextList = [version, ...existingList];
  }

  let appliedQuoteAmount: number | undefined;
  const writes: Promise<unknown>[] = [upsertAppConfig(projectQuotesKey(projectId), nextList)];

  if (input.applyToProject) {
    // 僅更新案場報價金額（3-2 報價單用途），不干擾 7-1 加減帳
    const amount = Math.round(
      input.applyAmountType === "SUBTOTAL" ? calc.subtotal : calc.totalAmount,
    );
    appliedQuoteAmount = amount;
    writes.push(
      prisma.project.update({
        where: { id: projectId },
        data: { quoteAmount: amount },
      }),
    );
  }

  await Promise.all(writes);
  return {
    version,
    versions: nextList.sort((a, b) => b.versionNumber - a.versionNumber),
    appliedQuoteAmount,
  };
}

export async function deleteProjectQuotation(
  projectId: string,
  versionId: string,
): Promise<{ deleted: boolean; versions: QuotationVersion[] }> {
  const existing = await getProjectQuotations(projectId);
  const next = existing.filter((v) => v.id !== versionId);
  if (next.length === existing.length) {
    return { deleted: false, versions: existing };
  }
  await upsertAppConfig(projectQuotesKey(projectId), next);
  return { deleted: true, versions: next };
}
