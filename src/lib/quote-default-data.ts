// 本檔案由系統櫥櫃報價單範本_20261221.xlsm 匯入產生之初始預設資料
// 後續皆可由主管以上角色（管理員／理級主管／業務主管）於系統介面維護覆寫
import type {
  QuoteCatalogItem,
  QuoteCompanyHeader,
  QuoteFreightRate,
  QuoteTermTemplate,
} from "./quote-types";

export const DEFAULT_QUOTE_COMPANY_HEADER: QuoteCompanyHeader = {
  companyName: "正  道  工  業  股  份  有  限  公  司",
  address: "台南市仁德區中正西路1015號",
  phone: "06-2664101",
  fax: "06-2664015",
};

export const DEFAULT_QUOTE_CATALOG_CATEGORIES = [
  "櫃體",
  "門板",
  "加工",
  "抽屜",
  "散板",
  "崁把手",
  "五金",
  "燈具",
  "工資",
  "其他",
] as const;

export const DEFAULT_QUOTE_CATALOG_ITEMS: QuoteCatalogItem[] = [
  {
    "id": "cat-001",
    "category": "櫃體",
    "name": "開放衣櫃",
    "specLabel": "H1800~2400 / D400~600",
    "heightRange": "H1800~2400",
    "depthRange": "D400~600",
    "minQty": 1,
    "baseUnit": "尺",
    "allowedUnits": [
      "尺",
      "cm",
      "mm"
    ],
    "pricingKind": "CABINET_LENGTH",
    "listPrice": 4000,
    "excludeVolume": false,
    "note": "吊衣桿*2、固隔*2",
    "active": true,
    "sortOrder": 1
  },
  {
    "id": "cat-002",
    "category": "櫃體",
    "name": "開放衣櫃(MR)",
    "specLabel": "H1800~2400 / D400~600",
    "heightRange": "H1800~2400",
    "depthRange": "D400~600",
    "minQty": 1,
    "baseUnit": "尺",
    "allowedUnits": [
      "尺",
      "cm",
      "mm"
    ],
    "pricingKind": "CABINET_LENGTH",
    "listPrice": 7400,
    "excludeVolume": false,
    "note": "吊衣桿*2、固隔*3",
    "active": true,
    "sortOrder": 2
  },
  {
    "id": "cat-003",
    "category": "櫃體",
    "name": "推拉門衣櫃-無門片",
    "specLabel": "H1800~2400 / D401~600",
    "heightRange": "H1800~2400",
    "depthRange": "D401~600",
    "minQty": 1,
    "baseUnit": "尺",
    "allowedUnits": [
      "尺",
      "cm",
      "mm"
    ],
    "pricingKind": "CABINET_LENGTH",
    "listPrice": 7000,
    "excludeVolume": false,
    "note": "吊衣桿*2、固隔*2",
    "active": true,
    "sortOrder": 3
  },
  {
    "id": "cat-004",
    "category": "櫃體",
    "name": "推拉門矮櫃-無門片",
    "specLabel": "H601~1200 / D400~600",
    "heightRange": "H601~1200",
    "depthRange": "D400~600",
    "minQty": 1,
    "baseUnit": "尺",
    "allowedUnits": [
      "尺",
      "cm",
      "mm"
    ],
    "pricingKind": "CABINET_LENGTH",
    "listPrice": 3500,
    "excludeVolume": false,
    "note": "吊衣桿*2、固隔*2",
    "active": true,
    "sortOrder": 4
  },
  {
    "id": "cat-005",
    "category": "櫃體",
    "name": "電器櫃-無門片",
    "specLabel": "H1800~2400 / D400~600",
    "heightRange": "H1800~2400",
    "depthRange": "D400~600",
    "minQty": 1,
    "baseUnit": "尺",
    "allowedUnits": [
      "尺",
      "cm",
      "mm"
    ],
    "pricingKind": "CABINET_LENGTH",
    "listPrice": 4000,
    "excludeVolume": false,
    "note": "固隔*4、活隔*1",
    "active": true,
    "sortOrder": 5
  },
  {
    "id": "cat-006",
    "category": "櫃體",
    "name": "開放鞋櫃",
    "specLabel": "H1800~2400 / D200~400",
    "heightRange": "H1800~2400",
    "depthRange": "D200~400",
    "minQty": 1,
    "baseUnit": "尺",
    "allowedUnits": [
      "尺",
      "cm",
      "mm"
    ],
    "pricingKind": "CABINET_LENGTH",
    "listPrice": 3700,
    "excludeVolume": false,
    "note": "固隔*1、活隔*9",
    "active": true,
    "sortOrder": 6
  },
  {
    "id": "cat-007",
    "category": "櫃體",
    "name": "鏡櫃",
    "specLabel": "H601~1200 / D200~400",
    "heightRange": "H601~1200",
    "depthRange": "D200~400",
    "minQty": 1,
    "baseUnit": "尺",
    "allowedUnits": [
      "尺",
      "cm",
      "mm"
    ],
    "pricingKind": "CABINET_LENGTH",
    "listPrice": 3600,
    "excludeVolume": false,
    "note": "P8鋁框明鏡",
    "active": true,
    "sortOrder": 7
  },
  {
    "id": "cat-008",
    "category": "櫃體",
    "name": "開放高櫃",
    "specLabel": "H1800~2400 / D401~600",
    "heightRange": "H1800~2400",
    "depthRange": "D401~600",
    "minQty": 1,
    "baseUnit": "尺",
    "allowedUnits": [
      "尺",
      "cm",
      "mm"
    ],
    "pricingKind": "CABINET_LENGTH",
    "listPrice": 4000,
    "excludeVolume": false,
    "note": "固隔*1、活隔*3",
    "active": true,
    "sortOrder": 8
  },
  {
    "id": "cat-009",
    "category": "櫃體",
    "name": "開放高櫃",
    "specLabel": "H1800~2400 / D201~400",
    "heightRange": "H1800~2400",
    "depthRange": "D201~400",
    "minQty": 1,
    "baseUnit": "尺",
    "allowedUnits": [
      "尺",
      "cm",
      "mm"
    ],
    "pricingKind": "CABINET_LENGTH",
    "listPrice": 3300,
    "excludeVolume": false,
    "note": "固隔*1、活隔*3",
    "active": true,
    "sortOrder": 9
  },
  {
    "id": "cat-010",
    "category": "櫃體",
    "name": "開放高櫃",
    "specLabel": "H1800~2400 / D100~200",
    "heightRange": "H1800~2400",
    "depthRange": "D100~200",
    "minQty": 1,
    "baseUnit": "尺",
    "allowedUnits": [
      "尺",
      "cm",
      "mm"
    ],
    "pricingKind": "CABINET_LENGTH",
    "listPrice": 2500,
    "excludeVolume": false,
    "note": "固隔*1、活隔*3",
    "active": true,
    "sortOrder": 10
  },
  {
    "id": "cat-011",
    "category": "櫃體",
    "name": "開放高櫃(MR)",
    "specLabel": "H1800~2400 / D401~600",
    "heightRange": "H1800~2400",
    "depthRange": "D401~600",
    "minQty": 1,
    "baseUnit": "尺",
    "allowedUnits": [
      "尺",
      "cm",
      "mm"
    ],
    "pricingKind": "CABINET_LENGTH",
    "listPrice": 8000,
    "excludeVolume": false,
    "note": "固隔*1、活隔*3",
    "active": true,
    "sortOrder": 11
  },
  {
    "id": "cat-012",
    "category": "櫃體",
    "name": "開放高櫃(MR)",
    "specLabel": "H1800~2400 / D201~400",
    "heightRange": "H1800~2400",
    "depthRange": "D201~400",
    "minQty": 1,
    "baseUnit": "尺",
    "allowedUnits": [
      "尺",
      "cm",
      "mm"
    ],
    "pricingKind": "CABINET_LENGTH",
    "listPrice": 6600,
    "excludeVolume": false,
    "note": "固隔*1、活隔*3",
    "active": true,
    "sortOrder": 12
  },
  {
    "id": "cat-013",
    "category": "櫃體",
    "name": "開放高櫃(MR)",
    "specLabel": "H1800~2400 / D100~200",
    "heightRange": "H1800~2400",
    "depthRange": "D100~200",
    "minQty": 1,
    "baseUnit": "尺",
    "allowedUnits": [
      "尺",
      "cm",
      "mm"
    ],
    "pricingKind": "CABINET_LENGTH",
    "listPrice": 5000,
    "excludeVolume": false,
    "note": "固隔*1、活隔*3",
    "active": true,
    "sortOrder": 13
  },
  {
    "id": "cat-014",
    "category": "櫃體",
    "name": "開放半高櫃",
    "specLabel": "H1200~1800 / D401~600",
    "heightRange": "H1200~1800",
    "depthRange": "D401~600",
    "minQty": 1,
    "baseUnit": "尺",
    "allowedUnits": [
      "尺",
      "cm",
      "mm"
    ],
    "pricingKind": "CABINET_LENGTH",
    "listPrice": 3400,
    "excludeVolume": false,
    "note": "固隔*1、活隔*2",
    "active": true,
    "sortOrder": 14
  },
  {
    "id": "cat-015",
    "category": "櫃體",
    "name": "開放半高櫃",
    "specLabel": "H1200~1800 / D201~400",
    "heightRange": "H1200~1800",
    "depthRange": "D201~400",
    "minQty": 1,
    "baseUnit": "尺",
    "allowedUnits": [
      "尺",
      "cm",
      "mm"
    ],
    "pricingKind": "CABINET_LENGTH",
    "listPrice": 2800,
    "excludeVolume": false,
    "note": "固隔*1、活隔*2",
    "active": true,
    "sortOrder": 15
  },
  {
    "id": "cat-016",
    "category": "櫃體",
    "name": "開放半高櫃",
    "specLabel": "H1200~1800 / D100~200",
    "heightRange": "H1200~1800",
    "depthRange": "D100~200",
    "minQty": 1,
    "baseUnit": "尺",
    "allowedUnits": [
      "尺",
      "cm",
      "mm"
    ],
    "pricingKind": "CABINET_LENGTH",
    "listPrice": 2100,
    "excludeVolume": false,
    "note": "固隔*1、活隔*2",
    "active": true,
    "sortOrder": 16
  },
  {
    "id": "cat-017",
    "category": "櫃體",
    "name": "開放矮櫃",
    "specLabel": "H601~1200 / D401~600",
    "heightRange": "H601~1200",
    "depthRange": "D401~600",
    "minQty": 1,
    "baseUnit": "尺",
    "allowedUnits": [
      "尺",
      "cm",
      "mm"
    ],
    "pricingKind": "CABINET_LENGTH",
    "listPrice": 2800,
    "excludeVolume": false,
    "note": "檯面1.8板、活隔*3",
    "active": true,
    "sortOrder": 17
  },
  {
    "id": "cat-018",
    "category": "櫃體",
    "name": "開放矮櫃",
    "specLabel": "H601~1200 / D201~400",
    "heightRange": "H601~1200",
    "depthRange": "D201~400",
    "minQty": 1,
    "baseUnit": "尺",
    "allowedUnits": [
      "尺",
      "cm",
      "mm"
    ],
    "pricingKind": "CABINET_LENGTH",
    "listPrice": 2200,
    "excludeVolume": false,
    "note": "檯面1.8板、活隔*3",
    "active": true,
    "sortOrder": 18
  },
  {
    "id": "cat-019",
    "category": "櫃體",
    "name": "開放矮櫃",
    "specLabel": "H601~1200 / D100~200",
    "heightRange": "H601~1200",
    "depthRange": "D100~200",
    "minQty": 1,
    "baseUnit": "尺",
    "allowedUnits": [
      "尺",
      "cm",
      "mm"
    ],
    "pricingKind": "CABINET_LENGTH",
    "listPrice": 1700,
    "excludeVolume": false,
    "note": "檯面1.8板、活隔*3",
    "active": true,
    "sortOrder": 19
  },
  {
    "id": "cat-020",
    "category": "櫃體",
    "name": "開放吊櫃",
    "specLabel": "H201~1200 / D401~600",
    "heightRange": "H201~1200",
    "depthRange": "D401~600",
    "minQty": 1,
    "baseUnit": "尺",
    "allowedUnits": [
      "尺",
      "cm",
      "mm"
    ],
    "pricingKind": "CABINET_LENGTH",
    "listPrice": 2100,
    "excludeVolume": false,
    "note": "活隔*2",
    "active": true,
    "sortOrder": 20
  },
  {
    "id": "cat-021",
    "category": "櫃體",
    "name": "開放吊櫃",
    "specLabel": "H201~1200 / D201~400",
    "heightRange": "H201~1200",
    "depthRange": "D201~400",
    "minQty": 1,
    "baseUnit": "尺",
    "allowedUnits": [
      "尺",
      "cm",
      "mm"
    ],
    "pricingKind": "CABINET_LENGTH",
    "listPrice": 1600,
    "excludeVolume": false,
    "note": "活隔*2",
    "active": true,
    "sortOrder": 21
  },
  {
    "id": "cat-022",
    "category": "櫃體",
    "name": "開放吊櫃",
    "specLabel": "H201~1200 / D100~200",
    "heightRange": "H201~1200",
    "depthRange": "D100~200",
    "minQty": 1,
    "baseUnit": "尺",
    "allowedUnits": [
      "尺",
      "cm",
      "mm"
    ],
    "pricingKind": "CABINET_LENGTH",
    "listPrice": 1200,
    "excludeVolume": false,
    "note": "活隔*2",
    "active": true,
    "sortOrder": 22
  },
  {
    "id": "cat-023",
    "category": "櫃體",
    "name": "開放矮櫃",
    "specLabel": "H100~600 / D401~600",
    "heightRange": "H100~600",
    "depthRange": "D401~600",
    "minQty": 1,
    "baseUnit": "尺",
    "allowedUnits": [
      "尺",
      "cm",
      "mm"
    ],
    "pricingKind": "CABINET_LENGTH",
    "listPrice": 2000,
    "excludeVolume": false,
    "note": "檯面1.8板、活隔*1",
    "active": true,
    "sortOrder": 23
  },
  {
    "id": "cat-024",
    "category": "櫃體",
    "name": "開放矮櫃",
    "specLabel": "H100~600 / D201~400",
    "heightRange": "H100~600",
    "depthRange": "D201~400",
    "minQty": 1,
    "baseUnit": "尺",
    "allowedUnits": [
      "尺",
      "cm",
      "mm"
    ],
    "pricingKind": "CABINET_LENGTH",
    "listPrice": 1700,
    "excludeVolume": false,
    "note": "檯面1.8板、活隔*1",
    "active": true,
    "sortOrder": 24
  },
  {
    "id": "cat-025",
    "category": "櫃體",
    "name": "開放矮櫃",
    "specLabel": "H100~600 / D100~200",
    "heightRange": "H100~600",
    "depthRange": "D100~200",
    "minQty": 1,
    "baseUnit": "尺",
    "allowedUnits": [
      "尺",
      "cm",
      "mm"
    ],
    "pricingKind": "CABINET_LENGTH",
    "listPrice": 1400,
    "excludeVolume": false,
    "note": "檯面1.8板、活隔*1",
    "active": true,
    "sortOrder": 25
  },
  {
    "id": "cat-026",
    "category": "櫃體",
    "name": "造型開放櫃",
    "specLabel": "H100~600",
    "heightRange": "H100~600",
    "minQty": 1,
    "baseUnit": "尺",
    "allowedUnits": [
      "尺",
      "cm",
      "mm"
    ],
    "pricingKind": "CABINET_LENGTH",
    "listPrice": 5800,
    "excludeVolume": false,
    "active": true,
    "sortOrder": 26
  },
  {
    "id": "cat-027",
    "category": "櫃體",
    "name": "造型更衣室",
    "specLabel": "",
    "minQty": 1,
    "baseUnit": "尺",
    "allowedUnits": [
      "尺",
      "cm",
      "mm"
    ],
    "pricingKind": "CABINET_LENGTH",
    "listPrice": 6700,
    "excludeVolume": false,
    "active": true,
    "sortOrder": 27
  },
  {
    "id": "cat-028",
    "category": "櫃體",
    "name": "造型更衣室_含鋁條燈",
    "specLabel": "",
    "minQty": 1,
    "baseUnit": "尺",
    "allowedUnits": [
      "尺",
      "cm",
      "mm"
    ],
    "pricingKind": "CABINET_LENGTH",
    "listPrice": 7700,
    "excludeVolume": false,
    "active": true,
    "sortOrder": 28
  },
  {
    "id": "cat-029",
    "category": "櫃體",
    "name": "書桌",
    "specLabel": "H100~800 / D100~600",
    "heightRange": "H100~800",
    "depthRange": "D100~600",
    "minQty": 1,
    "baseUnit": "尺",
    "allowedUnits": [
      "尺",
      "cm",
      "mm"
    ],
    "pricingKind": "CABINET_LENGTH",
    "listPrice": 2600,
    "excludeVolume": false,
    "note": "檯面1.8板、左右桌腳",
    "active": true,
    "sortOrder": 29
  },
  {
    "id": "cat-030",
    "category": "櫃體",
    "name": "架高床架_無收納",
    "specLabel": "H350 / D100~2200",
    "heightRange": "H350",
    "depthRange": "D100~2200",
    "minQty": 1,
    "baseUnit": "尺",
    "allowedUnits": [
      "尺",
      "cm",
      "mm"
    ],
    "pricingKind": "CABINET_LENGTH",
    "listPrice": 4300,
    "excludeVolume": false,
    "note": "無收納，抽屜另計",
    "active": true,
    "sortOrder": 30
  },
  {
    "id": "cat-031",
    "category": "櫃體",
    "name": "架高床架_上掀收納",
    "specLabel": "H350 / D100~2200",
    "heightRange": "H350",
    "depthRange": "D100~2200",
    "minQty": 1,
    "baseUnit": "尺",
    "allowedUnits": [
      "尺",
      "cm",
      "mm"
    ],
    "pricingKind": "CABINET_LENGTH",
    "listPrice": 6100,
    "excludeVolume": false,
    "note": "上掀收納，上掀門*6",
    "active": true,
    "sortOrder": 31
  },
  {
    "id": "cat-032",
    "category": "櫃體",
    "name": "浴櫃白色發泡板_H450",
    "specLabel": "H450 / D100~600",
    "heightRange": "H450",
    "depthRange": "D100~600",
    "minQty": 1,
    "baseUnit": "尺",
    "allowedUnits": [
      "尺",
      "cm",
      "mm"
    ],
    "pricingKind": "CABINET_LENGTH",
    "listPrice": 3500,
    "excludeVolume": false,
    "note": "發泡斜把手門板",
    "active": true,
    "sortOrder": 32
  },
  {
    "id": "cat-033",
    "category": "櫃體",
    "name": "浴櫃白色發泡板_H600",
    "specLabel": "H100~600 / D100~600",
    "heightRange": "H100~600",
    "depthRange": "D100~600",
    "minQty": 1,
    "baseUnit": "尺",
    "allowedUnits": [
      "尺",
      "cm",
      "mm"
    ],
    "pricingKind": "CABINET_LENGTH",
    "listPrice": 4500,
    "excludeVolume": false,
    "note": "發泡斜把手門板",
    "active": true,
    "sortOrder": 33
  },
  {
    "id": "cat-034",
    "category": "櫃體",
    "name": "浴櫃彩色發泡板",
    "specLabel": "H450 / D600",
    "heightRange": "H450",
    "depthRange": "D600",
    "minQty": 1,
    "baseUnit": "尺",
    "allowedUnits": [
      "尺",
      "cm",
      "mm"
    ],
    "pricingKind": "CABINET_LENGTH",
    "listPrice": 4200,
    "excludeVolume": false,
    "note": "發泡斜把手門板",
    "active": true,
    "sortOrder": 34
  },
  {
    "id": "cat-035",
    "category": "櫃體",
    "name": "床頭板平貼",
    "specLabel": "H601~1200",
    "heightRange": "H601~1200",
    "minQty": 1,
    "baseUnit": "尺",
    "allowedUnits": [
      "尺",
      "cm",
      "mm"
    ],
    "pricingKind": "CABINET_LENGTH",
    "listPrice": 500,
    "excludeVolume": false,
    "active": true,
    "sortOrder": 35
  },
  {
    "id": "cat-036",
    "category": "櫃體",
    "name": "床頭板加厚",
    "specLabel": "H601~1200",
    "heightRange": "H601~1200",
    "minQty": 1,
    "baseUnit": "尺",
    "allowedUnits": [
      "尺",
      "cm",
      "mm"
    ],
    "pricingKind": "CABINET_LENGTH",
    "listPrice": 1000,
    "excludeVolume": false,
    "active": true,
    "sortOrder": 36
  },
  {
    "id": "cat-037",
    "category": "櫃體",
    "name": "電視牆壁板平貼",
    "specLabel": "H1800~2400",
    "heightRange": "H1800~2400",
    "minQty": 1,
    "baseUnit": "尺",
    "allowedUnits": [
      "尺",
      "cm",
      "mm"
    ],
    "pricingKind": "CABINET_LENGTH",
    "listPrice": 1200,
    "excludeVolume": false,
    "active": true,
    "sortOrder": 37
  },
  {
    "id": "cat-038",
    "category": "櫃體",
    "name": "電視牆壁板加厚",
    "specLabel": "H1800~2400",
    "heightRange": "H1800~2400",
    "minQty": 1,
    "baseUnit": "尺",
    "allowedUnits": [
      "尺",
      "cm",
      "mm"
    ],
    "pricingKind": "CABINET_LENGTH",
    "listPrice": 1700,
    "excludeVolume": false,
    "active": true,
    "sortOrder": 38
  },
  {
    "id": "cat-039",
    "category": "櫃體",
    "name": "開門矮櫃",
    "specLabel": "H601~1200 / D201~400",
    "heightRange": "H601~1200",
    "depthRange": "D201~400",
    "minQty": 1,
    "baseUnit": "尺",
    "allowedUnits": [
      "尺",
      "cm",
      "mm"
    ],
    "pricingKind": "CABINET_LENGTH",
    "listPrice": 2900,
    "excludeVolume": false,
    "note": "4E門、斜背把手",
    "active": true,
    "sortOrder": 39
  },
  {
    "id": "cat-040",
    "category": "門板",
    "name": "側包板",
    "specLabel": "H10~2780",
    "heightRange": "H10~2780",
    "minQty": 1,
    "baseUnit": "才",
    "allowedUnits": [
      "才"
    ],
    "pricingKind": "AREA_CAI",
    "listPrice": 120,
    "excludeVolume": false,
    "note": "T08/T1.8相同",
    "active": true,
    "sortOrder": 40
  },
  {
    "id": "cat-041",
    "category": "門板",
    "name": "側包板_25mm",
    "specLabel": "H10~2780",
    "heightRange": "H10~2780",
    "minQty": 2,
    "baseUnit": "才",
    "allowedUnits": [
      "才"
    ],
    "pricingKind": "AREA_CAI",
    "listPrice": 210,
    "excludeVolume": false,
    "active": true,
    "sortOrder": 41
  },
  {
    "id": "cat-042",
    "category": "門板",
    "name": "側包板_50mm",
    "specLabel": "H10~900",
    "heightRange": "H10~900",
    "minQty": 3,
    "baseUnit": "才",
    "allowedUnits": [
      "才"
    ],
    "pricingKind": "AREA_CAI",
    "listPrice": 500,
    "excludeVolume": false,
    "active": true,
    "sortOrder": 42
  },
  {
    "id": "cat-043",
    "category": "門板",
    "name": "4E門板",
    "specLabel": "H10~1024 / W10~500",
    "heightRange": "H10~1024",
    "depthRange": "W10~500",
    "minQty": 1,
    "baseUnit": "才",
    "allowedUnits": [
      "才"
    ],
    "pricingKind": "AREA_CAI",
    "listPrice": 120,
    "excludeVolume": false,
    "active": true,
    "sortOrder": 43
  },
  {
    "id": "cat-044",
    "category": "門板",
    "name": "4E門板",
    "specLabel": "H1025~1696 / W10~500",
    "heightRange": "H1025~1696",
    "depthRange": "W10~500",
    "minQty": 1,
    "baseUnit": "才",
    "allowedUnits": [
      "才"
    ],
    "pricingKind": "AREA_CAI",
    "listPrice": 130,
    "excludeVolume": false,
    "active": true,
    "sortOrder": 44
  },
  {
    "id": "cat-045",
    "category": "門板",
    "name": "4E門板",
    "specLabel": "H1697~2304 / W10~500",
    "heightRange": "H1697~2304",
    "depthRange": "W10~500",
    "minQty": 1,
    "baseUnit": "才",
    "allowedUnits": [
      "才"
    ],
    "pricingKind": "AREA_CAI",
    "listPrice": 140,
    "excludeVolume": false,
    "active": true,
    "sortOrder": 45
  },
  {
    "id": "cat-046",
    "category": "門板",
    "name": "4E門板",
    "specLabel": "H2305~2780 / W10~500",
    "heightRange": "H2305~2780",
    "depthRange": "W10~500",
    "minQty": 1,
    "baseUnit": "才",
    "allowedUnits": [
      "才"
    ],
    "pricingKind": "AREA_CAI",
    "listPrice": 150,
    "excludeVolume": false,
    "active": true,
    "sortOrder": 46
  },
  {
    "id": "cat-047",
    "category": "門板",
    "name": "4E門板(MR)",
    "specLabel": "H10~2780 (款1)",
    "heightRange": "H10~2780",
    "minQty": 1,
    "baseUnit": "才",
    "allowedUnits": [
      "才"
    ],
    "pricingKind": "AREA_CAI",
    "listPrice": 340,
    "excludeVolume": false,
    "active": true,
    "sortOrder": 47
  },
  {
    "id": "cat-048",
    "category": "門板",
    "name": "4E門板(MR)",
    "specLabel": "H10~2780 (款2)",
    "heightRange": "H10~2780",
    "minQty": 1,
    "baseUnit": "才",
    "allowedUnits": [
      "才"
    ],
    "pricingKind": "AREA_CAI",
    "listPrice": 440,
    "excludeVolume": false,
    "active": true,
    "sortOrder": 48
  },
  {
    "id": "cat-049",
    "category": "門板",
    "name": "BY百葉門板",
    "specLabel": "H10~2780",
    "heightRange": "H10~2780",
    "minQty": 4,
    "baseUnit": "才",
    "allowedUnits": [
      "才"
    ],
    "pricingKind": "AREA_CAI",
    "listPrice": 1200,
    "excludeVolume": false,
    "active": true,
    "sortOrder": 49
  },
  {
    "id": "cat-050",
    "category": "門板",
    "name": "圓弧BY百葉門板",
    "specLabel": "H10~2780",
    "heightRange": "H10~2780",
    "minQty": 4,
    "baseUnit": "才",
    "allowedUnits": [
      "才"
    ],
    "pricingKind": "AREA_CAI",
    "listPrice": 1600,
    "excludeVolume": false,
    "active": true,
    "sortOrder": 50
  },
  {
    "id": "cat-051",
    "category": "門板",
    "name": "框型門板",
    "specLabel": "H10~2780",
    "heightRange": "H10~2780",
    "minQty": 3,
    "baseUnit": "才",
    "allowedUnits": [
      "才"
    ],
    "pricingKind": "AREA_CAI",
    "listPrice": 320,
    "excludeVolume": false,
    "active": true,
    "sortOrder": 51
  },
  {
    "id": "cat-052",
    "category": "門板",
    "name": "玻璃H框型門板",
    "specLabel": "H10~2780",
    "heightRange": "H10~2780",
    "minQty": 3,
    "baseUnit": "才",
    "allowedUnits": [
      "才"
    ],
    "pricingKind": "AREA_CAI",
    "listPrice": 320,
    "excludeVolume": false,
    "active": true,
    "sortOrder": 52
  },
  {
    "id": "cat-053",
    "category": "門板",
    "name": "玻璃C框型門板",
    "specLabel": "H10~2780",
    "heightRange": "H10~2780",
    "minQty": 3,
    "baseUnit": "才",
    "allowedUnits": [
      "才"
    ],
    "pricingKind": "AREA_CAI",
    "listPrice": 340,
    "excludeVolume": false,
    "active": true,
    "sortOrder": 53
  },
  {
    "id": "cat-054",
    "category": "門板",
    "name": "玻璃框型門板",
    "specLabel": "H10~2780",
    "heightRange": "H10~2780",
    "minQty": 3,
    "baseUnit": "才",
    "allowedUnits": [
      "才"
    ],
    "pricingKind": "AREA_CAI",
    "listPrice": 360,
    "excludeVolume": false,
    "active": true,
    "sortOrder": 54
  },
  {
    "id": "cat-055",
    "category": "門板",
    "name": "玻璃框型格柵門板",
    "specLabel": "H10~2780",
    "heightRange": "H10~2780",
    "minQty": 4,
    "baseUnit": "才",
    "allowedUnits": [
      "才"
    ],
    "pricingKind": "AREA_CAI",
    "listPrice": 1200,
    "excludeVolume": false,
    "active": true,
    "sortOrder": 55
  },
  {
    "id": "cat-056",
    "category": "門板",
    "name": "細框框型門板",
    "specLabel": "H10~2780",
    "heightRange": "H10~2780",
    "minQty": 3,
    "baseUnit": "才",
    "allowedUnits": [
      "才"
    ],
    "pricingKind": "AREA_CAI",
    "listPrice": 360,
    "excludeVolume": false,
    "active": true,
    "sortOrder": 56
  },
  {
    "id": "cat-057",
    "category": "門板",
    "name": "立體框型門板",
    "specLabel": "H10~2780",
    "heightRange": "H10~2780",
    "minQty": 3,
    "baseUnit": "才",
    "allowedUnits": [
      "才"
    ],
    "pricingKind": "AREA_CAI",
    "listPrice": 400,
    "excludeVolume": false,
    "active": true,
    "sortOrder": 57
  },
  {
    "id": "cat-058",
    "category": "門板",
    "name": "復古框型門板",
    "specLabel": "H10~2780",
    "heightRange": "H10~2780",
    "minQty": 3,
    "baseUnit": "才",
    "allowedUnits": [
      "才"
    ],
    "pricingKind": "AREA_CAI",
    "listPrice": 900,
    "excludeVolume": false,
    "active": true,
    "sortOrder": 58
  },
  {
    "id": "cat-059",
    "category": "門板",
    "name": "復古雙區框型門板",
    "specLabel": "H10~2780",
    "heightRange": "H10~2780",
    "minQty": 5,
    "baseUnit": "才",
    "allowedUnits": [
      "才"
    ],
    "pricingKind": "AREA_CAI",
    "listPrice": 900,
    "excludeVolume": false,
    "active": true,
    "sortOrder": 59
  },
  {
    "id": "cat-060",
    "category": "門板",
    "name": "鄉村框型門板",
    "specLabel": "H10~2780",
    "heightRange": "H10~2780",
    "minQty": 3,
    "baseUnit": "才",
    "allowedUnits": [
      "才"
    ],
    "pricingKind": "AREA_CAI",
    "listPrice": 360,
    "excludeVolume": false,
    "active": true,
    "sortOrder": 60
  },
  {
    "id": "cat-061",
    "category": "門板",
    "name": "SP拼接門板",
    "specLabel": "H10~2780",
    "heightRange": "H10~2780",
    "minQty": 3,
    "baseUnit": "才",
    "allowedUnits": [
      "才"
    ],
    "pricingKind": "AREA_CAI",
    "listPrice": 400,
    "excludeVolume": false,
    "active": true,
    "sortOrder": 61
  },
  {
    "id": "cat-062",
    "category": "門板",
    "name": "SP拼接框型門板",
    "specLabel": "H10~2780",
    "heightRange": "H10~2780",
    "minQty": 3,
    "baseUnit": "才",
    "allowedUnits": [
      "才"
    ],
    "pricingKind": "AREA_CAI",
    "listPrice": 720,
    "excludeVolume": false,
    "active": true,
    "sortOrder": 62
  },
  {
    "id": "cat-063",
    "category": "門板",
    "name": "框型洞洞網孔門板",
    "specLabel": "H10~2780",
    "heightRange": "H10~2780",
    "minQty": 6,
    "baseUnit": "才",
    "allowedUnits": [
      "才"
    ],
    "pricingKind": "AREA_CAI",
    "listPrice": 800,
    "excludeVolume": false,
    "active": true,
    "sortOrder": 63
  },
  {
    "id": "cat-064",
    "category": "門板",
    "name": "框型蜂巢網孔門板",
    "specLabel": "H10~2780",
    "heightRange": "H10~2780",
    "minQty": 6,
    "baseUnit": "才",
    "allowedUnits": [
      "才"
    ],
    "pricingKind": "AREA_CAI",
    "listPrice": 800,
    "excludeVolume": false,
    "active": true,
    "sortOrder": 64
  },
  {
    "id": "cat-065",
    "category": "門板",
    "name": "框型藤編門板",
    "specLabel": "H10~2780",
    "heightRange": "H10~2780",
    "minQty": 3,
    "baseUnit": "才",
    "allowedUnits": [
      "才"
    ],
    "pricingKind": "AREA_CAI",
    "listPrice": 2200,
    "excludeVolume": false,
    "active": true,
    "sortOrder": 65
  },
  {
    "id": "cat-066",
    "category": "門板",
    "name": "半圓型藤編門板",
    "specLabel": "H10~2780",
    "heightRange": "H10~2780",
    "minQty": 3,
    "baseUnit": "才",
    "allowedUnits": [
      "才"
    ],
    "pricingKind": "AREA_CAI",
    "listPrice": 2200,
    "excludeVolume": false,
    "active": true,
    "sortOrder": 66
  },
  {
    "id": "cat-067",
    "category": "門板",
    "name": "圓弧型藤編門板",
    "specLabel": "H10~2780 / W10~500",
    "heightRange": "H10~2780",
    "depthRange": "W10~500",
    "minQty": 3,
    "baseUnit": "才",
    "allowedUnits": [
      "才"
    ],
    "pricingKind": "AREA_CAI",
    "listPrice": 2200,
    "excludeVolume": false,
    "active": true,
    "sortOrder": 67
  },
  {
    "id": "cat-068",
    "category": "門板",
    "name": "格柵門板 / 壁板 / 天花板",
    "specLabel": "H10~2780",
    "heightRange": "H10~2780",
    "minQty": 3,
    "baseUnit": "才",
    "allowedUnits": [
      "才"
    ],
    "pricingKind": "AREA_CAI",
    "listPrice": 1200,
    "excludeVolume": false,
    "active": true,
    "sortOrder": 68
  },
  {
    "id": "cat-069",
    "category": "門板",
    "name": "BGD透氣隔柵門板",
    "specLabel": "H10~2780",
    "heightRange": "H10~2780",
    "minQty": 3,
    "baseUnit": "才",
    "allowedUnits": [
      "才"
    ],
    "pricingKind": "AREA_CAI",
    "listPrice": 1000,
    "excludeVolume": false,
    "active": true,
    "sortOrder": 69
  },
  {
    "id": "cat-070",
    "category": "門板",
    "name": "BGD分區透氣隔柵門板",
    "specLabel": "H10~2780",
    "heightRange": "H10~2780",
    "minQty": 6,
    "baseUnit": "才",
    "allowedUnits": [
      "才"
    ],
    "pricingKind": "AREA_CAI",
    "listPrice": 1000,
    "excludeVolume": false,
    "active": true,
    "sortOrder": 70
  },
  {
    "id": "cat-071",
    "category": "門板",
    "name": "AG圓弧百葉隔柵",
    "specLabel": "H10~2780",
    "heightRange": "H10~2780",
    "minQty": 8,
    "baseUnit": "才",
    "allowedUnits": [
      "才"
    ],
    "pricingKind": "AREA_CAI",
    "listPrice": 1600,
    "excludeVolume": false,
    "active": true,
    "sortOrder": 71
  },
  {
    "id": "cat-072",
    "category": "門板",
    "name": "AG分區圓弧百葉隔柵",
    "specLabel": "H10~2780",
    "heightRange": "H10~2780",
    "minQty": 10,
    "baseUnit": "才",
    "allowedUnits": [
      "才"
    ],
    "pricingKind": "AREA_CAI",
    "listPrice": 1800,
    "excludeVolume": false,
    "active": true,
    "sortOrder": 72
  },
  {
    "id": "cat-073",
    "category": "門板",
    "name": "穀倉門",
    "specLabel": "H10~2780",
    "heightRange": "H10~2780",
    "minQty": 20,
    "baseUnit": "才",
    "allowedUnits": [
      "才"
    ],
    "pricingKind": "AREA_CAI",
    "listPrice": 1200,
    "excludeVolume": false,
    "active": true,
    "sortOrder": 73
  },
  {
    "id": "cat-074",
    "category": "門板",
    "name": "H8鋁框懸吊門_黑白",
    "specLabel": "H10~2780",
    "heightRange": "H10~2780",
    "minQty": 10,
    "baseUnit": "才",
    "allowedUnits": [
      "才"
    ],
    "pricingKind": "AREA_CAI",
    "listPrice": 560,
    "excludeVolume": true,
    "active": true,
    "sortOrder": 74
  },
  {
    "id": "cat-075",
    "category": "門板",
    "name": "H8鋁框懸吊門_鋁色",
    "specLabel": "H10~2780",
    "heightRange": "H10~2780",
    "minQty": 10,
    "baseUnit": "才",
    "allowedUnits": [
      "才"
    ],
    "pricingKind": "AREA_CAI",
    "listPrice": 520,
    "excludeVolume": true,
    "active": true,
    "sortOrder": 75
  },
  {
    "id": "cat-076",
    "category": "門板",
    "name": "S2鋁框落地門_黑白",
    "specLabel": "H10~2780",
    "heightRange": "H10~2780",
    "minQty": 10,
    "baseUnit": "才",
    "allowedUnits": [
      "才"
    ],
    "pricingKind": "AREA_CAI",
    "listPrice": 520,
    "excludeVolume": true,
    "active": true,
    "sortOrder": 76
  },
  {
    "id": "cat-077",
    "category": "門板",
    "name": "S2鋁框落地門_鋁色",
    "specLabel": "H10~2780",
    "heightRange": "H10~2780",
    "minQty": 10,
    "baseUnit": "才",
    "allowedUnits": [
      "才"
    ],
    "pricingKind": "AREA_CAI",
    "listPrice": 480,
    "excludeVolume": true,
    "active": true,
    "sortOrder": 77
  },
  {
    "id": "cat-078",
    "category": "門板",
    "name": "鋁框推拉門分隔",
    "specLabel": "H10~2780",
    "heightRange": "H10~2780",
    "minQty": 10,
    "baseUnit": "才",
    "allowedUnits": [
      "才"
    ],
    "pricingKind": "AREA_CAI",
    "listPrice": 20,
    "excludeVolume": true,
    "active": true,
    "sortOrder": 78
  },
  {
    "id": "cat-079",
    "category": "門板",
    "name": "細鋁框玻璃門",
    "specLabel": "H10~2780",
    "heightRange": "H10~2780",
    "minQty": 3,
    "baseUnit": "才",
    "allowedUnits": [
      "才"
    ],
    "pricingKind": "AREA_CAI",
    "listPrice": 400,
    "excludeVolume": true,
    "active": true,
    "sortOrder": 79
  },
  {
    "id": "cat-080",
    "category": "門板",
    "name": "粗鋁框玻璃門",
    "specLabel": "H10~2780",
    "heightRange": "H10~2780",
    "minQty": 3,
    "baseUnit": "才",
    "allowedUnits": [
      "才"
    ],
    "pricingKind": "AREA_CAI",
    "listPrice": 440,
    "excludeVolume": true,
    "active": true,
    "sortOrder": 80
  },
  {
    "id": "cat-081",
    "category": "門板",
    "name": "玻璃門板_灰玻",
    "specLabel": "H10~2780",
    "heightRange": "H10~2780",
    "minQty": 1,
    "baseUnit": "才",
    "allowedUnits": [
      "才"
    ],
    "pricingKind": "AREA_CAI",
    "listPrice": 350,
    "excludeVolume": true,
    "active": true,
    "sortOrder": 81
  },
  {
    "id": "cat-082",
    "category": "門板",
    "name": "玻璃門板_超白掃邊",
    "specLabel": "H10~2780",
    "heightRange": "H10~2780",
    "minQty": 1,
    "baseUnit": "才",
    "allowedUnits": [
      "才"
    ],
    "pricingKind": "AREA_CAI",
    "listPrice": 165,
    "excludeVolume": true,
    "active": true,
    "sortOrder": 82
  },
  {
    "id": "cat-083",
    "category": "門板",
    "name": "玻璃門板_長虹掃邊",
    "specLabel": "H10~2780",
    "heightRange": "H10~2780",
    "minQty": 1,
    "baseUnit": "才",
    "allowedUnits": [
      "才"
    ],
    "pricingKind": "AREA_CAI",
    "listPrice": 315,
    "excludeVolume": true,
    "active": true,
    "sortOrder": 83
  },
  {
    "id": "cat-084",
    "category": "門板",
    "name": "玻璃烤漆5mm",
    "specLabel": "H10~2780",
    "heightRange": "H10~2780",
    "minQty": 1,
    "baseUnit": "才",
    "allowedUnits": [
      "才"
    ],
    "pricingKind": "AREA_CAI",
    "listPrice": 260,
    "excludeVolume": true,
    "active": true,
    "sortOrder": 84
  },
  {
    "id": "cat-085",
    "category": "加工",
    "name": "斜背型把手",
    "specLabel": "H10~2700",
    "heightRange": "H10~2700",
    "minQty": 2,
    "baseUnit": "才",
    "allowedUnits": [
      "才"
    ],
    "pricingKind": "AREA_CAI",
    "listPrice": 90,
    "excludeVolume": true,
    "note": "大於2才時與屬門板才數一致",
    "active": true,
    "sortOrder": 85
  },
  {
    "id": "cat-086",
    "category": "加工",
    "name": "斜背S型把手",
    "specLabel": "H10~2700",
    "heightRange": "H10~2700",
    "minQty": 2,
    "baseUnit": "才",
    "allowedUnits": [
      "才"
    ],
    "pricingKind": "AREA_CAI",
    "listPrice": 140,
    "excludeVolume": true,
    "note": "大於2才時與屬門板才數一致",
    "active": true,
    "sortOrder": 86
  },
  {
    "id": "cat-087",
    "category": "加工",
    "name": "U型把手",
    "specLabel": "H10~2700",
    "heightRange": "H10~2700",
    "minQty": 2,
    "baseUnit": "才",
    "allowedUnits": [
      "才"
    ],
    "pricingKind": "AREA_CAI",
    "listPrice": 140,
    "excludeVolume": true,
    "note": "大於2才時與屬門板才數一致",
    "active": true,
    "sortOrder": 87
  },
  {
    "id": "cat-088",
    "category": "加工",
    "name": "J型把手",
    "specLabel": "H10~2700",
    "heightRange": "H10~2700",
    "minQty": 2,
    "baseUnit": "才",
    "allowedUnits": [
      "才"
    ],
    "pricingKind": "AREA_CAI",
    "listPrice": 140,
    "excludeVolume": true,
    "note": "大於2才時與屬門板才數一致",
    "active": true,
    "sortOrder": 88
  },
  {
    "id": "cat-089",
    "category": "加工",
    "name": "VR型I把手",
    "specLabel": "H10~2700",
    "heightRange": "H10~2700",
    "minQty": 1,
    "baseUnit": "式",
    "allowedUnits": [
      "式"
    ],
    "pricingKind": "COUNT",
    "listPrice": 720,
    "excludeVolume": false,
    "active": true,
    "sortOrder": 89
  },
  {
    "id": "cat-090",
    "category": "加工",
    "name": "VR型II把手",
    "specLabel": "H10~2700",
    "heightRange": "H10~2700",
    "minQty": 1,
    "baseUnit": "式",
    "allowedUnits": [
      "式"
    ],
    "pricingKind": "COUNT",
    "listPrice": 2000,
    "excludeVolume": false,
    "active": true,
    "sortOrder": 90
  },
  {
    "id": "cat-091",
    "category": "加工",
    "name": "VRU型把手",
    "specLabel": "H10~2700",
    "heightRange": "H10~2700",
    "minQty": 1,
    "baseUnit": "式",
    "allowedUnits": [
      "式"
    ],
    "pricingKind": "COUNT",
    "listPrice": 720,
    "excludeVolume": false,
    "active": true,
    "sortOrder": 91
  },
  {
    "id": "cat-092",
    "category": "加工",
    "name": "VV型把手",
    "specLabel": "H10~2700",
    "heightRange": "H10~2700",
    "minQty": 1,
    "baseUnit": "式",
    "allowedUnits": [
      "式"
    ],
    "pricingKind": "COUNT",
    "listPrice": 720,
    "excludeVolume": false,
    "active": true,
    "sortOrder": 92
  },
  {
    "id": "cat-093",
    "category": "加工",
    "name": "G1型加工",
    "specLabel": "H10~2700",
    "heightRange": "H10~2700",
    "minQty": 1,
    "baseUnit": "式",
    "allowedUnits": [
      "式"
    ],
    "pricingKind": "COUNT",
    "listPrice": 600,
    "excludeVolume": false,
    "active": true,
    "sortOrder": 93
  },
  {
    "id": "cat-094",
    "category": "加工",
    "name": "G2型加工",
    "specLabel": "H10~2700",
    "heightRange": "H10~2700",
    "minQty": 1,
    "baseUnit": "式",
    "allowedUnits": [
      "式"
    ],
    "pricingKind": "COUNT",
    "listPrice": 600,
    "excludeVolume": false,
    "active": true,
    "sortOrder": 94
  },
  {
    "id": "cat-095",
    "category": "加工",
    "name": "G3型加工",
    "specLabel": "H10~2700",
    "heightRange": "H10~2700",
    "minQty": 1,
    "baseUnit": "式",
    "allowedUnits": [
      "式"
    ],
    "pricingKind": "COUNT",
    "listPrice": 600,
    "excludeVolume": false,
    "active": true,
    "sortOrder": 95
  },
  {
    "id": "cat-096",
    "category": "加工",
    "name": "G4型加工",
    "specLabel": "H10~2700",
    "heightRange": "H10~2700",
    "minQty": 1,
    "baseUnit": "式",
    "allowedUnits": [
      "式"
    ],
    "pricingKind": "COUNT",
    "listPrice": 600,
    "excludeVolume": false,
    "active": true,
    "sortOrder": 96
  },
  {
    "id": "cat-097",
    "category": "加工",
    "name": "G5型加工",
    "specLabel": "H10~2700",
    "heightRange": "H10~2700",
    "minQty": 1,
    "baseUnit": "式",
    "allowedUnits": [
      "式"
    ],
    "pricingKind": "COUNT",
    "listPrice": 600,
    "excludeVolume": false,
    "active": true,
    "sortOrder": 97
  },
  {
    "id": "cat-098",
    "category": "加工",
    "name": "G6型加工",
    "specLabel": "H10~2700",
    "heightRange": "H10~2700",
    "minQty": 1,
    "baseUnit": "式",
    "allowedUnits": [
      "式"
    ],
    "pricingKind": "COUNT",
    "listPrice": 600,
    "excludeVolume": false,
    "active": true,
    "sortOrder": 98
  },
  {
    "id": "cat-099",
    "category": "加工",
    "name": "G7型加工",
    "specLabel": "H10~2700",
    "heightRange": "H10~2700",
    "minQty": 1,
    "baseUnit": "式",
    "allowedUnits": [
      "式"
    ],
    "pricingKind": "COUNT",
    "listPrice": 600,
    "excludeVolume": false,
    "active": true,
    "sortOrder": 99
  },
  {
    "id": "cat-100",
    "category": "加工",
    "name": "G8型加工",
    "specLabel": "H10~2700",
    "heightRange": "H10~2700",
    "minQty": 1,
    "baseUnit": "式",
    "allowedUnits": [
      "式"
    ],
    "pricingKind": "COUNT",
    "listPrice": 500,
    "excludeVolume": false,
    "active": true,
    "sortOrder": 100
  },
  {
    "id": "cat-101",
    "category": "加工",
    "name": "G9型加工",
    "specLabel": "H10~2700",
    "heightRange": "H10~2700",
    "minQty": 1,
    "baseUnit": "式",
    "allowedUnits": [
      "式"
    ],
    "pricingKind": "COUNT",
    "listPrice": 500,
    "excludeVolume": false,
    "active": true,
    "sortOrder": 101
  },
  {
    "id": "cat-102",
    "category": "加工",
    "name": "G10型加工",
    "specLabel": "H150~300",
    "heightRange": "H150~300",
    "minQty": 1,
    "baseUnit": "式",
    "allowedUnits": [
      "式"
    ],
    "pricingKind": "COUNT",
    "listPrice": 720,
    "excludeVolume": false,
    "active": true,
    "sortOrder": 102
  },
  {
    "id": "cat-103",
    "category": "加工",
    "name": "G11型加工",
    "specLabel": "H150~300",
    "heightRange": "H150~300",
    "minQty": 1,
    "baseUnit": "式",
    "allowedUnits": [
      "式"
    ],
    "pricingKind": "COUNT",
    "listPrice": 1000,
    "excludeVolume": false,
    "active": true,
    "sortOrder": 103
  },
  {
    "id": "cat-104",
    "category": "加工",
    "name": "圓形崁燈孔",
    "specLabel": "",
    "minQty": 1,
    "baseUnit": "孔",
    "allowedUnits": [
      "孔"
    ],
    "pricingKind": "COUNT",
    "listPrice": 700,
    "excludeVolume": false,
    "active": true,
    "sortOrder": 104
  },
  {
    "id": "cat-105",
    "category": "抽屜",
    "name": "外抽_川湖三節式緩衝滑軌",
    "specLabel": "",
    "minQty": 1,
    "baseUnit": "組",
    "allowedUnits": [
      "組"
    ],
    "pricingKind": "COUNT",
    "listPrice": 2100,
    "excludeVolume": false,
    "note": "川湖三節式緩衝滑軌",
    "active": true,
    "sortOrder": 105
  },
  {
    "id": "cat-106",
    "category": "抽屜",
    "name": "內抽_川湖三節式緩衝滑軌",
    "specLabel": "",
    "minQty": 1,
    "baseUnit": "組",
    "allowedUnits": [
      "組"
    ],
    "pricingKind": "COUNT",
    "listPrice": 2300,
    "excludeVolume": false,
    "note": "川湖三節式緩衝滑軌",
    "active": true,
    "sortOrder": 106
  },
  {
    "id": "cat-107",
    "category": "抽屜",
    "name": "抽盤_川湖三節式緩衝滑軌",
    "specLabel": "",
    "minQty": 1,
    "baseUnit": "組",
    "allowedUnits": [
      "組"
    ],
    "pricingKind": "COUNT",
    "listPrice": 2100,
    "excludeVolume": false,
    "note": "川湖三節式緩衝滑軌",
    "active": true,
    "sortOrder": 107
  },
  {
    "id": "cat-108",
    "category": "抽屜",
    "name": "外抽_BLUM座式緩衝滑軌",
    "specLabel": "",
    "minQty": 1,
    "baseUnit": "組",
    "allowedUnits": [
      "組"
    ],
    "pricingKind": "COUNT",
    "listPrice": 3200,
    "excludeVolume": false,
    "note": "BLUM座式緩衝滑軌",
    "active": true,
    "sortOrder": 108
  },
  {
    "id": "cat-109",
    "category": "抽屜",
    "name": "內抽_BLUM座式緩衝滑軌",
    "specLabel": "",
    "minQty": 1,
    "baseUnit": "組",
    "allowedUnits": [
      "組"
    ],
    "pricingKind": "COUNT",
    "listPrice": 3400,
    "excludeVolume": false,
    "note": "BLUM座式緩衝滑軌",
    "active": true,
    "sortOrder": 109
  },
  {
    "id": "cat-110",
    "category": "抽屜",
    "name": "抽盤_BLUM座式緩衝滑軌",
    "specLabel": "",
    "minQty": 1,
    "baseUnit": "組",
    "allowedUnits": [
      "組"
    ],
    "pricingKind": "COUNT",
    "listPrice": 3200,
    "excludeVolume": false,
    "note": "BLUM座式緩衝滑軌",
    "active": true,
    "sortOrder": 110
  },
  {
    "id": "cat-111",
    "category": "散板",
    "name": "層板_18mm",
    "specLabel": "H10~2780",
    "heightRange": "H10~2780",
    "minQty": 1,
    "baseUnit": "才",
    "allowedUnits": [
      "才"
    ],
    "pricingKind": "AREA_CAI",
    "listPrice": 150,
    "excludeVolume": false,
    "active": true,
    "sortOrder": 111
  },
  {
    "id": "cat-112",
    "category": "散板",
    "name": "層板_25mm",
    "specLabel": "H10~2780",
    "heightRange": "H10~2780",
    "minQty": 2,
    "baseUnit": "才",
    "allowedUnits": [
      "才"
    ],
    "pricingKind": "AREA_CAI",
    "listPrice": 250,
    "excludeVolume": false,
    "active": true,
    "sortOrder": 112
  },
  {
    "id": "cat-113",
    "category": "散板",
    "name": "層板_50mm",
    "specLabel": "H10~2780",
    "heightRange": "H10~2780",
    "minQty": 3,
    "baseUnit": "才",
    "allowedUnits": [
      "才"
    ],
    "pricingKind": "AREA_CAI",
    "listPrice": 450,
    "excludeVolume": false,
    "active": true,
    "sortOrder": 113
  },
  {
    "id": "cat-114",
    "category": "散板",
    "name": "活格片(W90*D58)",
    "specLabel": "",
    "minQty": 1,
    "baseUnit": "才",
    "allowedUnits": [
      "才"
    ],
    "pricingKind": "AREA_CAI",
    "listPrice": 100,
    "excludeVolume": false,
    "active": true,
    "sortOrder": 114
  },
  {
    "id": "cat-115",
    "category": "散板",
    "name": "W12CM 踢腳板9尺長",
    "specLabel": "",
    "minQty": 1,
    "baseUnit": "支",
    "allowedUnits": [
      "支"
    ],
    "pricingKind": "COUNT",
    "listPrice": 400,
    "excludeVolume": false,
    "active": true,
    "sortOrder": 115
  },
  {
    "id": "cat-116",
    "category": "散板",
    "name": "檯面_18mm",
    "specLabel": "H10~2780",
    "heightRange": "H10~2780",
    "minQty": 2,
    "baseUnit": "才",
    "allowedUnits": [
      "才"
    ],
    "pricingKind": "AREA_CAI",
    "listPrice": 150,
    "excludeVolume": false,
    "active": true,
    "sortOrder": 116
  },
  {
    "id": "cat-117",
    "category": "散板",
    "name": "檯面_25mm",
    "specLabel": "H10~2780",
    "heightRange": "H10~2780",
    "minQty": 2,
    "baseUnit": "才",
    "allowedUnits": [
      "才"
    ],
    "pricingKind": "AREA_CAI",
    "listPrice": 210,
    "excludeVolume": false,
    "active": true,
    "sortOrder": 117
  },
  {
    "id": "cat-118",
    "category": "散板",
    "name": "檯面_50mm",
    "specLabel": "H10~2780",
    "heightRange": "H10~2780",
    "minQty": 2,
    "baseUnit": "才",
    "allowedUnits": [
      "才"
    ],
    "pricingKind": "AREA_CAI",
    "listPrice": 500,
    "excludeVolume": false,
    "active": true,
    "sortOrder": 118
  },
  {
    "id": "cat-119",
    "category": "散板",
    "name": "檯面MR_18mm",
    "specLabel": "H10~2780",
    "heightRange": "H10~2780",
    "minQty": 2,
    "baseUnit": "才",
    "allowedUnits": [
      "才"
    ],
    "pricingKind": "AREA_CAI",
    "listPrice": 320,
    "excludeVolume": false,
    "active": true,
    "sortOrder": 119
  },
  {
    "id": "cat-120",
    "category": "散板",
    "name": "檯面MR_25mm",
    "specLabel": "H10~2780",
    "heightRange": "H10~2780",
    "minQty": 3,
    "baseUnit": "才",
    "allowedUnits": [
      "才"
    ],
    "pricingKind": "AREA_CAI",
    "listPrice": 600,
    "excludeVolume": false,
    "active": true,
    "sortOrder": 120
  },
  {
    "id": "cat-121",
    "category": "散板",
    "name": "檯面MR_50mm",
    "specLabel": "H10~2780",
    "heightRange": "H10~2780",
    "minQty": 4,
    "baseUnit": "才",
    "allowedUnits": [
      "才"
    ],
    "pricingKind": "AREA_CAI",
    "listPrice": 800,
    "excludeVolume": false,
    "active": true,
    "sortOrder": 121
  },
  {
    "id": "cat-122",
    "category": "散板",
    "name": "美背_8mm",
    "specLabel": "H10~2780",
    "heightRange": "H10~2780",
    "minQty": 1,
    "baseUnit": "才",
    "allowedUnits": [
      "才"
    ],
    "pricingKind": "AREA_CAI",
    "listPrice": 110,
    "excludeVolume": false,
    "active": true,
    "sortOrder": 122
  },
  {
    "id": "cat-123",
    "category": "散板",
    "name": "美背_18mm",
    "specLabel": "H10~2780",
    "heightRange": "H10~2780",
    "minQty": 1,
    "baseUnit": "才",
    "allowedUnits": [
      "才"
    ],
    "pricingKind": "AREA_CAI",
    "listPrice": 150,
    "excludeVolume": false,
    "active": true,
    "sortOrder": 123
  },
  {
    "id": "cat-124",
    "category": "散板",
    "name": "樓梯防塵板",
    "specLabel": "H10~2780",
    "heightRange": "H10~2780",
    "minQty": 1,
    "baseUnit": "才",
    "allowedUnits": [
      "才"
    ],
    "pricingKind": "AREA_CAI",
    "listPrice": 135,
    "excludeVolume": false,
    "active": true,
    "sortOrder": 124
  },
  {
    "id": "cat-125",
    "category": "散板",
    "name": "壁板_18mm",
    "specLabel": "H10~2780",
    "heightRange": "H10~2780",
    "minQty": 1,
    "baseUnit": "才",
    "allowedUnits": [
      "才"
    ],
    "pricingKind": "AREA_CAI",
    "listPrice": 150,
    "excludeVolume": false,
    "active": true,
    "sortOrder": 125
  },
  {
    "id": "cat-126",
    "category": "散板",
    "name": "壁板_25mm",
    "specLabel": "H10~2780",
    "heightRange": "H10~2780",
    "minQty": 2,
    "baseUnit": "才",
    "allowedUnits": [
      "才"
    ],
    "pricingKind": "AREA_CAI",
    "listPrice": 210,
    "excludeVolume": false,
    "active": true,
    "sortOrder": 126
  },
  {
    "id": "cat-127",
    "category": "散板",
    "name": "壁板_50mm",
    "specLabel": "H10~2780",
    "heightRange": "H10~2780",
    "minQty": 3,
    "baseUnit": "才",
    "allowedUnits": [
      "才"
    ],
    "pricingKind": "AREA_CAI",
    "listPrice": 500,
    "excludeVolume": false,
    "active": true,
    "sortOrder": 127
  },
  {
    "id": "cat-128",
    "category": "散板",
    "name": "封板_18mm",
    "specLabel": "H10~2780",
    "heightRange": "H10~2780",
    "minQty": 1,
    "baseUnit": "才",
    "allowedUnits": [
      "才"
    ],
    "pricingKind": "AREA_CAI",
    "listPrice": 180,
    "excludeVolume": false,
    "active": true,
    "sortOrder": 128
  },
  {
    "id": "cat-129",
    "category": "崁把手",
    "name": "上崁式鋁把手A(隨意型)",
    "specLabel": "",
    "minQty": 10,
    "baseUnit": "cm",
    "allowedUnits": [
      "cm",
      "mm",
      "DM"
    ],
    "pricingKind": "LENGTH_STEP",
    "listPrice": 0.6,
    "excludeVolume": false,
    "note": "基本數量請使用mm單位",
    "active": true,
    "sortOrder": 129
  },
  {
    "id": "cat-130",
    "category": "崁把手",
    "name": "上崁式鋁把手B(隨意型)",
    "specLabel": "款1 · 560元",
    "minQty": 1,
    "baseUnit": "片",
    "allowedUnits": [
      "片"
    ],
    "pricingKind": "COUNT",
    "listPrice": 560,
    "excludeVolume": false,
    "active": true,
    "sortOrder": 130
  },
  {
    "id": "cat-131",
    "category": "崁把手",
    "name": "上崁式鋁把手B(隨意型)",
    "specLabel": "款2 · 840元",
    "minQty": 1,
    "baseUnit": "片",
    "allowedUnits": [
      "片"
    ],
    "pricingKind": "COUNT",
    "listPrice": 840,
    "excludeVolume": false,
    "active": true,
    "sortOrder": 131
  },
  {
    "id": "cat-132",
    "category": "崁把手",
    "name": "豪華型-RW_050A/RW_050B",
    "specLabel": "",
    "minQty": 10,
    "baseUnit": "cm",
    "allowedUnits": [
      "cm",
      "mm",
      "DM"
    ],
    "pricingKind": "LENGTH_STEP",
    "listPrice": 0.5,
    "excludeVolume": false,
    "note": "基本數量請使用mm單位",
    "active": true,
    "sortOrder": 132
  },
  {
    "id": "cat-133",
    "category": "崁把手",
    "name": "崁入式把手",
    "specLabel": "",
    "minQty": 1,
    "baseUnit": "支",
    "allowedUnits": [
      "支"
    ],
    "pricingKind": "COUNT",
    "listPrice": 225,
    "excludeVolume": false,
    "active": true,
    "sortOrder": 133
  },
  {
    "id": "cat-134",
    "category": "崁把手",
    "name": "單孔把手",
    "specLabel": "",
    "minQty": 1,
    "baseUnit": "支",
    "allowedUnits": [
      "支"
    ],
    "pricingKind": "COUNT",
    "listPrice": 200,
    "excludeVolume": false,
    "active": true,
    "sortOrder": 134
  },
  {
    "id": "cat-135",
    "category": "崁把手",
    "name": "雙孔把手",
    "specLabel": "",
    "minQty": 1,
    "baseUnit": "支",
    "allowedUnits": [
      "支"
    ],
    "pricingKind": "COUNT",
    "listPrice": 150,
    "excludeVolume": false,
    "active": true,
    "sortOrder": 135
  },
  {
    "id": "cat-136",
    "category": "五金",
    "name": "上掀器-重型",
    "specLabel": "",
    "minQty": 1,
    "baseUnit": "支",
    "allowedUnits": [
      "支"
    ],
    "pricingKind": "COUNT",
    "listPrice": 850,
    "excludeVolume": false,
    "active": true,
    "sortOrder": 136
  },
  {
    "id": "cat-137",
    "category": "五金",
    "name": "上掀器-輕型",
    "specLabel": "",
    "minQty": 1,
    "baseUnit": "支",
    "allowedUnits": [
      "支"
    ],
    "pricingKind": "COUNT",
    "listPrice": 650,
    "excludeVolume": false,
    "active": true,
    "sortOrder": 137
  },
  {
    "id": "cat-138",
    "category": "五金",
    "name": "下掀桿",
    "specLabel": "",
    "minQty": 1,
    "baseUnit": "支",
    "allowedUnits": [
      "支"
    ],
    "pricingKind": "COUNT",
    "listPrice": 740,
    "excludeVolume": false,
    "active": true,
    "sortOrder": 138
  },
  {
    "id": "cat-139",
    "category": "五金",
    "name": "隱藏式層板螺絲",
    "specLabel": "",
    "minQty": 1,
    "baseUnit": "支",
    "allowedUnits": [
      "支"
    ],
    "pricingKind": "COUNT",
    "listPrice": 150,
    "excludeVolume": false,
    "active": true,
    "sortOrder": 139
  },
  {
    "id": "cat-140",
    "category": "五金",
    "name": "隱藏式層板支架",
    "specLabel": "",
    "minQty": 1,
    "baseUnit": "支",
    "allowedUnits": [
      "支"
    ],
    "pricingKind": "COUNT",
    "listPrice": 500,
    "excludeVolume": false,
    "active": true,
    "sortOrder": 140
  },
  {
    "id": "cat-141",
    "category": "五金",
    "name": "掀桿_602型",
    "specLabel": "",
    "minQty": 1,
    "baseUnit": "支",
    "allowedUnits": [
      "支"
    ],
    "pricingKind": "COUNT",
    "listPrice": 740,
    "excludeVolume": false,
    "active": true,
    "sortOrder": 141
  },
  {
    "id": "cat-142",
    "category": "五金",
    "name": "拍拍手",
    "specLabel": "",
    "minQty": 1,
    "baseUnit": "支",
    "allowedUnits": [
      "支"
    ],
    "pricingKind": "COUNT",
    "listPrice": 310,
    "excludeVolume": false,
    "active": true,
    "sortOrder": 142
  },
  {
    "id": "cat-143",
    "category": "五金",
    "name": "拍拍手(門板用反向棒)",
    "specLabel": "",
    "minQty": 1,
    "baseUnit": "支",
    "allowedUnits": [
      "支"
    ],
    "pricingKind": "COUNT",
    "listPrice": 75,
    "excludeVolume": false,
    "active": true,
    "sortOrder": 143
  },
  {
    "id": "cat-144",
    "category": "五金",
    "name": "拍拍手(超強磁力)",
    "specLabel": "",
    "minQty": 1,
    "baseUnit": "支",
    "allowedUnits": [
      "支"
    ],
    "pricingKind": "COUNT",
    "listPrice": 220,
    "excludeVolume": false,
    "active": true,
    "sortOrder": 144
  },
  {
    "id": "cat-145",
    "category": "五金",
    "name": "門板用反向棒",
    "specLabel": "",
    "minQty": 1,
    "baseUnit": "個",
    "allowedUnits": [
      "個"
    ],
    "pricingKind": "COUNT",
    "listPrice": 105,
    "excludeVolume": false,
    "active": true,
    "sortOrder": 145
  },
  {
    "id": "cat-146",
    "category": "五金",
    "name": "ST台製低昇櫃W300_重型緩衝",
    "specLabel": "",
    "minQty": 1,
    "baseUnit": "組",
    "allowedUnits": [
      "組"
    ],
    "pricingKind": "COUNT",
    "listPrice": 15200,
    "excludeVolume": false,
    "active": true,
    "sortOrder": 146
  },
  {
    "id": "cat-147",
    "category": "五金",
    "name": "ST台製低昇櫃W400_重型緩衝",
    "specLabel": "",
    "minQty": 1,
    "baseUnit": "組",
    "allowedUnits": [
      "組"
    ],
    "pricingKind": "COUNT",
    "listPrice": 16100,
    "excludeVolume": false,
    "active": true,
    "sortOrder": 147
  },
  {
    "id": "cat-148",
    "category": "五金",
    "name": "ST台製低昇櫃W600_重型緩衝",
    "specLabel": "",
    "minQty": 1,
    "baseUnit": "組",
    "allowedUnits": [
      "組"
    ],
    "pricingKind": "COUNT",
    "listPrice": 18700,
    "excludeVolume": false,
    "active": true,
    "sortOrder": 148
  },
  {
    "id": "cat-149",
    "category": "五金",
    "name": "ST台製中昇櫃W300_重型緩衝",
    "specLabel": "",
    "minQty": 1,
    "baseUnit": "組",
    "allowedUnits": [
      "組"
    ],
    "pricingKind": "COUNT",
    "listPrice": 17000,
    "excludeVolume": false,
    "active": true,
    "sortOrder": 149
  },
  {
    "id": "cat-150",
    "category": "五金",
    "name": "ST台製中昇櫃W400_重型緩衝",
    "specLabel": "",
    "minQty": 1,
    "baseUnit": "組",
    "allowedUnits": [
      "組"
    ],
    "pricingKind": "COUNT",
    "listPrice": 18000,
    "excludeVolume": false,
    "active": true,
    "sortOrder": 150
  },
  {
    "id": "cat-151",
    "category": "五金",
    "name": "ST台製中昇櫃W600_重型緩衝",
    "specLabel": "",
    "minQty": 1,
    "baseUnit": "組",
    "allowedUnits": [
      "組"
    ],
    "pricingKind": "COUNT",
    "listPrice": 24000,
    "excludeVolume": false,
    "active": true,
    "sortOrder": 151
  },
  {
    "id": "cat-152",
    "category": "五金",
    "name": "德國KESSEBOHMER高昇櫃W300",
    "specLabel": "",
    "minQty": 1,
    "baseUnit": "組",
    "allowedUnits": [
      "組"
    ],
    "pricingKind": "COUNT",
    "listPrice": 36000,
    "excludeVolume": false,
    "active": true,
    "sortOrder": 152
  },
  {
    "id": "cat-153",
    "category": "五金",
    "name": "德國KESSEBOHMER高昇櫃W400",
    "specLabel": "",
    "minQty": 1,
    "baseUnit": "組",
    "allowedUnits": [
      "組"
    ],
    "pricingKind": "COUNT",
    "listPrice": 38000,
    "excludeVolume": false,
    "active": true,
    "sortOrder": 153
  },
  {
    "id": "cat-154",
    "category": "五金",
    "name": "水槽W600",
    "specLabel": "",
    "minQty": 1,
    "baseUnit": "組",
    "allowedUnits": [
      "組"
    ],
    "pricingKind": "COUNT",
    "listPrice": 6200,
    "excludeVolume": false,
    "active": true,
    "sortOrder": 154
  },
  {
    "id": "cat-155",
    "category": "五金",
    "name": "水槽W800",
    "specLabel": "",
    "minQty": 1,
    "baseUnit": "組",
    "allowedUnits": [
      "組"
    ],
    "pricingKind": "COUNT",
    "listPrice": 7000,
    "excludeVolume": false,
    "active": true,
    "sortOrder": 155
  },
  {
    "id": "cat-156",
    "category": "五金",
    "name": "單槍龍頭",
    "specLabel": "",
    "minQty": 1,
    "baseUnit": "組",
    "allowedUnits": [
      "組"
    ],
    "pricingKind": "COUNT",
    "listPrice": 6000,
    "excludeVolume": false,
    "active": true,
    "sortOrder": 156
  },
  {
    "id": "cat-157",
    "category": "五金",
    "name": "三用龍頭",
    "specLabel": "",
    "minQty": 1,
    "baseUnit": "組",
    "allowedUnits": [
      "組"
    ],
    "pricingKind": "COUNT",
    "listPrice": 13440,
    "excludeVolume": false,
    "active": true,
    "sortOrder": 157
  },
  {
    "id": "cat-158",
    "category": "五金",
    "name": "鎖王",
    "specLabel": "",
    "minQty": 1,
    "baseUnit": "組",
    "allowedUnits": [
      "組"
    ],
    "pricingKind": "COUNT",
    "listPrice": 280,
    "excludeVolume": false,
    "active": true,
    "sortOrder": 158
  },
  {
    "id": "cat-159",
    "category": "五金",
    "name": "德式加高型衣櫥拉籃",
    "specLabel": "",
    "minQty": 1,
    "baseUnit": "組",
    "allowedUnits": [
      "組"
    ],
    "pricingKind": "COUNT",
    "listPrice": 2220,
    "excludeVolume": false,
    "active": true,
    "sortOrder": 159
  },
  {
    "id": "cat-160",
    "category": "五金",
    "name": "透氣孔蓋",
    "specLabel": "",
    "minQty": 1,
    "baseUnit": "個",
    "allowedUnits": [
      "個"
    ],
    "pricingKind": "COUNT",
    "listPrice": 270,
    "excludeVolume": false,
    "active": true,
    "sortOrder": 160
  },
  {
    "id": "cat-161",
    "category": "五金",
    "name": "三角支撐架",
    "specLabel": "",
    "minQty": 1,
    "baseUnit": "支",
    "allowedUnits": [
      "支"
    ],
    "pricingKind": "COUNT",
    "listPrice": 1000,
    "excludeVolume": false,
    "active": true,
    "sortOrder": 161
  },
  {
    "id": "cat-162",
    "category": "五金",
    "name": "環保投遞口",
    "specLabel": "",
    "minQty": 1,
    "baseUnit": "組",
    "allowedUnits": [
      "組"
    ],
    "pricingKind": "COUNT",
    "listPrice": 2700,
    "excludeVolume": false,
    "active": true,
    "sortOrder": 162
  },
  {
    "id": "cat-163",
    "category": "五金",
    "name": "旋轉穿衣鏡",
    "specLabel": "",
    "minQty": 1,
    "baseUnit": "組",
    "allowedUnits": [
      "組"
    ],
    "pricingKind": "COUNT",
    "listPrice": 4300,
    "excludeVolume": false,
    "active": true,
    "sortOrder": 163
  },
  {
    "id": "cat-164",
    "category": "五金",
    "name": "推門上軌",
    "specLabel": "",
    "minQty": 1,
    "baseUnit": "支",
    "allowedUnits": [
      "支"
    ],
    "pricingKind": "COUNT",
    "listPrice": 230,
    "excludeVolume": false,
    "active": true,
    "sortOrder": 164
  },
  {
    "id": "cat-165",
    "category": "五金",
    "name": "推門下軌",
    "specLabel": "",
    "minQty": 1,
    "baseUnit": "支",
    "allowedUnits": [
      "支"
    ],
    "pricingKind": "COUNT",
    "listPrice": 285,
    "excludeVolume": false,
    "active": true,
    "sortOrder": 165
  },
  {
    "id": "cat-166",
    "category": "五金",
    "name": "推門導輪組",
    "specLabel": "",
    "minQty": 1,
    "baseUnit": "組",
    "allowedUnits": [
      "組"
    ],
    "pricingKind": "COUNT",
    "listPrice": 650,
    "excludeVolume": false,
    "active": true,
    "sortOrder": 166
  },
  {
    "id": "cat-167",
    "category": "燈具",
    "name": "鋁條燈",
    "specLabel": "款1 · 2.6元",
    "minQty": 100,
    "baseUnit": "DM",
    "allowedUnits": [
      "DM",
      "cm",
      "mm"
    ],
    "pricingKind": "LENGTH_STEP",
    "listPrice": 2.6,
    "excludeVolume": false,
    "note": "基本數量請使用mm單位",
    "active": true,
    "sortOrder": 167
  },
  {
    "id": "cat-168",
    "category": "燈具",
    "name": "鋁條燈",
    "specLabel": "款2 · 1.8元",
    "minQty": 100,
    "baseUnit": "DM",
    "allowedUnits": [
      "DM",
      "cm",
      "mm"
    ],
    "pricingKind": "LENGTH_STEP",
    "listPrice": 1.8,
    "excludeVolume": false,
    "note": "基本數量請使用mm單位",
    "active": true,
    "sortOrder": 168
  },
  {
    "id": "cat-169",
    "category": "燈具",
    "name": "鋁條燈",
    "specLabel": "款3 · 1.5元",
    "minQty": 100,
    "baseUnit": "DM",
    "allowedUnits": [
      "DM",
      "cm",
      "mm"
    ],
    "pricingKind": "LENGTH_STEP",
    "listPrice": 1.5,
    "excludeVolume": false,
    "note": "基本數量請使用mm單位",
    "active": true,
    "sortOrder": 169
  },
  {
    "id": "cat-170",
    "category": "燈具",
    "name": "鋁槽燈(G1H)",
    "specLabel": "",
    "minQty": 100,
    "baseUnit": "DM",
    "allowedUnits": [
      "DM",
      "cm",
      "mm"
    ],
    "pricingKind": "LENGTH_STEP",
    "listPrice": 160,
    "excludeVolume": false,
    "note": "基本數量請使用mm單位",
    "active": true,
    "sortOrder": 170
  },
  {
    "id": "cat-171",
    "category": "燈具",
    "name": "超薄型LED崁燈",
    "specLabel": "",
    "minQty": 1,
    "baseUnit": "PC",
    "allowedUnits": [
      "PC"
    ],
    "pricingKind": "COUNT",
    "listPrice": 930,
    "excludeVolume": false,
    "active": true,
    "sortOrder": 171
  },
  {
    "id": "cat-172",
    "category": "燈具",
    "name": "一般型LED崁燈",
    "specLabel": "",
    "minQty": 1,
    "baseUnit": "PC",
    "allowedUnits": [
      "PC"
    ],
    "pricingKind": "COUNT",
    "listPrice": 510,
    "excludeVolume": false,
    "active": true,
    "sortOrder": 172
  },
  {
    "id": "cat-173",
    "category": "工資",
    "name": "工資_洗軌道溝",
    "specLabel": "",
    "minQty": 10,
    "baseUnit": "cm",
    "allowedUnits": [
      "cm",
      "mm",
      "DM"
    ],
    "pricingKind": "LENGTH_STEP",
    "listPrice": 10,
    "excludeVolume": false,
    "note": "基本數量請使用mm單位",
    "active": true,
    "sortOrder": 173
  },
  {
    "id": "cat-174",
    "category": "工資",
    "name": "工資_玻璃鑽把手孔",
    "specLabel": "",
    "minQty": 1,
    "baseUnit": "孔",
    "allowedUnits": [
      "孔"
    ],
    "pricingKind": "COUNT",
    "listPrice": 80,
    "excludeVolume": false,
    "active": true,
    "sortOrder": 174
  },
  {
    "id": "cat-175",
    "category": "其他",
    "name": "鐵工_40*40方管鋼焊接骨架",
    "specLabel": "",
    "minQty": 1,
    "baseUnit": "式",
    "allowedUnits": [
      "式"
    ],
    "pricingKind": "COUNT",
    "listPrice": 25000,
    "excludeVolume": false,
    "active": true,
    "sortOrder": 175
  },
  {
    "id": "cat-176",
    "category": "其他",
    "name": "明鏡_5mm",
    "specLabel": "D10~2700",
    "heightRange": "D10~2700",
    "minQty": 1,
    "baseUnit": "才",
    "allowedUnits": [
      "才"
    ],
    "pricingKind": "AREA_CAI",
    "listPrice": 150,
    "excludeVolume": true,
    "active": true,
    "sortOrder": 176
  },
  {
    "id": "cat-177",
    "category": "其他",
    "name": "黑鏡_5mm",
    "specLabel": "D10~2700",
    "heightRange": "D10~2700",
    "minQty": 1,
    "baseUnit": "才",
    "allowedUnits": [
      "才"
    ],
    "pricingKind": "AREA_CAI",
    "listPrice": 250,
    "excludeVolume": true,
    "active": true,
    "sortOrder": 177
  },
  {
    "id": "cat-178",
    "category": "其他",
    "name": "室內門",
    "specLabel": "",
    "minQty": 1,
    "baseUnit": "樘",
    "allowedUnits": [
      "樘"
    ],
    "pricingKind": "COUNT",
    "listPrice": 22500,
    "excludeVolume": false,
    "active": true,
    "sortOrder": 178
  },
  {
    "id": "cat-179",
    "category": "其他",
    "name": "玻璃挖電器孔",
    "specLabel": "",
    "minQty": 1,
    "baseUnit": "孔",
    "allowedUnits": [
      "孔"
    ],
    "pricingKind": "COUNT",
    "listPrice": 875,
    "excludeVolume": false,
    "active": true,
    "sortOrder": 179
  },
  {
    "id": "cat-180",
    "category": "其他",
    "name": "人造石_皇家石",
    "specLabel": "",
    "minQty": 10,
    "baseUnit": "cm",
    "allowedUnits": [
      "cm",
      "mm",
      "DM"
    ],
    "pricingKind": "LENGTH_STEP",
    "listPrice": 65,
    "excludeVolume": false,
    "note": "基本數量請使用mm單位",
    "active": true,
    "sortOrder": 180
  },
  {
    "id": "cat-181",
    "category": "其他",
    "name": "人造石_韓星石",
    "specLabel": "",
    "minQty": 10,
    "baseUnit": "cm",
    "allowedUnits": [
      "cm",
      "mm",
      "DM"
    ],
    "pricingKind": "LENGTH_STEP",
    "listPrice": 70,
    "excludeVolume": false,
    "note": "基本數量請使用mm單位",
    "active": true,
    "sortOrder": 181
  },
  {
    "id": "cat-182",
    "category": "其他",
    "name": "人造石_德國康麗P/T系列",
    "specLabel": "",
    "minQty": 10,
    "baseUnit": "cm",
    "allowedUnits": [
      "cm",
      "mm",
      "DM"
    ],
    "pricingKind": "LENGTH_STEP",
    "listPrice": 105,
    "excludeVolume": false,
    "note": "基本數量請使用mm單位",
    "active": true,
    "sortOrder": 182
  },
  {
    "id": "cat-183",
    "category": "其他",
    "name": "人造石_德國康麗奇蹟M系列",
    "specLabel": "",
    "minQty": 10,
    "baseUnit": "cm",
    "allowedUnits": [
      "cm",
      "mm",
      "DM"
    ],
    "pricingKind": "LENGTH_STEP",
    "listPrice": 145,
    "excludeVolume": false,
    "note": "基本數量請使用mm單位",
    "active": true,
    "sortOrder": 183
  },
  {
    "id": "cat-184",
    "category": "其他",
    "name": "水槽開孔_不鏽鋼",
    "specLabel": "",
    "minQty": 1,
    "baseUnit": "式",
    "allowedUnits": [
      "式"
    ],
    "pricingKind": "COUNT",
    "listPrice": 1000,
    "excludeVolume": false,
    "active": true,
    "sortOrder": 184
  },
  {
    "id": "cat-185",
    "category": "其他",
    "name": "水槽開孔_陶瓷",
    "specLabel": "",
    "minQty": 1,
    "baseUnit": "式",
    "allowedUnits": [
      "式"
    ],
    "pricingKind": "COUNT",
    "listPrice": 1500,
    "excludeVolume": false,
    "active": true,
    "sortOrder": 185
  },
  {
    "id": "cat-186",
    "category": "其他",
    "name": "水槽開孔_人造石",
    "specLabel": "",
    "minQty": 1,
    "baseUnit": "式",
    "allowedUnits": [
      "式"
    ],
    "pricingKind": "COUNT",
    "listPrice": 2300,
    "excludeVolume": false,
    "active": true,
    "sortOrder": 186
  },
  {
    "id": "cat-187",
    "category": "其他",
    "name": "移櫃",
    "specLabel": "",
    "minQty": 1,
    "baseUnit": "式",
    "allowedUnits": [
      "式"
    ],
    "pricingKind": "COUNT",
    "listPrice": 3000,
    "excludeVolume": false,
    "active": true,
    "sortOrder": 187
  },
  {
    "id": "cat-188",
    "category": "其他",
    "name": "拆除",
    "specLabel": "",
    "minQty": 1,
    "baseUnit": "式",
    "allowedUnits": [
      "式"
    ],
    "pricingKind": "COUNT",
    "listPrice": 3000,
    "excludeVolume": false,
    "active": true,
    "sortOrder": 188
  }
];

export const DEFAULT_QUOTE_FREIGHT_RATES: QuoteFreightRate[] = [
  {
    "id": "fr-01",
    "vehicleType": "3.5噸",
    "city": "基隆",
    "district": "",
    "costPrice": 12500,
    "quotePrice": 18750,
    "sortOrder": 1
  },
  {
    "id": "fr-02",
    "vehicleType": "3.5噸",
    "city": "台北",
    "district": "",
    "costPrice": 12000,
    "quotePrice": 18000,
    "sortOrder": 2
  },
  {
    "id": "fr-03",
    "vehicleType": "3.5噸",
    "city": "新北",
    "district": "",
    "costPrice": 11500,
    "quotePrice": 17250,
    "sortOrder": 3
  },
  {
    "id": "fr-04",
    "vehicleType": "3.5噸",
    "city": "桃園",
    "district": "",
    "costPrice": 11000,
    "quotePrice": 16500,
    "sortOrder": 4
  },
  {
    "id": "fr-05",
    "vehicleType": "3.5噸",
    "city": "新竹",
    "district": "",
    "costPrice": 9000,
    "quotePrice": 13500,
    "sortOrder": 5
  },
  {
    "id": "fr-06",
    "vehicleType": "3.5噸",
    "city": "苗栗",
    "district": "",
    "costPrice": 8000,
    "quotePrice": 12000,
    "sortOrder": 6
  },
  {
    "id": "fr-07",
    "vehicleType": "3.5噸",
    "city": "南投",
    "district": "",
    "costPrice": 6000,
    "quotePrice": 9000,
    "sortOrder": 7
  },
  {
    "id": "fr-08",
    "vehicleType": "3.5噸",
    "city": "台中",
    "district": "",
    "costPrice": 4500,
    "quotePrice": 6750,
    "sortOrder": 8
  },
  {
    "id": "fr-09",
    "vehicleType": "3.5噸",
    "city": "彰化",
    "district": "",
    "costPrice": 4500,
    "quotePrice": 6750,
    "sortOrder": 9
  },
  {
    "id": "fr-10",
    "vehicleType": "3.5噸",
    "city": "雲林",
    "district": "",
    "costPrice": 4500,
    "quotePrice": 6750,
    "sortOrder": 10
  },
  {
    "id": "fr-11",
    "vehicleType": "3.5噸",
    "city": "嘉義",
    "district": "",
    "costPrice": 3800,
    "quotePrice": 5700,
    "sortOrder": 11
  },
  {
    "id": "fr-12",
    "vehicleType": "3.5噸",
    "city": "台南",
    "district": "",
    "costPrice": 2000,
    "quotePrice": 3000,
    "sortOrder": 12
  },
  {
    "id": "fr-13",
    "vehicleType": "3.5噸",
    "city": "",
    "district": "新營",
    "costPrice": 2500,
    "quotePrice": 3750,
    "sortOrder": 13
  },
  {
    "id": "fr-14",
    "vehicleType": "3.5噸",
    "city": "高雄",
    "district": "",
    "costPrice": 2800,
    "quotePrice": 4200,
    "sortOrder": 14
  },
  {
    "id": "fr-15",
    "vehicleType": "3.5噸",
    "city": "屏東",
    "district": "",
    "costPrice": 3300,
    "quotePrice": 4950,
    "sortOrder": 15
  },
  {
    "id": "fr-16",
    "vehicleType": "3.5噸",
    "city": "",
    "district": "枋寮",
    "costPrice": 4000,
    "quotePrice": 6000,
    "sortOrder": 16
  },
  {
    "id": "fr-17",
    "vehicleType": "3.5噸",
    "city": "",
    "district": "恆春",
    "costPrice": 7500,
    "quotePrice": 11250,
    "sortOrder": 17
  },
  {
    "id": "fr-18",
    "vehicleType": "3.5噸",
    "city": "宜蘭",
    "district": "",
    "costPrice": 15500,
    "quotePrice": 23250,
    "sortOrder": 18
  },
  {
    "id": "fr-19",
    "vehicleType": "3.5噸",
    "city": "花蓮",
    "district": "",
    "costPrice": 22500,
    "quotePrice": 33750,
    "sortOrder": 19
  },
  {
    "id": "fr-20",
    "vehicleType": "3.5噸",
    "city": "台東",
    "district": "",
    "costPrice": 9500,
    "quotePrice": 14250,
    "sortOrder": 20
  }
];

export const DEFAULT_QUOTE_TERMS: QuoteTermTemplate[] = [
  {
    "id": "term-01",
    "text": "此估價為連工帶料估價單，實際報價依現場狀況調整。",
    "defaultChecked": true,
    "sortOrder": 1
  },
  {
    "id": "term-02",
    "text": "交貨日期：最後現場復量後15個工作天以內出貨(不含例假日)，預計施工日期：____________________________ 工期：約3~10個工作天。",
    "defaultChecked": true,
    "sortOrder": 2
  },
  {
    "id": "term-03",
    "text": "以上門片為直紋報價，鉸鏈為BLUM緩衝鉸鏈或同等品，滑軌為川湖三節式緩衝滑軌或同等品。",
    "defaultChecked": true,
    "sortOrder": 3
  },
  {
    "id": "term-04",
    "text": "以上報價為JM、ER系列，如需調整為AR系列時，報價需外加20%報價。",
    "defaultChecked": true,
    "sortOrder": 4
  },
  {
    "id": "term-05",
    "text": "把手價差極大，依照選擇另外報價 。",
    "defaultChecked": true,
    "sortOrder": 5
  },
  {
    "id": "term-06",
    "text": "本估價單需簽名回傳、下訂方可生效。",
    "defaultChecked": true,
    "sortOrder": 6
  },
  {
    "id": "term-07",
    "text": "付款方式：訂金50%，現場丈量後下料40%，驗收尾款10%。",
    "defaultChecked": true,
    "sortOrder": 7
  },
  {
    "id": "term-08",
    "text": "本估價單以估價日期15天內有效。",
    "defaultChecked": true,
    "sortOrder": 8
  },
  {
    "id": "term-09",
    "text": "本估價單以圖面為主，如有變更須另行報價。",
    "defaultChecked": true,
    "sortOrder": 9
  },
  {
    "id": "term-10",
    "text": "台南市區以外訂單，需補貼工資、車資及住宿費用。",
    "defaultChecked": true,
    "sortOrder": 10
  },
  {
    "id": "term-11",
    "text": "本估價單不包含搬運費用，會依照現場實際搬運情況收取費用。",
    "defaultChecked": true,
    "sortOrder": 11
  }
];
