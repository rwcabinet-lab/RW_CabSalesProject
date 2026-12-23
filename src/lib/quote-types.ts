export type QuotePricingKind = "CABINET_LENGTH" | "AREA_CAI" | "LENGTH_STEP" | "COUNT";

export type QuoteLineKind = "GROUP" | "SUBGROUP" | "ITEM";

export type QuotePrintMode = "DETAIL" | "DETAIL_NO_PRICE" | "SUMMARY";

export type QuoteSpecMode = "RANGE" | "FIXED";

export type QuoteSpecDimensionKey = "widthMm" | "heightMm" | "depthMm";

export interface QuoteCustomSpec {
  id: string;
  /** 規格欄位名稱（例如：寬度 W、高度 H、深度 D、板厚、孔徑） */
  label: string;
  /** 若綁定 W/H/D 尺寸欄位，可自動帶入固定數值並執行嚴格防呆攔截 */
  dimensionKey?: QuoteSpecDimensionKey;
  mode: QuoteSpecMode;
  fixedValue?: number | null;
  minValue?: number | null;
  maxValue?: number | null;
  unit?: string;
}

export interface QuoteSpecViolation {
  lineId: string;
  itemName: string;
  message: string;
}

export interface QuoteCompanyHeader {
  companyName: string;
  address: string;
  phone: string;
  fax: string;
}

export interface QuoteCatalogItem {
  id: string;
  category: string;
  name: string;
  specLabel: string;
  heightRange?: string;
  depthRange?: string;
  minQty: number;
  baseUnit: string;
  allowedUnits: string[];
  pricingKind: QuotePricingKind;
  /** 牌價（統一取原檔 K 欄，無 K 欄則取 H 欄；櫃體基準為每尺 30cm） */
  listPrice: number;
  excludeVolume: boolean;
  note?: string;
  active: boolean;
  sortOrder: number;
  customSpecs?: QuoteCustomSpec[];
}

export interface QuoteFreightRate {
  id: string;
  vehicleType: string;
  city: string;
  district: string;
  costPrice: number;
  quotePrice: number;
  sortOrder: number;
}

export interface QuoteTermTemplate {
  id: string;
  text: string;
  defaultChecked: boolean;
  sortOrder: number;
}

export interface QuoteTermSelection {
  id: string;
  text: string;
  checked: boolean;
}

export interface QuoteLineItem {
  id: string;
  kind: QuoteLineKind;
  /** 若為 GROUP，代表空間主項代碼（例如 A, B, C） */
  groupCode?: string;
  /** 來源品項目錄 ID（手動自訂品項可為 null） */
  catalogItemId?: string | null;
  category?: string;
  name: string;
  specLabel?: string;
  /** 尺寸（統一以 mm 儲存） */
  widthMm?: number | null;
  heightMm?: number | null;
  depthMm?: number | null;
  /** 數量（主項為座數/套數，細項為件數） */
  qty: number;
  /** 切換後的顯示/計價單位（例如 尺 / cm / mm / DM / 才 / 組） */
  unit: string;
  /** 原品項基準單位（不可隨顯示切換改變，用於無誤差換算） */
  baseUnit: string;
  allowedUnits: string[];
  pricingKind: QuotePricingKind;
  /** 儲存當下的牌價快照（基準單位之整數元單價） */
  listPrice: number;
  /** 折數（預設帶入客戶預設折數，例如 0.80 / 1.00） */
  discount: number;
  /** 最小計價數量（櫃體為尺、才數為才、切料為 mm 步長、件數為最小數量） */
  minQty: number;
  excludeVolume?: boolean;
  /** 材積估算輔助：額外橫平層板數／直立隔板數 */
  horizontalDividers?: number;
  verticalDividers?: number;
  /** 自訂顯示單位（選填） */
  customUnit?: string;
  note?: string;
}

export interface QuoteLineCalculated {
  id: string;
  displayCode: string;
  displayName: string;
  billingQty: number;
  displayQty: number;
  displayUnit: string;
  /** 依目前顯示單位換算後之折後單價（僅供顯示） */
  displayUnitPrice: number;
  /** 整數元小計（以基準單位精準運算，不因切換單位產生尾差） */
  subtotal: number;
  /** 折前牌價小計 */
  listSubtotal: number;
  minQtyApplied: boolean;
  volumeTopBottom: number;
  volumeLeftRight: number;
  volumeBack: number;
  volumeTotal: number;
  /** 範圍提示（例如高度/深度超出該品項適用區間） */
  rangeWarning?: string;
}

export interface QuoteTotalsCalculated {
  lineResults: Record<string, QuoteLineCalculated>;
  itemsSubtotal: number;
  itemsListTotal: number;
  volumeTotal: number;
  matchedFreightRate: QuoteFreightRate | null;
  freightMultiplier: number;
  suggestedFreightAmount: number;
  freightAmount: number;
  subtotal: number;
  taxAmount: number;
  totalAmount: number;
  specViolations: QuoteSpecViolation[];
}

export interface QuotationVersion {
  id: string;
  projectId: string;
  versionNumber: number;
  label: string;
  status: "DRAFT" | "FINAL";
  quoteDate: string; // YYYY-MM-DD
  designCompany: string;
  contactName: string;
  contactPhone: string;
  projectName: string;
  siteAddress: string;
  handlerName: string;
  handlerPhone: string;
  defaultDiscount: number;
  includeFreight: boolean;
  freightManualOverride: number | null;
  items: QuoteLineItem[];
  terms: QuoteTermSelection[];
  customNotes: string;
  /** 存檔當時之計算快照 */
  itemsSubtotal: number;
  freightAmount: number;
  subtotal: number;
  taxAmount: number;
  totalAmount: number;
  volumeTotal: number;
  createdById: string;
  createdByName: string;
  createdAt: string;
  updatedAt: string;
}

export interface QuoteCatalogPayload {
  header: QuoteCompanyHeader;
  items: QuoteCatalogItem[];
  freightRates: QuoteFreightRate[];
  terms: QuoteTermTemplate[];
  canEdit: boolean;
}
