"use client";

import type {
  QuoteCompanyHeader,
  QuoteLineItem,
  QuotePrintMode,
  QuoteTermSelection,
  QuoteTotalsCalculated,
} from "@/lib/quote-types";

interface QuotePrintViewProps {
  header: QuoteCompanyHeader;
  quoteDate: string;
  designCompany: string;
  contactName: string;
  contactPhone: string;
  projectName: string;
  siteAddress: string;
  handlerName: string;
  handlerPhone: string;
  versionLabel: string;
  includeFreight: boolean;
  items: QuoteLineItem[];
  totals: QuoteTotalsCalculated;
  terms: QuoteTermSelection[];
  customNotes: string;
  printMode: QuotePrintMode;
}

const fmtInt = (n: number) => Math.round(n || 0).toLocaleString("zh-TW");
const fmtNum = (n: number) => {
  if (!Number.isFinite(n)) return "0";
  return Number.isInteger(n) ? n.toLocaleString("zh-TW") : n.toLocaleString("zh-TW", { maximumFractionDigits: 2 });
};

export function QuotePrintView({
  header,
  quoteDate,
  designCompany,
  contactName,
  contactPhone,
  projectName,
  siteAddress,
  handlerName,
  handlerPhone,
  versionLabel,
  includeFreight,
  items,
  totals,
  terms,
  customNotes,
  printMode,
}: QuotePrintViewProps) {
  const checkedTerms = terms.filter((t) => t.checked && t.text.trim());
  const visibleItems =
    printMode === "SUMMARY"
      ? items.filter((item) => item.kind === "GROUP")
      : items;

  const hasAnyGroup = items.some((i) => i.kind === "GROUP");
  const rowsToRender =
    printMode === "SUMMARY" && !hasAnyGroup
      ? items.filter((i) => i.kind === "ITEM")
      : visibleItems;

  return (
    <div className="mx-auto max-w-[210mm] bg-white p-6 text-slate-900 shadow-lg ring-1 ring-slate-200 print:m-0 print:max-w-none print:p-4 print:shadow-none print:ring-0">
      {/* 公司抬頭 */}
      <div className="border-b-2 border-slate-900 pb-3 text-center">
        <h1 className="text-2xl font-black tracking-[0.2em] text-slate-900">
          {header.companyName}
        </h1>
        <div className="mt-1 flex flex-wrap items-center justify-center gap-x-6 gap-y-0.5 text-xs text-slate-700">
          <span>地址：{header.address}</span>
          <span>電話：{header.phone}</span>
          <span>傳真：{header.fax}</span>
        </div>
      </div>

      {/* 估價單標題與基本資訊 */}
      <div className="mt-3 flex items-end justify-between">
        <div className="w-40 text-xs text-slate-500">
          {versionLabel ? `版本：${versionLabel}` : ""}
        </div>
        <h2 className="text-xl font-extrabold tracking-[0.4em] text-slate-900">
          估 價 單
        </h2>
        <div className="w-40 text-right text-xs font-medium text-slate-700">
          報價日期：{quoteDate}
        </div>
      </div>

      <div className="mt-3 grid grid-cols-2 gap-x-6 gap-y-1.5 rounded border border-slate-300 bg-slate-50/50 px-3 py-2 text-xs print:bg-white">
        <div>
          <span className="font-semibold text-slate-600">設計公司／客戶：</span>
          <span>{designCompany || "—"}</span>
        </div>
        <div>
          <span className="font-semibold text-slate-600">承辦人員：</span>
          <span>{handlerName || "—"}</span>
          {handlerPhone && <span className="ml-2 text-slate-600">（{handlerPhone}）</span>}
        </div>
        <div>
          <span className="font-semibold text-slate-600">聯絡人員：</span>
          <span>{contactName || "—"}</span>
        </div>
        <div>
          <span className="font-semibold text-slate-600">聯絡電話：</span>
          <span>{contactPhone || "—"}</span>
        </div>
        <div>
          <span className="font-semibold text-slate-600">工程名稱：</span>
          <span className="font-semibold">{projectName || "—"}</span>
        </div>
        <div>
          <span className="font-semibold text-slate-600">施工地址：</span>
          <span>{siteAddress || "—"}</span>
        </div>
      </div>

      {/* 明細表格 */}
      <table className="mt-3 w-full border-collapse text-xs">
        <thead>
          <tr className="bg-slate-100 text-slate-900 print:bg-slate-100">
            <th className="w-11 border border-slate-400 px-1.5 py-1.5 text-center font-bold">項次</th>
            <th className="border border-slate-400 px-2 py-1.5 text-left font-bold">
              品　　名 {printMode === "SUMMARY" && <span className="ml-1 text-[10px] font-normal text-slate-500">（空間彙總檢視）</span>}
            </th>
            <th className="w-16 border border-slate-400 px-1.5 py-1.5 text-right font-bold">數量</th>
            <th className="w-14 border border-slate-400 px-1.5 py-1.5 text-center font-bold">單位</th>
            <th className="w-20 border border-slate-400 px-1.5 py-1.5 text-right font-bold">單價</th>
            <th className="w-24 border border-slate-400 px-1.5 py-1.5 text-right font-bold">小計</th>
            <th className="w-28 border border-slate-400 px-1.5 py-1.5 text-left font-bold">備註</th>
          </tr>
        </thead>
        <tbody>
          {rowsToRender.length === 0 ? (
            <tr>
              <td colSpan={7} className="border border-slate-300 px-3 py-6 text-center text-slate-400">
                尚無估價明細
              </td>
            </tr>
          ) : (
            rowsToRender.map((item, idx) => {
              const calc = totals.lineResults[item.id];
              if (!calc) return null;
              if (item.kind === "GROUP") {
                return (
                  <tr key={item.id} className="bg-blue-50/70 font-bold text-slate-900 print:bg-slate-100">
                    <td className="border border-slate-300 px-1.5 py-1.5 text-center">{idx + 1}</td>
                    <td className="border border-slate-300 px-2 py-1.5">
                      {calc.displayCode} {calc.displayName}
                    </td>
                    <td className="border border-slate-300 px-1.5 py-1.5 text-right">{fmtNum(calc.displayQty)}</td>
                    <td className="border border-slate-300 px-1.5 py-1.5 text-center">{calc.displayUnit}</td>
                    <td className="border border-slate-300 px-1.5 py-1.5 text-right">{fmtInt(calc.displayUnitPrice)}</td>
                    <td className="border border-slate-300 px-1.5 py-1.5 text-right">{fmtInt(calc.subtotal)}</td>
                    <td className="border border-slate-300 px-1.5 py-1.5 font-normal text-slate-600">{item.note || ""}</td>
                  </tr>
                );
              }
              if (item.kind === "SUBGROUP") {
                return (
                  <tr key={item.id} className="bg-amber-50/50 font-semibold text-slate-800 print:bg-slate-50">
                    <td className="border border-slate-300 px-1.5 py-1 text-center">{idx + 1}</td>
                    <td className="border border-slate-300 px-2 py-1 pl-5">
                      * {calc.displayName}
                    </td>
                    <td className="border border-slate-300 px-1.5 py-1 text-right">1</td>
                    <td className="border border-slate-300 px-1.5 py-1 text-center">式</td>
                    <td className="border border-slate-300 px-1.5 py-1 text-right">{fmtInt(calc.displayUnitPrice)}</td>
                    <td className="border border-slate-300 px-1.5 py-1 text-right">{fmtInt(calc.subtotal)}</td>
                    <td className="border border-slate-300 px-1.5 py-1 font-normal text-slate-500">{item.note || ""}</td>
                  </tr>
                );
              }
              const hideLeafPrice = printMode === "DETAIL_NO_PRICE";
              return (
                <tr key={item.id}>
                  <td className="border border-slate-300 px-1.5 py-1 text-center text-slate-500">{idx + 1}</td>
                  <td className="border border-slate-300 px-2 py-1 pl-7">
                    ◇ {calc.displayName}
                  </td>
                  <td className="border border-slate-300 px-1.5 py-1 text-right">{fmtNum(calc.displayQty)}</td>
                  <td className="border border-slate-300 px-1.5 py-1 text-center">{calc.displayUnit}</td>
                  <td className="border border-slate-300 px-1.5 py-1 text-right">
                    {hideLeafPrice ? "" : fmtNum(calc.displayUnitPrice)}
                  </td>
                  <td className="border border-slate-300 px-1.5 py-1 text-right">
                    {hideLeafPrice ? "" : fmtInt(calc.subtotal)}
                  </td>
                  <td className="border border-slate-300 px-1.5 py-1 text-slate-600">{item.note || ""}</td>
                </tr>
              );
            })
          )}

          {includeFreight && (
            <tr className="bg-sky-50/60 font-semibold print:bg-slate-50">
              <td className="border border-slate-300 px-1.5 py-1.5 text-center">{rowsToRender.length + 1}</td>
              <td className="border border-slate-300 px-2 py-1.5">
                運費
                {totals.matchedFreightRate && (
                  <span className="ml-2 text-[11px] font-normal text-slate-600">
                    （{totals.matchedFreightRate.vehicleType}・{totals.matchedFreightRate.district || totals.matchedFreightRate.city}
                    {totals.freightMultiplier > 1 ? `・材積加成 ×${totals.freightMultiplier}` : ""}）
                  </span>
                )}
              </td>
              <td className="border border-slate-300 px-1.5 py-1.5 text-right">1</td>
              <td className="border border-slate-300 px-1.5 py-1.5 text-center">式</td>
              <td className="border border-slate-300 px-1.5 py-1.5 text-right">{fmtInt(totals.freightAmount)}</td>
              <td className="border border-slate-300 px-1.5 py-1.5 text-right">{fmtInt(totals.freightAmount)}</td>
              <td className="border border-slate-300 px-1.5 py-1.5 text-[11px] font-normal text-slate-500">
                估算材積 {totals.volumeTotal}
              </td>
            </tr>
          )}

          {/* 合計／稅金／總計 */}
          <tr className="font-bold">
            <td colSpan={5} className="border border-slate-400 bg-slate-50 px-3 py-1.5 text-right tracking-widest">
              合　計（未稅）
            </td>
            <td className="border border-slate-400 px-1.5 py-1.5 text-right">
              {fmtInt(totals.subtotal)}
            </td>
            <td className="border border-slate-400 px-1.5 py-1.5 text-[11px] font-normal text-slate-500">
              NT$
            </td>
          </tr>
          <tr className="font-bold">
            <td colSpan={5} className="border border-slate-400 bg-slate-50 px-3 py-1.5 text-right tracking-widest">
              稅　金（5%）
            </td>
            <td className="border border-slate-400 px-1.5 py-1.5 text-right">
              {fmtInt(totals.taxAmount)}
            </td>
            <td className="border border-slate-400 px-1.5 py-1.5 text-[11px] font-normal text-slate-500">
              營業稅
            </td>
          </tr>
          <tr className="bg-slate-900 font-extrabold text-white print:bg-slate-200 print:text-slate-900">
            <td colSpan={5} className="border border-slate-400 px-3 py-2 text-right text-sm tracking-widest">
              總　計（含稅）
            </td>
            <td className="border border-slate-400 px-1.5 py-2 text-right text-sm">
              {fmtInt(totals.totalAmount)}
            </td>
            <td className="border border-slate-400 px-1.5 py-2 text-[11px] font-normal">
              整數元
            </td>
          </tr>
        </tbody>
      </table>

      {/* 備註條款 */}
      {(checkedTerms.length > 0 || customNotes.trim()) && (
        <div className="mt-3 rounded border border-slate-300 px-3 py-2 text-[11px] leading-relaxed text-slate-800">
          <div className="mb-1 font-bold text-slate-900">備註條款：</div>
          <ol className="list-decimal space-y-0.5 pl-4">
            {checkedTerms.map((t) => (
              <li key={t.id}>{t.text}</li>
            ))}
          </ol>
          {customNotes.trim() && (
            <div className="mt-2 whitespace-pre-wrap border-t border-dashed border-slate-300 pt-1.5 text-slate-700">
              補充說明：{customNotes.trim()}
            </div>
          )}
        </div>
      )}

      {/* 簽核欄 */}
      <div className="mt-4 grid grid-cols-3 border border-slate-400 text-xs">
        <div className="flex min-h-[76px] flex-col justify-between border-r border-slate-400 p-2">
          <div className="text-center font-bold tracking-widest text-slate-800">
            客 戶 確 認 簽 回
          </div>
          <div className="border-t border-dotted border-slate-300 pt-1 text-[10px] text-slate-500">
            簽章／日期：
          </div>
        </div>
        <div className="flex min-h-[76px] flex-col justify-between border-r border-slate-400 p-2">
          <div className="text-center font-bold tracking-widest text-slate-800">
            業 務 部（經理／副理）
          </div>
          <div className="border-t border-dotted border-slate-300 pt-1 text-[10px] text-slate-500">
            核准簽章：
          </div>
        </div>
        <div className="flex min-h-[76px] flex-col justify-between p-2">
          <div className="text-center font-bold tracking-widest text-slate-800">
            承 辦 人 員
          </div>
          <div className="border-t border-dotted border-slate-300 pt-1 text-[10px] text-slate-600">
            {handlerName || ""}
          </div>
        </div>
      </div>
    </div>
  );
}
