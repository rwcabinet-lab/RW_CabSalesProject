import { describe, expect, it } from "vitest";
import {
  calculateQuotation,
  createQuoteItemFromCatalog,
  getFreightMultiplier,
  matchFreightRate,
} from "@/lib/quote-engine";
import {
  DEFAULT_QUOTE_CATALOG_ITEMS,
  DEFAULT_QUOTE_FREIGHT_RATES,
  DEFAULT_QUOTE_TERMS,
} from "@/lib/quote-default-data";
import {
  canManageQuoteCatalog,
  sanitizeFreightRatesForRole,
} from "@/lib/services/quote-service";

describe("連工帶料估價單核心試算引擎", () => {
  it("初始匯入品項、運費與條款完整且包含正確修正", () => {
    expect(DEFAULT_QUOTE_CATALOG_ITEMS.length).toBe(188);
    expect(DEFAULT_QUOTE_FREIGHT_RATES.length).toBe(20);
    expect(DEFAULT_QUOTE_TERMS.length).toBe(11);

    const wardrobe = DEFAULT_QUOTE_CATALOG_ITEMS.find((i) => i.name === "開放衣櫃");
    expect(wardrobe).toBeDefined();
    expect(wardrobe?.baseUnit).toBe("尺");
    expect(wardrobe?.listPrice).toBe(4000);
    expect(wardrobe?.allowedUnits).toEqual(["尺", "cm", "mm"]);

    const wall50 = DEFAULT_QUOTE_CATALOG_ITEMS.find((i) => i.name === "壁板_50mm");
    expect(wall50?.listPrice).toBe(500);

    const taitung = DEFAULT_QUOTE_FREIGHT_RATES.find((r) => r.city === "台東");
    expect(taitung?.costPrice).toBe(9500);
    expect(taitung?.quotePrice).toBe(14250);

    // 鋁條燈三筆重複品名須有各自規格區隔
    const strips = DEFAULT_QUOTE_CATALOG_ITEMS.filter((i) => i.name === "鋁條燈");
    expect(strips.length).toBe(3);
    expect(new Set(strips.map((s) => s.specLabel)).size).toBe(3);
  });

  it("櫃體以每尺牌價計算，切換 尺 / cm / mm 金額完全一致無尾差", () => {
    const wardrobe = DEFAULT_QUOTE_CATALOG_ITEMS.find((i) => i.name === "開放衣櫃")!;
    const baseItem = createQuoteItemFromCatalog(wardrobe, 0.8, "w1");
    baseItem.widthMm = 3600; // 12 尺
    baseItem.heightMm = 2400;
    baseItem.depthMm = 600;
    baseItem.qty = 2;

    const rChi = calculateQuotation({
      items: [{ ...baseItem, unit: "尺" }],
      includeFreight: false,
      siteAddress: "",
      freightRates: DEFAULT_QUOTE_FREIGHT_RATES,
    });
    const rCm = calculateQuotation({
      items: [{ ...baseItem, unit: "cm" }],
      includeFreight: false,
      siteAddress: "",
      freightRates: DEFAULT_QUOTE_FREIGHT_RATES,
    });
    const rMm = calculateQuotation({
      items: [{ ...baseItem, unit: "mm" }],
      includeFreight: false,
      siteAddress: "",
      freightRates: DEFAULT_QUOTE_FREIGHT_RATES,
    });

    // 12尺 * 4000 * 0.8 * 2座 = 76,800
    expect(rChi.itemsSubtotal).toBe(76800);
    expect(rCm.itemsSubtotal).toBe(76800);
    expect(rMm.itemsSubtotal).toBe(76800);

    expect(rChi.lineResults.w1.billingQty).toBe(12);
    expect(rCm.lineResults.w1.billingQty).toBe(360);
    expect(rMm.lineResults.w1.billingQty).toBe(3600);
    expect(rChi.taxAmount).toBe(3840);
    expect(rChi.totalAmount).toBe(80640);
  });

  it("未達最小寬度時自動補齊並標示 minQtyApplied", () => {
    const wardrobe = DEFAULT_QUOTE_CATALOG_ITEMS.find((i) => i.name === "開放衣櫃")!;
    const item = createQuoteItemFromCatalog(wardrobe, 1, "w-min");
    item.widthMm = 200; // 小於 1 尺 (300mm)
    item.qty = 1;

    const res = calculateQuotation({
      items: [item],
      includeFreight: false,
      siteAddress: "",
      freightRates: DEFAULT_QUOTE_FREIGHT_RATES,
    });
    expect(res.lineResults["w-min"].minQtyApplied).toBe(true);
    expect(res.lineResults["w-min"].billingQty).toBe(1);
    expect(res.itemsSubtotal).toBe(4000);
  });

  it("運費優先比對細項區域，並依材積套用加成", () => {
    expect(matchFreightRate("屏東縣恆春鎮", DEFAULT_QUOTE_FREIGHT_RATES)?.district).toBe("恆春");
    expect(matchFreightRate("屏東縣屏東市", DEFAULT_QUOTE_FREIGHT_RATES)?.city).toBe("屏東");
    expect(matchFreightRate("台南市新營區", DEFAULT_QUOTE_FREIGHT_RATES)?.district).toBe("新營");
    expect(matchFreightRate("台南市仁德區", DEFAULT_QUOTE_FREIGHT_RATES)?.city).toBe("台南");

    expect(getFreightMultiplier(500)).toBe(1);
    expect(getFreightMultiplier(1150)).toBe(1.5);
    expect(getFreightMultiplier(1400)).toBe(2);
  });

  it("分組副項可統計所屬細項金額與材積，且不影響空間主項重複加總", () => {
    const wardrobe = DEFAULT_QUOTE_CATALOG_ITEMS.find((i) => i.name === "開放衣櫃")!;
    const itemA = createQuoteItemFromCatalog(wardrobe, 1, "i1");
    itemA.widthMm = 900; // 3 尺 * 4000 = 12,000
    itemA.qty = 1;
    const itemB = createQuoteItemFromCatalog(wardrobe, 1, "i2");
    itemB.widthMm = 600; // 2 尺 * 4000 = 8,000
    itemB.qty = 1;

    const res = calculateQuotation({
      items: [
        {
          id: "g1",
          kind: "GROUP",
          groupCode: "A",
          name: "主臥",
          qty: 2,
          unit: "座",
          baseUnit: "座",
          allowedUnits: ["座"],
          pricingKind: "COUNT",
          listPrice: 0,
          discount: 1,
          minQty: 1,
        },
        {
          id: "s1",
          kind: "SUBGROUP",
          name: "衣櫃區",
          qty: 0,
          unit: "",
          baseUnit: "",
          allowedUnits: [],
          pricingKind: "COUNT",
          listPrice: 0,
          discount: 1,
          minQty: 0,
        },
        itemA,
        {
          id: "s2",
          kind: "SUBGROUP",
          name: "更衣區",
          qty: 0,
          unit: "",
          baseUnit: "",
          allowedUnits: [],
          pricingKind: "COUNT",
          listPrice: 0,
          discount: 1,
          minQty: 0,
        },
        itemB,
      ],
      includeFreight: false,
      siteAddress: "",
      freightRates: DEFAULT_QUOTE_FREIGHT_RATES,
    });

    expect(res.lineResults.s1.subtotal).toBe(12000);
    expect(res.lineResults.s2.subtotal).toBe(8000);
    expect(res.lineResults.g1.displayUnitPrice).toBe(20000);
    expect(res.lineResults.g1.subtotal).toBe(40000);
    expect(res.itemsSubtotal).toBe(40000);
  });

  it("主管以上角色才可編輯維護價格表，且非主管隱藏運費成本金額", () => {
    expect(canManageQuoteCatalog("ADMIN")).toBe(true);
    expect(canManageQuoteCatalog("LEVEL_MANAGER")).toBe(true);
    expect(canManageQuoteCatalog("SALES_MANAGER")).toBe(true);
    expect(canManageQuoteCatalog("SALES")).toBe(false);
    expect(canManageQuoteCatalog("ASSISTANT")).toBe(false);
    expect(canManageQuoteCatalog("SITE_ENGINEER")).toBe(false);

    const sampleRates = DEFAULT_QUOTE_FREIGHT_RATES.slice(0, 2);
    const forManager = sanitizeFreightRatesForRole(sampleRates, "SALES_MANAGER");
    const forSales = sanitizeFreightRatesForRole(sampleRates, "SALES");
    expect(forManager[0].costPrice).toBeGreaterThan(0);
    expect(forSales[0].costPrice).toBe(0);
    expect(forSales[0].quotePrice).toBe(sampleRates[0].quotePrice);
  });

  it("自訂規格支援固定數值自動帶入，且超出範圍或不等於固定值會產生攔截違規", () => {
    const customCat = {
      ...DEFAULT_QUOTE_CATALOG_ITEMS.find((i) => i.name === "開放衣櫃")!,
      id: "cat-custom-spec",
      customSpecs: [
        {
          id: "s-h-fixed",
          label: "高度 H",
          dimensionKey: "heightMm" as const,
          mode: "FIXED" as const,
          fixedValue: 450,
          unit: "mm",
        },
        {
          id: "s-d-range",
          label: "深度 D",
          dimensionKey: "depthMm" as const,
          mode: "RANGE" as const,
          minValue: 300,
          maxValue: 500,
          unit: "mm",
        },
        {
          id: "s-thickness",
          label: "板厚",
          mode: "FIXED" as const,
          fixedValue: 18,
          unit: "mm",
        },
      ],
    };

    const autoItem = createQuoteItemFromCatalog(customCat, 1, "i-spec");
    expect(autoItem.heightMm).toBe(450); // 固定數值自動帶入
    expect(autoItem.depthMm).toBe(500); // 預設 600 自動收斂至範圍上限 500

    const validRes = calculateQuotation({
      items: [autoItem],
      includeFreight: false,
      siteAddress: "",
      freightRates: DEFAULT_QUOTE_FREIGHT_RATES,
      catalogItems: [customCat],
    });
    expect(validRes.specViolations).toHaveLength(0);

    const invalidRes = calculateQuotation({
      items: [{ ...autoItem, heightMm: 500, depthMm: 600 }],
      includeFreight: false,
      siteAddress: "",
      freightRates: DEFAULT_QUOTE_FREIGHT_RATES,
      catalogItems: [customCat],
    });
    expect(invalidRes.specViolations).toHaveLength(1);
    expect(invalidRes.specViolations[0].message).toContain("固定為 450mm");
    expect(invalidRes.specViolations[0].message).toContain("須介於 300~500mm");
  });
});
