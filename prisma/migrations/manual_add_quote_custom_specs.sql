-- 為估價單品項價格表新增自訂規格 JSON 欄位（純新增欄位，不影響既有資料）
ALTER TABLE "quote_catalog_items"
  ADD COLUMN IF NOT EXISTS "custom_specs_json" TEXT NOT NULL DEFAULT '[]';
