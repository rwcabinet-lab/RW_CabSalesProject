import type {
  QuoteCatalogItem,
  QuoteFreightRate,
  QuoteLineCalculated,
  QuoteLineItem,
  QuoteTotalsCalculated,
} from "./quote-types";

const round1 = (n: number) => Math.round((n + Number.EPSILON) * 10) / 10;
const round2 = (n: number) => Math.round((n + Number.EPSILON) * 100) / 100;

/** 解析如 "H1800~2400" 或 "D401~600" 之區間字串 */
export function parseDimensionRange(rangeStr?: string): [number, number] | null {
  if (!rangeStr) return null;
  const match = /[A-Za-z](\d+(?:\.\d+)?)\s*~\s*(\d+(?:\.\d+)?)/.exec(rangeStr.trim());
  if (!match) return null;
  const min = Number(match[1]);
  const max = Number(match[2]);
  if (!Number.isFinite(min) || !Number.isFinite(max)) return null;
  return [min, max];
}

export function isValueInRange(val: number | null | undefined, rangeStr?: string): boolean {
  if (val == null || !Number.isFinite(val) || val <= 0) return true;
  const parsed = parseDimensionRange(rangeStr);
  if (!parsed) return true;
  return val >= parsed[0] && val <= parsed[1];
}

/** 取得該品項可切換的計價單位清單 */
export function getSwitchableUnits(item: Pick<QuoteLineItem, "pricingKind" | "baseUnit" | "allowedUnits">): string[] {
  if (item.allowedUnits && item.allowedUnits.length > 0) return item.allowedUnits;
  if (item.pricingKind === "CABINET_LENGTH") return ["尺", "cm", "mm"];
  if (item.pricingKind === "LENGTH_STEP") return ["DM", "cm", "mm"];
  return [item.baseUnit || "式"];
}

/** 計算櫃體單位轉換係數（相對於基準單位 1 尺 = 300mm） */
function getLengthDivisorMm(unit: string): number {
  const u = unit.trim().toLowerCase();
  if (u === "尺") return 300;
  if (u === "dm") return 100;
  if (u === "cm") return 10;
  return 1; // mm
}

/**
 * 依施工地址比對運費價目表（優先比對區域 district，再比對縣市 city）
 */
export function matchFreightRate(
  address: string,
  rates: QuoteFreightRate[],
): QuoteFreightRate | null {
  const addr = (address || "").trim();
  if (!addr) return null;

  for (const r of rates) {
    if (r.district && addr.includes(r.district)) {
      return r;
    }
  }
  for (const r of rates) {
    if (r.city && addr.includes(r.city)) {
      return r;
    }
  }
  return null;
}

/** 依總材積計算運費加成倍率（>1300 ×2、>1100 ×1.5） */
export function getFreightMultiplier(volumeTotal: number): number {
  if (volumeTotal > 1300) return 2;
  if (volumeTotal > 1100) return 1.5;
  return 1;
}

/** 組裝品名顯示文字（對齊範本格式：品名．W寬．H高．D深 = 數量） */
export function formatQuoteLineName(item: QuoteLineItem): string {
  if (item.kind === "GROUP") {
    return item.name || "未命名空間";
  }
  if (item.kind === "SUBGROUP") {
    return item.name || "未命名分組";
  }
  const parts = [item.name];
  if (item.widthMm != null && item.widthMm > 0) parts.push(`W${item.widthMm}`);
  if (item.heightMm != null && item.heightMm > 0) parts.push(`H${item.heightMm}`);
  if (item.depthMm != null && item.depthMm > 0) parts.push(`D${item.depthMm}`);
  const base = parts.join("．");
  return item.qty > 0 ? `${base} = ${item.qty}` : base;
}

/** 計算單一細項金額、換算數量、最小量提示與材積 */
function calculateLeafItem(
  item: QuoteLineItem,
  catalogMap?: Map<string, QuoteCatalogItem>,
): QuoteLineCalculated {
  const w = item.widthMm && item.widthMm > 0 ? item.widthMm : 0;
  const h = item.heightMm && item.heightMm > 0 ? item.heightMm : 0;
  const d = item.depthMm && item.depthMm > 0 ? item.depthMm : 0;
  const qty = Math.max(0, Number(item.qty) || 0);
  const discount = Number.isFinite(item.discount) && item.discount >= 0 ? item.discount : 1;
  const listPrice = Number.isFinite(item.listPrice) && item.listPrice >= 0 ? item.listPrice : 0;
  const minQty = Number.isFinite(item.minQty) && item.minQty > 0 ? item.minQty : 1;
  const displayUnit = (item.customUnit?.trim() || item.unit || item.baseUnit || "式").trim();

  let billingQty = 1;
  let displayUnitPrice = Math.round(listPrice * discount);
  let subtotal = 0;
  let listSubtotal = 0;
  let minQtyApplied = false;

  let volumeTopBottom = 0;
  let volumeLeftRight = 0;
  let volumeBack = 0;
  let volumeTotal = 0;

  if (item.pricingKind === "CABINET_LENGTH") {
    // 基準價一律為「每尺 (300mm)」，切換尺/cm/mm 時精準換算無尾差
    const minMm = Math.max(300, Math.round(minQty * 300));
    const effectiveMm = w > 0 ? (w < minMm ? minMm : w) : minMm;
    if (w > 0 && w < minMm) minQtyApplied = true;
    const divisor = getLengthDivisorMm(item.unit || item.baseUnit);
    billingQty = round2(effectiveMm / divisor);

    // 精準小計以基準尺數計算，避免單位切換產生尾差
    const baseChi = effectiveMm / 300;
    listSubtotal = Math.round(listPrice * baseChi * qty);
    subtotal = Math.round(listPrice * discount * baseChi * qty);
    displayUnitPrice = round2(listPrice * discount * (divisor / 300));

    if (!item.excludeVolume && w > 0 && h > 0 && d > 0) {
      volumeTopBottom = round1((w * d) / 90000);
      volumeLeftRight = round1((h * d) / 90000);
      volumeBack = round1((w * h) / 90000);
      const hDiv = Math.max(0, Number(item.horizontalDividers) || 0);
      const vDiv = Math.max(0, Number(item.verticalDividers) || 0);
      const singleVol = volumeTopBottom * 2 + volumeTopBottom * hDiv + volumeLeftRight * 2 + volumeLeftRight * vDiv + volumeBack;
      volumeTotal = round1(singleVol * Math.max(1, qty));
    }
  } else if (item.pricingKind === "AREA_CAI") {
    // 門板／散板：寬(mm) * 高(mm) / 90000 = 才
    const rawCai = w > 0 && h > 0 ? (w * h) / 90000 : 0;
    const effectiveCai = rawCai > 0 ? (rawCai < minQty ? minQty : round1(rawCai)) : minQty;
    if (rawCai > 0 && rawCai < minQty) minQtyApplied = true;
    billingQty = effectiveCai;
    listSubtotal = Math.round(listPrice * effectiveCai * qty);
    subtotal = Math.round(listPrice * discount * effectiveCai * qty);
    displayUnitPrice = Math.round(listPrice * discount);

    if (!item.excludeVolume && w > 0 && h > 0) {
      volumeBack = round1((w * h) / 90000);
      volumeTotal = round1(volumeBack * Math.max(1, qty));
    }
  } else if (item.pricingKind === "LENGTH_STEP") {
    // 切料長度類（如鋁條燈 DM=100mm 步長、洗軌道溝 CM=10mm 步長）
    const baseStepMm = item.baseUnit.toLowerCase() === "dm" ? 100 : item.baseUnit.toLowerCase() === "cm" ? 10 : 1;
    const stepMm = minQty > 0 ? minQty : baseStepMm;
    const baseSteps = w > 0 ? Math.max(1, Math.ceil(w / stepMm)) : 1;
    const divisor = getLengthDivisorMm(item.unit || item.baseUnit);
    // 顯示數量依目前選擇單位換算（例如 1500mm → 15 DM / 150 cm / 1500 mm）
    const billedMm = baseSteps * stepMm;
    billingQty = round2(billedMm / divisor);
    listSubtotal = Math.round(listPrice * baseSteps * qty);
    subtotal = Math.round(listPrice * discount * baseSteps * qty);
    displayUnitPrice = round2(listPrice * discount * (divisor / stepMm));
  } else {
    // 一般件數類（組／支／片／個／孔／式／PC／樘）
    const effectiveQty = qty < minQty ? minQty : qty;
    if (qty > 0 && qty < minQty) minQtyApplied = true;
    billingQty = effectiveQty;
    displayUnitPrice = Math.round(listPrice * discount);
    listSubtotal = Math.round(listPrice * effectiveQty);
    subtotal = Math.round(displayUnitPrice * effectiveQty);
  }

  // 檢查高／深適用範圍警示
  let rangeWarning: string | undefined;
  const cat = item.catalogItemId ? catalogMap?.get(item.catalogItemId) : undefined;
  if (cat) {
    if (h > 0 && cat.heightRange && !isValueInRange(h, cat.heightRange)) {
      rangeWarning = `高度建議 ${cat.heightRange}`;
    } else if (d > 0 && cat.depthRange && !isValueInRange(d, cat.depthRange)) {
      rangeWarning = `深度建議 ${cat.depthRange}`;
    }
  }

  return {
    id: item.id,
    displayCode: "◇",
    displayName: formatQuoteLineName(item),
    billingQty,
    displayQty:
      item.pricingKind === "COUNT" ? billingQty : round2(billingQty * qty),
    displayUnit,
    displayUnitPrice,
    subtotal,
    listSubtotal,
    minQtyApplied,
    volumeTopBottom,
    volumeLeftRight,
    volumeBack,
    volumeTotal,
    rangeWarning,
  };
}

/**
 * 計算整張連工帶料估價單（主項小計、總材積、運費與加成、未稅合計、5% 稅金、含稅總計）
 */
export function calculateQuotation(params: {
  items: QuoteLineItem[];
  includeFreight: boolean;
  siteAddress: string;
  freightRates: QuoteFreightRate[];
  freightManualOverride?: number | null;
  catalogItems?: QuoteCatalogItem[];
}): QuoteTotalsCalculated {
  const { items, includeFreight, siteAddress, freightRates, freightManualOverride, catalogItems } = params;
  const catalogMap = catalogItems ? new Map(catalogItems.map((c) => [c.id, c])) : undefined;

  const lineResults: Record<string, QuoteLineCalculated> = {};
  let currentGroup: QuoteLineItem | null = null;
  let currentSubgroup: QuoteLineItem | null = null;
  let groupChildSubtotal = 0;
  let groupChildListTotal = 0;
  let groupChildVolume = 0;
  let subChildSubtotal = 0;
  let subChildListTotal = 0;
  let subChildVolume = 0;
  let groupCounter = 0;

  let itemsSubtotal = 0;
  let itemsListTotal = 0;
  let totalVolume = 0;

  const flushSubgroup = () => {
    if (!currentSubgroup) return;
    const sTotal = Math.round(subChildSubtotal);
    const sListTotal = Math.round(subChildListTotal);
    const sVol = round1(subChildVolume);
    lineResults[currentSubgroup.id] = {
      id: currentSubgroup.id,
      displayCode: "*",
      displayName: formatQuoteLineName(currentSubgroup),
      billingQty: 1,
      displayQty: 1,
      displayUnit: "式",
      displayUnitPrice: sTotal,
      subtotal: sTotal,
      listSubtotal: sListTotal,
      minQtyApplied: false,
      volumeTopBottom: 0,
      volumeLeftRight: 0,
      volumeBack: 0,
      volumeTotal: sVol,
    };
    currentSubgroup = null;
    subChildSubtotal = 0;
    subChildListTotal = 0;
    subChildVolume = 0;
  };

  const flushGroup = () => {
    flushSubgroup();
    if (!currentGroup) return;
    const gQty = Math.max(1, Number(currentGroup.qty) || 1);
    const gTotal = Math.round(groupChildSubtotal * gQty);
    const gListTotal = Math.round(groupChildListTotal * gQty);
    const gVol = round1(groupChildVolume * gQty);
    lineResults[currentGroup.id] = {
      id: currentGroup.id,
      displayCode: currentGroup.groupCode || String.fromCharCode(64 + Math.min(26, groupCounter)),
      displayName: formatQuoteLineName(currentGroup),
      billingQty: gQty,
      displayQty: gQty,
      displayUnit: currentGroup.customUnit?.trim() || "座",
      displayUnitPrice: Math.round(groupChildSubtotal),
      subtotal: gTotal,
      listSubtotal: gListTotal,
      minQtyApplied: false,
      volumeTopBottom: 0,
      volumeLeftRight: 0,
      volumeBack: 0,
      volumeTotal: gVol,
    };
    itemsSubtotal += gTotal;
    itemsListTotal += gListTotal;
    totalVolume += gVol;
    currentGroup = null;
    groupChildSubtotal = 0;
    groupChildListTotal = 0;
    groupChildVolume = 0;
  };

  for (const item of items) {
    if (item.kind === "GROUP") {
      flushGroup();
      groupCounter++;
      currentGroup = item;
    } else if (item.kind === "SUBGROUP") {
      flushSubgroup();
      currentSubgroup = item;
    } else {
      const calc = calculateLeafItem(item, catalogMap);
      lineResults[item.id] = calc;
      if (currentSubgroup) {
        subChildSubtotal += calc.subtotal;
        subChildListTotal += calc.listSubtotal;
        subChildVolume += calc.volumeTotal;
      }
      if (currentGroup) {
        groupChildSubtotal += calc.subtotal;
        groupChildListTotal += calc.listSubtotal;
        groupChildVolume += calc.volumeTotal;
      } else {
        itemsSubtotal += calc.subtotal;
        itemsListTotal += calc.listSubtotal;
        totalVolume += calc.volumeTotal;
      }
    }
  }
  flushGroup();

  totalVolume = round1(totalVolume);
  const matchedFreightRate = matchFreightRate(siteAddress, freightRates);
  const freightMultiplier = getFreightMultiplier(totalVolume);
  const suggestedFreightAmount = matchedFreightRate
    ? Math.round(matchedFreightRate.quotePrice * freightMultiplier)
    : 0;

  let freightAmount = 0;
  if (includeFreight) {
    freightAmount =
      freightManualOverride != null && Number.isFinite(freightManualOverride) && freightManualOverride >= 0
        ? Math.round(freightManualOverride)
        : suggestedFreightAmount;
  }

  const subtotal = Math.round(itemsSubtotal + freightAmount);
  const taxAmount = Math.round(subtotal * 0.05);
  const totalAmount = subtotal + taxAmount;

  return {
    lineResults,
    itemsSubtotal: Math.round(itemsSubtotal),
    itemsListTotal: Math.round(itemsListTotal),
    volumeTotal: totalVolume,
    matchedFreightRate,
    freightMultiplier,
    suggestedFreightAmount,
    freightAmount,
    subtotal,
    taxAmount,
    totalAmount,
  };
}

/** 產生新的估價單細項（由品項目錄拖曳或點擊加入） */
export function createQuoteItemFromCatalog(
  cat: QuoteCatalogItem,
  defaultDiscount: number,
  id: string,
): QuoteLineItem {
  const defaultWidth = cat.pricingKind === "CABINET_LENGTH" ? 1200 : cat.pricingKind === "AREA_CAI" ? 500 : cat.pricingKind === "LENGTH_STEP" ? 1000 : null;
  const defaultHeight = cat.pricingKind === "CABINET_LENGTH" ? 2400 : cat.pricingKind === "AREA_CAI" ? 600 : null;
  const defaultDepth = cat.pricingKind === "CABINET_LENGTH" ? 600 : null;

  return {
    id,
    kind: "ITEM",
    catalogItemId: cat.id,
    category: cat.category,
    name: cat.name,
    specLabel: cat.specLabel,
    widthMm: defaultWidth,
    heightMm: defaultHeight,
    depthMm: defaultDepth,
    qty: cat.pricingKind === "COUNT" ? Math.max(1, cat.minQty) : 1,
    unit: cat.baseUnit,
    baseUnit: cat.baseUnit,
    allowedUnits: cat.allowedUnits,
    pricingKind: cat.pricingKind,
    listPrice: cat.listPrice,
    discount: Number.isFinite(defaultDiscount) && defaultDiscount >= 0 ? defaultDiscount : 1,
    minQty: cat.minQty,
    excludeVolume: cat.excludeVolume,
    horizontalDividers: 0,
    verticalDividers: 0,
    note: "",
  };
}
