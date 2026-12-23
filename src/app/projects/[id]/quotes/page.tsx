"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import Link from "next/link";
import { useParams } from "next/navigation";
import {
  ArrowLeft,
  CheckCircle2,
  ChevronDown,
  ChevronRight,
  Copy,
  FileText,
  FolderPlus,
  GraduationCap,
  GripVertical,
  Plus,
  Printer,
  Save,
  Search,
  Settings2,
  Trash2,
  Truck,
  X,
} from "lucide-react";
import { DEFAULT_QUOTE_CATALOG_CATEGORIES } from "@/lib/quote-default-data";
import {
  calculateQuotation,
  createQuoteItemFromCatalog,
  formatCustomSpecSummary,
  getEffectiveCatalogSpecs,
  getSwitchableUnits,
} from "@/lib/quote-engine";
import type {
  QuotationVersion,
  QuoteCatalogItem,
  QuoteCatalogPayload,
  QuoteLineItem,
  QuotePrintMode,
  QuoteTermSelection,
} from "@/lib/quote-types";
import { QuotePrintView } from "@/components/quotes/QuotePrintView";
import { QuoteCatalogManagerModal } from "@/components/quotes/QuoteCatalogManagerModal";
import { QuoteTutorialOverlay, type QuoteTourStep } from "@/components/quotes/QuoteTutorialOverlay";
import { useToastStore } from "@/stores/useToastStore";

interface ProjectQuoteSummary {
  id: string;
  projectName: string;
  siteAddress: string;
  quoteAmount: number | null;
  cost: number | null;
  customerName: string;
  customerPhone: string;
  defaultDiscount: number;
  salesRepName: string;
}

const fmtInt = (n: number) => Math.round(n || 0).toLocaleString("zh-TW");
const fmtNum = (n: number) =>
  Number.isInteger(n)
    ? n.toLocaleString("zh-TW")
    : n.toLocaleString("zh-TW", { maximumFractionDigits: 2 });

function todayIso(): string {
  const parts = new Intl.DateTimeFormat("en-CA", {
    timeZone: "Asia/Taipei",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).formatToParts(new Date());
  const y = parts.find((p) => p.type === "year")?.value || "2026";
  const m = parts.find((p) => p.type === "month")?.value || "01";
  const d = parts.find((p) => p.type === "day")?.value || "01";
  return `${y}-${m}-${d}`;
}

function makeId(prefix = "ql"): string {
  return `${prefix}_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`;
}

export default function ProjectQuotesPage() {
  const params = useParams();
  const projectId = String(params?.id || "");
  const showToast = useToastStore((s) => s.addToast);

  const [loading, setLoading] = useState(true);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [project, setProject] = useState<ProjectQuoteSummary | null>(null);
  const [catalog, setCatalog] = useState<QuoteCatalogPayload | null>(null);
  const [versions, setVersions] = useState<QuotationVersion[]>([]);

  // 當前編輯中之表單狀態
  const [activeVersionId, setActiveVersionId] = useState<string | undefined>(undefined);
  const [versionLabel, setVersionLabel] = useState("連工帶料初版估價單");
  const [quoteDate, setQuoteDate] = useState(todayIso);
  const [designCompany, setDesignCompany] = useState("");
  const [contactName, setContactName] = useState("");
  const [contactPhone, setContactPhone] = useState("");
  const [projectName, setProjectName] = useState("");
  const [siteAddress, setSiteAddress] = useState("");
  const [handlerName, setHandlerName] = useState("");
  const [handlerPhone, setHandlerPhone] = useState("");
  const [defaultDiscount, setDefaultDiscount] = useState(1);
  const [includeFreight, setIncludeFreight] = useState(true);
  const [freightManualOverride, setFreightManualOverride] = useState<string>("");
  const [items, setItems] = useState<QuoteLineItem[]>([]);
  const [terms, setTerms] = useState<QuoteTermSelection[]>([]);
  const [customNotes, setCustomNotes] = useState("");

  // UI 狀態
  const [search, setSearch] = useState("");
  const [categoryFilter, setCategoryFilter] = useState<string>("ALL");
  const [headerExpanded, setHeaderExpanded] = useState(false);
  const [termsExpanded, setTermsExpanded] = useState(false);
  const [saving, setSaving] = useState(false);
  const [showPrintPreview, setShowPrintPreview] = useState(false);
  const [printMode, setPrintMode] = useState<QuotePrintMode>("DETAIL");
  const [showCatalogManager, setShowCatalogManager] = useState(false);
  const [applyAmountType, setApplyAmountType] = useState<"SUBTOTAL" | "TOTAL">("TOTAL");

  // 範例練習模式狀態（不影響正式報價單，結束後完整還原）
  const [isPracticeMode, setIsPracticeMode] = useState(false);
  const [tourStepIndex, setTourStepIndex] = useState(0);
  const practiceBackupRef = useRef<{
    activeVersionId?: string;
    versionLabel: string;
    quoteDate: string;
    designCompany: string;
    contactName: string;
    contactPhone: string;
    projectName: string;
    siteAddress: string;
    handlerName: string;
    handlerPhone: string;
    defaultDiscount: number;
    includeFreight: boolean;
    freightManualOverride: string;
    items: QuoteLineItem[];
    terms: QuoteTermSelection[];
    customNotes: string;
    collapsedIds: Record<string, boolean>;
  } | null>(null);

  // 拖曳狀態與折疊狀態
  const [dragOverId, setDragOverId] = useState<string | null>(null);
  const [dragOverCanvas, setDragOverCanvas] = useState(false);
  const [collapsedIds, setCollapsedIds] = useState<Record<string, boolean>>({});

  const toggleCollapse = useCallback((id: string) => {
    setCollapsedIds((prev) => ({ ...prev, [id]: !prev[id] }));
  }, []);

  // 計算哪些列因所屬空間主項或分組副項折疊而隱藏，以及每個群組底下的子項數
  const { visibleQuoteItems, hiddenCountById } = useMemo(() => {
    const visible: QuoteLineItem[] = [];
    const hiddenCounts: Record<string, number> = {};
    let curGroupId: string | null = null;
    let curSubId: string | null = null;

    for (const row of items) {
      if (row.kind === "GROUP") {
        curGroupId = row.id;
        curSubId = null;
        visible.push(row);
        continue;
      }
      if (row.kind === "SUBGROUP") {
        curSubId = row.id;
        if (curGroupId && collapsedIds[curGroupId]) {
          hiddenCounts[curGroupId] = (hiddenCounts[curGroupId] || 0) + 1;
          continue;
        }
        visible.push(row);
        continue;
      }
      if (curGroupId && collapsedIds[curGroupId]) {
        hiddenCounts[curGroupId] = (hiddenCounts[curGroupId] || 0) + 1;
        continue;
      }
      if (curSubId && collapsedIds[curSubId]) {
        hiddenCounts[curSubId] = (hiddenCounts[curSubId] || 0) + 1;
        continue;
      }
      visible.push(row);
    }

    return { visibleQuoteItems: visible, hiddenCountById: hiddenCounts };
  }, [items, collapsedIds]);

  const loadVersionIntoEditor = useCallback(
    (v: QuotationVersion) => {
      setActiveVersionId(v.id);
      setVersionLabel(v.label);
      setQuoteDate(v.quoteDate);
      setDesignCompany(v.designCompany);
      setContactName(v.contactName);
      setContactPhone(v.contactPhone);
      setProjectName(v.projectName);
      setSiteAddress(v.siteAddress);
      setHandlerName(v.handlerName);
      setHandlerPhone(v.handlerPhone);
      setDefaultDiscount(v.defaultDiscount);
      setIncludeFreight(v.includeFreight);
      setFreightManualOverride(
        v.freightManualOverride != null ? String(v.freightManualOverride) : "",
      );
      setItems(structuredClone(v.items));
      setTerms(structuredClone(v.terms));
      setCustomNotes(v.customNotes || "");
    },
    [],
  );

  const initFreshDraft = useCallback(
    (proj: ProjectQuoteSummary, cat: QuoteCatalogPayload, nextNum: number) => {
      setActiveVersionId(undefined);
      setVersionLabel(`v${nextNum} 連工帶料估價單`);
      setQuoteDate(todayIso());
      setDesignCompany(proj.customerName || "");
      setContactName("");
      setContactPhone(proj.customerPhone || "");
      setProjectName(proj.projectName || "");
      setSiteAddress(proj.siteAddress || "");
      setHandlerName(proj.salesRepName || "");
      setHandlerPhone(cat.header.phone || "");
      setDefaultDiscount(proj.defaultDiscount || 1);
      setIncludeFreight(true);
      setFreightManualOverride("");
      setItems([
        {
          id: makeId("grp"),
          kind: "GROUP",
          groupCode: "A",
          name: "主空間",
          qty: 1,
          unit: "座",
          baseUnit: "座",
          allowedUnits: ["座"],
          pricingKind: "COUNT",
          listPrice: 0,
          discount: 1,
          minQty: 1,
          note: "",
        },
      ]);
      setTerms(
        cat.terms.map((t) => ({
          id: t.id,
          text: t.text,
          checked: t.defaultChecked,
        })),
      );
      setCustomNotes("");
    },
    [],
  );

  useEffect(() => {
    let active = true;
    const fetchData = async () => {
      setLoading(true);
      setErrorMsg(null);
      try {
        const res = await fetch(`/api/projects/${projectId}/quotes`);
        const data = await res.json();
        if (!res.ok) {
          if (active) setErrorMsg(data.error || "無法載入案場估價單資料");
          return;
        }
        if (!active) return;
        setProject(data.project);
        setCatalog(data.catalog);
        setVersions(data.versions || []);
        if (data.versions && data.versions.length > 0) {
          loadVersionIntoEditor(data.versions[0]);
        } else {
          initFreshDraft(data.project, data.catalog, 1);
        }
      } catch {
        if (active) setErrorMsg("網路連線異常，載入失敗");
      } finally {
        if (active) setLoading(false);
      }
    };
    if (projectId) fetchData();
    return () => {
      active = false;
    };
  }, [projectId, loadVersionIntoEditor, initFreshDraft]);

  // 即時計算
  const totals = useMemo(() => {
    return calculateQuotation({
      items,
      includeFreight,
      siteAddress,
      freightRates: catalog?.freightRates || [],
      freightManualOverride:
        freightManualOverride.trim() !== "" && Number.isFinite(Number(freightManualOverride))
          ? Math.round(Number(freightManualOverride))
          : null,
      catalogItems: catalog?.items || [],
    });
  }, [items, includeFreight, siteAddress, catalog, freightManualOverride]);

  const filteredCatalog = useMemo(() => {
    const list = (catalog?.items || []).filter((c) => c.active !== false);
    return list.filter((c) => {
      if (categoryFilter !== "ALL" && c.category !== categoryFilter) return false;
      if (!search.trim()) return true;
      const kw = search.trim().toLowerCase();
      return (
        c.name.toLowerCase().includes(kw) ||
        (c.specLabel || "").toLowerCase().includes(kw) ||
        c.category.toLowerCase().includes(kw)
      );
    });
  }, [catalog, categoryFilter, search]);

  const insertCatalogItem = useCallback(
    (catItem: QuoteCatalogItem, afterId?: string) => {
      const next = createQuoteItemFromCatalog(catItem, defaultDiscount, makeId("it"));
      setItems((prev) => {
        if (!afterId) return [...prev, next];
        const idx = prev.findIndex((i) => i.id === afterId);
        if (idx < 0) return [...prev, next];
        const copy = [...prev];
        copy.splice(idx + 1, 0, next);
        return copy;
      });
    },
    [defaultDiscount],
  );

  const handleAddGroup = () => {
    const groupCount = items.filter((i) => i.kind === "GROUP").length;
    const code = String.fromCharCode(65 + Math.min(25, groupCount));
    setItems((prev) => [
      ...prev,
      {
        id: makeId("grp"),
        kind: "GROUP",
        groupCode: code,
        name: `空間 ${code}`,
        qty: 1,
        unit: "座",
        baseUnit: "座",
        allowedUnits: ["座"],
        pricingKind: "COUNT",
        listPrice: 0,
        discount: 1,
        minQty: 1,
        note: "",
      },
    ]);
  };

  const handleAddSubgroup = () => {
    setItems((prev) => [
      ...prev,
      {
        id: makeId("sub"),
        kind: "SUBGROUP",
        name: "分組說明",
        qty: 0,
        unit: "",
        baseUnit: "",
        allowedUnits: [],
        pricingKind: "COUNT",
        listPrice: 0,
        discount: 1,
        minQty: 0,
        note: "",
      },
    ]);
  };

  const handleAddCustomItem = () => {
    setItems((prev) => [
      ...prev,
      {
        id: makeId("cus"),
        kind: "ITEM",
        catalogItemId: null,
        category: "自訂",
        name: "自訂項目",
        qty: 1,
        unit: "式",
        baseUnit: "式",
        allowedUnits: ["式", "組", "支", "片", "才", "尺"],
        pricingKind: "COUNT",
        listPrice: 0,
        discount: 1,
        minQty: 1,
        excludeVolume: true,
        note: "",
      },
    ]);
  };

  const updateItem = (id: string, patch: Partial<QuoteLineItem>) => {
    setItems((prev) => prev.map((row) => (row.id === id ? { ...row, ...patch } : row)));
  };

  const removeItem = (id: string) => {
    setItems((prev) => prev.filter((row) => row.id !== id));
  };

  const moveItem = (draggedId: string, targetId: string) => {
    if (draggedId === targetId) return;
    setItems((prev) => {
      const fromIdx = prev.findIndex((i) => i.id === draggedId);
      const toIdx = prev.findIndex((i) => i.id === targetId);
      if (fromIdx < 0 || toIdx < 0) return prev;
      const copy = [...prev];
      const [moved] = copy.splice(fromIdx, 1);
      copy.splice(toIdx, 0, moved);
      return copy;
    });
  };

  const handleApplyDiscountToAll = () => {
    setItems((prev) =>
      prev.map((row) => (row.kind === "ITEM" ? { ...row, discount: defaultDiscount } : row)),
    );
    showToast(`已將折數 ${defaultDiscount} 套用至所有細項`, "success");
  };

  const handleSave = async (opts?: { saveAsNew?: boolean; applyToProject?: boolean }) => {
    if (!project) return;
    if (isPracticeMode) {
      showToast("目前為範例練習模式，不會儲存或套用至正式案場", "info");
      return;
    }
    if (totals.specViolations.length > 0) {
      const first = totals.specViolations[0];
      showToast(
        `尚有 ${totals.specViolations.length} 項規格不符（例：「${first.itemName}」${first.message}），請修正後再儲存`,
        "warning",
      );
      return;
    }
    setSaving(true);
    try {
      const saveAsNew = Boolean(opts?.saveAsNew);
      const applyToProject = Boolean(opts?.applyToProject);
      const res = await fetch(`/api/projects/${project.id}/quotes`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          id: saveAsNew ? undefined : activeVersionId,
          label: saveAsNew ? `${versionLabel} (副本)` : versionLabel,
          status: applyToProject ? "FINAL" : "DRAFT",
          quoteDate,
          designCompany,
          contactName,
          contactPhone,
          projectName,
          siteAddress,
          handlerName,
          handlerPhone,
          defaultDiscount,
          includeFreight,
          freightManualOverride:
            freightManualOverride.trim() !== "" ? Math.round(Number(freightManualOverride)) : null,
          items,
          terms,
          customNotes,
          applyToProject,
          applyAmountType,
        }),
      });
      const data = await res.json();
      if (!res.ok) {
        showToast(data.error || "儲存失敗", "error");
        return;
      }
      setVersions(data.versions || []);
      setActiveVersionId(data.version.id);
      setVersionLabel(data.version.label);
      if (data.appliedQuoteAmount != null) {
        setProject((prev) => (prev ? { ...prev, quoteAmount: data.appliedQuoteAmount } : prev));
        showToast(
          `已儲存估價單並套用報價金額 NT$ ${fmtInt(data.appliedQuoteAmount)} 至本案場（不影響加減帳）`,
          "success",
        );
      } else {
        showToast(saveAsNew ? "已另存新版本估價單" : "已儲存估價單", "success");
      }
    } catch {
      showToast("網路連線異常，儲存失敗", "error");
    } finally {
      setSaving(false);
    }
  };

  const handleDeleteVersion = async (vId: string) => {
    if (isPracticeMode) {
      showToast("目前為範例練習模式，無法刪除正式版本", "info");
      return;
    }
    if (!project || !confirm("確定要刪除此版本的估價單嗎？")) return;
    try {
      const res = await fetch(`/api/projects/${project.id}/quotes`, {
        method: "DELETE",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ versionId: vId }),
      });
      const data = await res.json();
      if (!res.ok) {
        showToast(data.error || "刪除失敗", "error");
        return;
      }
      const nextVersions = data.versions || [];
      setVersions(nextVersions);
      if (activeVersionId === vId) {
        if (nextVersions.length > 0) loadVersionIntoEditor(nextVersions[0]);
        else if (catalog) initFreshDraft(project, catalog, 1);
      }
      showToast("已刪除該版本估價單", "success");
    } catch {
      showToast("網路連線異常，刪除失敗", "error");
    }
  };

  const tourSteps: QuoteTourStep[] = useMemo(() => {
    const base: QuoteTourStep[] = [
      {
        id: "catalog",
        target: "catalog-panel",
        title: "從左側挑選品項（支援搜尋與分類）",
        description: "這裡包含 10 大類別品項單價目錄，重複品名已加上規格／款別區隔。",
        actionHint: "直接用滑鼠將品項拖曳到右側，或點擊品項右側「＋」快速加入。",
      },
      {
        id: "add-group",
        target: "add-group-btn",
        title: "建立空間主項與分組副項",
        description: "可依案場空間新增主項（A、B…）或分組副項（*），各自自動統計所屬金額與材積。",
        actionHint: "點一下「＋空間主項」或「＋分組副項 (*)」體驗建立階層。",
      },
      {
        id: "editor-list",
        target: "editor-list",
        title: "改尺寸、切單位、折疊與六點拖曳排序",
        description: "櫃體切換「尺 / cm / mm」會自動換算且金額無尾差；只有按住左側六點圖示才能拖曳順序，點擊輸入框不會誤觸。",
        actionHint: "試著改寬度 W、切換單位、點左邊箭頭折疊整組，或拖曳六點圖示排序。",
      },
      {
        id: "freight",
        target: "freight-bar",
        title: "運費與材積自動連動",
        description: "勾選「計入運費」會依施工地址比對 20 個區域運費表，總材積超過 1,100 自動 ×1.5、超過 1,300 自動 ×2。",
        actionHint: "點一下勾選框切換計入運費，或試著輸入覆寫金額。",
      },
      {
        id: "totals",
        target: "totals-bar",
        title: "即時總計與套用回 3-2 報價單",
        description: "這裡即時彙算未稅合計、5% 稅金與含稅總計，正式單據可一鍵套用回本案場報價金額（不干擾 7-1 加減帳）。",
        actionHint: "確認金額變化；練習模式已鎖定寫入，可放心操作。",
      },
      {
        id: "print",
        target: "print-btn",
        title: "正式估價單預覽與列印 PDF",
        description: "提供三種檢視切換：「展開所有明細」、「細項單價／小計空白」與「僅顯示空間主項總價」。",
        actionHint: "點一下【預覽 / 列印 PDF】看看三種正式輸出格式。",
      },
      {
        id: "save",
        target: "save-btn",
        title: "多版本儲存與改版管理",
        description: "正式作業時可按「儲存」或「另存新版」保留初版、議價版、定案版，且舊單會鎖定當時單價。",
        actionHint: "練習結束後系統會自動還原您原本的報價單畫面。",
      },
    ];
    if (catalog?.canEdit) {
      base.push({
        id: "catalog-manager",
        target: "catalog-manager-btn",
        title: "主管專屬：價格表與條款維護",
        description: "管理員、理級主管與業務主管可在此維護品項牌價、最小量、不計材積、運費表與標準條款。",
        actionHint: "異動後僅影響新建立或重新選用之品項，不改動歷史估價單。",
      });
    }
    return base;
  }, [catalog?.canEdit]);

  const startPracticeTutorial = useCallback(() => {
    if (!catalog) return;
    if (!isPracticeMode) {
      practiceBackupRef.current = {
        activeVersionId,
        versionLabel,
        quoteDate,
        designCompany,
        contactName,
        contactPhone,
        projectName,
        siteAddress,
        handlerName,
        handlerPhone,
        defaultDiscount,
        includeFreight,
        freightManualOverride,
        items: structuredClone(items),
        terms: structuredClone(terms),
        customNotes,
        collapsedIds: { ...collapsedIds },
      };

      const wardrobeCat = catalog.items.find((i) => i.name === "開放衣櫃") || catalog.items[0];
      const drawerCat = catalog.items.find((i) => i.name.includes("外抽_川湖"));
      const stripCat = catalog.items.find((i) => i.name === "鋁條燈");

      const demoItems: QuoteLineItem[] = [
        {
          id: "demo_grp_a",
          kind: "GROUP",
          groupCode: "A",
          name: "主臥室（練習範例）",
          qty: 1,
          unit: "座",
          baseUnit: "座",
          allowedUnits: ["座"],
          pricingKind: "COUNT",
          listPrice: 0,
          discount: 1,
          minQty: 1,
          note: "",
        },
        {
          id: "demo_sub_1",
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
          note: "",
        },
      ];

      if (wardrobeCat) {
        const w = createQuoteItemFromCatalog(wardrobeCat, 0.8, "demo_it_1");
        w.widthMm = 2400;
        w.heightMm = 2400;
        w.depthMm = 600;
        w.qty = 1;
        demoItems.push(w);
      }
      if (drawerCat) {
        const d = createQuoteItemFromCatalog(drawerCat, 0.8, "demo_it_2");
        d.qty = 2;
        demoItems.push(d);
      }
      if (stripCat) {
        const s = createQuoteItemFromCatalog(stripCat, 0.8, "demo_it_3");
        s.widthMm = 1800;
        s.qty = 1;
        demoItems.push(s);
      }

      setActiveVersionId(undefined);
      setVersionLabel("範例練習估價單");
      setSiteAddress("台南市仁德區");
      setDefaultDiscount(0.8);
      setIncludeFreight(true);
      setFreightManualOverride("");
      setItems(demoItems);
      setCollapsedIds({});
      setIsPracticeMode(true);
    }
    setTourStepIndex(0);
  }, [
    activeVersionId,
    catalog,
    collapsedIds,
    contactName,
    contactPhone,
    customNotes,
    defaultDiscount,
    designCompany,
    freightManualOverride,
    handlerName,
    handlerPhone,
    includeFreight,
    isPracticeMode,
    items,
    projectName,
    quoteDate,
    siteAddress,
    terms,
    versionLabel,
  ]);

  const exitPracticeTutorial = useCallback(() => {
    const backup = practiceBackupRef.current;
    if (backup) {
      setActiveVersionId(backup.activeVersionId);
      setVersionLabel(backup.versionLabel);
      setQuoteDate(backup.quoteDate);
      setDesignCompany(backup.designCompany);
      setContactName(backup.contactName);
      setContactPhone(backup.contactPhone);
      setProjectName(backup.projectName);
      setSiteAddress(backup.siteAddress);
      setHandlerName(backup.handlerName);
      setHandlerPhone(backup.handlerPhone);
      setDefaultDiscount(backup.defaultDiscount);
      setIncludeFreight(backup.includeFreight);
      setFreightManualOverride(backup.freightManualOverride);
      setItems(backup.items);
      setTerms(backup.terms);
      setCustomNotes(backup.customNotes);
      setCollapsedIds(backup.collapsedIds);
      practiceBackupRef.current = null;
    }
    setIsPracticeMode(false);
    setTourStepIndex(0);
  }, []);

  if (loading) {
    return (
      <div className="flex min-h-[60vh] items-center justify-center text-sm text-slate-500">
        載入連工帶料估價系統中...
      </div>
    );
  }

  if (errorMsg || !project || !catalog) {
    return (
      <div className="mx-auto max-w-2xl px-4 py-12 text-center">
        <p className="text-sm font-semibold text-red-600">{errorMsg || "找不到案場資料"}</p>
        <Link
          href={`/projects/${projectId}/milestones`}
          className="mt-4 inline-flex items-center gap-1.5 rounded-md bg-slate-800 px-4 py-2 text-xs font-bold text-white"
        >
          <ArrowLeft className="h-3.5 w-3.5" /> 返回案場明細
        </Link>
      </div>
    );
  }

  return (
    <div className="min-h-screen bg-slate-50 pb-10">
      {/* 頂部工具列 */}
      <div className="sticky top-14 z-30 border-b border-slate-200 bg-white/95 backdrop-blur no-print">
        <div className="mx-auto flex max-w-[1600px] flex-wrap items-center justify-between gap-2 px-4 py-2.5">
          <div className="flex flex-wrap items-center gap-2">
            <Link
              href={`/projects/${project.id}/milestones`}
              className="flex h-8 items-center gap-1 rounded-md border border-slate-200 bg-white px-2.5 text-xs font-semibold text-slate-700 hover:bg-slate-100"
            >
              <ArrowLeft className="h-3.5 w-3.5" /> 返回案場明細
            </Link>
            <div>
              <div className="flex items-center gap-2">
                <FileText className="h-4 w-4 text-blue-600" />
                <h1 className="text-sm font-extrabold text-slate-900">
                  {project.projectName} — 連工帶料估價單（3-2 報價單）
                </h1>
              </div>
              <div className="text-[11px] text-slate-500">
                客戶：{project.customerName} ・ 預設折數：{project.defaultDiscount}
                {project.quoteAmount != null && ` ・ 目前案場報價：NT$ ${fmtInt(project.quoteAmount)}`}
              </div>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-1.5">
            {/* 版本切換 */}
            <select
              value={activeVersionId || "__new__"}
              onChange={(e) => {
                const val = e.target.value;
                if (val === "__new__") {
                  initFreshDraft(project, catalog, versions.length + 1);
                } else {
                  const found = versions.find((v) => v.id === val);
                  if (found) loadVersionIntoEditor(found);
                }
              }}
              className="h-8 rounded-md border border-slate-300 bg-white px-2 text-xs font-medium"
            >
              <option value="__new__">＋ 建立新估價單</option>
              {versions.map((v) => (
                <option key={v.id} value={v.id}>
                  v{v.versionNumber} {v.label}（${fmtInt(v.totalAmount)}）
                </option>
              ))}
            </select>
            {activeVersionId && (
              <button
                type="button"
                onClick={() => handleDeleteVersion(activeVersionId)}
                className="flex h-8 w-8 items-center justify-center rounded-md border border-red-200 text-red-500 hover:bg-red-50"
                title="刪除此版本"
              >
                <Trash2 className="h-3.5 w-3.5" />
              </button>
            )}
            <button
              type="button"
              onClick={startPracticeTutorial}
              className="flex h-8 items-center gap-1 rounded-md border border-indigo-200 bg-indigo-50 px-2.5 text-xs font-bold text-indigo-700 hover:bg-indigo-100"
              title="開啟範例練習模式，直接用滑鼠點擊操作（不影響正式報價單）"
            >
              <GraduationCap className="h-3.5 w-3.5" /> 操作教學
            </button>
            {catalog.canEdit && (
              <button
                type="button"
                data-tour="catalog-manager-btn"
                onClick={() => setShowCatalogManager(true)}
                className="flex h-8 items-center gap-1 rounded-md border border-slate-300 bg-white px-2.5 text-xs font-bold text-slate-700 hover:bg-slate-100"
              >
                <Settings2 className="h-3.5 w-3.5 text-amber-600" /> 價格表維護
              </button>
            )}
            <button
              type="button"
              data-tour="print-btn"
              onClick={() => setShowPrintPreview(true)}
              className="flex h-8 items-center gap-1 rounded-md border border-slate-300 bg-white px-2.5 text-xs font-bold text-slate-700 hover:bg-slate-100"
            >
              <Printer className="h-3.5 w-3.5 text-slate-600" /> 預覽 / 列印 PDF
            </button>
            <button
              type="button"
              disabled={saving || isPracticeMode || totals.specViolations.length > 0}
              onClick={() => handleSave({ saveAsNew: true })}
              title={totals.specViolations.length > 0 ? "尚有規格不符項目，請先修正" : undefined}
              className="flex h-8 items-center gap-1 rounded-md border border-blue-200 bg-blue-50 px-2.5 text-xs font-bold text-blue-700 hover:bg-blue-100 disabled:opacity-50"
            >
              <Copy className="h-3.5 w-3.5" /> 另存新版
            </button>
            <button
              type="button"
              data-tour="save-btn"
              disabled={saving || isPracticeMode || totals.specViolations.length > 0}
              onClick={() => handleSave()}
              title={totals.specViolations.length > 0 ? "尚有規格不符項目，請先修正" : undefined}
              className="flex h-8 items-center gap-1 rounded-md bg-blue-600 px-3 text-xs font-bold text-white hover:bg-blue-700 disabled:opacity-50"
            >
              <Save className="h-3.5 w-3.5" /> {saving ? "儲存中..." : "儲存"}
            </button>
          </div>
        </div>
      </div>

      {/* 範例練習模式提醒橫幅 */}
      {isPracticeMode && (
        <div className="border-b border-amber-300 bg-amber-50 px-4 py-2 no-print">
          <div className="mx-auto flex max-w-[1600px] flex-wrap items-center justify-between gap-2 text-xs font-bold text-amber-900">
            <span className="flex items-center gap-1.5">
              <GraduationCap className="h-4 w-4 text-amber-700" />
              目前為「範例練習模式」：您可以安心用滑鼠點擊、拖曳與改數字，不會影響正式報價單（已鎖定儲存與套用）。
            </span>
            <button
              type="button"
              onClick={exitPracticeTutorial}
              className="rounded-md bg-amber-700 px-3 py-1 text-xs font-bold text-white hover:bg-amber-800"
            >
              結束練習並還原
            </button>
          </div>
        </div>
      )}

      {/* 主作業區：雙欄拖曳排版 */}
      <div className="mx-auto grid max-w-[1600px] grid-cols-1 gap-4 px-4 pt-4 lg:grid-cols-12 no-print">
        {/* 左側：品項單價目錄 */}
        <aside className="lg:col-span-4 xl:col-span-3">
          <div
            data-tour="catalog-panel"
            className="sticky top-[124px] flex max-h-[calc(100vh-145px)] flex-col overflow-hidden rounded-xl border border-slate-200 bg-white shadow-sm"
          >
            <div className="border-b border-slate-200 p-3">
              <div className="mb-2 flex items-center justify-between">
                <h2 className="text-xs font-extrabold text-slate-800">
                  品項單價目錄（拖曳至右側）
                </h2>
                <span className="text-[10px] font-semibold text-slate-400">
                  {filteredCatalog.length} 項
                </span>
              </div>
              <div className="relative">
                <Search className="pointer-events-none absolute left-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-slate-400" />
                <input
                  type="text"
                  value={search}
                  onChange={(e) => setSearch(e.target.value)}
                  placeholder="搜尋品名、規格、尺寸..."
                  className="h-8 w-full rounded-md border border-slate-300 pl-8 pr-2 text-xs focus:border-blue-500 focus:outline-none"
                />
              </div>
              <div className="mt-2 flex flex-wrap gap-1">
                <button
                  type="button"
                  onClick={() => setCategoryFilter("ALL")}
                  className={`rounded px-2 py-0.5 text-[11px] font-semibold ${
                    categoryFilter === "ALL"
                      ? "bg-slate-800 text-white"
                      : "bg-slate-100 text-slate-600 hover:bg-slate-200"
                  }`}
                >
                  全部
                </button>
                {DEFAULT_QUOTE_CATALOG_CATEGORIES.map((c) => (
                  <button
                    key={c}
                    type="button"
                    onClick={() => setCategoryFilter(c)}
                    className={`rounded px-2 py-0.5 text-[11px] font-semibold ${
                      categoryFilter === c
                        ? "bg-blue-600 text-white"
                        : "bg-slate-100 text-slate-600 hover:bg-slate-200"
                    }`}
                  >
                    {c}
                  </button>
                ))}
              </div>
            </div>

            <div className="flex-1 space-y-1.5 overflow-y-auto p-2.5">
              {filteredCatalog.map((item) => (
                <div
                  key={item.id}
                  draggable
                  onDragStart={(e) => {
                    e.dataTransfer.setData("application/x-quote-catalog", JSON.stringify(item));
                    e.dataTransfer.effectAllowed = "copy";
                  }}
                  className="group flex cursor-grab items-center justify-between gap-2 rounded-lg border border-slate-200 bg-white px-2.5 py-2 transition hover:border-blue-400 hover:bg-blue-50/40 active:cursor-grabbing"
                >
                  <div className="min-w-0 flex-1">
                    <div className="flex items-center gap-1.5">
                      <span className="shrink-0 rounded bg-slate-100 px-1 py-0.5 text-[10px] font-bold text-slate-600">
                        {item.category}
                      </span>
                      <span className="truncate text-xs font-bold text-slate-800">
                        {item.name}
                      </span>
                    </div>
                    <div className="mt-0.5 flex flex-wrap items-center gap-x-2 gap-y-0.5 text-[11px] text-slate-500">
                      {item.specLabel && <span className="text-blue-700">{item.specLabel}</span>}
                      <span className="font-semibold text-slate-700">
                        牌價 ${fmtNum(item.listPrice)}/{item.baseUnit}
                      </span>
                      {item.excludeVolume && (
                        <span className="rounded bg-rose-50 px-1 text-[10px] text-rose-600">
                          不計材積
                        </span>
                      )}
                    </div>
                    {(() => {
                      const specs = getEffectiveCatalogSpecs(item);
                      if (specs.length === 0) return null;
                      return (
                        <div className="mt-1 flex flex-wrap gap-1">
                          {specs.map((spec) => (
                            <span
                              key={spec.id}
                              className={`rounded px-1.5 py-0.5 text-[10px] font-semibold ${
                                spec.mode === "FIXED"
                                  ? "bg-amber-50 text-amber-800"
                                  : "bg-slate-100 text-slate-600"
                              }`}
                            >
                              {formatCustomSpecSummary(spec)}
                            </span>
                          ))}
                        </div>
                      );
                    })()}
                  </div>
                  <button
                    type="button"
                    onClick={() => insertCatalogItem(item)}
                    className="flex h-7 w-7 shrink-0 items-center justify-center rounded-md bg-blue-50 text-blue-600 hover:bg-blue-600 hover:text-white"
                    title="點擊加入估價單"
                  >
                    <Plus className="h-4 w-4" />
                  </button>
                </div>
              ))}
            </div>
          </div>
        </aside>

        {/* 右側：估價單編輯區 */}
        <section className="space-y-3 lg:col-span-8 xl:col-span-9">
          {/* 基本資訊折疊卡 */}
          <div className="rounded-xl border border-slate-200 bg-white shadow-sm">
            <button
              type="button"
              onClick={() => setHeaderExpanded((prev) => !prev)}
              className="flex w-full items-center justify-between px-4 py-2.5 text-left"
            >
              <div className="flex flex-wrap items-center gap-3 text-xs">
                <span className="font-extrabold text-slate-800">估價單抬頭與折數設定</span>
                <span className="text-slate-500">版本：{versionLabel}</span>
                <span className="text-slate-500">日期：{quoteDate}</span>
                <span className="rounded bg-blue-50 px-2 py-0.5 font-bold text-blue-700">
                  折數：{defaultDiscount}
                </span>
              </div>
              {headerExpanded ? (
                <ChevronDown className="h-4 w-4 text-slate-400" />
              ) : (
                <ChevronRight className="h-4 w-4 text-slate-400" />
              )}
            </button>
            {headerExpanded && (
              <div className="grid grid-cols-1 gap-3 border-t border-slate-100 p-4 sm:grid-cols-2 md:grid-cols-4">
                <div>
                  <label className="mb-1 block text-[11px] font-bold text-slate-600">版本名稱</label>
                  <input
                    type="text"
                    value={versionLabel}
                    onChange={(e) => setVersionLabel(e.target.value)}
                    className="h-8 w-full rounded border border-slate-300 px-2 text-xs"
                  />
                </div>
                <div>
                  <label className="mb-1 block text-[11px] font-bold text-slate-600">報價日期</label>
                  <input
                    type="date"
                    value={quoteDate}
                    onChange={(e) => setQuoteDate(e.target.value)}
                    className="h-8 w-full rounded border border-slate-300 px-2 text-xs"
                  />
                </div>
                <div>
                  <label className="mb-1 block text-[11px] font-bold text-slate-600">設計公司／客戶</label>
                  <input
                    type="text"
                    value={designCompany}
                    onChange={(e) => setDesignCompany(e.target.value)}
                    className="h-8 w-full rounded border border-slate-300 px-2 text-xs"
                  />
                </div>
                <div>
                  <label className="mb-1 block text-[11px] font-bold text-slate-600">預設折數</label>
                  <div className="flex gap-1">
                    <input
                      type="number"
                      min={0}
                      max={2}
                      step="0.01"
                      value={defaultDiscount}
                      onChange={(e) => setDefaultDiscount(Number(e.target.value) || 0)}
                      className="h-8 w-full rounded border border-slate-300 px-2 text-xs font-bold"
                    />
                    <button
                      type="button"
                      onClick={handleApplyDiscountToAll}
                      className="shrink-0 rounded bg-slate-800 px-2 text-[11px] font-bold text-white hover:bg-slate-700"
                    >
                      套用全部
                    </button>
                  </div>
                </div>
                <div>
                  <label className="mb-1 block text-[11px] font-bold text-slate-600">聯絡人員</label>
                  <input
                    type="text"
                    value={contactName}
                    onChange={(e) => setContactName(e.target.value)}
                    className="h-8 w-full rounded border border-slate-300 px-2 text-xs"
                  />
                </div>
                <div>
                  <label className="mb-1 block text-[11px] font-bold text-slate-600">聯絡電話</label>
                  <input
                    type="text"
                    value={contactPhone}
                    onChange={(e) => setContactPhone(e.target.value)}
                    className="h-8 w-full rounded border border-slate-300 px-2 text-xs"
                  />
                </div>
                <div className="sm:col-span-2">
                  <label className="mb-1 block text-[11px] font-bold text-slate-600">
                    施工地址（自動比對運費區域）
                  </label>
                  <input
                    type="text"
                    value={siteAddress}
                    onChange={(e) => setSiteAddress(e.target.value)}
                    className="h-8 w-full rounded border border-slate-300 px-2 text-xs"
                  />
                </div>
                <div>
                  <label className="mb-1 block text-[11px] font-bold text-slate-600">承辦人員</label>
                  <input
                    type="text"
                    value={handlerName}
                    onChange={(e) => setHandlerName(e.target.value)}
                    className="h-8 w-full rounded border border-slate-300 px-2 text-xs"
                  />
                </div>
                <div>
                  <label className="mb-1 block text-[11px] font-bold text-slate-600">承辦電話</label>
                  <input
                    type="text"
                    value={handlerPhone}
                    onChange={(e) => setHandlerPhone(e.target.value)}
                    className="h-8 w-full rounded border border-slate-300 px-2 text-xs"
                  />
                </div>
              </div>
            )}
          </div>

          {/* 估價明細編輯區 */}
          <div className="rounded-xl border border-slate-200 bg-white shadow-sm">
            <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-200 px-4 py-2.5">
              <div className="flex flex-wrap items-center gap-1.5">
                <button
                  type="button"
                  data-tour="add-group-btn"
                  onClick={handleAddGroup}
                  className="flex h-7 items-center gap-1 rounded bg-blue-600 px-2.5 text-xs font-bold text-white hover:bg-blue-700"
                >
                  <FolderPlus className="h-3.5 w-3.5" /> ＋空間主項
                </button>
                <button
                  type="button"
                  onClick={handleAddSubgroup}
                  className="flex h-7 items-center gap-1 rounded bg-amber-100 px-2.5 text-xs font-bold text-amber-800 hover:bg-amber-200"
                >
                  ＋分組副項 (*)
                </button>
                <button
                  type="button"
                  onClick={handleAddCustomItem}
                  className="flex h-7 items-center gap-1 rounded border border-slate-300 bg-white px-2.5 text-xs font-bold text-slate-700 hover:bg-slate-100"
                >
                  ＋自訂細項
                </button>
              </div>
              <div data-tour="freight-bar" className="flex flex-wrap items-center gap-2 text-xs">
                <label className="flex items-center gap-1.5 font-semibold text-slate-700">
                  <input
                    type="checkbox"
                    checked={includeFreight}
                    onChange={(e) => setIncludeFreight(e.target.checked)}
                    className="h-3.5 w-3.5 accent-blue-600"
                  />
                  <Truck className="h-3.5 w-3.5 text-sky-600" />
                  計入運費
                </label>
                {includeFreight && (
                  <div className="flex items-center gap-1.5">
                    <span className="text-[11px] text-slate-500">
                      {totals.matchedFreightRate
                        ? `${totals.matchedFreightRate.district || totals.matchedFreightRate.city} 建議 $${fmtInt(totals.suggestedFreightAmount)}${totals.freightMultiplier > 1 ? ` (×${totals.freightMultiplier})` : ""}`
                        : "未比對到區域"}
                    </span>
                    <input
                      type="number"
                      min={0}
                      placeholder="覆寫金額"
                      value={freightManualOverride}
                      onChange={(e) => setFreightManualOverride(e.target.value)}
                      className="h-7 w-24 rounded border border-slate-300 px-1.5 text-right text-xs"
                    />
                  </div>
                )}
              </div>
            </div>

            {/* 拖曳明細列表 */}
            <div
              data-tour="editor-list"
              className={`min-h-[260px] space-y-1.5 p-3 transition ${
                dragOverCanvas ? "bg-blue-50/50 ring-2 ring-inset ring-blue-300" : ""
              }`}
              onDragOver={(e) => {
                e.preventDefault();
                setDragOverCanvas(true);
              }}
              onDragLeave={() => setDragOverCanvas(false)}
              onDrop={(e) => {
                e.preventDefault();
                setDragOverCanvas(false);
                setDragOverId(null);
                const catJson = e.dataTransfer.getData("application/x-quote-catalog");
                if (catJson) {
                  try {
                    const catItem = JSON.parse(catJson) as QuoteCatalogItem;
                    insertCatalogItem(catItem);
                  } catch {
                    // ignore invalid drop
                  }
                }
              }}
            >
              {items.length === 0 && (
                <div className="flex h-52 flex-col items-center justify-center rounded-lg border-2 border-dashed border-slate-200 text-center text-xs text-slate-400">
                  <p className="font-semibold text-slate-500">將左側品項拖曳到此處開始估價</p>
                  <p className="mt-1">也可點擊左側「＋」快速加入，或先新增空間主項</p>
                </div>
              )}

              {items.length > 0 && (
                <div className="hidden md:grid md:grid-cols-[20px_minmax(130px,1fr)_64px_64px_60px_52px_58px_56px_84px_92px_28px] md:items-center md:gap-1.5 rounded-md bg-slate-100/90 px-[35px] py-1.5 text-[11px] font-bold text-slate-600">
                  <span />
                  <span>品名</span>
                  <span className="text-center">W (mm)</span>
                  <span className="text-center">H (mm)</span>
                  <span className="text-center">D (mm)</span>
                  <span className="text-center">數量</span>
                  <span className="text-center">單位</span>
                  <span className="text-center">折數</span>
                  <span className="text-right">牌價</span>
                  <span className="text-right">小計</span>
                  <span />
                </div>
              )}

              {visibleQuoteItems.map((item) => {
                const calc = totals.lineResults[item.id];
                const isDragTarget = dragOverId === item.id;
                const switchUnits = getSwitchableUnits(item);
                const isCollapsed = Boolean(collapsedIds[item.id]);
                const hiddenCount = hiddenCountById[item.id] || 0;

                const renderDragHandle = () => (
                  <span
                    draggable
                    onDragStart={(e) => {
                      e.stopPropagation();
                      e.dataTransfer.setData("application/x-quote-line", item.id);
                      e.dataTransfer.effectAllowed = "move";
                      const rowEl = (e.currentTarget as HTMLElement).closest("[data-quote-row]");
                      if (rowEl && e.dataTransfer.setDragImage) {
                        e.dataTransfer.setDragImage(rowEl, 24, 16);
                      }
                    }}
                    className="inline-flex h-6 w-5 shrink-0 cursor-grab items-center justify-center rounded text-slate-400 hover:bg-slate-200/70 hover:text-slate-700 active:cursor-grabbing"
                    title="按住此六點圖示拖曳調整順序"
                  >
                    <GripVertical className="h-4 w-4" />
                  </span>
                );

                return (
                  <div
                    key={item.id}
                    data-quote-row="true"
                    onDragOver={(e) => {
                      e.preventDefault();
                      e.stopPropagation();
                      setDragOverId(item.id);
                    }}
                    onDragLeave={() => setDragOverId((cur) => (cur === item.id ? null : cur))}
                    onDrop={(e) => {
                      e.preventDefault();
                      e.stopPropagation();
                      setDragOverId(null);
                      setDragOverCanvas(false);
                      const catJson = e.dataTransfer.getData("application/x-quote-catalog");
                      if (catJson) {
                        try {
                          insertCatalogItem(JSON.parse(catJson) as QuoteCatalogItem, item.id);
                        } catch {
                          // ignore
                        }
                        return;
                      }
                      const draggedLineId = e.dataTransfer.getData("application/x-quote-line");
                      if (draggedLineId) {
                        moveItem(draggedLineId, item.id);
                      }
                    }}
                    className={`rounded-lg border px-2.5 py-2 transition ${
                      isDragTarget ? "border-blue-500 ring-2 ring-blue-200" : ""
                    } ${
                      item.kind === "GROUP"
                        ? "border-blue-200 bg-blue-50/70"
                        : item.kind === "SUBGROUP"
                        ? "border-amber-200 bg-amber-50/60 ml-4"
                        : calc?.rangeWarning
                        ? "border-amber-400 bg-amber-50/70 ml-6"
                        : "border-slate-200 bg-white ml-6 hover:border-slate-300"
                    }`}
                  >
                    {item.kind === "GROUP" ? (
                      <div className="flex flex-wrap items-center gap-2">
                        {renderDragHandle()}
                        <button
                          type="button"
                          onClick={() => toggleCollapse(item.id)}
                          className="inline-flex h-6 w-6 shrink-0 items-center justify-center rounded text-blue-700 hover:bg-blue-100"
                          title={isCollapsed ? "展開此空間主項" : "折疊此空間主項"}
                        >
                          {isCollapsed ? (
                            <ChevronRight className="h-4 w-4" />
                          ) : (
                            <ChevronDown className="h-4 w-4" />
                          )}
                        </button>
                        <span className="rounded bg-blue-600 px-1.5 py-0.5 text-xs font-extrabold text-white">
                          {calc?.displayCode || item.groupCode || "A"}
                        </span>
                        <input
                          type="text"
                          value={item.name}
                          onChange={(e) => updateItem(item.id, { name: e.target.value })}
                          className="h-7 min-w-[140px] flex-1 rounded border border-blue-200 bg-white px-2 text-xs font-bold text-slate-900"
                          placeholder="空間名稱（如：主臥衣櫃）"
                        />
                        {isCollapsed && hiddenCount > 0 && (
                          <span className="rounded bg-blue-100 px-1.5 py-0.5 text-[10px] font-bold text-blue-700">
                            已折疊 {hiddenCount} 項
                          </span>
                        )}
                        <label className="flex items-center gap-1 text-[11px] text-slate-600">
                          數量
                          <input
                            type="number"
                            min={1}
                            value={item.qty}
                            onChange={(e) =>
                              updateItem(item.id, { qty: Math.max(1, Number(e.target.value) || 1) })
                            }
                            className="h-7 w-14 rounded border border-blue-200 bg-white px-1.5 text-right text-xs font-bold"
                          />
                        </label>
                        <input
                          type="text"
                          value={item.customUnit ?? "座"}
                          onChange={(e) => updateItem(item.id, { customUnit: e.target.value })}
                          className="h-7 w-12 rounded border border-blue-200 bg-white px-1 text-center text-xs"
                          title="單位"
                        />
                        <div className="ml-auto w-[92px] shrink-0 text-right tabular-nums">
                          <div className="text-xs font-extrabold text-blue-800">
                            ${fmtInt(calc?.subtotal || 0)}
                          </div>
                          <div className="text-[10px] text-slate-500">
                            材積 {calc?.volumeTotal || 0}
                          </div>
                        </div>
                        <button
                          type="button"
                          onClick={() => removeItem(item.id)}
                          className="inline-flex h-7 w-[28px] shrink-0 items-center justify-center rounded p-1 text-red-500 hover:bg-red-50"
                        >
                          <Trash2 className="h-3.5 w-3.5" />
                        </button>
                      </div>
                    ) : item.kind === "SUBGROUP" ? (
                      <div className="flex flex-wrap items-center gap-1.5">
                        {renderDragHandle()}
                        <button
                          type="button"
                          onClick={() => toggleCollapse(item.id)}
                          className="inline-flex h-6 w-6 shrink-0 items-center justify-center rounded text-amber-700 hover:bg-amber-100"
                          title={isCollapsed ? "展開此分組副項" : "折疊此分組副項"}
                        >
                          {isCollapsed ? (
                            <ChevronRight className="h-4 w-4" />
                          ) : (
                            <ChevronDown className="h-4 w-4" />
                          )}
                        </button>
                        <span className="font-bold text-amber-700">*</span>
                        <input
                          type="text"
                          value={item.name}
                          onChange={(e) => updateItem(item.id, { name: e.target.value })}
                          className="h-7 min-w-[140px] flex-1 rounded border border-amber-200 bg-white px-2 text-xs font-semibold text-slate-800"
                          placeholder="分組說明文字"
                        />
                        {isCollapsed && hiddenCount > 0 && (
                          <span className="rounded bg-amber-100 px-1.5 py-0.5 text-[10px] font-bold text-amber-800">
                            已折疊 {hiddenCount} 項
                          </span>
                        )}
                        <div className="ml-auto w-[92px] shrink-0 text-right tabular-nums">
                          <div className="text-xs font-extrabold text-amber-800">
                            ${fmtInt(calc?.subtotal || 0)}
                          </div>
                          <div className="text-[10px] text-slate-500">
                            材積 {calc?.volumeTotal || 0}
                          </div>
                        </div>
                        <button
                          type="button"
                          onClick={() => removeItem(item.id)}
                          className="inline-flex h-7 w-[28px] shrink-0 items-center justify-center rounded p-1 text-red-500 hover:bg-red-50"
                        >
                          <Trash2 className="h-3.5 w-3.5" />
                        </button>
                      </div>
                    ) : (
                      <div className="space-y-1.5">
                        <div className="flex flex-wrap items-center gap-1.5 md:grid md:grid-cols-[20px_minmax(130px,1fr)_64px_64px_60px_52px_58px_56px_84px_92px_28px] md:items-center md:gap-1.5">
                          {renderDragHandle()}
                          <input
                            type="text"
                            value={item.name}
                            onChange={(e) => updateItem(item.id, { name: e.target.value })}
                            className="h-7 min-w-[130px] w-full rounded border border-slate-200 bg-white px-2 text-xs font-bold text-slate-800"
                          />
                          {/* W (mm) */}
                          {item.pricingKind !== "COUNT" ? (
                            <input
                              type="number"
                              min={0}
                              value={item.widthMm ?? ""}
                              onChange={(e) =>
                                updateItem(item.id, {
                                  widthMm: e.target.value === "" ? null : Number(e.target.value),
                                })
                              }
                              className="h-7 w-16 md:w-full rounded border border-slate-200 bg-white px-1 text-right text-xs tabular-nums"
                              placeholder="W"
                              title="寬度 W (mm)"
                            />
                          ) : (
                            <span className="hidden md:inline-block text-center text-[11px] text-slate-300">—</span>
                          )}
                          {/* H (mm) */}
                          {item.pricingKind === "CABINET_LENGTH" || item.pricingKind === "AREA_CAI" ? (
                            <input
                              type="number"
                              min={0}
                              value={item.heightMm ?? ""}
                              onChange={(e) =>
                                updateItem(item.id, {
                                  heightMm: e.target.value === "" ? null : Number(e.target.value),
                                })
                              }
                              className="h-7 w-16 md:w-full rounded border border-slate-200 bg-white px-1 text-right text-xs tabular-nums"
                              placeholder="H"
                              title="高度 H (mm)"
                            />
                          ) : (
                            <span className="hidden md:inline-block text-center text-[11px] text-slate-300">—</span>
                          )}
                          {/* D (mm) */}
                          {item.pricingKind === "CABINET_LENGTH" ? (
                            <input
                              type="number"
                              min={0}
                              value={item.depthMm ?? ""}
                              onChange={(e) =>
                                updateItem(item.id, {
                                  depthMm: e.target.value === "" ? null : Number(e.target.value),
                                })
                              }
                              className="h-7 w-14 md:w-full rounded border border-slate-200 bg-white px-1 text-right text-xs tabular-nums"
                              placeholder="D"
                              title="深度 D (mm)"
                            />
                          ) : (
                            <span className="hidden md:inline-block text-center text-[11px] text-slate-300">—</span>
                          )}
                          {/* 數量 */}
                          <input
                            type="number"
                            min={0}
                            step="any"
                            value={item.qty}
                            onChange={(e) =>
                              updateItem(item.id, { qty: Math.max(0, Number(e.target.value) || 0) })
                            }
                            className="h-7 w-12 md:w-full rounded border border-slate-200 bg-white px-1 text-right text-xs font-semibold tabular-nums"
                            title="數量"
                          />
                          {/* 單位 */}
                          {switchUnits.length > 1 ? (
                            <select
                              value={item.unit}
                              onChange={(e) => updateItem(item.id, { unit: e.target.value })}
                              className="h-7 w-[58px] md:w-full rounded border border-blue-200 bg-blue-50 px-1 text-xs font-bold text-blue-700"
                              title="切換計價顯示單位"
                            >
                              {switchUnits.map((u) => (
                                <option key={u} value={u}>
                                  {u}
                                </option>
                              ))}
                            </select>
                          ) : (
                            <span className="inline-flex h-7 w-[58px] md:w-full items-center justify-center rounded bg-slate-100 px-1.5 text-[11px] text-slate-600">
                              {item.unit}
                            </span>
                          )}
                          {/* 折數 */}
                          <input
                            type="number"
                            min={0}
                            max={2}
                            step="0.01"
                            value={item.discount}
                            onChange={(e) =>
                              updateItem(item.id, { discount: Number(e.target.value) || 0 })
                            }
                            className="h-7 w-14 md:w-full rounded border border-slate-200 bg-white px-1 text-right text-xs tabular-nums"
                            title="折數"
                          />
                          {/* 牌價 */}
                          {item.catalogItemId == null ? (
                            <input
                              type="number"
                              min={0}
                              value={item.listPrice}
                              onChange={(e) =>
                                updateItem(item.id, { listPrice: Number(e.target.value) || 0 })
                              }
                              className="h-7 w-20 md:w-full rounded border border-slate-200 bg-white px-1 text-right text-xs tabular-nums"
                              title="牌價"
                            />
                          ) : (
                            <span className="w-[84px] md:w-full text-right text-[11px] text-slate-500 tabular-nums whitespace-nowrap">
                              ${fmtNum(item.listPrice)}/{item.baseUnit}
                            </span>
                          )}
                          {/* 小計 */}
                          <div className="ml-auto w-[92px] md:ml-0 md:w-full text-right tabular-nums">
                            <div className="text-xs font-extrabold text-slate-900">
                              ${fmtInt(calc?.subtotal || 0)}
                            </div>
                            <div className="text-[10px] text-slate-400 whitespace-nowrap">
                              {fmtNum(calc?.displayQty || 0)} {calc?.displayUnit}
                              {calc && calc.volumeTotal > 0 ? `・${calc.volumeTotal}` : ""}
                            </div>
                          </div>
                          {/* 刪除 */}
                          <button
                            type="button"
                            onClick={() => removeItem(item.id)}
                            className="inline-flex h-7 w-[28px] shrink-0 items-center justify-center rounded p-1 text-red-500 hover:bg-red-50"
                          >
                            <Trash2 className="h-3.5 w-3.5" />
                          </button>
                        </div>

                        {(calc?.minQtyApplied || calc?.rangeWarning || item.note) && (
                          <div className="flex flex-wrap items-center gap-2 pl-6 text-[10px]">
                            {calc?.minQtyApplied && (
                              <span className="rounded bg-red-50 px-1.5 py-0.5 font-bold text-red-600">
                                未達最小量，已自動補齊計算
                              </span>
                            )}
                            {calc?.rangeWarning && (
                              <span className="rounded bg-amber-50 px-1.5 py-0.5 font-bold text-amber-700">
                                {calc.rangeWarning}
                              </span>
                            )}
                          </div>
                        )}
                      </div>
                    )}
                  </div>
                );
              })}
            </div>

            {/* 規格防呆嚴格攔截提示 */}
            {totals.specViolations.length > 0 && (
              <div className="border-t border-amber-300 bg-amber-50 px-4 py-2.5 text-xs text-amber-900">
                <div className="font-extrabold">
                  ⚠️ 有 {totals.specViolations.length} 項品項規格不符，已暫停儲存與套用：
                </div>
                <ul className="mt-1 list-disc space-y-0.5 pl-5 text-[11px] font-medium">
                  {totals.specViolations.map((v) => (
                    <li key={v.lineId}>
                      <span className="font-bold">{v.itemName}</span>：{v.message}
                    </li>
                  ))}
                </ul>
              </div>
            )}

            {/* 金額總計與回寫區 */}
            <div
              data-tour="totals-bar"
              className="flex flex-wrap items-center justify-between gap-3 border-t border-slate-200 bg-slate-50 px-4 py-3"
            >
              <div className="flex flex-wrap items-center gap-x-5 gap-y-1 text-xs">
                <div>
                  <span className="text-slate-500">估算總材積：</span>
                  <span className="font-bold text-slate-800">{totals.volumeTotal}</span>
                </div>
                <div>
                  <span className="text-slate-500">品項小計：</span>
                  <span className="font-bold text-slate-800">${fmtInt(totals.itemsSubtotal)}</span>
                </div>
                {includeFreight && (
                  <div>
                    <span className="text-slate-500">運費：</span>
                    <span className="font-bold text-sky-700">${fmtInt(totals.freightAmount)}</span>
                  </div>
                )}
                <div>
                  <span className="text-slate-500">未稅合計：</span>
                  <span className="font-bold text-slate-900">${fmtInt(totals.subtotal)}</span>
                </div>
                <div>
                  <span className="text-slate-500">稅金(5%)：</span>
                  <span className="font-bold text-slate-800">${fmtInt(totals.taxAmount)}</span>
                </div>
                <div className="text-sm">
                  <span className="font-bold text-slate-600">含稅總計：</span>
                  <span className="font-black text-blue-700">NT$ {fmtInt(totals.totalAmount)}</span>
                </div>
              </div>

              <div className="flex items-center gap-1.5">
                <select
                  value={applyAmountType}
                  onChange={(e) => setApplyAmountType(e.target.value as "SUBTOTAL" | "TOTAL")}
                  className="h-8 rounded-md border border-slate-300 bg-white px-2 text-xs"
                >
                  <option value="TOTAL">套用含稅總計</option>
                  <option value="SUBTOTAL">套用未稅合計</option>
                </select>
                <button
                  type="button"
                  disabled={saving || isPracticeMode || totals.specViolations.length > 0}
                  onClick={() => handleSave({ applyToProject: true })}
                  title={totals.specViolations.length > 0 ? "尚有規格不符項目，請先修正" : undefined}
                  className="flex h-8 items-center gap-1 rounded-md bg-emerald-600 px-3 text-xs font-bold text-white hover:bg-emerald-700 disabled:opacity-50"
                >
                  <CheckCircle2 className="h-3.5 w-3.5" /> 儲存並套用至案場報價
                </button>
              </div>
            </div>
          </div>

          {/* 備註條款折疊區 */}
          <div className="rounded-xl border border-slate-200 bg-white shadow-sm">
            <button
              type="button"
              onClick={() => setTermsExpanded((prev) => !prev)}
              className="flex w-full items-center justify-between px-4 py-2.5 text-left"
            >
              <div className="text-xs">
                <span className="font-extrabold text-slate-800">備註條款設定</span>
                <span className="ml-2 text-slate-500">
                  已勾選 {terms.filter((t) => t.checked).length} / {terms.length} 條（僅影響本張估價單）
                </span>
              </div>
              {termsExpanded ? (
                <ChevronDown className="h-4 w-4 text-slate-400" />
              ) : (
                <ChevronRight className="h-4 w-4 text-slate-400" />
              )}
            </button>
            {termsExpanded && (
              <div className="space-y-2 border-t border-slate-100 p-4">
                {terms.map((term, idx) => (
                  <div key={term.id} className="flex items-start gap-2">
                    <input
                      type="checkbox"
                      checked={term.checked}
                      onChange={(e) =>
                        setTerms((prev) =>
                          prev.map((t) =>
                            t.id === term.id ? { ...t, checked: e.target.checked } : t,
                          ),
                        )
                      }
                      className="mt-1.5 h-3.5 w-3.5 accent-blue-600"
                    />
                    <span className="mt-1 w-5 text-right text-xs font-bold text-slate-500">
                      {idx + 1}.
                    </span>
                    <input
                      type="text"
                      value={term.text}
                      onChange={(e) =>
                        setTerms((prev) =>
                          prev.map((t) => (t.id === term.id ? { ...t, text: e.target.value } : t)),
                        )
                      }
                      className="h-8 flex-1 rounded border border-slate-200 px-2 text-xs text-slate-800"
                    />
                  </div>
                ))}
                <div className="pt-2">
                  <label className="mb-1 block text-xs font-bold text-slate-700">補充說明（選填）</label>
                  <textarea
                    rows={2}
                    value={customNotes}
                    onChange={(e) => setCustomNotes(e.target.value)}
                    placeholder="可填入本案場專屬備註..."
                    className="w-full rounded border border-slate-300 px-2.5 py-1.5 text-xs"
                  />
                </div>
              </div>
            )}
          </div>
        </section>
      </div>

      {/* 正式列印／PDF 預覽彈窗 */}
      {showPrintPreview && (
        <div className="fixed inset-0 z-50 overflow-y-auto bg-slate-900/70 p-4 print:static print:overflow-visible print:bg-white print:p-0">
          <div className="mx-auto mb-3 flex max-w-[210mm] flex-wrap items-center justify-between gap-2 rounded-lg bg-white px-4 py-2.5 shadow no-print">
            <div className="flex items-center gap-2">
              <span className="text-xs font-extrabold text-slate-800">正式估價單預覽：</span>
              <button
                type="button"
                onClick={() => setPrintMode("DETAIL")}
                className={`rounded px-2.5 py-1 text-xs font-bold ${
                  printMode === "DETAIL"
                    ? "bg-blue-600 text-white"
                    : "bg-slate-100 text-slate-700 hover:bg-slate-200"
                }`}
              >
                展開所有明細
              </button>
              <button
                type="button"
                onClick={() => setPrintMode("DETAIL_NO_PRICE")}
                className={`rounded px-2.5 py-1 text-xs font-bold ${
                  printMode === "DETAIL_NO_PRICE"
                    ? "bg-blue-600 text-white"
                    : "bg-slate-100 text-slate-700 hover:bg-slate-200"
                }`}
              >
                細項單價／小計空白
              </button>
              <button
                type="button"
                onClick={() => setPrintMode("SUMMARY")}
                className={`rounded px-2.5 py-1 text-xs font-bold ${
                  printMode === "SUMMARY"
                    ? "bg-blue-600 text-white"
                    : "bg-slate-100 text-slate-700 hover:bg-slate-200"
                }`}
              >
                僅顯示空間主項總價
              </button>
            </div>
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={() => window.print()}
                className="flex h-8 items-center gap-1 rounded-md bg-blue-600 px-3 text-xs font-bold text-white hover:bg-blue-700"
              >
                <Printer className="h-3.5 w-3.5" /> 列印 / 另存 PDF
              </button>
              <button
                type="button"
                onClick={() => setShowPrintPreview(false)}
                className="flex h-8 items-center gap-1 rounded-md border border-slate-300 px-2.5 text-xs font-bold text-slate-700 hover:bg-slate-100"
              >
                <X className="h-3.5 w-3.5" /> 關閉
              </button>
            </div>
          </div>

          <QuotePrintView
            header={catalog.header}
            quoteDate={quoteDate}
            designCompany={designCompany}
            contactName={contactName}
            contactPhone={contactPhone}
            projectName={projectName}
            siteAddress={siteAddress}
            handlerName={handlerName}
            handlerPhone={handlerPhone}
            versionLabel={versionLabel}
            includeFreight={includeFreight}
            items={items}
            totals={totals}
            terms={terms}
            customNotes={customNotes}
            printMode={printMode}
          />
        </div>
      )}

      {/* 主管以上價格表維護彈窗 */}
      {showCatalogManager && (
        <QuoteCatalogManagerModal
          isOpen={showCatalogManager}
          onClose={() => setShowCatalogManager(false)}
          catalog={catalog}
          onSaved={(next) => {
            setCatalog(next);
            showToast("已更新價格表與標準條款設定", "success");
          }}
        />
      )}

      {/* 互動式範例練習教學導覽（僅在練習模式且未開啟預覽/維護彈窗時顯示聚光燈） */}
      {isPracticeMode && !showPrintPreview && !showCatalogManager && (
        <QuoteTutorialOverlay
          steps={tourSteps}
          stepIndex={tourStepIndex}
          onPrev={() => setTourStepIndex((i) => Math.max(0, i - 1))}
          onNext={() => setTourStepIndex((i) => Math.min(tourSteps.length - 1, i + 1))}
          onClose={exitPracticeTutorial}
        />
      )}
    </div>
  );
}
