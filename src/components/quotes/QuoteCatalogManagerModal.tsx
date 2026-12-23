"use client";

import { useState } from "react";
import { Plus, Save, Search, SlidersHorizontal, Trash2, X } from "lucide-react";
import { DEFAULT_QUOTE_CATALOG_CATEGORIES } from "@/lib/quote-default-data";
import { getEffectiveCatalogSpecs } from "@/lib/quote-engine";
import type {
  QuoteCatalogItem,
  QuoteCatalogPayload,
  QuoteCompanyHeader,
  QuoteCustomSpec,
  QuoteFreightRate,
  QuoteSpecDimensionKey,
  QuoteTermTemplate,
} from "@/lib/quote-types";

interface QuoteCatalogManagerModalProps {
  isOpen: boolean;
  onClose: () => void;
  catalog: QuoteCatalogPayload;
  onSaved: (next: QuoteCatalogPayload) => void;
}

type ManagerTab = "items" | "freight" | "terms" | "header";

export function QuoteCatalogManagerModal({
  isOpen,
  onClose,
  catalog,
  onSaved,
}: QuoteCatalogManagerModalProps) {
  const [tab, setTab] = useState<ManagerTab>("items");
  const [search, setSearch] = useState("");
  const [categoryFilter, setCategoryFilter] = useState<string>("ALL");
  const [saving, setSaving] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const [items, setItems] = useState<QuoteCatalogItem[]>(() => structuredClone(catalog.items));
  const [freightRates, setFreightRates] = useState<QuoteFreightRate[]>(() =>
    structuredClone(catalog.freightRates),
  );
  const [terms, setTerms] = useState<QuoteTermTemplate[]>(() => structuredClone(catalog.terms));
  const [header, setHeader] = useState<QuoteCompanyHeader>(() => structuredClone(catalog.header));
  const [editingSpecItemId, setEditingSpecItemId] = useState<string | null>(null);
  const [draftSpecs, setDraftSpecs] = useState<QuoteCustomSpec[]>([]);

  const editingSpecItem = editingSpecItemId
    ? items.find((i) => i.id === editingSpecItemId) || null
    : null;

  const openSpecEditor = (item: QuoteCatalogItem) => {
    setEditingSpecItemId(item.id);
    setDraftSpecs(structuredClone(getEffectiveCatalogSpecs(item)));
  };

  const applyDraftSpecs = () => {
    if (!editingSpecItemId) return;
    for (const s of draftSpecs) {
      if (!s.label.trim()) {
        setErrorMsg("自訂規格欄位名稱不可為空白");
        return;
      }
      if (s.mode === "FIXED" && (s.fixedValue == null || !Number.isFinite(s.fixedValue))) {
        setErrorMsg(`「${s.label}」設定為固定數值時，請填入有效數字`);
        return;
      }
      if (
        s.mode === "RANGE" &&
        s.minValue != null &&
        s.maxValue != null &&
        s.minValue > s.maxValue
      ) {
        setErrorMsg(`「${s.label}」的最小值不可大於最大值`);
        return;
      }
    }
    setErrorMsg(null);
    setItems((prev) =>
      prev.map((row) =>
        row.id === editingSpecItemId
          ? { ...row, customSpecs: draftSpecs.map((s) => ({ ...s, label: s.label.trim() })) }
          : row,
      ),
    );
    setEditingSpecItemId(null);
  };

  if (!isOpen) return null;

  const filteredItems = items.filter((item) => {
    if (categoryFilter !== "ALL" && item.category !== categoryFilter) return false;
    if (!search.trim()) return true;
    const kw = search.trim().toLowerCase();
    return (
      item.name.toLowerCase().includes(kw) ||
      (item.specLabel || "").toLowerCase().includes(kw) ||
      item.category.toLowerCase().includes(kw)
    );
  });

  const handleSave = async () => {
    setSaving(true);
    setErrorMsg(null);
    try {
      const res = await fetch("/api/projects/quotes/catalog", {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ header, items, freightRates, terms }),
      });
      const data = await res.json();
      if (!res.ok) {
        setErrorMsg(data.error || "儲存失敗");
        return;
      }
      onSaved(data.catalog);
      onClose();
    } catch {
      setErrorMsg("網路連線異常，儲存失敗");
    } finally {
      setSaving(false);
    }
  };

  const handleAddItem = () => {
    const newId = `cat-custom-${Date.now()}`;
    const cat = categoryFilter === "ALL" ? "其他" : categoryFilter;
    setItems((prev) => [
      {
        id: newId,
        category: cat,
        name: "新品項",
        specLabel: "",
        minQty: 1,
        baseUnit: cat === "櫃體" ? "尺" : "式",
        allowedUnits: cat === "櫃體" ? ["尺", "cm", "mm"] : ["式"],
        pricingKind: cat === "櫃體" ? "CABINET_LENGTH" : "COUNT",
        listPrice: 0,
        excludeVolume: false,
        active: true,
        sortOrder: prev.length + 1,
      },
      ...prev,
    ]);
  };

  const handleAddFreight = () => {
    setFreightRates((prev) => [
      ...prev,
      {
        id: `fr-custom-${Date.now()}`,
        vehicleType: "3.5噸",
        city: "",
        district: "",
        costPrice: 0,
        quotePrice: 0,
        sortOrder: prev.length + 1,
      },
    ]);
  };

  const handleAddTerm = () => {
    setTerms((prev) => [
      ...prev,
      {
        id: `term-custom-${Date.now()}`,
        text: "",
        defaultChecked: true,
        sortOrder: prev.length + 1,
      },
    ]);
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/60 p-4 backdrop-blur-sm">
      <div className="flex max-h-[90vh] w-full max-w-6xl flex-col overflow-hidden rounded-xl bg-white shadow-2xl">
        {/* Header */}
        <div className="flex items-center justify-between border-b border-slate-200 px-5 py-3.5">
          <div>
            <h2 className="text-base font-extrabold text-slate-900">
              價格表與條款維護（主管以上專屬）
            </h2>
            <p className="text-xs text-slate-500">
              異動後僅影響新建立或重新選用之品項，已存檔的舊估價單會完整保留當時單價。
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="rounded-md p-1.5 text-slate-400 hover:bg-slate-100 hover:text-slate-700"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        {/* Tabs */}
        <div className="flex items-center gap-1 border-b border-slate-200 bg-slate-50 px-5 py-2">
          {([
            ["items", `品項價格表 (${items.length})`],
            ["freight", `運費價目表 (${freightRates.length})`],
            ["terms", `標準備註條款 (${terms.length})`],
            ["header", "公司抬頭"],
          ] as Array<[ManagerTab, string]>).map(([key, label]) => (
            <button
              key={key}
              type="button"
              onClick={() => setTab(key)}
              className={`rounded-md px-3 py-1.5 text-xs font-bold transition ${
                tab === key
                  ? "bg-blue-600 text-white shadow-sm"
                  : "text-slate-600 hover:bg-slate-200/70"
              }`}
            >
              {label}
            </button>
          ))}
        </div>

        {errorMsg && (
          <div className="mx-5 mt-3 rounded-md border border-red-200 bg-red-50 px-3 py-2 text-xs font-medium text-red-700">
            {errorMsg}
          </div>
        )}

        {/* 固定搜尋與篩選工具列（僅品項價格表顯示，不隨清單捲動） */}
        {tab === "items" && (
          <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-200 bg-white px-5 py-3">
            <div className="flex flex-wrap items-center gap-2">
              <div className="relative">
                <Search className="pointer-events-none absolute left-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-slate-400" />
                <input
                  type="text"
                  value={search}
                  onChange={(e) => setSearch(e.target.value)}
                  placeholder="搜尋品名或規格..."
                  className="h-8 w-52 rounded-md border border-slate-300 pl-8 pr-2 text-xs focus:border-blue-500 focus:outline-none"
                />
              </div>
              <select
                value={categoryFilter}
                onChange={(e) => setCategoryFilter(e.target.value)}
                className="h-8 rounded-md border border-slate-300 px-2 text-xs focus:border-blue-500 focus:outline-none"
              >
                <option value="ALL">全部類別</option>
                {DEFAULT_QUOTE_CATALOG_CATEGORIES.map((c) => (
                  <option key={c} value={c}>{c}</option>
                ))}
              </select>
            </div>
            <button
              type="button"
              onClick={handleAddItem}
              className="flex h-8 items-center gap-1 rounded-md bg-emerald-600 px-3 text-xs font-bold text-white hover:bg-emerald-700"
            >
              <Plus className="h-3.5 w-3.5" /> 新增品項
            </button>
          </div>
        )}

        {/* Body */}
        <div className="flex-1 overflow-y-auto px-5 py-4">
          {tab === "items" && (
            <div className="space-y-3">
              <div className="overflow-x-auto rounded-lg border border-slate-200">
                <table className="w-full text-xs">
                  <thead className="sticky top-0 z-10 bg-slate-100 text-slate-700">
                    <tr>
                      <th className="w-20 px-2 py-2 text-left">類別</th>
                      <th className="min-w-[160px] px-2 py-2 text-left">品名</th>
                      <th className="min-w-[140px] px-2 py-2 text-left">規格區隔</th>
                      <th className="w-20 px-2 py-2 text-center">基準單位</th>
                      <th className="w-20 px-2 py-2 text-right">最小量</th>
                      <th className="w-24 px-2 py-2 text-right">牌價 (元)</th>
                      <th className="w-20 px-2 py-2 text-center">不計材積</th>
                      <th className="w-24 px-2 py-2 text-center">自訂規格</th>
                      <th className="w-16 px-2 py-2 text-center">啟用</th>
                      <th className="w-12 px-2 py-2 text-center">刪除</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {filteredItems.map((item) => {
                      const update = (patch: Partial<QuoteCatalogItem>) => {
                        setItems((prev) =>
                          prev.map((row) => (row.id === item.id ? { ...row, ...patch } : row)),
                        );
                      };
                      return (
                        <tr key={item.id} className={!item.active ? "bg-slate-50 opacity-60" : ""}>
                          <td className="px-2 py-1.5">
                            <select
                              value={item.category}
                              onChange={(e) => update({ category: e.target.value })}
                              className="w-full rounded border border-slate-200 px-1 py-1 text-xs"
                            >
                              {DEFAULT_QUOTE_CATALOG_CATEGORIES.map((c) => (
                                <option key={c} value={c}>{c}</option>
                              ))}
                            </select>
                          </td>
                          <td className="px-2 py-1.5">
                            <input
                              type="text"
                              value={item.name}
                              onChange={(e) => update({ name: e.target.value })}
                              className="w-full rounded border border-slate-200 px-1.5 py-1 text-xs"
                            />
                          </td>
                          <td className="px-2 py-1.5">
                            <input
                              type="text"
                              value={item.specLabel || ""}
                              onChange={(e) => update({ specLabel: e.target.value })}
                              className="w-full rounded border border-slate-200 px-1.5 py-1 text-xs"
                              placeholder="高/深/款別"
                            />
                          </td>
                          <td className="px-2 py-1.5 text-center">
                            <input
                              type="text"
                              value={item.baseUnit}
                              onChange={(e) => update({ baseUnit: e.target.value })}
                              className="w-14 rounded border border-slate-200 px-1 py-1 text-center text-xs"
                            />
                          </td>
                          <td className="px-2 py-1.5">
                            <input
                              type="number"
                              min={0}
                              step="any"
                              value={item.minQty}
                              onChange={(e) => update({ minQty: Number(e.target.value) || 0 })}
                              className="w-full rounded border border-slate-200 px-1.5 py-1 text-right text-xs"
                            />
                          </td>
                          <td className="px-2 py-1.5">
                            <input
                              type="number"
                              min={0}
                              step="any"
                              value={item.listPrice}
                              onChange={(e) => update({ listPrice: Number(e.target.value) || 0 })}
                              className="w-full rounded border border-slate-200 px-1.5 py-1 text-right text-xs font-semibold"
                            />
                          </td>
                          <td className="px-2 py-1.5 text-center">
                            <input
                              type="checkbox"
                              checked={Boolean(item.excludeVolume)}
                              onChange={(e) => update({ excludeVolume: e.target.checked })}
                              className="h-3.5 w-3.5 accent-blue-600"
                            />
                          </td>
                          <td className="px-2 py-1.5 text-center">
                            {(() => {
                              const specCount = getEffectiveCatalogSpecs(item).length;
                              return (
                                <button
                                  type="button"
                                  onClick={() => openSpecEditor(item)}
                                  className={`inline-flex items-center gap-1 rounded border px-2 py-1 text-[11px] font-bold transition ${
                                    specCount > 0
                                      ? "border-amber-300 bg-amber-50 text-amber-800 hover:bg-amber-100"
                                      : "border-slate-200 bg-white text-slate-600 hover:bg-slate-100"
                                  }`}
                                  title="設定數值範圍或固定數值（僅內部核對與防呆用）"
                                >
                                  <SlidersHorizontal className="h-3 w-3" />
                                  {specCount > 0 ? `規格 (${specCount})` : "設定"}
                                </button>
                              );
                            })()}
                          </td>
                          <td className="px-2 py-1.5 text-center">
                            <input
                              type="checkbox"
                              checked={item.active !== false}
                              onChange={(e) => update({ active: e.target.checked })}
                              className="h-3.5 w-3.5 accent-emerald-600"
                            />
                          </td>
                          <td className="px-2 py-1.5 text-center">
                            <button
                              type="button"
                              onClick={() => setItems((prev) => prev.filter((r) => r.id !== item.id))}
                              className="rounded p-1 text-red-500 hover:bg-red-50"
                              title="移除品項"
                            >
                              <Trash2 className="h-3.5 w-3.5" />
                            </button>
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            </div>
          )}

          {tab === "freight" && (
            <div className="space-y-3">
              <div className="flex items-center justify-between">
                <p className="text-xs text-slate-600">
                  材積加成規則：總材積超過 1,100 自動 ×1.5；超過 1,300 自動 ×2。
                </p>
                <button
                  type="button"
                  onClick={handleAddFreight}
                  className="flex h-8 items-center gap-1 rounded-md bg-emerald-600 px-3 text-xs font-bold text-white hover:bg-emerald-700"
                >
                  <Plus className="h-3.5 w-3.5" /> 新增運費區域
                </button>
              </div>
              <div className="overflow-x-auto rounded-lg border border-slate-200">
                <table className="w-full text-xs">
                  <thead className="bg-slate-100 text-slate-700">
                    <tr>
                      <th className="w-24 px-2 py-2 text-left">車種</th>
                      <th className="w-28 px-2 py-2 text-left">縣市</th>
                      <th className="w-28 px-2 py-2 text-left">細項區域</th>
                      <th className="w-28 px-2 py-2 text-right">成本金額 (元)</th>
                      <th className="w-28 px-2 py-2 text-right">報價金額 (元)</th>
                      <th className="w-14 px-2 py-2 text-center">刪除</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {freightRates.map((rate) => {
                      const update = (patch: Partial<QuoteFreightRate>) => {
                        setFreightRates((prev) =>
                          prev.map((r) => (r.id === rate.id ? { ...r, ...patch } : r)),
                        );
                      };
                      return (
                        <tr key={rate.id}>
                          <td className="px-2 py-1.5">
                            <input
                              type="text"
                              value={rate.vehicleType}
                              onChange={(e) => update({ vehicleType: e.target.value })}
                              className="w-full rounded border border-slate-200 px-1.5 py-1 text-xs"
                            />
                          </td>
                          <td className="px-2 py-1.5">
                            <input
                              type="text"
                              value={rate.city}
                              onChange={(e) => update({ city: e.target.value })}
                              className="w-full rounded border border-slate-200 px-1.5 py-1 text-xs"
                            />
                          </td>
                          <td className="px-2 py-1.5">
                            <input
                              type="text"
                              value={rate.district}
                              onChange={(e) => update({ district: e.target.value })}
                              className="w-full rounded border border-slate-200 px-1.5 py-1 text-xs"
                              placeholder="如：恆春、新營"
                            />
                          </td>
                          <td className="px-2 py-1.5">
                            <input
                              type="number"
                              min={0}
                              step={1}
                              value={rate.costPrice}
                              onChange={(e) => update({ costPrice: Math.round(Number(e.target.value) || 0) })}
                              className="w-full rounded border border-slate-200 px-1.5 py-1 text-right text-xs"
                            />
                          </td>
                          <td className="px-2 py-1.5">
                            <input
                              type="number"
                              min={0}
                              step={1}
                              value={rate.quotePrice}
                              onChange={(e) => update({ quotePrice: Math.round(Number(e.target.value) || 0) })}
                              className="w-full rounded border border-slate-200 px-1.5 py-1 text-right text-xs font-semibold"
                            />
                          </td>
                          <td className="px-2 py-1.5 text-center">
                            <button
                              type="button"
                              onClick={() => setFreightRates((prev) => prev.filter((r) => r.id !== rate.id))}
                              className="rounded p-1 text-red-500 hover:bg-red-50"
                            >
                              <Trash2 className="h-3.5 w-3.5" />
                            </button>
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            </div>
          )}

          {tab === "terms" && (
            <div className="space-y-3">
              <div className="flex items-center justify-between">
                <p className="text-xs text-slate-600">
                  設定新建立估價單時預設帶入之條款清單與勾選狀態。
                </p>
                <button
                  type="button"
                  onClick={handleAddTerm}
                  className="flex h-8 items-center gap-1 rounded-md bg-emerald-600 px-3 text-xs font-bold text-white hover:bg-emerald-700"
                >
                  <Plus className="h-3.5 w-3.5" /> 新增條款
                </button>
              </div>
              <div className="space-y-2">
                {terms.map((term, idx) => (
                  <div key={term.id} className="flex items-start gap-2 rounded-lg border border-slate-200 p-2.5">
                    <span className="mt-1.5 w-6 text-right text-xs font-bold text-slate-500">
                      {idx + 1}.
                    </span>
                    <textarea
                      rows={2}
                      value={term.text}
                      onChange={(e) =>
                        setTerms((prev) =>
                          prev.map((t) => (t.id === term.id ? { ...t, text: e.target.value } : t)),
                        )
                      }
                      className="flex-1 rounded border border-slate-200 px-2 py-1 text-xs"
                    />
                    <label className="mt-1 flex items-center gap-1 text-[11px] text-slate-600 whitespace-nowrap">
                      <input
                        type="checkbox"
                        checked={term.defaultChecked}
                        onChange={(e) =>
                          setTerms((prev) =>
                            prev.map((t) =>
                              t.id === term.id ? { ...t, defaultChecked: e.target.checked } : t,
                            ),
                          )
                        }
                        className="h-3.5 w-3.5 accent-blue-600"
                      />
                      預設勾選
                    </label>
                    <button
                      type="button"
                      onClick={() => setTerms((prev) => prev.filter((t) => t.id !== term.id))}
                      className="mt-1 rounded p-1 text-red-500 hover:bg-red-50"
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                    </button>
                  </div>
                ))}
              </div>
            </div>
          )}

          {tab === "header" && (
            <div className="mx-auto max-w-xl space-y-3 rounded-lg border border-slate-200 p-4">
              <div>
                <label className="mb-1 block text-xs font-bold text-slate-700">公司名稱抬頭</label>
                <input
                  type="text"
                  value={header.companyName}
                  onChange={(e) => setHeader({ ...header, companyName: e.target.value })}
                  className="h-9 w-full rounded-md border border-slate-300 px-3 text-sm"
                />
              </div>
              <div>
                <label className="mb-1 block text-xs font-bold text-slate-700">公司地址</label>
                <input
                  type="text"
                  value={header.address}
                  onChange={(e) => setHeader({ ...header, address: e.target.value })}
                  className="h-9 w-full rounded-md border border-slate-300 px-3 text-sm"
                />
              </div>
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="mb-1 block text-xs font-bold text-slate-700">電話</label>
                  <input
                    type="text"
                    value={header.phone}
                    onChange={(e) => setHeader({ ...header, phone: e.target.value })}
                    className="h-9 w-full rounded-md border border-slate-300 px-3 text-sm"
                  />
                </div>
                <div>
                  <label className="mb-1 block text-xs font-bold text-slate-700">傳真</label>
                  <input
                    type="text"
                    value={header.fax}
                    onChange={(e) => setHeader({ ...header, fax: e.target.value })}
                    className="h-9 w-full rounded-md border border-slate-300 px-3 text-sm"
                  />
                </div>
              </div>
            </div>
          )}
        </div>

        {/* Footer */}
        <div className="flex items-center justify-end gap-2 border-t border-slate-200 bg-slate-50 px-5 py-3">
          <button
            type="button"
            onClick={onClose}
            className="h-9 rounded-md border border-slate-300 bg-white px-4 text-xs font-bold text-slate-700 hover:bg-slate-100"
          >
            取消
          </button>
          <button
            type="button"
            disabled={saving}
            onClick={handleSave}
            className="flex h-9 items-center gap-1.5 rounded-md bg-blue-600 px-4 text-xs font-bold text-white hover:bg-blue-700 disabled:opacity-50"
          >
            <Save className="h-3.5 w-3.5" />
            {saving ? "儲存中..." : "儲存價格表設定"}
          </button>
        </div>
      </div>

      {/* 自訂規格條件子視窗（僅供內部選品項與防呆核對，不印在正式估價單上） */}
      {editingSpecItem && (
        <div className="fixed inset-0 z-[60] flex items-center justify-center bg-slate-900/50 p-4">
          <div className="w-full max-w-2xl rounded-xl border border-slate-200 bg-white shadow-2xl">
            <div className="flex items-center justify-between border-b border-slate-200 px-4 py-3">
              <div>
                <h3 className="text-sm font-extrabold text-slate-900">
                  自訂規格設定 — {editingSpecItem.name}
                </h3>
                <p className="text-[11px] text-slate-500">
                  僅供內部選品項與嚴格防呆核對（超出範圍或不等於固定值將黃底提醒並攔截儲存），不會印在客戶正式估價單上。
                </p>
              </div>
              <button
                type="button"
                onClick={() => setEditingSpecItemId(null)}
                className="rounded p-1 text-slate-400 hover:bg-slate-100 hover:text-slate-700"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            <div className="max-h-[55vh] space-y-2.5 overflow-y-auto p-4">
              {draftSpecs.length === 0 ? (
                <div className="rounded-lg border border-dashed border-slate-200 px-4 py-6 text-center text-xs text-slate-400">
                  尚未設定自訂規格條件，點擊下方按鈕新增「數值範圍」或「固定數值」。
                </div>
              ) : (
                draftSpecs.map((spec) => {
                  const updateSpec = (patch: Partial<QuoteCustomSpec>) => {
                    setDraftSpecs((prev) =>
                      prev.map((row) => (row.id === spec.id ? { ...row, ...patch } : row)),
                    );
                  };
                  return (
                    <div
                      key={spec.id}
                      className="flex flex-wrap items-center gap-2 rounded-lg border border-slate-200 bg-slate-50/70 p-2.5 text-xs"
                    >
                      <select
                        value={spec.dimensionKey || "custom"}
                        onChange={(e) => {
                          const v = e.target.value;
                          if (v === "widthMm") {
                            updateSpec({ dimensionKey: "widthMm", label: "寬度 W", unit: "mm" });
                          } else if (v === "heightMm") {
                            updateSpec({ dimensionKey: "heightMm", label: "高度 H", unit: "mm" });
                          } else if (v === "depthMm") {
                            updateSpec({ dimensionKey: "depthMm", label: "深度 D", unit: "mm" });
                          } else {
                            updateSpec({ dimensionKey: undefined });
                          }
                        }}
                        className="h-8 rounded border border-slate-300 bg-white px-2 text-xs font-semibold"
                      >
                        <option value="widthMm">寬度 W</option>
                        <option value="heightMm">高度 H</option>
                        <option value="depthMm">深度 D</option>
                        <option value="custom">其他欄位</option>
                      </select>

                      <input
                        type="text"
                        value={spec.label}
                        onChange={(e) => updateSpec({ label: e.target.value })}
                        placeholder="欄位名稱（如板厚）"
                        className="h-8 w-28 rounded border border-slate-300 bg-white px-2 text-xs"
                      />

                      <select
                        value={spec.mode}
                        onChange={(e) =>
                          updateSpec({
                            mode: e.target.value as "RANGE" | "FIXED",
                            dimensionKey: spec.dimensionKey as QuoteSpecDimensionKey | undefined,
                          })
                        }
                        className="h-8 rounded border border-blue-200 bg-blue-50 px-2 text-xs font-bold text-blue-700"
                      >
                        <option value="RANGE">數值範圍</option>
                        <option value="FIXED">固定數值</option>
                      </select>

                      {spec.mode === "FIXED" ? (
                        <input
                          type="number"
                          step="any"
                          value={spec.fixedValue ?? ""}
                          onChange={(e) =>
                            updateSpec({
                              fixedValue: e.target.value === "" ? null : Number(e.target.value),
                            })
                          }
                          placeholder="固定值"
                          className="h-8 w-24 rounded border border-slate-300 bg-white px-2 text-right text-xs font-semibold"
                        />
                      ) : (
                        <div className="flex items-center gap-1">
                          <input
                            type="number"
                            step="any"
                            value={spec.minValue ?? ""}
                            onChange={(e) =>
                              updateSpec({
                                minValue: e.target.value === "" ? null : Number(e.target.value),
                              })
                            }
                            placeholder="最小值"
                            className="h-8 w-20 rounded border border-slate-300 bg-white px-2 text-right text-xs"
                          />
                          <span className="text-slate-400">~</span>
                          <input
                            type="number"
                            step="any"
                            value={spec.maxValue ?? ""}
                            onChange={(e) =>
                              updateSpec({
                                maxValue: e.target.value === "" ? null : Number(e.target.value),
                              })
                            }
                            placeholder="最大值"
                            className="h-8 w-20 rounded border border-slate-300 bg-white px-2 text-right text-xs"
                          />
                        </div>
                      )}

                      <input
                        type="text"
                        value={spec.unit || ""}
                        onChange={(e) => updateSpec({ unit: e.target.value })}
                        placeholder="單位"
                        className="h-8 w-14 rounded border border-slate-300 bg-white px-1.5 text-center text-xs"
                      />

                      <button
                        type="button"
                        onClick={() =>
                          setDraftSpecs((prev) => prev.filter((row) => row.id !== spec.id))
                        }
                        className="ml-auto rounded p-1 text-red-500 hover:bg-red-50"
                        title="刪除此規格"
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                      </button>
                    </div>
                  );
                })
              )}

              <button
                type="button"
                onClick={() =>
                  setDraftSpecs((prev) => [
                    ...prev,
                    {
                      id: `spec_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
                      label: "高度 H",
                      dimensionKey: "heightMm",
                      mode: "RANGE",
                      minValue: null,
                      maxValue: null,
                      unit: "mm",
                    },
                  ])
                }
                className="flex h-8 items-center gap-1 rounded-md border border-dashed border-blue-300 bg-blue-50/50 px-3 text-xs font-bold text-blue-700 hover:bg-blue-50"
              >
                <Plus className="h-3.5 w-3.5" /> 新增規格條件
              </button>
            </div>

            <div className="flex items-center justify-end gap-2 border-t border-slate-200 bg-slate-50 px-4 py-2.5">
              <button
                type="button"
                onClick={() => setEditingSpecItemId(null)}
                className="h-8 rounded-md border border-slate-300 bg-white px-3 text-xs font-bold text-slate-700 hover:bg-slate-100"
              >
                取消
              </button>
              <button
                type="button"
                onClick={applyDraftSpecs}
                className="h-8 rounded-md bg-blue-600 px-3 text-xs font-bold text-white hover:bg-blue-700"
              >
                套用規格設定
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
