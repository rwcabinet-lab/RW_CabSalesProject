-- 連工帶料估價單專用資料表（純新增 DDL，絕不更動既有資料表或 enum）

CREATE TABLE IF NOT EXISTS "quote_catalog_items" (
  "id" TEXT NOT NULL,
  "category" TEXT NOT NULL,
  "name" TEXT NOT NULL,
  "spec_label" TEXT NOT NULL DEFAULT '',
  "height_range" TEXT,
  "depth_range" TEXT,
  "min_qty" DECIMAL(10, 2) NOT NULL DEFAULT 1,
  "base_unit" TEXT NOT NULL,
  "allowed_units" TEXT[] NOT NULL DEFAULT ARRAY[]::TEXT[],
  "pricing_kind" TEXT NOT NULL DEFAULT 'COUNT',
  "list_price" DECIMAL(12, 2) NOT NULL DEFAULT 0,
  "exclude_volume" BOOLEAN NOT NULL DEFAULT false,
  "note" TEXT,
  "active" BOOLEAN NOT NULL DEFAULT true,
  "sort_order" INTEGER NOT NULL DEFAULT 0,
  "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updated_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "quote_catalog_items_pkey" PRIMARY KEY ("id")
);

CREATE INDEX IF NOT EXISTS "quote_catalog_items_category_idx" ON "quote_catalog_items"("category");
CREATE INDEX IF NOT EXISTS "quote_catalog_items_active_sort_order_idx" ON "quote_catalog_items"("active", "sort_order");

CREATE TABLE IF NOT EXISTS "quote_freight_rates" (
  "id" TEXT NOT NULL,
  "vehicle_type" TEXT NOT NULL DEFAULT '3.5噸',
  "city" TEXT NOT NULL DEFAULT '',
  "district" TEXT NOT NULL DEFAULT '',
  "cost_price" DECIMAL(12, 2) NOT NULL DEFAULT 0,
  "quote_price" DECIMAL(12, 2) NOT NULL DEFAULT 0,
  "sort_order" INTEGER NOT NULL DEFAULT 0,
  "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updated_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "quote_freight_rates_pkey" PRIMARY KEY ("id")
);

CREATE INDEX IF NOT EXISTS "quote_freight_rates_sort_order_idx" ON "quote_freight_rates"("sort_order");

CREATE TABLE IF NOT EXISTS "quote_term_templates" (
  "id" TEXT NOT NULL,
  "text" TEXT NOT NULL,
  "default_checked" BOOLEAN NOT NULL DEFAULT true,
  "sort_order" INTEGER NOT NULL DEFAULT 0,
  "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updated_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "quote_term_templates_pkey" PRIMARY KEY ("id")
);

CREATE INDEX IF NOT EXISTS "quote_term_templates_sort_order_idx" ON "quote_term_templates"("sort_order");

CREATE TABLE IF NOT EXISTS "quotations" (
  "id" TEXT NOT NULL,
  "project_id" TEXT NOT NULL,
  "version_number" INTEGER NOT NULL,
  "label" TEXT NOT NULL,
  "status" TEXT NOT NULL DEFAULT 'DRAFT',
  "quote_date" TEXT NOT NULL,
  "design_company" TEXT NOT NULL DEFAULT '',
  "contact_name" TEXT NOT NULL DEFAULT '',
  "contact_phone" TEXT NOT NULL DEFAULT '',
  "project_name" TEXT NOT NULL DEFAULT '',
  "site_address" TEXT NOT NULL DEFAULT '',
  "handler_name" TEXT NOT NULL DEFAULT '',
  "handler_phone" TEXT NOT NULL DEFAULT '',
  "default_discount" DECIMAL(5, 2) NOT NULL DEFAULT 1.00,
  "include_freight" BOOLEAN NOT NULL DEFAULT true,
  "freight_manual_override" DECIMAL(12, 2),
  "terms_json" TEXT NOT NULL DEFAULT '[]',
  "custom_notes" TEXT NOT NULL DEFAULT '',
  "items_subtotal" DECIMAL(12, 2) NOT NULL DEFAULT 0,
  "freight_amount" DECIMAL(12, 2) NOT NULL DEFAULT 0,
  "subtotal" DECIMAL(12, 2) NOT NULL DEFAULT 0,
  "tax_amount" DECIMAL(12, 2) NOT NULL DEFAULT 0,
  "total_amount" DECIMAL(12, 2) NOT NULL DEFAULT 0,
  "volume_total" DECIMAL(12, 2) NOT NULL DEFAULT 0,
  "created_by_id" TEXT NOT NULL,
  "created_by_name" TEXT NOT NULL,
  "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updated_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "quotations_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "quotations_project_id_fkey" FOREIGN KEY ("project_id") REFERENCES "projects"("id") ON DELETE CASCADE ON UPDATE CASCADE
);

CREATE UNIQUE INDEX IF NOT EXISTS "quotations_project_id_version_number_key" ON "quotations"("project_id", "version_number");
CREATE INDEX IF NOT EXISTS "quotations_project_id_version_number_idx" ON "quotations"("project_id", "version_number" DESC);

CREATE TABLE IF NOT EXISTS "quotation_items" (
  "id" TEXT NOT NULL,
  "quotation_id" TEXT NOT NULL,
  "sort_order" INTEGER NOT NULL DEFAULT 0,
  "kind" TEXT NOT NULL DEFAULT 'ITEM',
  "group_code" TEXT,
  "catalog_item_id" TEXT,
  "category" TEXT,
  "name" TEXT NOT NULL,
  "spec_label" TEXT,
  "width_mm" DECIMAL(10, 2),
  "height_mm" DECIMAL(10, 2),
  "depth_mm" DECIMAL(10, 2),
  "qty" DECIMAL(10, 2) NOT NULL DEFAULT 1,
  "unit" TEXT NOT NULL DEFAULT '',
  "base_unit" TEXT NOT NULL DEFAULT '',
  "allowed_units" TEXT[] NOT NULL DEFAULT ARRAY[]::TEXT[],
  "pricing_kind" TEXT NOT NULL DEFAULT 'COUNT',
  "list_price" DECIMAL(12, 2) NOT NULL DEFAULT 0,
  "discount" DECIMAL(5, 2) NOT NULL DEFAULT 1.00,
  "min_qty" DECIMAL(10, 2) NOT NULL DEFAULT 1,
  "exclude_volume" BOOLEAN NOT NULL DEFAULT false,
  "horizontal_dividers" INTEGER NOT NULL DEFAULT 0,
  "vertical_dividers" INTEGER NOT NULL DEFAULT 0,
  "custom_unit" TEXT,
  "note" TEXT,
  "subtotal" DECIMAL(12, 2) NOT NULL DEFAULT 0,
  "volume_total" DECIMAL(12, 2) NOT NULL DEFAULT 0,
  CONSTRAINT "quotation_items_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "quotation_items_quotation_id_fkey" FOREIGN KEY ("quotation_id") REFERENCES "quotations"("id") ON DELETE CASCADE ON UPDATE CASCADE
);

CREATE INDEX IF NOT EXISTS "quotation_items_quotation_id_sort_order_idx" ON "quotation_items"("quotation_id", "sort_order");
CREATE INDEX IF NOT EXISTS "quotation_items_catalog_item_id_idx" ON "quotation_items"("catalog_item_id");
