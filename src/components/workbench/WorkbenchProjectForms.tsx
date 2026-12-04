"use client";

import { useState, useEffect } from "react";
import { X, Edit3 } from "lucide-react";
import { useQueryClient } from "@tanstack/react-query";
import { useWorkbenchStore } from "@/stores/useWorkbenchStore";
import { toast } from "@/stores/useToastStore";
import { QUERY_KEYS, useCustomerTypeStartStagesQuery, useMilestoneDefaultDaysQuery } from "@/hooks/useQueries";
import {
  CUSTOMER_TYPE_LABELS,
  CUSTOMER_TYPE_START_STAGE_CODES,
  MILESTONE_DEFAULT_DAYS,
  MILESTONE_STAGE_LABELS,
  parseInstallDaysInput,
} from "@/lib/constants";
import { CustomerSearchSelect } from "@/components/workbench/CustomerSearchSelect";
import type { CustomerDTO, ManagerDashboardDTO, ManagerProjectOverviewDTO, WorkbenchDashboardDTO } from "@/types/dto";

interface WorkbenchProjectFormsProps {
  customers: CustomerDTO[];
  selectableUsers: Array<{ id: string; name: string; role: string }>;
  onInvalidate: (options?: { includeViews?: boolean }) => Promise<void>;
}

/**
 * 新增案場表單面板（獨立訂閱 newProjectData，防止輸入時導致工作台全表重新渲染）
 */
export function WorkbenchAddProjectPanel({
  customers,
  selectableUsers,
  onInvalidate,
}: WorkbenchProjectFormsProps) {
  const queryClient = useQueryClient();
  const setProjectPanelOpen = useWorkbenchStore((s) => s.setProjectPanelOpen);
  const newProjectData = useWorkbenchStore((s) => s.newProjectData);
  const setNewProjectData = useWorkbenchStore((s) => s.setNewProjectData);

  const [saving, setSaving] = useState(false);
  const [installDaysTouched, setInstallDaysTouched] = useState(false);
  const { data: customerTypeStages } = useCustomerTypeStartStagesQuery();
  const { data: stageDays } = useMilestoneDefaultDaysQuery();
  const defaultInstallDays = String(stageDays?.["6-1"] ?? MILESTONE_DEFAULT_DAYS["6-1"] ?? 5);
  const displayedInstallDays = installDaysTouched
    ? newProjectData.installDays
    : (newProjectData.installDays || defaultInstallDays);
  const selectedCust = customers.find((c) => c.id === newProjectData.customerId);
  const effectiveStartCode = selectedCust
    ? customerTypeStages?.[selectedCust.customerType] ||
      CUSTOMER_TYPE_START_STAGE_CODES[selectedCust.customerType] ||
      "1-1"
    : undefined;
  const isCustomStart = Boolean(effectiveStartCode && effectiveStartCode !== "1-1");

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!newProjectData.projectName || !newProjectData.customerId || !newProjectData.siteAddress) return;
    const parsedDays = parseInstallDaysInput(displayedInstallDays);
    if (!parsedDays.valid) {
      toast.error("安裝天數須為大於等於 1 的整數，不可留白");
      return;
    }
    setSaving(true);
    try {
      const payload = {
        ...newProjectData,
        installDays: parsedDays.value,
        billingDate: newProjectData.billingDate || undefined,
        startStageCode: effectiveStartCode,
        unitCount: newProjectData.unitCount ? Number(newProjectData.unitCount) : undefined,
        cost: newProjectData.cost ? Math.round(Number(newProjectData.cost)) : undefined,
        quoteAmount: newProjectData.quoteAmount ? Math.round(Number(newProjectData.quoteAmount)) : undefined,
        salesRepId: newProjectData.salesRepId || undefined,
      };
      const res = await fetch("/api/projects", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload),
      });
      if (res.ok) {
        setProjectPanelOpen(false);
        void onInvalidate({ includeViews: true });
        toast.success("已成功新增案場！");
      } else {
        const err = await res.json();
        toast.error(err.error || "新增案場失敗");
      }
    } catch {
      toast.error("新增案場失敗，請稍後再試");
    } finally {
      setSaving(false);
    }
  };

  return (
    <form onSubmit={handleSubmit} className="p-4 bg-emerald-50 border-b border-emerald-100">
      <div className="flex justify-between font-bold mb-3">
        新增案場{" "}
        <button type="button" onClick={() => setProjectPanelOpen(false)}>
          <X className="w-5 h-5 text-slate-500" />
        </button>
      </div>
      <div className="grid grid-cols-1 sm:grid-cols-2 md:grid-cols-4 gap-4 text-sm">
        {selectedCust && isCustomStart && effectiveStartCode && (
          <div className="col-span-full text-xs text-emerald-800 bg-emerald-100/70 border border-emerald-200 px-3 py-1.5 rounded flex items-center gap-1.5">
            <span>💡 依客戶類型【{CUSTOMER_TYPE_LABELS[selectedCust.customerType] || selectedCust.customerType}】，建立案場時進度將自動略過前期階段，直接推進至【{effectiveStartCode} {MILESTONE_STAGE_LABELS[effectiveStartCode] || effectiveStartCode}】</span>
          </div>
        )}
        <label>
          案場名稱 *
          <input
            required
            value={newProjectData.projectName}
            onChange={(e) => setNewProjectData({ projectName: e.target.value })}
            className="w-full border rounded p-1.5 mt-1"
          />
        </label>
        <div>
          <label className="block text-slate-700 font-semibold mb-0">客戶 *</label>
          <CustomerSearchSelect
            customers={customers}
            value={newProjectData.customerId}
            onChange={(nextCustId) => {
              const selectedCust = customers.find((c) => c.id === nextCustId);
              setNewProjectData((prev) => {
                const defaultRep =
                  selectedCust?.salesRepId && selectableUsers.some((u) => u.id === selectedCust.salesRepId)
                    ? selectedCust.salesRepId
                    : prev.salesRepId || selectableUsers[0]?.id || "";
                return {
                  ...prev,
                  customerId: nextCustId,
                  salesRepId: defaultRep,
                };
              });
            }}
          />
        </div>
        <label>
          主責業務
          <select
            value={newProjectData.salesRepId || ""}
            onChange={(e) => setNewProjectData({ salesRepId: e.target.value })}
            className="w-full border rounded p-1.5 mt-1 bg-white"
          >
            <option value="">未指定</option>
            {selectableUsers.map((u) => (
              <option key={u.id} value={u.id}>
                {u.name}
              </option>
            ))}
          </select>
        </label>
        <label>
          施工地址 *
          <input
            required
            value={newProjectData.siteAddress}
            onChange={(e) => setNewProjectData({ siteAddress: e.target.value })}
            className="w-full border rounded p-1.5 mt-1"
          />
        </label>
        <label>
          戶數
          <input
            type="number"
            value={newProjectData.unitCount}
            onChange={(e) => setNewProjectData({ unitCount: e.target.value })}
            className="w-full border rounded p-1.5 mt-1"
          />
        </label>
        <label>
          成本金額（元）
          <input
            type="number"
            step="1"
            placeholder="例如：250000"
            value={newProjectData.cost}
            onChange={(e) => setNewProjectData({ cost: e.target.value })}
            className="mt-1 w-full border rounded p-1.5 text-right tabular-nums"
          />
        </label>
        <label>
          報價金額（元）
          <input
            type="number"
            step="1"
            placeholder="例如：350000"
            value={newProjectData.quoteAmount}
            onChange={(e) => setNewProjectData({ quoteAmount: e.target.value })}
            className="mt-1 w-full border rounded p-1.5 text-right tabular-nums"
          />
        </label>
        <label>
          進場日
          <input
            type="date"
            value={newProjectData.expectedDate}
            onChange={(e) => setNewProjectData({ expectedDate: e.target.value })}
            className="w-full border rounded p-1.5 mt-1"
          />
        </label>
        <label>
          安裝天數 *
          <input
            type="text"
            inputMode="numeric"
            pattern="[0-9]*"
            required
            placeholder={defaultInstallDays}
            value={displayedInstallDays}
            onChange={(e) => {
              const sanitized = e.target.value.replace(/[^\d]/g, "");
              setInstallDaysTouched(true);
              setNewProjectData({ installDays: sanitized });
            }}
            className="w-full border rounded p-1.5 mt-1 text-right tabular-nums"
          />
        </label>
        <label>
          立帳日 <span className="text-xs text-slate-500 font-normal">（可空白，同步 7-2）</span>
          <input
            type="date"
            value={newProjectData.billingDate}
            onChange={(e) => setNewProjectData({ billingDate: e.target.value })}
            className="w-full border rounded p-1.5 mt-1"
          />
        </label>
        <div className="col-span-1 sm:col-span-2 md:col-span-4 flex justify-end gap-2 pt-2 border-t border-emerald-200">
          <button
            type="button"
            onClick={() => setProjectPanelOpen(false)}
            className="px-4 py-1.5 border rounded font-semibold text-slate-600 bg-white hover:bg-slate-100"
          >
            取消
          </button>
          <button
            type="submit"
            disabled={saving || !newProjectData.projectName || !newProjectData.customerId || !newProjectData.siteAddress || !newProjectData.salesRepId}
            className="px-5 py-1.5 bg-emerald-600 text-white rounded font-bold hover:bg-emerald-700 transition-colors disabled:opacity-50"
          >
            {saving ? "儲存中..." : "確認新增"}
          </button>
        </div>
      </div>
    </form>
  );
}

interface WorkbenchEditProjectRowProps extends WorkbenchProjectFormsProps {
  projectId: string;
  projectName: string;
  colSpan: number;
  hasPhases?: boolean;
}

/**
 * 編輯案場內嵌表單列（獨立訂閱 newProjectData，打字時不觸發父表格與其他列重繪）
 */
export function WorkbenchEditProjectRow({
  projectId,
  projectName,
  colSpan,
  hasPhases,
  customers,
  selectableUsers,
  onInvalidate,
}: WorkbenchEditProjectRowProps) {
  const queryClient = useQueryClient();
  const closeEditProject = useWorkbenchStore((s) => s.closeEditProject);
  const editingProjectBillingLocked = useWorkbenchStore((s) => s.editingProjectBillingLocked);
  const newProjectData = useWorkbenchStore((s) => s.newProjectData);
  const setNewProjectData = useWorkbenchStore((s) => s.setNewProjectData);

  const [saving, setSaving] = useState(false);
  const [installDaysTouched, setInstallDaysTouched] = useState(false);
  useEffect(() => {
    setInstallDaysTouched(false);
  }, [projectId]);
  const { data: stageDays } = useMilestoneDefaultDaysQuery();
  const defaultInstallDays = String(stageDays?.["6-1"] ?? MILESTONE_DEFAULT_DAYS["6-1"] ?? 5);
  const displayedInstallDays = hasPhases
    ? ""
    : installDaysTouched
      ? newProjectData.installDays
      : (newProjectData.installDays || defaultInstallDays);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!newProjectData.projectName || !newProjectData.customerId || !newProjectData.siteAddress) return;
    let parsedInstallDays: number | undefined;
    if (!hasPhases) {
      const parsedDays = parseInstallDaysInput(displayedInstallDays);
      if (!parsedDays.valid) {
        toast.error("安裝天數須為大於等於 1 的整數，不可留白");
        return;
      }
      parsedInstallDays = parsedDays.value;
    }
    setSaving(true);
    try {
      const payload = {
        projectName: newProjectData.projectName,
        customerId: newProjectData.customerId,
        siteAddress: newProjectData.siteAddress,
        siteCondition: newProjectData.siteCondition.trim() || null,
        salesRepId: newProjectData.salesRepId || undefined,
        ...(hasPhases
          ? {}
          : {
              unitCount: newProjectData.unitCount.trim() !== "" ? Number(newProjectData.unitCount) : null,
              cost: newProjectData.cost.trim() !== "" ? Math.round(Number(newProjectData.cost)) : null,
              quoteAmount: newProjectData.quoteAmount.trim() !== "" ? Math.round(Number(newProjectData.quoteAmount)) : null,
              expectedDate: newProjectData.expectedDate.trim() || null,
              installDays: parsedInstallDays,
              ...(editingProjectBillingLocked ? {} : { billingDate: newProjectData.billingDate.trim() || null }),
            }),
      };
      const res = await fetch("/api/projects", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ id: projectId, ...payload }),
      });
      if (res.ok) {
        const result = await res.json();
        const savedProject = result?.project;
        if (savedProject) {
          queryClient.setQueryData<WorkbenchDashboardDTO>(QUERY_KEYS.workbench, (old) => {
            if (!old) return old;
            return {
              ...old,
              myProjects: old.myProjects.map((p) =>
                p.id === projectId
                  ? {
                      ...p,
                      projectName: savedProject.projectName,
                      customerId: savedProject.customerId,
                      customerName: savedProject.customerName,
                      customerType: savedProject.customerType,
                      defaultDiscount: savedProject.defaultDiscount,
                      siteAddress: savedProject.siteAddress,
                      siteCondition: savedProject.siteCondition || "",
                      expectedDate: hasPhases ? p.expectedDate : savedProject.expectedDate ? savedProject.expectedDate.slice(0, 10) : "",
                      installDays: hasPhases ? p.installDays : savedProject.installDays ?? p.installDays,
                      billingDate: hasPhases
                        ? p.billingDate
                        : editingProjectBillingLocked
                          ? p.billingDate
                          : (savedProject.billingDate ? savedProject.billingDate.slice(0, 10) : ""),
                      unitCount: hasPhases ? p.unitCount : savedProject.unitCount,
                      cost: hasPhases ? p.cost : savedProject.cost,
                      quoteAmount: hasPhases ? p.quoteAmount : savedProject.quoteAmount,
                      totalAmount: hasPhases ? p.totalAmount : savedProject.quoteAmount ?? null,
                      salesRepId: savedProject.salesRepId,
                      salesRepName: savedProject.salesRepName,
                      salesAssistantName: savedProject.salesAssistantName || null,
                    }
                  : p
              ),
            };
          });
          queryClient.setQueryData<ManagerDashboardDTO>(QUERY_KEYS.managerDashboard(), (old) => {
            if (!old) return old;
            const patchOverviewItem = (item: ManagerProjectOverviewDTO): ManagerProjectOverviewDTO => {
              if (item.id === projectId) {
                return {
                  ...item,
                  projectName: savedProject.projectName,
                  customerId: savedProject.customerId,
                  customerName: savedProject.customerName,
                  customerType: savedProject.customerType,
                  defaultDiscount: savedProject.defaultDiscount,
                  siteAddress: savedProject.siteAddress,
                  siteCondition: savedProject.siteCondition || "",
                  expectedDate: hasPhases ? item.expectedDate : savedProject.expectedDate ? savedProject.expectedDate.slice(0, 10) : "",
                  installDays: hasPhases ? item.installDays : savedProject.installDays ?? item.installDays,
                  billingDate: hasPhases
                    ? item.billingDate
                    : editingProjectBillingLocked
                      ? item.billingDate
                      : (savedProject.billingDate ? savedProject.billingDate.slice(0, 10) : ""),
                  unitCount: hasPhases ? item.unitCount : savedProject.unitCount,
                  cost: hasPhases ? item.cost : savedProject.cost,
                  quoteAmount: hasPhases ? item.quoteAmount : savedProject.quoteAmount,
                  totalAmount: hasPhases ? item.totalAmount : savedProject.quoteAmount ?? null,
                  salesRepId: savedProject.salesRepId,
                  salesRepName: savedProject.salesRepName,
                  salesAssistantName: savedProject.salesAssistantName || null,
                };
              }
              if (item.phases?.some((ph) => ph.id === projectId)) {
                return {
                  ...item,
                  phases: item.phases.map((ph) => patchOverviewItem(ph)),
                };
              }
              return item;
            };
            return {
              ...old,
              allProjectsOverview: old.allProjectsOverview.map(patchOverviewItem),
            };
          });
        }
        closeEditProject();
        void onInvalidate({ includeViews: true });
        toast.success("案場資料已成功更新！");
      } else {
        const err = await res.json();
        toast.error(err.error || "儲存案場失敗");
      }
    } catch {
      toast.error("儲存案場失敗，請稍後再試");
    } finally {
      setSaving(false);
    }
  };

  return (
    <tr className="bg-emerald-50/90 border-b-2 border-emerald-500">
      <td colSpan={colSpan} className="p-4 shadow-inner">
        <form onSubmit={handleSubmit} className="space-y-3">
          <div className="flex justify-between items-center font-bold text-slate-800">
            <span className="flex items-center gap-1.5 text-emerald-800 text-sm">
              <Edit3 className="w-4 h-4" /> 編輯案場：{projectName}
            </span>
            <button
              type="button"
              onClick={closeEditProject}
              className="text-slate-500 hover:text-slate-700 p-1"
            >
              <X className="w-5 h-5" />
            </button>
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-2 md:grid-cols-4 gap-3 text-xs">
            {hasPhases && (
              <div className="col-span-1 sm:col-span-2 md:col-span-4 rounded bg-indigo-50 border border-indigo-200 px-3 py-1.5 text-xs text-indigo-800 font-medium flex items-center gap-1.5">
                <span>🔒 <strong>多期彙總母案</strong>：戶數、成本、報價與進場日由各分期自動加總彙整，此處唯讀防呆。若需修改請至下方各期獨立編輯。</span>
              </div>
            )}
            <label className="font-semibold text-slate-700">
              案場名稱 *
              <input
                required
                value={newProjectData.projectName}
                onChange={(e) => setNewProjectData({ projectName: e.target.value })}
                className="w-full border rounded p-1.5 mt-1 bg-white"
              />
            </label>
            <div>
              <label className="block font-semibold text-slate-700 mb-0">客戶 *</label>
              <CustomerSearchSelect
                customers={customers}
                value={newProjectData.customerId}
                onChange={(nextCustId) => {
                  const selectedCust = customers.find((c) => c.id === nextCustId);
                  setNewProjectData((prev) => {
                    const defaultRep =
                      selectedCust?.salesRepId && selectableUsers.some((u) => u.id === selectedCust.salesRepId)
                        ? selectedCust.salesRepId
                        : prev.salesRepId || selectableUsers[0]?.id || "";
                    return {
                      ...prev,
                      customerId: nextCustId,
                      salesRepId: defaultRep,
                    };
                  });
                }}
              />
            </div>
            <label className="font-semibold text-slate-700">
              主責業務
              <select
                value={newProjectData.salesRepId || ""}
                onChange={(e) => setNewProjectData({ salesRepId: e.target.value })}
                className="w-full border rounded p-1.5 mt-1 bg-white"
              >
                <option value="">未指定</option>
                {selectableUsers.map((u) => (
                  <option key={u.id} value={u.id}>
                    {u.name}
                  </option>
                ))}
              </select>
            </label>
            <label className="font-semibold text-slate-700">
              施工地址 *
              <input
                required
                value={newProjectData.siteAddress}
                onChange={(e) => setNewProjectData({ siteAddress: e.target.value })}
                className="w-full border rounded p-1.5 mt-1 bg-white"
              />
            </label>
            <label className="font-semibold text-slate-700">
              戶數 {hasPhases && <span className="text-slate-400 font-normal">(由分期加總)</span>}
              <input
                type="number"
                disabled={hasPhases}
                value={newProjectData.unitCount}
                onChange={(e) => setNewProjectData({ unitCount: e.target.value })}
                className={`w-full border rounded p-1.5 mt-1 ${hasPhases ? "bg-slate-100 text-slate-500 cursor-not-allowed" : "bg-white"}`}
              />
            </label>
            <label className="font-semibold text-slate-700">
              成本金額（元） {hasPhases && <span className="text-slate-400 font-normal">(由分期加總)</span>}
              <input
                type="number"
                step="1"
                disabled={hasPhases}
                placeholder="例如：250000"
                value={newProjectData.cost}
                onChange={(e) => setNewProjectData({ cost: e.target.value })}
                className={`mt-1 w-full border rounded p-1.5 text-right tabular-nums ${hasPhases ? "bg-slate-100 text-slate-500 cursor-not-allowed" : "bg-white"}`}
              />
            </label>
            <label className="font-semibold text-slate-700">
              報價金額（元） {hasPhases && <span className="text-slate-400 font-normal">(由分期加總)</span>}
              <input
                type="number"
                step="1"
                disabled={hasPhases}
                placeholder="例如：350000"
                value={newProjectData.quoteAmount}
                onChange={(e) => setNewProjectData({ quoteAmount: e.target.value })}
                className={`mt-1 w-full border rounded p-1.5 text-right tabular-nums ${hasPhases ? "bg-slate-100 text-slate-500 cursor-not-allowed" : "bg-white"}`}
              />
            </label>
            <label className="font-semibold text-slate-700">
              進場日 {hasPhases && <span className="text-slate-400 font-normal">(各期獨立)</span>}
              <input
                type="date"
                disabled={hasPhases}
                value={newProjectData.expectedDate}
                onChange={(e) => setNewProjectData({ expectedDate: e.target.value })}
                className={`w-full border rounded p-1.5 mt-1 ${hasPhases ? "bg-slate-100 text-slate-500 cursor-not-allowed" : "bg-white"}`}
              />
            </label>
            <label className="font-semibold text-slate-700">
              安裝天數 {!hasPhases && "*"} {hasPhases && <span className="text-slate-400 font-normal">(各期獨立)</span>}
              <input
                type="text"
                inputMode="numeric"
                pattern="[0-9]*"
                required={!hasPhases}
                disabled={hasPhases}
                value={displayedInstallDays}
                onChange={(e) => {
                  const sanitized = e.target.value.replace(/[^\d]/g, "");
                  setInstallDaysTouched(true);
                  setNewProjectData({ installDays: sanitized });
                }}
                placeholder={hasPhases ? "—" : defaultInstallDays}
                className={`w-full border rounded p-1.5 mt-1 text-right tabular-nums ${hasPhases ? "bg-slate-100 text-slate-500 cursor-not-allowed" : "bg-white"}`}
              />
            </label>
            <label className="font-semibold text-slate-700">
              立帳日{" "}
              {hasPhases ? (
                <span className="text-slate-400 font-normal">(各期獨立)</span>
              ) : editingProjectBillingLocked ? (
                <span className="text-amber-700 font-normal">(已鎖定)</span>
              ) : null}
              <input
                type="date"
                disabled={hasPhases || editingProjectBillingLocked}
                value={newProjectData.billingDate}
                onChange={(e) => setNewProjectData({ billingDate: e.target.value })}
                className={`w-full border rounded p-1.5 mt-1 ${
                  hasPhases || editingProjectBillingLocked
                    ? "bg-slate-100 text-slate-500 cursor-not-allowed"
                    : "bg-white"
                }`}
              />
              {!hasPhases && editingProjectBillingLocked && (
                <span className="mt-0.5 block text-[10px] font-normal text-amber-700">
                  已完成 7-2 立帳，請至項目 7-2 修改實際完成日
                </span>
              )}
            </label>
            <div className="col-span-1 sm:col-span-2 md:col-span-4 flex justify-end gap-2 pt-2 border-t border-emerald-200">
              <button
                type="button"
                onClick={closeEditProject}
                className="px-3 py-1.5 border rounded font-semibold text-slate-600 bg-white hover:bg-slate-100"
              >
                取消
              </button>
              <button
                type="submit"
                disabled={saving || !newProjectData.projectName || !newProjectData.customerId || !newProjectData.siteAddress || !newProjectData.salesRepId}
                className="px-5 py-1.5 bg-emerald-600 text-white rounded font-bold hover:bg-emerald-700 transition-colors disabled:opacity-50"
              >
                {saving ? "儲存中..." : "確認儲存"}
              </button>
            </div>
          </div>
        </form>
      </td>
    </tr>
  );
}
