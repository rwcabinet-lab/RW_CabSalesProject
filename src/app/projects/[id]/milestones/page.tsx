"use client";

import { useState, useEffect, useRef, useMemo, useCallback } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useQueryClient } from "@tanstack/react-query";
import { useSessionQuery, useUsersQuery, useProjectOptionsQuery, useMilestoneDefaultDaysQuery, QUERY_KEYS } from "@/hooks/useQueries";
import { toast } from "@/stores/useToastStore";
import {
  ArrowLeft,
  CheckCircle2,
  Clock,
  AlertCircle,
  MapPin,
  X,
  Edit3,
  Trash2,
  Plus,
  Send,
  Lock,
  Unlock,
  Archive,
  AlertTriangle,
  ChevronDown,
  ChevronRight,
  GripVertical,
  Sparkles,
  RotateCcw,
  RefreshCw,
  Undo2,
  FastForward,
  FileText,
} from "lucide-react";
import {
  MILESTONE_DEFAULT_DAYS,
  MILESTONE_STAGE_LABELS,
  MILESTONE_STAGE_HINTS,
  WRAP_UP_NOTES_ERROR,
  WRAP_UP_NOTES_MIN_LENGTH,
  WRAP_UP_NOTES_PLACEHOLDER,
  isValidWrapUpNotes,
  requiresWrapUpNotes,
  PHASE_LABELS,
  PROJECT_STAGE_LABELS,
  STAGE_CODE_TO_PHASE,
  AUDIT_STAGE_CODES,
  QUOTE_STAGE_CODES,
  LOCKED_ORDER_STAGE_CODES,
  formatAuditSubmittedAt,
  getMilestonePlannedDateLabel,
  isAutoTransitionStageCode,
  isClosureStageCode,
  isJumpableStageCode,
  isSkippableStageCode,
  isMilestoneSkipped,
  parseInstallDaysInput,
} from "@/lib/constants";
import { isAssignableRole } from "@/lib/page-access";
import {
  getTaiwanDateString,
  getTaiwanDateTimeString,
  getTaskScheduleStatus,
  getPausedScheduleOrders,
  computeIsSubsequentToPaused,
} from "@/lib/schedule-engine";
import { SectionHelpButton } from "@/components/common/SectionHelpButton";
import type {
  ApiResponse,
  MilestoneDTO,
  MilestoneDetailsDTO,
  MilestonePhaseDTO,
  MilestoneRecordDTO,
  MilestoneStageCodeDTO,
  ProjectDTO,
  TaskDTO,
  TrafficLightDTO,
  UserDTO,
} from "@/types/dto";
import { formatNTD } from "@/lib/currency";
import { useCurrencyStore } from "@/stores/useCurrencyStore";

interface MilestoneWithLight extends MilestoneDTO {
  trafficLight: TrafficLightDTO;
  records?: MilestoneRecordDTO[];
}

const STATUS_MAP: Record<string, { label: string; bg: string; text: string }> = {
  COMPLETED:   { label: "已完成",    bg: "bg-emerald-100", text: "text-emerald-800" },
  IN_PROGRESS: { label: "進行中",    bg: "bg-sky-100",     text: "text-sky-800" },
  OVERDUE:     { label: "已逾期",    bg: "bg-red-100",     text: "text-red-800" },
  PENDING:     { label: "待開始",    bg: "bg-slate-100",   text: "text-slate-600" },
};

const CUSTOMER_TYPE_LABELS: Record<string, string> = {
  LONGMEI_STORE: "隆美",
  CABINET_FACTORY: "工廠",
  DESIGN_COMPANY: "設計公司",
  DEALER_COMPANY: "經銷公司",
  CONSTRUCTION: "建設／營造",
  LABOR_MATERIAL: "連工帶料",
  INDIVIDUAL: "一般消費者",
  DESIGNER: "設計師",
  PR: "公關客戶",
  DEALER: "經銷商",
  HOMEOWNER: "一般消費者",
};

// 7 大階段 + 額外階段依序排列
const PHASE_ORDER: MilestonePhaseDTO[] = [
  "DEVELOP",
  "REQUIREMENT",
  "PROPOSAL",
  "PRE_PROD",
  "PROD_SHIP",
  "INSTALL",
  "CLOSURE",
  "EXTRA",
];

const todayDate = () =>
  new Date(Date.now() - new Date().getTimezoneOffset() * 60_000).toISOString().slice(0, 10);

export default function MilestonesPage({ params }: { params: { id: string } }) {
  const projectId = params.id;
  const router = useRouter();
  const queryClient = useQueryClient();
  const currencyUnit = useCurrencyStore((s) => s.currencyUnit);
  const [project, setProject] = useState<ProjectDTO | null>(null);
  const { data: projects = [] } = useProjectOptionsQuery();

  const { data: sessionUser } = useSessionQuery();
  const { data: users = [] } = useUsersQuery();
  const { data: stageDays } = useMilestoneDefaultDaysQuery();
  const defaultInstallDays = String(stageDays?.["6-1"] ?? MILESTONE_DEFAULT_DAYS["6-1"] ?? 5);

  const currentUserId = sessionUser?.id || "";
  const canManageMilestones = ["ADMIN", "LEVEL_MANAGER", "SALES_MANAGER"].includes(sessionUser?.role || "");
  const hasMilestoneReorderPermission =
    sessionUser?.role === "ADMIN" ||
    Boolean(sessionUser?.accessiblePages?.includes("milestone_reorder"));
  const canReorderMilestones = hasMilestoneReorderPermission;
  const canEditMilestones = canManageMilestones || hasMilestoneReorderPermission;
  const assignees = useMemo(() => {
    return users.filter((user: UserDTO) => isAssignableRole(user.role));
  }, [users]);
  const [milestones, setMilestones] = useState<MilestoneWithLight[]>([]);
  const [tasks, setTasks] = useState<TaskDTO[]>([]);
  const [completedTasks, setCompletedTasks] = useState<TaskDTO[]>([]);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState("");
  const [activePhase, setActivePhase] = useState<MilestonePhaseDTO>("DEVELOP");
  const [draggedMilestoneId, setDraggedMilestoneId] = useState<string | null>(null);
  const [dragOverMilestoneId, setDragOverMilestoneId] = useState<string | null>(null);
  const [reordering, setReordering] = useState(false);
  const [cancellingLost, setCancellingLost] = useState(false);

  // 行內編輯（後續日期同步平移預設開啟）
  const [syncCascadeShift, setSyncCascadeShift] = useState(true);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [editForm, setEditForm] = useState({
    plannedDueDate: "", installDays: "", assignedToId: "", priority: "MEDIUM" as "HIGH" | "MEDIUM" | "LOW", notes: "", auditSubmittedAt: ""
  });
  const [saving, setSaving] = useState(false);
  const [editError, setEditError] = useState("");

  // 完成確認彈窗
  const [completionModal, setCompletionModal] = useState<{
    milestone: MilestoneWithLight;
    actualDueDate: string;
    installDays?: string;
    notes: string;
    skip: boolean;
  } | null>(null);
  const [advancing, setAdvancing] = useState(false);
  const [workflowError, setWorkflowError] = useState("");

  // 一鍵跳轉確認彈窗
  const [jumpModal, setJumpModal] = useState<{
    milestone: MilestoneWithLight;
    skip: boolean;
    actualDueDate: string;
    notes: string;
  } | null>(null);
  const [jumping, setJumping] = useState(false);

  // 審核提交彈窗
  const [submitAuditModal, setSubmitAuditModal] = useState<{
    milestone: MilestoneWithLight;
    auditSubmittedAt: string;
    notes: string;
  } | null>(null);
  const [submittingAudit, setSubmittingAudit] = useState(false);

  // 額外階段推進
  const [specialAdvanceModal, setSpecialAdvanceModal] = useState<{
    stageCode: "X-1" | "X-2";
    stageName: string;
    reason: string;
  } | null>(null);
  const [specialAdvanceError, setSpecialAdvanceError] = useState("");

  // 多次紀錄 [+] 面板狀態 (記錄展開與表單)
  const [expandedRecords, setExpandedRecords] = useState<Record<string, boolean>>({});
  const [recordsMap, setRecordsMap] = useState<Record<string, MilestoneRecordDTO[]>>({});
  const [newRecordForm, setNewRecordForm] = useState<{
    milestoneId: string;
    plannedDueDate: string;
    actualDueDate: string;
    amount: string;
    notes: string;
    assignedToId: string;
  } | null>(null);
  const [savingRecord, setSavingRecord] = useState(false);

  // 案場基本資料編輯彈窗
  const [projectEditOpen, setProjectEditOpen] = useState(false);
  const [projectEditSaving, setProjectEditSaving] = useState(false);
  const [projectEditError, setProjectEditError] = useState("");
  const [projectEditForm, setProjectEditForm] = useState({
    projectName: "", siteAddress: "", siteCondition: "", expectedDate: "", installDays: "", billingDate: "",
    unitCount: "", cost: "", quoteAmount: "", salesRepId: "",
  });

  const isBillingLocked = Boolean(
    project?.isBillingCompleted ||
    milestones.some((m) => m.stageCode === "7-2" && m.status === "COMPLETED")
  );

  const openEditProjectInfo = () => {
    if (!project) return;
    setProjectEditForm({
      projectName: project.projectName || "",
      siteAddress: project.siteAddress || "",
      siteCondition: project.siteCondition || "",
      expectedDate: project.expectedDate ? project.expectedDate.slice(0, 10) : "",
      installDays: project.installDays != null ? String(project.installDays) : defaultInstallDays,
      billingDate: project.billingDate ? project.billingDate.slice(0, 10) : "",
      unitCount: project.unitCount != null ? String(project.unitCount) : "",
      cost: project.cost != null ? String(Math.round(Number(project.cost))) : "",
      quoteAmount: project.quoteAmount != null ? String(Math.round(Number(project.quoteAmount))) : "",
      salesRepId: project.salesRepId || "",
    });
    setProjectEditError("");
    setProjectEditOpen(true);
  };

  const handleSaveProjectInfo = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!project) return;
    const parsedDays = parseInstallDaysInput(projectEditForm.installDays);
    if (!parsedDays.valid) {
      setProjectEditError("安裝天數須為大於等於 1 的整數，不可留白");
      return;
    }
    setProjectEditSaving(true);
    setProjectEditError("");
    try {
      const payload = {
        id: project.id,
        projectName: projectEditForm.projectName,
        siteAddress: projectEditForm.siteAddress,
        siteCondition: projectEditForm.siteCondition.trim() || null,
        expectedDate: projectEditForm.expectedDate.trim() || null,
        installDays: parsedDays.value,
        ...(isBillingLocked ? {} : { billingDate: projectEditForm.billingDate.trim() || null }),
        unitCount: projectEditForm.unitCount.trim() !== "" ? Number(projectEditForm.unitCount) : null,
        cost: projectEditForm.cost.trim() !== "" ? Math.round(Number(projectEditForm.cost)) : null,
        quoteAmount: projectEditForm.quoteAmount.trim() !== "" ? Math.round(Number(projectEditForm.quoteAmount)) : null,
        salesRepId: projectEditForm.salesRepId || undefined,
      };
      const res = await fetch("/api/projects", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || "儲存案場資料失敗");
      setProjectEditOpen(false);
      if (data.project) {
        setProject(data.project);
        queryClient.setQueryData<ProjectDTO[]>(QUERY_KEYS.projects, (prev) =>
          prev ? prev.map((item) => (item.id === data.project.id ? data.project : item)) : prev
        );
      }
      await refreshMilestonesOnly();
      void queryClient.invalidateQueries({ queryKey: QUERY_KEYS.workbench, refetchType: "none" });
      void queryClient.invalidateQueries({ queryKey: ["dashboard", "manager"], refetchType: "none" });
      void queryClient.invalidateQueries({ queryKey: QUERY_KEYS.viewsData, refetchType: "none" });
    } catch (err) {
      setProjectEditError(err instanceof Error ? err.message : "儲存失敗");
    } finally {
      setProjectEditSaving(false);
    }
  };

  const applyMilestonesData = (
    data: { project?: ProjectDTO; milestones?: MilestoneWithLight[] },
    preserveActivePhase = false
  ) => {
    if (data.project) {
      setProject(data.project);
      if (!preserveActivePhase) {
        const msList = Array.isArray(data.milestones) ? data.milestones : [];
        const activeMs = msList.find((m) => m.status === "IN_PROGRESS" || m.status === "OVERDUE");
        if (data.project.currentStage === "WRAP_UP" || data.project.currentStage === "LOST") {
          setActivePhase("EXTRA");
        } else if (activeMs && STAGE_CODE_TO_PHASE[activeMs.stageCode]) {
          setActivePhase(STAGE_CODE_TO_PHASE[activeMs.stageCode]);
        } else if (PHASE_ORDER.includes(data.project.currentStage as MilestonePhaseDTO)) {
          setActivePhase(data.project.currentStage as MilestonePhaseDTO);
        } else {
          setActivePhase("DEVELOP");
        }
      }
    }
    setMilestones(Array.isArray(data.milestones) ? data.milestones : []);
  };

  const refreshMilestonesOnly = async () => {
    try {
      const [milestonesRes, tasksRes] = await Promise.all([
        fetch(`/api/projects/${projectId}/milestones`, { cache: "no-store" }),
        fetch(`/api/tasks?projectId=${encodeURIComponent(projectId)}&isCompleted=false`, { cache: "no-store" }),
      ]);
      if (milestonesRes.ok) {
        const data = await milestonesRes.json() as ApiResponse<MilestoneDetailsDTO>;
        applyMilestonesData(data);
      }
      if (tasksRes.ok) {
        const tasksData = await tasksRes.json() as ApiResponse<TaskDTO[]>;
        if (Array.isArray(tasksData)) setTasks(tasksData);
      }
    } catch (err) {
      console.error("更新里程碑資料失敗:", err);
    }
  };

  const fetchData = useCallback(async () => {
    try {
      setLoading(true);
      setLoadError("");

      const milestonesPromise = fetch(`/api/projects/${projectId}/milestones`, { cache: "no-store" });
      const tasksPromise = fetch(`/api/tasks?projectId=${encodeURIComponent(projectId)}&isCompleted=false`, { cache: "no-store" });
      const completedTasksPromise = fetch(`/api/tasks?projectId=${encodeURIComponent(projectId)}&isCompleted=true`, { cache: "no-store" });

      const milestonesRes = await milestonesPromise;
      const data = await milestonesRes.json() as ApiResponse<MilestoneDetailsDTO>;
      if (!milestonesRes.ok) throw new Error(data.error || "無法載入案件里程碑");

      applyMilestonesData(data);
      setLoading(false);

      void Promise.all([tasksPromise, completedTasksPromise])
        .then(async ([tasksRes, completedTasksRes]) => {
          if (tasksRes.ok) {
            const tasksData = await tasksRes.json() as ApiResponse<TaskDTO[]>;
            if (Array.isArray(tasksData)) setTasks(tasksData);
          }
          if (completedTasksRes.ok) {
            const completedTasksData = await completedTasksRes.json() as ApiResponse<TaskDTO[]>;
            if (Array.isArray(completedTasksData)) {
              setCompletedTasks(completedTasksData.filter((task) => !task.milestoneId));
            }
          }
        })
        .catch((err) => {
          console.error("載入附屬資料失敗:", err);
        });
    } catch (err) {
      console.error(err);
      setLoadError(err instanceof Error ? err.message : "載入失敗");
      setLoading(false);
    }
  }, [projectId]);

  useEffect(() => {
    void fetchData();
  }, [fetchData]);

  // 讀取特定里程碑的多次記錄
  const toggleRecords = async (milestoneId: string) => {
    const isExpanded = !expandedRecords[milestoneId];
    setExpandedRecords((prev) => ({ ...prev, [milestoneId]: isExpanded }));

    if (isExpanded && !recordsMap[milestoneId]) {
      try {
        const res = await fetch(`/api/projects/${projectId}/milestones/records?milestoneId=${milestoneId}`);
        const data = await res.json();
        if (Array.isArray(data)) {
          setRecordsMap((prev) => ({ ...prev, [milestoneId]: data }));
        }
      } catch (err) {
        console.error("載入多次記錄失敗", err);
      }
    }
  };

  // 新增一筆自訂記錄 [+]
  const handleAddRecord = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!newRecordForm) return;
    setSavingRecord(true);
    try {
      const res = await fetch(`/api/projects/${projectId}/milestones/records`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          milestoneId: newRecordForm.milestoneId,
          plannedDueDate: newRecordForm.plannedDueDate || undefined,
          actualDueDate: newRecordForm.actualDueDate || undefined,
          amount: newRecordForm.amount ? Number(newRecordForm.amount) : undefined,
          notes: newRecordForm.notes || undefined,
          assignedToId: newRecordForm.assignedToId || undefined,
        }),
      });
      const json = await res.json();
      if (!res.ok) throw new Error(json.error || "新增記錄失敗");

      // 更新前端記錄
      const mid = newRecordForm.milestoneId;
      const hadActualDueDate = Boolean(newRecordForm.actualDueDate);
      setRecordsMap((prev) => ({
        ...prev,
        [mid]: [...(prev[mid] || []), json.record],
      }));
      setNewRecordForm(null);
      // 若有填寫實際完成日，背景更新里程碑列表
      if (hadActualDueDate) {
        void refreshMilestonesOnly();
      }
      toast.success("已成功填報執行記錄");
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "新增失敗");
    } finally {
      setSavingRecord(false);
    }
  };

  const handleDeleteRecord = async (milestoneId: string, recordId: string) => {
    if (!confirm("確定刪除此筆記錄？")) return;
    try {
      await fetch(`/api/projects/${projectId}/milestones/records`, {
        method: "DELETE",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ recordId }),
      });
      setRecordsMap((prev) => ({
        ...prev,
        [milestoneId]: (prev[milestoneId] || []).filter((r) => r.id !== recordId),
      }));
      toast.success("已成功刪除該筆記錄");
    } catch (err) {
      toast.error("刪除記錄失敗");
    }
  };

  const handleReorderMilestones = async (
    phase: MilestonePhaseDTO,
    sourceId: string,
    targetId: string,
  ) => {
    if (!canReorderMilestones) {
      toast.warning("您沒有變更進度順序的權限");
      return;
    }
    if (reordering || advancing || rollingBack || saving || submittingAudit || withdrawingAudit || cancellingLost) {
      return;
    }
    if (sourceId === targetId || isProjectLost) return;
    const currentPhaseList = phaseGroups[phase];
    const sourceIndex = currentPhaseList.findIndex(({ id }) => id === sourceId);
    const targetIndex = currentPhaseList.findIndex(({ id }) => id === targetId);
    if (sourceIndex < 0 || targetIndex < 0) return;

    // 方案 A 檢查：僅允許未開始 (PENDING) 項目相互調整順序
    const sourceMilestone = currentPhaseList[sourceIndex];
    const targetMilestone = currentPhaseList[targetIndex];
    if (sourceMilestone.status !== "PENDING" || targetMilestone.status !== "PENDING") {
      toast.warning("已完成與進行中項目不可調整順序，僅可調整待開始項目的先後順序");
      return;
    }
    if (
      LOCKED_ORDER_STAGE_CODES.has(sourceMilestone.stageCode) ||
      LOCKED_ORDER_STAGE_CODES.has(targetMilestone.stageCode)
    ) {
      toast.warning("「對圖 ➔ 生產 ➔ 出貨」與「進場安裝」為固定工序，不可調整先後順序");
      return;
    }

    const reorderedPhase = [...currentPhaseList];
    const [movedMilestone] = reorderedPhase.splice(sourceIndex, 1);
    reorderedPhase.splice(targetIndex, 0, movedMilestone);

    // 項目順序變更後，各順位之預定完成日 (plannedDueDate) 同步對調／隨順位排列
    const slotDates = currentPhaseList.map((m) => m.plannedDueDate);
    const reorderedPhaseWithDates = reorderedPhase.map((m, idx) => ({
      ...m,
      plannedDueDate: slotDates[idx],
    }));

    // 保持其餘階段順序不變，僅重排此 phase 的項目
    const sortedAll = [...milestones].sort((a, b) => a.stageOrder - b.stageOrder);
    let pIdx = 0;
    const newOrderedAll = sortedAll.map((m) => {
      const mPhase = STAGE_CODE_TO_PHASE[m.stageCode] || (m.phase as MilestonePhaseDTO) || "DEVELOP";
      if (mPhase === phase) {
        return reorderedPhaseWithDates[pIdx++] ?? m;
      }
      return m;
    });

    const orderedIds = newOrderedAll.filter(Boolean).map(({ id }) => id);
    const previousMilestones = milestones;
    setMilestones(newOrderedAll.map((milestone, index) => ({ ...milestone, stageOrder: index + 1 })));
    setReordering(true);

    try {
      const milestoneDates: Record<string, string | null> = {};
      newOrderedAll.forEach((m) => {
        milestoneDates[m.id] = m.plannedDueDate ?? null;
      });

      const response = await fetch(`/api/projects/${projectId}/milestones`, {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          action: "reorder",
          orderedMilestoneIds: orderedIds,
          milestoneDates,
        }),
      });
      const result = await response.json();
      if (!response.ok) throw new Error(result.error || "更新順序失敗");
      toast.success("里程碑順序已更新");
      if (result.project && result.milestones) {
        applyMilestonesData(result, true);
      } else {
        await refreshMilestonesOnly();
      }
    } catch (error) {
      console.error("更新順序失敗", error);
      toast.error(error instanceof Error ? error.message : "更新順序失敗");
      setMilestones(previousMilestones);
      void refreshMilestonesOnly();
    } finally {
      setReordering(false);
    }
  };

  const handleCancelLost = async () => {
    if (!window.confirm("確定要取消此案件的「流標」狀態，並恢復為進行中案件嗎？")) return;
    setCancellingLost(true);
    try {
      const res = await fetch(`/api/projects/${projectId}/milestones`, {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action: "cancelLost" }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || "取消流標失敗");
      if (data.project && data.milestones) {
        applyMilestonesData(data);
        void fetch(`/api/tasks?projectId=${encodeURIComponent(projectId)}&isCompleted=false`, { cache: "no-store" })
          .then((tRes) => tRes.ok ? tRes.json() : null)
          .then((tData) => { if (Array.isArray(tData)) setTasks(tData); })
          .catch(() => {});
      } else {
        await refreshMilestonesOnly();
      }
      void queryClient.invalidateQueries({ queryKey: QUERY_KEYS.workbench, refetchType: "none" });
      void queryClient.invalidateQueries({ queryKey: ["dashboard", "manager"], refetchType: "none" });
      void queryClient.invalidateQueries({ queryKey: QUERY_KEYS.viewsData, refetchType: "none" });
      toast.success("已成功取消流標狀態，案件已恢復為進行中。");
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "取消流標失敗");
    } finally {
      setCancellingLost(false);
    }
  };

  const handleDragStartItem = (e: React.DragEvent, id: string) => {
    if (!canReorderMilestones) return;
    setDraggedMilestoneId(id);
    e.dataTransfer.effectAllowed = "move";
    e.dataTransfer.setData("text/plain", id);
  };

  const handleDragOverItem = (e: React.DragEvent, targetId: string) => {
    if (!draggedMilestoneId || draggedMilestoneId === targetId) return;
    e.preventDefault();
    e.dataTransfer.dropEffect = "move";
    if (dragOverMilestoneId !== targetId) {
      setDragOverMilestoneId(targetId);
    }
  };

  const handleDropItem = async (e: React.DragEvent, targetId: string) => {
    e.preventDefault();
    const sourceId = draggedMilestoneId || e.dataTransfer.getData("text/plain");
    setDraggedMilestoneId(null);
    setDragOverMilestoneId(null);
    if (!sourceId || sourceId === targetId) return;
    await handleReorderMilestones(activePhase, sourceId, targetId);
  };

  const handleDragEndItem = () => {
    setDraggedMilestoneId(null);
    setDragOverMilestoneId(null);
  };

  // 提交審核處理
  const handleSubmitAudit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!submitAuditModal) return;
    setSubmittingAudit(true);
    try {
      const { milestone, auditSubmittedAt, notes } = submitAuditModal;
      const response = await fetch(`/api/projects/${projectId}/milestones`, {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action: "submitAudit", milestoneId: milestone.id, auditSubmittedAt, notes }),
      });
      const result = await response.json();
      if (!response.ok) throw new Error(result.error || "提交審核失敗");
      toast.success(`已將【${MILESTONE_STAGE_LABELS[milestone.stageCode]}】提交審核，待辦已發送給主責人員。`);
      setSubmitAuditModal(null);
      if (result.project && result.milestones) {
        applyMilestonesData(result);
        void fetch(`/api/tasks?projectId=${encodeURIComponent(projectId)}&isCompleted=false`, { cache: "no-store" })
          .then((tRes) => (tRes.ok ? tRes.json() : null))
          .then((tData) => { if (Array.isArray(tData)) setTasks(tData); })
          .catch(() => {});
      } else {
        await refreshMilestonesOnly();
      }
      void queryClient.invalidateQueries({ queryKey: QUERY_KEYS.workbench, refetchType: "none" });
      void queryClient.invalidateQueries({ queryKey: ["dashboard", "manager"], refetchType: "none" });
      void queryClient.invalidateQueries({ queryKey: QUERY_KEYS.viewsData, refetchType: "none" });
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "提交審核失敗");
    } finally {
      setSubmittingAudit(false);
    }
  };

  const [withdrawingAudit, setWithdrawingAudit] = useState(false);

  // 撤回審核處理
  const handleWithdrawAudit = async (targetMilestone: MilestoneWithLight) => {
    const stageName = MILESTONE_STAGE_LABELS[targetMilestone.stageCode] || "此項目";
    if (!window.confirm(`確定要撤回【${stageName}】的審核嗎？\n撤回後進度將恢復為未送審的進行中狀態，並交還給負責人員重新編輯與送審。`)) {
      return;
    }
    setWithdrawingAudit(true);
    try {
      const response = await fetch(`/api/projects/${projectId}/milestones`, {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action: "withdrawAudit", milestoneId: targetMilestone.id }),
      });
      const result = await response.json();
      if (!response.ok) throw new Error(result.error || "撤回審核失敗");
      toast.success(`已成功撤回【${stageName}】的審核，進度已恢復為進行中。`);
      if (result.project && result.milestones) {
        applyMilestonesData(result);
        void fetch(`/api/tasks?projectId=${encodeURIComponent(projectId)}&isCompleted=false`, { cache: "no-store" })
          .then((tRes) => (tRes.ok ? tRes.json() : null))
          .then((tData) => { if (Array.isArray(tData)) setTasks(tData); })
          .catch(() => {});
      } else {
        await refreshMilestonesOnly();
      }
      void queryClient.invalidateQueries({ queryKey: QUERY_KEYS.workbench, refetchType: "none" });
      void queryClient.invalidateQueries({ queryKey: ["dashboard", "manager"], refetchType: "none" });
      void queryClient.invalidateQueries({ queryKey: QUERY_KEYS.viewsData, refetchType: "none" });
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "撤回審核失敗");
    } finally {
      setWithdrawingAudit(false);
    }
  };

  // 完成並推進
  const handleAdvance = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!completionModal) return;
    const isDispatch = completionModal.milestone.stageCode === "4-3" || completionModal.milestone.stageCode === "5-3";
    const isDrawingConfirm = completionModal.milestone.stageCode === "4-5";
    const isSkip = completionModal.skip;
    if (!isSkip && isDispatch && !completionModal.actualDueDate.trim()) {
      toast.error("請設定進場日期");
      return;
    }
    let parsedDispatchInstallDays: number | undefined;
    if (!isSkip && isDispatch) {
      const parsed = parseInstallDaysInput(completionModal.installDays ?? defaultInstallDays);
      if (!parsed.valid) {
        toast.error("安裝天數須為大於等於 1 的整數，不可留白");
        return;
      }
      parsedDispatchInstallDays = parsed.value;
    }
    if (isDrawingConfirm && !completionModal.actualDueDate.trim()) {
      toast.error("請設定預定出貨日期");
      return;
    }
    if (requiresWrapUpNotes(completionModal.milestone.stageCode, isSkip) && !isValidWrapUpNotes(completionModal.notes)) {
      toast.error(WRAP_UP_NOTES_ERROR);
      return;
    }
    setAdvancing(true);
    try {
      const res = await fetch(`/api/projects/${projectId}/milestones`, {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          action: "advance",
          milestoneId: completionModal.milestone.id,
          skip: isSkip,
          actualDueDate: isSkip
            ? undefined
            : isDispatch || isDrawingConfirm
              ? todayDate()
              : completionModal.actualDueDate,
          installationDate: !isSkip && isDispatch ? completionModal.actualDueDate.trim() : undefined,
          installDays: !isSkip && isDispatch ? parsedDispatchInstallDays : undefined,
          shippingDate: isDrawingConfirm ? completionModal.actualDueDate.trim() : undefined,
          notes: completionModal.notes,
        }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || "推進失敗");
      toast.success(
        isSkip
          ? `已略過【${MILESTONE_STAGE_LABELS[completionModal.milestone.stageCode]}】並推進案件進度。`
          : `已完成【${MILESTONE_STAGE_LABELS[completionModal.milestone.stageCode]}】並推進案件進度。`,
      );
      setCompletionModal(null);
      if (data.project && data.milestones) {
        applyMilestonesData(data);
        // 背景非同步更新未完成任務，不卡住 UI
        void fetch(`/api/tasks?projectId=${encodeURIComponent(projectId)}&isCompleted=false`, { cache: "no-store" })
          .then((tRes) => tRes.ok ? tRes.json() : null)
          .then((tData) => { if (Array.isArray(tData)) setTasks(tData); })
          .catch(() => {});
      } else {
        await refreshMilestonesOnly();
      }
      void queryClient.invalidateQueries({ queryKey: QUERY_KEYS.workbench, refetchType: "none" });
      void queryClient.invalidateQueries({ queryKey: ["dashboard", "manager"], refetchType: "none" });
      void queryClient.invalidateQueries({ queryKey: QUERY_KEYS.viewsData, refetchType: "none" });
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "完成推進失敗");
    } finally {
      setAdvancing(false);
    }
  };

  // 一鍵跳轉至指定進度
  const handleJump = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!jumpModal) return;
    {
      const crossesWrapUp = sortedAllMilestones.some(
        (m) =>
          m.status !== "COMPLETED" &&
          m.stageOrder < jumpModal.milestone.stageOrder &&
          requiresWrapUpNotes(m.stageCode),
      );
      if (!jumpModal.skip && crossesWrapUp && !isValidWrapUpNotes(jumpModal.notes)) {
        toast.error(WRAP_UP_NOTES_ERROR);
        return;
      }
    }
    setJumping(true);
    try {
      const res = await fetch(`/api/projects/${projectId}/milestones`, {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          action: "jump",
          milestoneId: jumpModal.milestone.id,
          skip: jumpModal.skip,
          actualDueDate: !jumpModal.skip ? jumpModal.actualDueDate : undefined,
          notes: jumpModal.notes.trim() || undefined,
        }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || "一鍵跳轉失敗");
      toast.success(`已成功跳轉至【${MILESTONE_STAGE_LABELS[jumpModal.milestone.stageCode]}】。`);
      setJumpModal(null);
      if (data.project && data.milestones) {
        applyMilestonesData(data);
        void fetch(`/api/tasks?projectId=${encodeURIComponent(projectId)}&isCompleted=false`, { cache: "no-store" })
          .then((tRes) => tRes.ok ? tRes.json() : null)
          .then((tData) => { if (Array.isArray(tData)) setTasks(tData); })
          .catch(() => {});
      } else {
        await refreshMilestonesOnly();
      }
      void queryClient.invalidateQueries({ queryKey: QUERY_KEYS.workbench, refetchType: "none" });
      void queryClient.invalidateQueries({ queryKey: ["dashboard", "manager"], refetchType: "none" });
      void queryClient.invalidateQueries({ queryKey: QUERY_KEYS.viewsData, refetchType: "none" });
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "一鍵跳轉失敗");
    } finally {
      setJumping(false);
    }
  };

  // 儲存行內編輯
  const handleSaveEdit = async (milestoneId: string) => {
    setSaving(true);
    setEditError("");
    try {
      const targetMilestone = milestones.find((item) => item.id === milestoneId);
      if (
        targetMilestone?.stageCode === "5-1" &&
        (targetMilestone.status === "IN_PROGRESS" || targetMilestone.status === "OVERDUE") &&
        !editForm.plannedDueDate.trim()
      ) {
        setEditError("生產進行中不可清空預定出貨日期");
        setSaving(false);
        return;
      }
      let installDaysUpdate: { installDays?: number } = {};
      if (targetMilestone?.stageCode === "6-1") {
        const parsedDays = parseInstallDaysInput(editForm.installDays);
        if (!parsedDays.valid) {
          setEditError("安裝天數須為大於等於 1 的整數，不可留白");
          setSaving(false);
          return;
        }
        installDaysUpdate = { installDays: parsedDays.value };
      }
      const normalizedPrevAuditAt = targetMilestone?.auditSubmittedAt
        ? (/^\d{4}-\d{2}-\d{2}$/.test(targetMilestone.auditSubmittedAt) ? `${targetMilestone.auditSubmittedAt}T00:00` : targetMilestone.auditSubmittedAt)
        : "";
      const auditAtUpdate =
        targetMilestone && AUDIT_STAGE_CODES.has(targetMilestone.stageCode) && editForm.auditSubmittedAt !== normalizedPrevAuditAt
          ? { auditSubmittedAt: editForm.auditSubmittedAt || null }
          : {};
      const res = await fetch(`/api/projects/${projectId}/milestones`, {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          milestoneId,
          updates: {
            plannedDueDate: editForm.plannedDueDate || null,
            assignedToId: editForm.assignedToId || null,
            priority: editForm.priority,
            notes: editForm.notes,
            ...installDaysUpdate,
            ...auditAtUpdate,
          },
          cascadeShift: canReorderMilestones ? syncCascadeShift : false,
        }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || "儲存失敗");
      setEditingId(null);
      if (data.project && data.milestones) {
        applyMilestonesData(data);
        void fetch(`/api/tasks?projectId=${encodeURIComponent(projectId)}&isCompleted=false`, { cache: "no-store" })
          .then((tRes) => (tRes.ok ? tRes.json() : null))
          .then((tData) => { if (Array.isArray(tData)) setTasks(tData); })
          .catch(() => {});
      } else {
        await refreshMilestonesOnly();
      }
      if (data.message) {
        toast.success(data.message);
      } else {
        toast.success("已儲存進度設定");
      }
      void queryClient.invalidateQueries({ queryKey: QUERY_KEYS.workbench, refetchType: "none" });
      void queryClient.invalidateQueries({ queryKey: ["dashboard", "manager"], refetchType: "none" });
      void queryClient.invalidateQueries({ queryKey: QUERY_KEYS.viewsData, refetchType: "none" });
    } catch (err) {
      setEditError(err instanceof Error ? err.message : "儲存失敗");
    } finally {
      setSaving(false);
    }
  };

  const handleSpecialAdvance = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!specialAdvanceModal) return;
    setAdvancing(true);
    try {
      const res = await fetch(`/api/projects/${projectId}/milestones`, {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          action: "specialAdvance",
          stageCode: specialAdvanceModal.stageCode,
          reason: specialAdvanceModal.reason,
        }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || "推進至額外階段失敗");
      setSpecialAdvanceModal(null);
      setActivePhase("EXTRA");
      if (data.project && data.milestones) {
        applyMilestonesData(data);
      } else {
        await refreshMilestonesOnly();
      }
      void queryClient.invalidateQueries({ queryKey: QUERY_KEYS.workbench, refetchType: "none" });
      void queryClient.invalidateQueries({ queryKey: ["dashboard", "manager"], refetchType: "none" });
      void queryClient.invalidateQueries({ queryKey: QUERY_KEYS.viewsData, refetchType: "none" });
    } catch (err) {
      setSpecialAdvanceError(err instanceof Error ? err.message : "操作失敗");
    } finally {
      setAdvancing(false);
    }
  };

  const [rollingBack, setRollingBack] = useState(false);

  const handleRollback = async (targetMilestone: MilestoneWithLight) => {
    const stageName = MILESTONE_STAGE_LABELS[targetMilestone.stageCode] || "此項目";
    const sortedCheck = [...milestones].sort((a, b) => a.stageOrder - b.stageOrder);
    const hasCompletedProdAfter =
      targetMilestone.stageCode === "4-5" &&
      sortedCheck.some((item) => item.stageCode === "5-1" && item.status === "COMPLETED");
    const confirmMsg = hasCompletedProdAfter
      ? `確定要回退進度至【${stageName}】嗎？\n回退後，「對圖」將恢復為進行中狀態，而「生產」與「出貨」將一併重置為待開始。`
      : `確定要回退進度至【${stageName}】嗎？\n回退後，該項目將恢復為進行中狀態，而後續項目將重置為待開始。`;
    if (!window.confirm(confirmMsg)) {
      return;
    }
    setRollingBack(true);
    try {
      const res = await fetch(`/api/projects/${projectId}/milestones`, {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action: "rollback", milestoneId: targetMilestone.id }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || "回退進度失敗");
      toast.success(`已成功回退進度至【${stageName}】。`);
      if (data.project && data.milestones) {
        applyMilestonesData(data);
        void fetch(`/api/tasks?projectId=${encodeURIComponent(projectId)}&isCompleted=false`, { cache: "no-store" })
          .then((tRes) => tRes.ok ? tRes.json() : null)
          .then((tData) => { if (Array.isArray(tData)) setTasks(tData); })
          .catch(() => {});
      } else {
        await refreshMilestonesOnly();
      }
      void queryClient.invalidateQueries({ queryKey: QUERY_KEYS.workbench, refetchType: "none" });
      void queryClient.invalidateQueries({ queryKey: ["dashboard", "manager"], refetchType: "none" });
      void queryClient.invalidateQueries({ queryKey: QUERY_KEYS.viewsData, refetchType: "none" });
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "回退失敗");
    } finally {
      setRollingBack(false);
    }
  };

  if (loading) {
    return (
      <div className="flex flex-col items-center justify-center min-h-[400px] p-16">
        <RefreshCw className="w-8 h-8 text-emerald-600 animate-spin mb-3" />
        <p className="text-sm text-slate-500 font-medium">載入案場時程資料中...</p>
      </div>
    );
  }

  const isMutatingMilestones =
    reordering || advancing || jumping || rollingBack || saving || submittingAudit || withdrawingAudit || cancellingLost;

  const isProjectLost = project?.currentStage === "LOST";
  const canReviewAudit =
    canManageMilestones || (!!project && currentUserId === project.salesRepId);
  const canRollback = canManageMilestones || (!!project && currentUserId === project.salesRepId);
  const canJumpOrSkip = canManageMilestones || (!!project && currentUserId === project.salesRepId);
  const showJumpColumn = canJumpOrSkip && !isProjectLost && project?.currentStage !== "WRAP_UP" && activePhase !== "EXTRA";

  const sortedAllMilestones = [...milestones].sort((a, b) => a.stageOrder - b.stageOrder);
  const pausedOrders = getPausedScheduleOrders(sortedAllMilestones);
  const completedRegularMilestones = sortedAllMilestones.filter(
    (m) => m.status === "COMPLETED" && !["X-1", "X-2"].includes(m.stageCode),
  );
  const rawLastCompleted = completedRegularMilestones[completedRegularMilestones.length - 1];
  const rollbackTargetMilestone =
    rawLastCompleted?.stageCode === "5-1"
      ? [...completedRegularMilestones].reverse().find((m) => m.stageCode !== "5-1")
      : rawLastCompleted;
  const currentActionableMilestone =
    project?.currentStage === "WRAP_UP"
      ? sortedAllMilestones.find((m) => m.stageCode === "X-1" && m.status !== "COMPLETED")
      : sortedAllMilestones.find((item) => item.status === "IN_PROGRESS" || item.status === "OVERDUE") ||
        sortedAllMilestones.find((item) => item.status !== "COMPLETED");

  // 依大階段分組
  const phaseGroups: Record<MilestonePhaseDTO, MilestoneWithLight[]> = {
    DEVELOP: [],
    REQUIREMENT: [],
    PROPOSAL: [],
    PRE_PROD: [],
    PROD_SHIP: [],
    INSTALL: [],
    CLOSURE: [],
    EXTRA: [],
    CONTACT: [],
    DESIGN: [],
    PRODUCTION: [],
  };

  milestones.forEach((m) => {
    const phase = STAGE_CODE_TO_PHASE[m.stageCode] || (m.phase as MilestonePhaseDTO) || "DEVELOP";
    if (phaseGroups[phase]) phaseGroups[phase].push(m);
  });

  // 各大階段子進度依 stageOrder 排序
  PHASE_ORDER.forEach((phase) => {
    phaseGroups[phase].sort((a, b) => a.stageOrder - b.stageOrder);
  });

  const phaseProgress = (phase: MilestonePhaseDTO) => {
    const ms = phaseGroups[phase];
    if (!ms.length) return 0;
    return Math.round((ms.filter((m) => m.status === "COMPLETED").length / ms.length) * 100);
  };

  return (
    <div className="space-y-6 pb-16">
      {/* 頁首 */}
      <div className="flex items-center justify-between">
        <Link href="/dashboard/workbench" className="inline-flex items-center gap-1.5 text-sm font-semibold text-slate-600 hover:text-slate-900">
          <ArrowLeft className="w-4 h-4" /> 返回案場筆記
        </Link>
        <div className="flex items-center gap-3">
          <label className="text-xs font-bold text-slate-600 flex items-center gap-1.5">
            切換案件：
            <select
              value={projectId}
              onChange={(e) => router.push(`/projects/${e.target.value}/milestones`)}
              className="border rounded px-2.5 py-1 text-xs font-normal"
            >
              {projects.map((item) => (
                <option key={item.id} value={item.id}>{item.projectName}</option>
              ))}
            </select>
          </label>
        </div>
      </div>

      {loadError && (
        <div className="flex items-center justify-between rounded-xl border border-red-200 bg-red-50 px-4 py-3 text-xs font-semibold text-red-700">
          <span className="flex items-center gap-2">
            <AlertCircle className="h-4 w-4 shrink-0" />
            {loadError}
          </span>
          <button
            type="button"
            onClick={() => void fetchData()}
            className="rounded-lg bg-red-600 px-3 py-1 text-white hover:bg-red-700"
          >
            重新載入
          </button>
        </div>
      )}

      {/* 案場標頭資訊 */}
      {project && (
        <section className={`bg-white border rounded-2xl p-5 shadow-sm transition ${isProjectLost ? "border-red-300 bg-red-50/20" : ""}`}>
          <div className="flex flex-wrap items-start justify-between gap-3 border-b pb-4">
            <div>
              <div className="flex items-center gap-2">
                <h1 className="text-2xl font-black text-slate-900">{project.projectName}</h1>
                <SectionHelpButton sectionId="milestones-header" />
                {isProjectLost && (
                  <span className="flex items-center gap-1 bg-red-600 text-white text-xs px-2.5 py-0.5 rounded-full font-bold shadow-sm">
                    <Lock className="w-3 h-3" /> 流標（不可編輯）
                  </span>
                )}
                {project.currentStage === "WRAP_UP" && (
                  <span className="bg-amber-100 text-amber-800 text-xs px-2.5 py-0.5 rounded-full font-bold">
                    收尾
                  </span>
                )}
              </div>
              <p className="mt-1 flex items-center gap-1 text-xs text-slate-500">
                <MapPin className="h-3.5 w-3.5 text-slate-400" />
                {project.siteAddress}
              </p>
            </div>
            <div className="flex items-center gap-2">
              {!isProjectLost && (
                <button
                  type="button"
                  onClick={openEditProjectInfo}
                  className="rounded-lg border border-blue-200 bg-blue-50 px-3 py-1.5 text-xs font-bold text-blue-700 hover:bg-blue-100 flex items-center gap-1 shadow-sm"
                >
                  <Edit3 className="w-3.5 h-3.5" /> 編輯案場資料
                </button>
              )}
              {isProjectLost && canManageMilestones && (
                <button
                  type="button"
                  onClick={handleCancelLost}
                  disabled={cancellingLost}
                  className="rounded-lg border border-emerald-300 bg-emerald-600 px-3 py-1.5 text-xs font-bold text-white hover:bg-emerald-700 shadow-sm transition disabled:opacity-50 flex items-center gap-1"
                >
                  <Unlock className="w-3.5 h-3.5" /> {cancellingLost ? "處理中..." : "取消流標狀態"}
                </button>
              )}
            </div>
          </div>
          <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-4 gap-4 pt-4 text-xs">
            <div><span className="text-slate-400">客戶：</span><span className="font-semibold text-slate-700">{project.customerName}</span></div>
            <div><span className="text-slate-400">客戶類型：</span><span className="font-semibold text-slate-700">{CUSTOMER_TYPE_LABELS[project.customerType] || project.customerType}</span></div>
            <div><span className="text-slate-400">客戶折數：</span><span className="font-semibold text-slate-700">{project.defaultDiscount === 1 ? "牌價" : `${(project.defaultDiscount * 10).toFixed(1)} 折`}</span></div>
            <div><span className="text-slate-400">主責業務：</span><span className="font-semibold text-slate-700">{project.salesRepName || "未指派"}</span></div>
            <div><span className="text-slate-400">案場業助：</span><span className="font-semibold text-slate-700">{project.salesAssistantName || "未指定"}</span></div>
            <div><span className="text-slate-400">進場日：</span><span className="font-semibold text-slate-700">{project.expectedDate?.slice(0, 10) || "未設定"}</span></div>
            <div><span className="text-slate-400">立帳日：</span><span className="font-semibold text-slate-700">{project.billingDate?.slice(0, 10) || "未設定"}</span></div>
            <div><span className="text-slate-400">戶數：</span><span className="font-semibold text-slate-700">{project.unitCount ?? "未填"}{project.unitCount != null ? " 戶" : ""}</span></div>
            <div><span className="text-slate-400">報價：</span><span className="font-semibold text-slate-700">{project.quoteAmount != null ? formatNTD(project.quoteAmount, currencyUnit) : project.totalAmount != null ? formatNTD(project.totalAmount, currencyUnit) : "未填"}</span></div>
            <div><span className="text-slate-400">成本：</span><span className="font-semibold text-slate-700">{project.cost != null ? formatNTD(project.cost, currencyUnit) : "未填"}</span></div>
            <div className="sm:col-span-2 lg:col-span-1"><span className="text-slate-400">現況說明：</span><span className="font-semibold text-slate-700">{project.siteCondition || "未填"}</span></div>
          </div>
        </section>
      )}

      {/* 7 大階段 + 額外階段 Tabs (水平捲動) */}
      <div className="bg-white rounded-2xl border border-slate-200 shadow-sm overflow-hidden">
        <div className="bg-slate-50/70 px-4 py-2 border-b flex items-center justify-between text-xs text-slate-600 font-bold">
          <div className="flex items-center gap-1.5">
            <span>七大階段工程推進導覽</span>
            <SectionHelpButton sectionId="milestones-phases" />
          </div>
          {/* 附圖紅圈處：後續日期同步平移 */}
          <div className="flex items-center">
            {canReorderMilestones ? (
              <label
                className="inline-flex items-center gap-1.5 cursor-pointer select-none rounded px-2 py-0.5 text-slate-700 hover:text-blue-700 hover:bg-slate-200/50 transition"
                title="勾選後，手動修改任一進度預定完成日，將以該項目調整前後的天數差，同步平移其後所有未完成進度的預定完成日"
              >
                <input
                  type="checkbox"
                  checked={syncCascadeShift}
                  onChange={(e) => setSyncCascadeShift(e.target.checked)}
                  className="h-3.5 w-3.5 rounded border-slate-300 text-blue-600 focus:ring-blue-500 cursor-pointer"
                />
                <span className="font-semibold text-xs text-slate-700">後續日期同步平移</span>
              </label>
            ) : (
              <div
                className="inline-flex items-center gap-1.5 text-slate-400 cursor-not-allowed select-none px-2 py-0.5"
                title="需具備［里程碑項目內容順序變更/日期平移］權限"
              >
                <input
                  type="checkbox"
                  disabled
                  className="h-3.5 w-3.5 rounded border-slate-200 text-slate-300 cursor-not-allowed"
                />
                <span className="text-xs text-slate-400">後續日期同步平移</span>
              </div>
            )}
          </div>
        </div>
        <div className="flex border-b border-slate-200 overflow-x-auto no-scrollbar">
          {PHASE_ORDER.map((phase) => {
            const progress = phaseProgress(phase);
            const count = phaseGroups[phase].length;
            const hasOverdue = !isProjectLost && phaseGroups[phase].some((m) => m.status === "OVERDUE" || m.trafficLight?.color === "RED");
            const hasInProgress = !isProjectLost && phaseGroups[phase].some((m) => m.status === "IN_PROGRESS");
            const isActiveTab = activePhase === phase;

            return (
              <button
                key={phase}
                type="button"
                onClick={() => setActivePhase(phase)}
                className={`min-w-[140px] flex-1 px-3 py-3 text-xs font-bold text-left transition border-b-2 shrink-0 ${
                  isActiveTab
                    ? "border-blue-600 bg-blue-50/70 text-blue-900"
                    : "border-transparent text-slate-600 hover:bg-slate-50"
                }`}
              >
                <div className="flex items-center justify-between mb-1.5">
                  <span className="truncate">{PHASE_LABELS[phase]?.split("：")[1] || PHASE_LABELS[phase]}</span>
                  {hasOverdue ? (
                    <span className="text-red-600 text-[10px] font-black" title="該階段有逾期或已到期項目">🔴</span>
                  ) : hasInProgress ? (
                    <span className="status-dot-inprogress text-[11px] font-black inline-flex items-center leading-none" style={{ color: "#0284c7" }} title="進行中項目（藍色燈號）">●</span>
                  ) : progress === 100 && count > 0 ? (
                    <span className="text-emerald-600 text-[10px] font-bold" title="該階段子進度已全數完成">✓</span>
                  ) : null}
                </div>
                <div className="w-full h-1 bg-slate-100 rounded-full overflow-hidden">
                  <div
                    style={{ width: `${progress}%` }}
                    className={`h-full rounded-full transition-all ${!isProjectLost && hasOverdue ? "bg-red-500" : "bg-blue-600"}`}
                  />
                </div>
                <p className="text-[10px] text-slate-400 mt-1">{progress}% ({count}項)</p>
              </button>
            );
          })}
        </div>

        {/* 當前大階段之子進度列表 */}
        <div className="p-5">
          <div className="flex items-center justify-between mb-4">
            <h2 className="text-sm font-bold text-slate-800 flex items-center gap-2">
              <span>{PHASE_LABELS[activePhase]}</span>
              <SectionHelpButton sectionId="milestones-cards" />
            </h2>
            <span className="text-xs text-slate-400">
              {reordering ? "正在儲存排序..." : "拖曳圖卡可即時預覽調整未開始子進度順序"}
            </span>
          </div>

          {/* 額外階段：流標操作 */}
          {activePhase === "EXTRA" && (
            <div className="mb-5 rounded-xl border border-slate-200 bg-slate-50 p-4">
              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                <div>
                  <h3 className="text-sm font-bold text-slate-800">流標階段操作</h3>
                  <p className="text-xs text-slate-500 mt-0.5">
                    {isProjectLost
                      ? "此案件目前處於流標狀態，所有里程碑進度與時程已停止計算。"
                      : "案場若未能成案需終止，可在此切換階段為流標。"}
                  </p>
                </div>
                <div className="flex items-center gap-2 shrink-0">
                  {isProjectLost && canManageMilestones && (
                    <button
                      type="button"
                      onClick={handleCancelLost}
                      disabled={cancellingLost}
                      className="rounded-lg border border-emerald-300 bg-emerald-600 px-3.5 py-2 text-xs font-bold text-white hover:bg-emerald-700 shadow-sm transition disabled:opacity-50 flex items-center gap-1.5"
                    >
                      <Unlock className="w-3.5 h-3.5" />
                      {cancellingLost ? "處理中..." : "取消流標狀態"}
                    </button>
                  )}
                  {!isProjectLost && (
                    <button
                      type="button"
                      onClick={() => {
                        setSpecialAdvanceError("");
                        setSpecialAdvanceModal({ stageCode: "X-2", stageName: "流標", reason: "" });
                      }}
                      className="rounded-lg border border-red-300 bg-red-600 hover:bg-red-700 text-white px-3.5 py-2 text-xs font-bold shadow-sm transition flex items-center gap-1.5"
                    >
                      <AlertTriangle className="w-3.5 h-3.5" />
                      流標
                    </button>
                  )}
                </div>
              </div>
            </div>
          )}

          <div className="space-y-3">
            {phaseGroups[activePhase].map((m) => {
              const isEditing = editingId === m.id;
              const isSubsequent = computeIsSubsequentToPaused(m, pausedOrders);
              const isPaused = !isProjectLost && m.status !== "COMPLETED" && (!m.plannedDueDate || m.trafficLight?.label === "需追蹤") && !isSubsequent;
              const isSkipped = isMilestoneSkipped(m);
              const isAuditStage = AUDIT_STAGE_CODES.has(m.stageCode);
              const isAuditSubmitted = m.auditSubmitted === true;
              const isDueToday = !isProjectLost && !isSubsequent && m.trafficLight?.label === "已到期";
              const isOverdue = !isProjectLost && !isSubsequent && (m.status === "OVERDUE" || m.trafficLight?.label?.startsWith("逾"));
              const isCurrentActionable = currentActionableMilestone?.id === m.id;
              const isActive = isCurrentActionable && m.status !== "COMPLETED" && !isSubsequent;
              const isQuoteStage = QUOTE_STAGE_CODES.has(m.stageCode);
              const isAutoTransitionStage = isAutoTransitionStageCode(m.stageCode);
              const isOrderLocked = LOCKED_ORDER_STAGE_CODES.has(m.stageCode);
              const isExpanded = !!expandedRecords[m.id];
              const records = recordsMap[m.id] || [];
              const canDrag = canReorderMilestones && !isProjectLost && !isEditing && !isMutatingMilestones && m.status === "PENDING" && !isOrderLocked;
              const isBeingDragged = draggedMilestoneId === m.id;
              const isDragOver = dragOverMilestoneId === m.id && draggedMilestoneId !== m.id;
              const canJumpToThis =
                showJumpColumn &&
                m.status === "PENDING" &&
                isJumpableStageCode(m.stageCode) &&
                Boolean(currentActionableMilestone) &&
                m.stageOrder > (currentActionableMilestone?.stageOrder ?? 0);

              return (
                <div key={m.id} className={canJumpToThis ? "flex items-center gap-2.5" : ""}>
                <div
                  draggable={canDrag}
                  onDragStart={(event) => {
                    if (!canDrag) return;
                    handleDragStartItem(event, m.id);
                  }}
                  onDragOver={(event) => {
                    if (canDrag && draggedMilestoneId && m.status === "PENDING") {
                      handleDragOverItem(event, m.id);
                    }
                  }}
                  onDragLeave={() => {
                    if (dragOverMilestoneId === m.id) {
                      setDragOverMilestoneId(null);
                    }
                  }}
                  onDrop={(event) => {
                    if (canDrag) {
                      void handleDropItem(event, m.id);
                    }
                  }}
                  onDragEnd={handleDragEndItem}
                  className={`${canJumpToThis ? "flex-1 min-w-0 " : ""}rounded-xl border p-4 transition-all duration-150 ${
                    isDragOver
                      ? "ring-2 ring-blue-500 border-blue-400 bg-blue-50/50 scale-[1.01]"
                      : isBeingDragged
                        ? "opacity-40 scale-[0.98] border-dashed border-blue-400 bg-slate-50"
                        : isProjectLost
                          ? "border-slate-200 bg-slate-50/80 opacity-75"
                          : isOverdue || isDueToday
                            ? "border-red-200 bg-red-50/30"
                            : isPaused
                              ? "border-slate-300 bg-slate-50/50"
                              : isActive || m.status === "IN_PROGRESS"
                                ? "border-blue-200 bg-blue-50/20 shadow-xs"
                                : m.status === "COMPLETED"
                                  ? "border-emerald-100 bg-emerald-50/10"
                                  : "border-slate-200 bg-white"
                  }`}
                >
                  {isEditing && !isProjectLost ? (
                    // 行內編輯
                    <div className="space-y-3">
                      <div className="flex justify-between items-center font-bold text-sm">
                        <span className="flex items-center gap-1.5 flex-wrap">
                          <span>編輯進度 — {MILESTONE_STAGE_LABELS[m.stageCode]}</span>
                          {MILESTONE_STAGE_HINTS[m.stageCode] && (
                            <span className="text-xs font-semibold text-amber-700 bg-amber-50 border border-amber-200 px-2 py-0.5 rounded-md flex items-center gap-1">
                              <span>💡</span>
                              <span>{MILESTONE_STAGE_HINTS[m.stageCode]}</span>
                            </span>
                          )}
                        </span>
                        <button type="button" onClick={() => setEditingId(null)} className="text-slate-400 hover:text-slate-600">
                          <X className="w-4 h-4" />
                        </button>
                      </div>
                      <div className={`grid grid-cols-1 gap-3 text-xs ${m.stageCode === "6-1" ? "sm:grid-cols-4" : "sm:grid-cols-3"}`}>
                        <div>
                          <label className="block text-slate-600 mb-1 font-semibold">
                            {getMilestonePlannedDateLabel(m.stageCode, "input")}
                            {m.stageCode === "5-1" && (m.status === "IN_PROGRESS" || m.status === "OVERDUE") && (
                              <span className="text-red-500 ml-0.5">*</span>
                            )}
                          </label>
                          <input
                            type="date"
                            required={m.stageCode === "5-1" && (m.status === "IN_PROGRESS" || m.status === "OVERDUE")}
                            value={editForm.plannedDueDate}
                            onChange={(e) => setEditForm({ ...editForm, plannedDueDate: e.target.value })}
                            className="w-full border rounded p-1.5"
                          />
                          {m.stageCode === "6-1" ? (
                            <p className={`mt-1 text-[11px] font-semibold ${canReorderMilestones && syncCascadeShift ? "text-blue-600" : "text-slate-500"}`}>
                              {canReorderMilestones && syncCascadeShift
                                ? "ℹ️ 依「進場日期 ＋ 安裝天數」推算完工，並同步重算後續安裝項目"
                                : "ℹ️ 未勾選［後續日期同步平移］，僅更新進場安裝自身完工基準"}
                            </p>
                          ) : m.stageCode === "7-1" ? (
                            <p className={`mt-1 text-[11px] font-semibold ${canReorderMilestones && syncCascadeShift ? "text-blue-600" : "text-slate-500"}`}>
                              {canReorderMilestones && syncCascadeShift
                                ? "ℹ️ 已納入安裝段［後續日期同步平移］連動範圍"
                                : "ℹ️ 勾選［後續日期同步平移］時可隨安裝進度連動平移"}
                            </p>
                          ) : isClosureStageCode(m.stageCode) ? (
                            <p className="mt-1 text-[11px] text-slate-500 font-semibold">
                              ℹ️ ［立帳/結案］不參與等天數平移（7-2 立帳日可由 6-5 自動設定或手動微調）
                            </p>
                          ) : canReorderMilestones && syncCascadeShift ? (
                            <p className="mt-1 text-[11px] text-blue-600 font-semibold">
                              ℹ️ 已啟用［後續日期同步平移］
                            </p>
                          ) : null}
                        </div>
                        {m.stageCode === "6-1" && (
                          <div>
                            <label className="block text-slate-600 mb-1 font-semibold">
                              安裝天數 <span className="text-red-500">*</span>
                            </label>
                            <input
                              type="text"
                              inputMode="numeric"
                              pattern="[0-9]*"
                              required
                              placeholder={defaultInstallDays}
                              value={editForm.installDays}
                              onChange={(e) => setEditForm({ ...editForm, installDays: e.target.value.replace(/[^\d]/g, "") })}
                              className="w-full border rounded p-1.5 text-right tabular-nums"
                            />
                          </div>
                        )}
                        <div>
                          <label className="block text-slate-600 mb-1 font-semibold">負責人員</label>
                          <select
                            value={editForm.assignedToId}
                            onChange={(e) => setEditForm({ ...editForm, assignedToId: e.target.value })}
                            className="w-full border rounded p-1.5"
                          >
                            <option value="">未指定</option>
                            {assignees.map((u) => (
                              <option key={u.id} value={u.id}>{u.name} ({u.role})</option>
                            ))}
                          </select>
                        </div>
                        <div>
                          <label className="block text-slate-600 mb-1 font-semibold">優先度</label>
                          <select
                            value={editForm.priority}
                            onChange={(e) => setEditForm({ ...editForm, priority: e.target.value as any })}
                            className="w-full border rounded p-1.5"
                          >
                            <option value="HIGH">高</option>
                            <option value="MEDIUM">中</option>
                            <option value="LOW">低</option>
                          </select>
                        </div>
                      </div>
                      <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                        <div>
                          <label className="block text-slate-600 mb-1 font-semibold text-xs">備註說明</label>
                          <input
                            type="text"
                            value={editForm.notes}
                            onChange={(e) => setEditForm({ ...editForm, notes: e.target.value })}
                            className="w-full border rounded p-1.5 text-xs"
                            placeholder="例如：需再跟設計師確認線條"
                          />
                        </div>
                        {isAuditStage && (isAuditSubmitted || Boolean(m.auditSubmittedAt)) && (
                          <div>
                            <label className="block text-slate-600 mb-1 font-semibold text-xs">實際提交審核時間</label>
                            <input
                              type="date"
                              value={editForm.auditSubmittedAt.slice(0, 10)}
                              onChange={(e) => setEditForm({ ...editForm, auditSubmittedAt: e.target.value })}
                              className="w-full border rounded p-1.5 text-xs"
                            />
                          </div>
                        )}
                      </div>
                      {editError && <p className="text-xs text-red-600 font-semibold">{editError}</p>}
                      <div className="flex justify-end gap-2 pt-2">
                        <button type="button" onClick={() => setEditingId(null)} className="px-3 py-1.5 bg-slate-200 text-xs rounded font-semibold">取消</button>
                        <button type="button" onClick={() => handleSaveEdit(m.id)} disabled={saving} className="px-4 py-1.5 bg-blue-600 text-white text-xs rounded font-bold">
                          {saving ? "儲存中..." : "儲存設定"}
                        </button>
                      </div>
                    </div>
                  ) : (
                    // 正常顯示卡片
                    <div>
                      <div className="flex items-start justify-between gap-3">
                        <div className="flex items-start gap-3">
                          {!isProjectLost && (
                            canDrag ? (
                              <span title="拖曳調整未開始進度順序">
                                <GripVertical
                                  className="mt-0.5 h-4 w-4 shrink-0 cursor-grab text-slate-400 hover:text-slate-600 active:cursor-grabbing"
                                  aria-label="拖曳調整順序"
                                />
                              </span>
                            ) : (
                              <span title={!canReorderMilestones ? "您沒有拖曳變更進度順序的權限" : m.status === "COMPLETED" ? "已完成進度已鎖定工序" : isOrderLocked ? "固定銜接工序不可調整順序" : "進行中進度不可調整順序"}>
                                <Lock
                                  className="mt-0.5 h-3.5 w-3.5 shrink-0 text-slate-300"
                                  aria-label="工序已鎖定"
                                />
                              </span>
                            )
                          )}

                          <div>
                            <div className="flex flex-wrap items-center gap-2">
                              <span className="font-bold text-sm text-slate-900">
                                {MILESTONE_STAGE_LABELS[m.stageCode]}
                              </span>
                              {MILESTONE_STAGE_HINTS[m.stageCode] && (
                                <span className="text-xs font-semibold text-amber-700 bg-amber-50 border border-amber-200 px-2 py-0.5 rounded-md flex items-center gap-1 shadow-sm">
                                  <span>💡</span>
                                  <span>{MILESTONE_STAGE_HINTS[m.stageCode]}</span>
                                </span>
                              )}
                              {!isSubsequent && (
                                <span className={`text-[10px] px-2 py-0.5 rounded-full font-bold ${
                                  isProjectLost
                                    ? m.status === "COMPLETED"
                                      ? `${STATUS_MAP.COMPLETED.bg} ${STATUS_MAP.COMPLETED.text}`
                                      : `${STATUS_MAP.PENDING.bg} ${STATUS_MAP.PENDING.text}`
                                    : isSkipped
                                      ? "bg-slate-200/80 text-slate-700"
                                      : isPaused
                                        ? "bg-slate-100 text-slate-700 border border-slate-300"
                                        : `${STATUS_MAP[m.status].bg} ${STATUS_MAP[m.status].text}`
                                }`}>
                                  {isProjectLost
                                    ? m.status === "COMPLETED" ? "已完成" : "未進行"
                                    : isSkipped
                                      ? "已略過"
                                      : isPaused
                                        ? "需追蹤"
                                        : STATUS_MAP[m.status].label}
                                </span>
                              )}
                              {isAuditStage && !isProjectLost && !isSubsequent && (
                                <span className="text-[10px] bg-purple-100 text-purple-700 px-2 py-0.5 rounded-full font-bold">
                                  {isAuditSubmitted ? "等待審核" : "需審核"}
                                </span>
                              )}
                              {isAutoTransitionStage && m.status !== "COMPLETED" && !isProjectLost && !isSubsequent && (
                                <span className="text-[10px] bg-sky-100 text-sky-700 border border-sky-200 px-2 py-0.5 rounded-full font-bold">
                                  到期自動轉入出貨
                                </span>
                              )}
                              {!isProjectLost && !isSubsequent && m.trafficLight?.color === "RED" && (
                                <span className="text-[10px] text-red-600 font-black">● {m.trafficLight.label}</span>
                              )}
                              {!isProjectLost && !isSubsequent && m.trafficLight?.color === "YELLOW" && (
                                <span className="text-[10px] text-amber-600 font-bold">● {m.trafficLight.label}</span>
                              )}
                              {!isProjectLost && !isSubsequent && isPaused && (
                                <span className="text-[10px] bg-slate-100 text-slate-700 border border-slate-200 px-2 py-0.5 rounded-full font-bold">● 需追蹤</span>
                              )}
                            </div>

                            <div className="flex flex-wrap items-center gap-3 text-xs text-slate-500 mt-1.5">
                              <span>負責人：<b className="text-slate-700">{m.assignedToName || "未指派"}</b></span>
                              {!isSubsequent && (
                                m.stageCode === "6-1" && m.installDays != null ? (
                                  <>
                                    <span>進場日期：<b>{project?.expectedDate?.slice(0, 10) || "未設定"}</b></span>
                                    <span>安裝天數：<b>{m.installDays} 天</b></span>
                                    <span>預定完工：<b>{m.plannedDueDate || (isPaused ? "需追蹤" : "未設定")}</b></span>
                                  </>
                                ) : (
                                  <span>{getMilestonePlannedDateLabel(m.stageCode, "short")}：<b>{m.plannedDueDate || (isPaused ? "需追蹤" : "未設定")}</b></span>
                                )
                              )}
                              {isAuditStage && m.auditSubmittedAt && (
                                <span className="text-purple-700">實際提交審核：<b>{formatAuditSubmittedAt(m.auditSubmittedAt)}</b></span>
                              )}
                              {isSkipped ? (
                                <span className="text-slate-600 font-semibold">已略過</span>
                              ) : (
                                m.actualDueDate && <span className="text-emerald-700">實際完成：<b>{m.actualDueDate}</b></span>
                              )}
                              {m.notes && <span className="italic text-slate-400">({m.notes})</span>}
                            </div>
                          </div>
                        </div>

                        {/* 按鈕組 */}
                        <div className="flex items-center gap-2 shrink-0">
                          {isActive && !isProjectLost && isAuditStage && !isAuditSubmitted && (currentUserId === m.assignedToId || canReviewAudit) && (
                            <button
                              type="button"
                              disabled={isMutatingMilestones}
                              onClick={() => setSubmitAuditModal({
                                milestone: m,
                                auditSubmittedAt: m.auditSubmittedAt
                                  ? (/^\d{4}-\d{2}-\d{2}$/.test(m.auditSubmittedAt) ? `${m.auditSubmittedAt}T00:00` : m.auditSubmittedAt)
                                  : getTaiwanDateString(),
                                notes: currentUserId !== m.assignedToId ? `[主管/主責代送審] ` : "",
                              })}
                              className="h-7 px-2.5 flex items-center justify-center gap-1 text-xs font-bold rounded bg-purple-600 text-white hover:bg-purple-700 shadow-sm transition disabled:opacity-50"
                            >
                              <Send className="w-3 h-3" /> {currentUserId === m.assignedToId ? "提交審核" : "代送審核"}
                            </button>
                          )}

                          {/* [撤回審核]：審核進行中時，提交者、進度負責人或主管/主責業務可執行撤回 */}
                          {isActive && !isProjectLost && isAuditStage && isAuditSubmitted && (currentUserId === m.assignedToId || canReviewAudit) && (
                            <button
                              type="button"
                              onClick={() => handleWithdrawAudit(m)}
                              disabled={isMutatingMilestones}
                              className="h-7 px-2.5 flex items-center justify-center gap-1 text-xs font-bold rounded bg-amber-600 hover:bg-amber-700 text-white shadow-xs transition disabled:opacity-50"
                              title={currentUserId === m.assignedToId ? "撤回提交的審核" : "退回/撤回此審核"}
                            >
                              <Undo2 className="w-3 h-3" /> {withdrawingAudit ? "撤回中..." : (currentUserId === m.assignedToId ? "撤回審核" : "退回/撤回")}
                            </button>
                          )}

                          {/* [進度完成] 移至 [歷次紀錄] 左側（5-1 生產無手動完成與略過按鈕） */}
                          {isActive && !isProjectLost && !isAutoTransitionStage && (
                            (!isAuditStage || (isAuditSubmitted && canReviewAudit)) ? (
                              <button
                                type="button"
                                disabled={isMutatingMilestones}
                                onClick={() => {
                                  const isDispatch = m.stageCode === "4-3" || m.stageCode === "5-3";
                                  const isDrawingConfirm = m.stageCode === "4-5";
                                  setCompletionModal({
                                    milestone: m,
                                    actualDueDate: isDispatch || isDrawingConfirm ? "" : todayDate(),
                                    installDays: isDispatch && project?.installDays != null
                                      ? String(project.installDays)
                                      : undefined,
                                    notes: "",
                                    skip: false,
                                  });
                                }}
                                className="h-7 px-2.5 flex items-center justify-center gap-1 text-xs font-bold rounded bg-blue-600 text-white hover:bg-blue-700 shadow-sm transition disabled:opacity-50"
                              >
                                <Sparkles className="w-3 h-3" /> {isAuditStage ? "審核完成" : "進度完成"}
                              </button>
                            ) : (
                              canJumpOrSkip && isSkippableStageCode(m.stageCode) && (
                                <button
                                  type="button"
                                  disabled={isMutatingMilestones}
                                  onClick={() => setCompletionModal({ milestone: m, actualDueDate: m.stageCode === "4-5" ? "" : todayDate(), notes: "", skip: true })}
                                  className="h-7 px-2.5 flex items-center justify-center gap-1 text-xs font-bold rounded bg-slate-600 text-white hover:bg-slate-700 shadow-sm transition disabled:opacity-50"
                                >
                                  此項略過
                                </button>
                              )
                            )
                          )}

                          {/* [回退至此] 同 [進度完成] 位置，移至 [歷次紀錄] 左側（5-1 生產無回退鈕，出貨進行中時改由對圖顯示回退） */}
                          {canRollback && !isProjectLost && !isAutoTransitionStage && rollbackTargetMilestone?.id === m.id && (
                            <button
                              type="button"
                              onClick={() => handleRollback(m)}
                              disabled={isMutatingMilestones}
                              className="h-7 px-2.5 flex items-center justify-center gap-1 text-xs font-bold rounded bg-amber-50 hover:bg-amber-100 text-amber-800 border border-amber-200 shadow-xs transition disabled:opacity-50"
                              title="將進度回退至此項目"
                            >
                              <RotateCcw className="w-3 h-3 text-amber-600" /> {rollingBack ? "回退中..." : "回退至此"}
                            </button>
                          )}

                          {/* [連工帶料估價單] 僅限 3-2 報價單，不混入 7-1 加減帳 */}
                          {m.stageCode === "3-2" && (
                            <Link
                              href={`/projects/${projectId}/quotes`}
                              className="h-7 px-2.5 flex items-center justify-center gap-1 text-xs font-bold rounded bg-indigo-50 hover:bg-indigo-100 text-indigo-700 border border-indigo-200 transition"
                              title="開啟拖曳式連工帶料估價單"
                            >
                              <FileText className="w-3 h-3" /> 估價單
                            </Link>
                          )}

                          {/* [歷次紀錄] 移至 [編輯時程與負責人] 左側 */}
                          <button
                            type="button"
                            onClick={() => toggleRecords(m.id)}
                            className="h-7 px-2.5 flex items-center justify-center gap-1 text-xs font-semibold rounded bg-slate-100 hover:bg-slate-200 text-slate-700 border border-slate-200 transition"
                            title="展開/收合多次執行紀錄"
                          >
                            <Plus className="w-3 h-3 text-blue-600" />
                            歷次紀錄
                            {isExpanded ? <ChevronDown className="w-3 h-3" /> : <ChevronRight className="w-3 h-3" />}
                          </button>

                          {/* [編輯時程與負責人] */}
                          {canEditMilestones && !isProjectLost && m.status !== "COMPLETED" && (
                            <button
                              type="button"
                              disabled={isMutatingMilestones}
                              onClick={() => {
                                setEditingId(m.id);
                                setEditForm({
                                  plannedDueDate:
                                    m.stageCode === "6-1"
                                      ? (project?.expectedDate ? project.expectedDate.slice(0, 10) : m.plannedDueDate || "")
                                      : (m.plannedDueDate || ""),
                                  installDays:
                                    m.stageCode === "6-1"
                                      ? (m.installDays != null ? String(m.installDays) : defaultInstallDays)
                                      : "",
                                  assignedToId: m.assignedToId || "",
                                  priority: (m.priority as any) || "MEDIUM",
                                  notes: m.notes || "",
                                  auditSubmittedAt: m.auditSubmittedAt
                                    ? (/^\d{4}-\d{2}-\d{2}$/.test(m.auditSubmittedAt) ? `${m.auditSubmittedAt}T00:00` : m.auditSubmittedAt)
                                    : "",
                                });
                              }}
                              className="h-7 w-7 flex items-center justify-center text-slate-400 hover:text-slate-800 rounded hover:bg-slate-100 border border-transparent hover:border-slate-200 transition disabled:opacity-50"
                              title="編輯時程與負責人"
                            >
                              <Edit3 className="w-3.5 h-3.5" />
                            </button>
                          )}
                        </div>
                      </div>

                      {/* [+] 多次紀錄展開折疊面板 */}
                      {isExpanded && (
                        <div className="mt-3 pt-3 border-t border-slate-100 bg-slate-50/60 p-3 rounded-lg">
                          <div className="flex items-center justify-between mb-2">
                            <span className="text-xs font-bold text-slate-700">歷次執行紀錄 / 追加填報</span>
                            {!isProjectLost && !newRecordForm && (
                              <button
                                type="button"
                                onClick={() => setNewRecordForm({ milestoneId: m.id, plannedDueDate: todayDate(), actualDueDate: "", amount: "", notes: "", assignedToId: m.assignedToId || "" })}
                                className="flex items-center gap-1 text-[11px] font-bold text-blue-600 hover:text-blue-800"
                              >
                                <Plus className="w-3.5 h-3.5" /> 新增一筆紀錄
                              </button>
                            )}
                          </div>

                          {/* 記錄列表 */}
                          <div className="space-y-1.5">
                            {records.map((r, rIdx) => (
                              <div key={r.id} className="flex items-center justify-between bg-white px-3 py-1.5 rounded border text-xs">
                                <div className="flex items-center gap-3">
                                  <span className="font-bold text-slate-500">#{rIdx + 1}</span>
                                  {r.assignedToName && <span className="font-semibold text-blue-700">👤 {r.assignedToName}</span>}
                                  {r.plannedDueDate && <span>{m.stageCode === "6-1" ? "進場：" : m.stageCode === "5-1" ? "預定出貨：" : "預定："}{r.plannedDueDate}</span>}
                                  {r.actualDueDate ? (
                                    <span className="text-emerald-700 font-semibold">實際：{r.actualDueDate}</span>
                                  ) : (
                                    <span className="text-slate-400">尚未完成</span>
                                  )}
                                  {isQuoteStage && r.amount != null && <span>報價：{formatNTD(r.amount, currencyUnit)}</span>}
                                  {r.notes && <span className="text-slate-600 italic">備註：{r.notes}</span>}
                                </div>
                                {!isProjectLost && (
                                  <button
                                    type="button"
                                    onClick={() => handleDeleteRecord(m.id, r.id)}
                                    className="text-red-500 hover:text-red-700 p-1"
                                    title="刪除此筆記錄"
                                  >
                                    <Trash2 className="w-3.5 h-3.5" />
                                  </button>
                                )}
                              </div>
                            ))}
                            {records.length === 0 && !newRecordForm && (
                              <p className="text-slate-400 text-xs italic py-1">目前尚無自訂歷次紀錄，可點擊上方按鈕新增。</p>
                            )}
                          </div>

                          {/* 行內新增紀錄表單 */}
                          {newRecordForm && newRecordForm.milestoneId === m.id && (
                            <form onSubmit={handleAddRecord} className="mt-3 p-2.5 bg-blue-50/50 border border-blue-200 rounded-lg space-y-2 text-xs">
                              <div className="font-bold text-blue-900">填寫新紀錄</div>
                              <div className={`grid grid-cols-2 gap-2 ${isQuoteStage ? "sm:grid-cols-5" : isAutoTransitionStage ? "sm:grid-cols-3" : "sm:grid-cols-4"}`}>
                                <div>
                                  <label className="block text-slate-600 mb-0.5">負責人員</label>
                                  <select
                                    value={newRecordForm.assignedToId}
                                    onChange={(e) => setNewRecordForm({ ...newRecordForm, assignedToId: e.target.value })}
                                    className="w-full border rounded p-1 bg-white"
                                  >
                                    <option value="">未指定</option>
                                    {assignees.map((u) => (
                                      <option key={u.id} value={u.id}>
                                        {u.name}
                                      </option>
                                    ))}
                                  </select>
                                </div>
                                <div>
                                  <label className="block text-slate-600 mb-0.5">
                                    {getMilestonePlannedDateLabel(m.stageCode, "input")}
                                  </label>
                                  <input
                                    type="date"
                                    value={newRecordForm.plannedDueDate}
                                    onChange={(e) => setNewRecordForm({ ...newRecordForm, plannedDueDate: e.target.value })}
                                    className="w-full border rounded p-1"
                                  />
                                </div>
                                {!isAutoTransitionStage && (
                                  <div>
                                    <label className="block text-slate-600 mb-0.5">實際完成日</label>
                                    <input
                                      type="date"
                                      value={newRecordForm.actualDueDate}
                                      onChange={(e) => setNewRecordForm({ ...newRecordForm, actualDueDate: e.target.value })}
                                      className="w-full border rounded p-1"
                                    />
                                  </div>
                                )}
                                {isQuoteStage && (
                                  <div>
                                    <label className="block text-slate-600 mb-0.5">報價</label>
                                    <input
                                      type="number"
                                      placeholder="可選填"
                                      value={newRecordForm.amount}
                                      onChange={(e) => setNewRecordForm({ ...newRecordForm, amount: e.target.value })}
                                      className="w-full border rounded p-1"
                                    />
                                  </div>
                                )}
                                <div>
                                  <label className="block text-slate-600 mb-0.5">備註說明</label>
                                  <input
                                    type="text"
                                    placeholder="如：第2次丈量、追加報價"
                                    value={newRecordForm.notes}
                                    onChange={(e) => setNewRecordForm({ ...newRecordForm, notes: e.target.value })}
                                    className="w-full border rounded p-1"
                                  />
                                </div>
                              </div>
                              <div className="flex justify-end gap-2 pt-1">
                                <button type="button" onClick={() => setNewRecordForm(null)} className="px-2.5 py-1 bg-slate-200 rounded">取消</button>
                                <button type="submit" disabled={savingRecord} className="px-3 py-1 bg-blue-600 text-white font-bold rounded">
                                  {savingRecord ? "儲存中..." : "確認新增"}
                                </button>
                              </div>
                            </form>
                          )}
                        </div>
                      )}
                    </div>
                  )}
                </div>
                {canJumpToThis && (
                  <button
                    type="button"
                    disabled={isMutatingMilestones}
                    onClick={() => {
                      const crossesNonSkippable = sortedAllMilestones.some(
                        (item) => item.status !== "COMPLETED" && item.stageOrder < m.stageOrder && !isSkippableStageCode(item.stageCode),
                      );
                      setJumpModal({ milestone: m, skip: !crossesNonSkippable, actualDueDate: todayDate(), notes: "" });
                    }}
                    className="w-12 shrink-0 py-2 px-1.5 flex flex-col items-center justify-center leading-tight text-xs font-bold rounded-lg border border-indigo-200 bg-indigo-50 text-indigo-700 hover:bg-indigo-600 hover:text-white hover:border-indigo-600 shadow-xs transition disabled:opacity-50"
                    title={`一鍵跳轉至【${MILESTONE_STAGE_LABELS[m.stageCode]}】`}
                  >
                    <span>跳轉</span>
                    <span>至此</span>
                  </button>
                )}
                </div>
              );
            })}
            {phaseGroups[activePhase].length === 0 && (
              <p className="text-center text-slate-400 py-8 text-xs">此階段尚無子進度設定</p>
            )}
          </div>
        </div>
      </div>

      <section className="overflow-hidden rounded-2xl border bg-white shadow-sm">
        <div className="flex items-center gap-2 border-b bg-slate-50 px-5 py-4">
          <CheckCircle2 className="h-5 w-5 text-emerald-600" />
          <h2 className="text-sm font-bold text-slate-800">已完成待辦備查</h2>
          <SectionHelpButton sectionId="milestones-completed-tasks" />
        </div>
        {completedTasks.length ? (
          <div className="divide-y">
            {completedTasks.map((task) => (
              <div key={task.id} className="grid gap-2 px-5 py-3 text-xs sm:grid-cols-[minmax(0,1fr)_auto_auto] sm:items-center">
                <div>
                  <p className="font-semibold text-slate-800">{task.subject}</p>
                  <p className="mt-1 text-slate-500">
                    負責人：{task.assignedToName || "—"}
                    {task.milestoneId ? " · 里程碑待辦" : ""}
                    {task.resultNotes ? ` · 備註：${task.resultNotes}` : ""}
                  </p>
                </div>
                <span className="text-slate-500">到期：{task.dueDatetime.slice(0, 10)}</span>
                <span className="font-semibold text-emerald-700">完成：{task.completedAt?.slice(0, 10) || "—"}</span>
              </div>
            ))}
          </div>
        ) : (
          <p className="px-5 py-8 text-center text-xs text-slate-400">目前沒有已完成待辦</p>
        )}
      </section>

      <section className="overflow-hidden rounded-2xl border bg-white shadow-sm">
        <div className="flex items-center gap-2 border-b bg-slate-50 px-5 py-4">
          <Clock className="h-5 w-5 text-blue-600" />
          <h2 className="text-sm font-bold text-slate-800">待辦事項</h2>
          <SectionHelpButton sectionId="milestones-pending-tasks" />
        </div>
        {tasks.length ? (
          <div className="divide-y">
            {tasks.map((task) => {
              const status = getTaskScheduleStatus(task);
              const isAlert = status.isOverdue || status.isDueToday;

              return (
                <div
                  key={task.id}
                  className={`grid gap-2 px-5 py-3 text-xs sm:grid-cols-[minmax(0,1fr)_auto_auto] sm:items-center ${
                    isAlert ? "bg-red-50/70" : status.isPaused ? "bg-slate-50/70" : ""
                  }`}
                >
                  <div>
                    <div className="flex items-center flex-wrap gap-1.5">
                      <p className={`font-semibold ${isAlert ? "text-red-900" : "text-slate-800"}`}>
                        {task.subject}
                      </p>
                      {status.isPaused && !status.isCompleted && (
                        <span className="rounded bg-slate-100 border border-slate-300 px-1.5 py-0.5 text-[10px] font-bold text-slate-600">
                          需追蹤
                        </span>
                      )}
                      {status.isOverdue && (
                        <span className="rounded bg-red-100 border border-red-200 px-1.5 py-0.5 text-[10px] font-bold text-red-700 animate-pulse">
                          已逾期
                        </span>
                      )}
                      {status.isDueToday && (
                        <span className="rounded bg-red-100 border border-red-200 px-1.5 py-0.5 text-[10px] font-bold text-red-700 animate-pulse">
                          已到期
                        </span>
                      )}
                    </div>
                    <p className="mt-1 text-slate-500">
                      負責人：{task.assignedToName || "—"}
                      {task.milestoneId ? " · 里程碑待辦" : ""}
                      {task.assignedByName ? ` · 指派者：${task.assignedByName}` : ""}
                    </p>
                  </div>
                  <span className={isAlert ? "font-bold text-red-600" : status.isPaused ? "text-slate-400 italic" : "text-slate-500"}>
                    到期：{status.isPaused ? "需追蹤" : status.dueDateStr || "未設定"}
                  </span>
                  <span className={`font-semibold ${task.priority === "HIGH" ? "text-red-600" : task.priority === "MEDIUM" ? "text-amber-600" : "text-slate-500"}`}>
                    優先度：{task.priority === "HIGH" ? "高" : task.priority === "MEDIUM" ? "中" : "低"}
                  </span>
                </div>
              );
            })}
          </div>
        ) : (
          <p className="px-5 py-8 text-center text-xs text-slate-400">目前沒有待辦事項</p>
        )}
      </section>

      {/* 完成並推進確認彈窗 */}
      {completionModal && (() => {
        const mustKeepSkip =
          AUDIT_STAGE_CODES.has(completionModal.milestone.stageCode) &&
          !completionModal.milestone.auditSubmitted;
        const canToggleSkip =
          canJumpOrSkip && isSkippableStageCode(completionModal.milestone.stageCode);
        return (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4">
          <div className="bg-white rounded-2xl max-w-md w-full p-6 shadow-2xl space-y-4">
            <div className="flex items-center justify-between border-b pb-3">
              <h3 className="font-bold text-base flex items-center gap-2 text-slate-900">
                <Sparkles className="w-5 h-5 text-blue-600" />
                {completionModal.skip ? "略過進度" : "完成進度"} — {MILESTONE_STAGE_LABELS[completionModal.milestone.stageCode]}
              </h3>
              <button type="button" onClick={() => setCompletionModal(null)} className="text-slate-400 hover:text-slate-600">
                <X className="w-5 h-5" />
              </button>
            </div>
            <form onSubmit={handleAdvance} className="space-y-3 text-xs">
              <p className="text-slate-600 bg-blue-50 p-2.5 rounded-lg border border-blue-100">
                {completionModal.skip
                  ? "略過此項目後（實際完成日留空，僅標示已略過），系統將自動啟動排在下一個順位的子進度。"
                  : "完成後，系統將自動啟動排在下一個順位的子進度，並連動更新案件總表當前進度。"}
              </p>
              {(!completionModal.skip || completionModal.milestone.stageCode === "4-5") && MILESTONE_STAGE_HINTS[completionModal.milestone.stageCode] && (
                <div className="p-2.5 rounded-lg bg-amber-50 border border-amber-200 text-amber-800 text-xs flex items-center gap-2 font-medium">
                  <span className="text-sm">💡</span>
                  <span>提示：{MILESTONE_STAGE_HINTS[completionModal.milestone.stageCode]}</span>
                </div>
              )}
              {AUDIT_STAGE_CODES.has(completionModal.milestone.stageCode) && completionModal.milestone.auditSubmittedAt && (
                <div className="p-2.5 rounded-lg bg-purple-50 border border-purple-200 text-purple-800 text-xs font-medium">
                  實際提交審核時間：<b>{formatAuditSubmittedAt(completionModal.milestone.auditSubmittedAt)}</b>
                </div>
              )}
              {canToggleSkip && (
                <label className={`flex items-center gap-2 rounded-lg border px-3 py-2 font-semibold select-none ${mustKeepSkip ? "border-slate-200 bg-slate-100 text-slate-600 cursor-not-allowed" : "border-slate-200 bg-slate-50 text-slate-700 cursor-pointer hover:bg-slate-100/80"}`}>
                  <input
                    type="checkbox"
                    checked={completionModal.skip}
                    disabled={mustKeepSkip}
                    onChange={(e) => setCompletionModal({ ...completionModal, skip: e.target.checked })}
                    className="h-4 w-4 rounded border-slate-300 text-blue-600 focus:ring-blue-500"
                  />
                  <span>此項略過</span>
                  <span className="text-[11px] font-normal text-slate-500">
                    {mustKeepSkip ? "（未送審僅可略過，或先返回提交審核）" : "（不須執行此步驟，實際完成日留空）"}
                  </span>
                </label>
              )}
              {(!completionModal.skip || completionModal.milestone.stageCode === "4-5") && (
                <div className="space-y-3">
                  <div>
                    <label className="block font-semibold text-slate-700 mb-1">
                      {completionModal.milestone.stageCode === "4-3" || completionModal.milestone.stageCode === "5-3"
                        ? "進場日期"
                        : completionModal.milestone.stageCode === "4-5"
                          ? "預定出貨"
                          : "實際完成日"}
                    </label>
                    <input
                      type="date"
                      required
                      value={completionModal.actualDueDate}
                      onChange={(e) => setCompletionModal({ ...completionModal, actualDueDate: e.target.value })}
                      className="w-full border rounded p-2 text-xs"
                    />
                  </div>
                  {(completionModal.milestone.stageCode === "4-3" || completionModal.milestone.stageCode === "5-3") && !completionModal.skip && (
                    <div>
                      <label className="block font-semibold text-slate-700 mb-1">
                        安裝天數 <span className="text-red-500">*</span>
                      </label>
                      <input
                        type="text"
                        inputMode="numeric"
                        pattern="[0-9]*"
                        required
                        placeholder={defaultInstallDays}
                        value={completionModal.installDays ?? defaultInstallDays}
                        onChange={(e) => setCompletionModal({ ...completionModal, installDays: e.target.value.replace(/[^\d]/g, "") })}
                        className="w-full border rounded p-2 text-xs text-right tabular-nums"
                      />
                    </div>
                  )}
                </div>
              )}
              <div>
                <label className="block font-semibold text-slate-700 mb-1">
                  {completionModal.skip
                    ? "略過備註說明（選填）"
                    : requiresWrapUpNotes(completionModal.milestone.stageCode)
                      ? `執行備註說明 *（必填，至少 ${WRAP_UP_NOTES_MIN_LENGTH} 個字）`
                      : "執行備註說明"}
                </label>
                <textarea
                  rows={3}
                  value={completionModal.notes}
                  onChange={(e) => setCompletionModal({ ...completionModal, notes: e.target.value })}
                  required={requiresWrapUpNotes(completionModal.milestone.stageCode, completionModal.skip)}
                  placeholder={
                    completionModal.skip
                      ? "如：客戶已自備圖面，此步驟不須執行"
                      : requiresWrapUpNotes(completionModal.milestone.stageCode)
                        ? WRAP_UP_NOTES_PLACEHOLDER
                        : "如：圖面已全數確認完畢，客戶已簽認"
                  }
                  className="w-full border rounded p-2 text-xs"
                />
              </div>
              <div className="flex justify-end gap-2 pt-2 border-t">
                <button type="button" onClick={() => setCompletionModal(null)} className="px-3 py-1.5 bg-slate-200 rounded font-semibold">取消</button>
                <button type="submit" disabled={advancing} className="px-4 py-1.5 bg-blue-600 text-white font-bold rounded shadow">
                  {advancing ? "處理中..." : completionModal.skip ? "確認略過並推進" : "確認完成並推進"}
                </button>
              </div>
            </form>
          </div>
        </div>
        );
      })()}

      {/* 一鍵跳轉確認彈窗 */}
      {jumpModal && (() => {
        const crossedItems = sortedAllMilestones.filter(
          (m) => m.status !== "COMPLETED" && m.stageOrder < jumpModal.milestone.stageOrder,
        );
        const crossesNonSkippable = crossedItems.some((m) => !isSkippableStageCode(m.stageCode));
        const effectiveSkip = !crossesNonSkippable && jumpModal.skip;
        const jumpWrapUpRequired =
          !effectiveSkip && crossedItems.some((m) => requiresWrapUpNotes(m.stageCode));
        return (
          <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4">
            <div className="bg-white rounded-2xl max-w-md w-full p-6 shadow-2xl space-y-4">
              <div className="flex items-center justify-between border-b pb-3">
                <h3 className="font-bold text-base flex items-center gap-2 text-slate-900">
                  <FastForward className="w-5 h-5 text-indigo-600" />
                  一鍵跳轉至 — {jumpModal.milestone.stageCode} {MILESTONE_STAGE_LABELS[jumpModal.milestone.stageCode]}
                </h3>
                <button type="button" onClick={() => setJumpModal(null)} className="text-slate-400 hover:text-slate-600">
                  <X className="w-5 h-5" />
                </button>
              </div>
              <form onSubmit={handleJump} className="space-y-3 text-xs">
                <div className="rounded-lg border border-amber-200 bg-amber-50 p-3 text-amber-900 space-y-1">
                  <p className="font-bold">
                    將跨過前面 {crossedItems.length} 個未完成項目，並直接啟動【{jumpModal.milestone.stageCode} {MILESTONE_STAGE_LABELS[jumpModal.milestone.stageCode]}】。
                  </p>
                  <p className="text-[11px] text-amber-800">
                    中間若有需審核項目或派工將直接跳過，進場日不受影響；後續前段預定日將以今日為基準重新推算（6-5 若重算將同步預排立帳日）。
                  </p>
                </div>
                <label className={`flex items-center gap-2 rounded-lg border px-3 py-2 font-semibold select-none ${crossesNonSkippable ? "border-amber-200 bg-amber-50/70 text-amber-900 cursor-not-allowed" : "border-slate-200 bg-slate-50 text-slate-700 cursor-pointer hover:bg-slate-100/80"}`}>
                  <input
                    type="checkbox"
                    checked={effectiveSkip}
                    disabled={crossesNonSkippable}
                    onChange={(e) => setJumpModal({ ...jumpModal, skip: e.target.checked })}
                    className="h-4 w-4 rounded border-slate-300 text-indigo-600 focus:ring-indigo-500 disabled:opacity-50"
                  />
                  <span>以上略過</span>
                  <span className="text-[11px] font-normal text-slate-500">
                    {crossesNonSkippable
                      ? "（跨過「6-4 內部驗收」不可略過，請填寫實際完成日）"
                      : "（勾選時實際完成日留空，僅標示為已略過）"}
                  </span>
                </label>
                {!effectiveSkip && (
                  <div>
                    <label className="block font-semibold text-slate-700 mb-1">實際完成日</label>
                    <input
                      type="date"
                      required
                      value={jumpModal.actualDueDate}
                      onChange={(e) => setJumpModal({ ...jumpModal, actualDueDate: e.target.value })}
                      className="w-full border rounded p-2 text-xs"
                    />
                  </div>
                )}
                <div>
                  <label className="block font-semibold text-slate-700 mb-1">
                    {jumpWrapUpRequired
                      ? `跳轉備註說明 *（跨過收尾未略過，必填至少 ${WRAP_UP_NOTES_MIN_LENGTH} 個字）`
                      : "跳轉備註說明（選填）"}
                  </label>
                  <textarea
                    rows={2}
                    value={jumpModal.notes}
                    onChange={(e) => setJumpModal({ ...jumpModal, notes: e.target.value })}
                    required={jumpWrapUpRequired}
                    placeholder={jumpWrapUpRequired ? WRAP_UP_NOTES_PLACEHOLDER : "如：既有舊案匯入，直接進入此階段"}
                    className="w-full border rounded p-2 text-xs"
                  />
                </div>
                <div className="flex justify-end gap-2 pt-2 border-t">
                  <button type="button" onClick={() => setJumpModal(null)} className="px-3 py-1.5 bg-slate-200 rounded font-semibold">取消</button>
                  <button type="submit" disabled={jumping} className="px-4 py-1.5 bg-indigo-600 text-white font-bold rounded shadow hover:bg-indigo-700 disabled:opacity-50">
                    {jumping ? "跳轉中..." : "確認一鍵跳轉"}
                  </button>
                </div>
              </form>
            </div>
          </div>
        );
      })()}

      {/* 提交審核彈窗 */}
      {submitAuditModal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4">
          <div className="bg-white rounded-2xl max-w-md w-full p-6 shadow-2xl space-y-4">
            <div className="flex items-center justify-between border-b pb-3">
              <h3 className="font-bold text-base flex items-center gap-2 text-purple-900">
                <Send className="w-5 h-5 text-purple-600" />
                提交審核 — {MILESTONE_STAGE_LABELS[submitAuditModal.milestone.stageCode]}
              </h3>
              <button type="button" onClick={() => setSubmitAuditModal(null)} className="text-slate-400 hover:text-slate-600">
                <X className="w-5 h-5" />
              </button>
            </div>
            <form onSubmit={handleSubmitAudit} className="space-y-3 text-xs">
              <p className="text-slate-600 bg-purple-50 p-2.5 rounded-lg border border-purple-100">
                {currentUserId !== submitAuditModal.milestone.assignedToId
                  ? `您正以主管／主責業務身分代【${submitAuditModal.milestone.assignedToName || "原負責人"}】提交審核。提交後系統會於審核人待辦清單建立待辦任務。`
                  : "提交後，系統會自動在審核人員（主責業務/主管）的待辦清單中建立待辦事項，僅審核人員具備完成權限。"}
              </p>
              <div>
                <label className="block font-semibold text-slate-700 mb-1">實際提交審核時間</label>
                <input
                  type="date"
                  required
                  value={submitAuditModal.auditSubmittedAt.slice(0, 10)}
                  onChange={(e) => setSubmitAuditModal({ ...submitAuditModal, auditSubmittedAt: e.target.value })}
                  className="w-full border rounded p-2 text-xs"
                />
              </div>
              <div>
                <label className="block font-semibold text-slate-700 mb-1">提交審核備註</label>
                <textarea
                  rows={3}
                  value={submitAuditModal.notes}
                  onChange={(e) => setSubmitAuditModal({ ...submitAuditModal, notes: e.target.value })}
                  placeholder="如：設計圖已繪製完成，請審核是否有工法衝突"
                  className="w-full border rounded p-2 text-xs"
                />
              </div>
              <div className="flex justify-end gap-2 pt-2 border-t">
                <button type="button" onClick={() => setSubmitAuditModal(null)} className="px-3 py-1.5 bg-slate-200 rounded font-semibold">取消</button>
                <button type="submit" disabled={submittingAudit} className="px-4 py-1.5 bg-purple-600 text-white font-bold rounded shadow">
                  {submittingAudit ? "提交中..." : "確認提交審核"}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* 轉為流標 / 收尾彈窗 */}
      {specialAdvanceModal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4">
          <div className="bg-white rounded-2xl max-w-md w-full p-6 shadow-2xl space-y-4">
            <div className="flex items-center justify-between border-b pb-3">
              <h3 className="font-bold text-base flex items-center gap-2 text-red-900">
                <AlertCircle className="w-5 h-5 text-red-600" />
                確認將案件轉為【{specialAdvanceModal.stageName}】
              </h3>
              <button type="button" onClick={() => setSpecialAdvanceModal(null)} className="text-slate-400 hover:text-slate-600">
                <X className="w-5 h-5" />
              </button>
            </div>
            <form onSubmit={handleSpecialAdvance} className="space-y-3 text-xs">
              <p className="text-red-700 bg-red-50 p-2.5 rounded-lg border border-red-200">
                {specialAdvanceModal.stageCode === "X-2"
                  ? "轉為流標後，該案件的所有里程碑將進入唯讀鎖定狀態，不可再編輯或推進。"
                  : "進入收尾階段後，案場狀態將標記為收尾。"}
              </p>
              <div>
                <label className="block font-semibold text-slate-700 mb-1">原因說明 *</label>
                <textarea
                  required
                  rows={3}
                  value={specialAdvanceModal.reason}
                  onChange={(e) => setSpecialAdvanceModal({ ...specialAdvanceModal, reason: e.target.value })}
                  placeholder="請填寫轉為此階段之原因..."
                  className="w-full border rounded p-2 text-xs"
                />
              </div>
              {specialAdvanceError && <p className="text-red-600 font-bold">{specialAdvanceError}</p>}
              <div className="flex justify-end gap-2 pt-2 border-t">
                <button type="button" onClick={() => setSpecialAdvanceModal(null)} className="px-3 py-1.5 bg-slate-200 rounded font-semibold">取消</button>
                <button type="submit" disabled={advancing} className="px-4 py-1.5 bg-red-600 text-white font-bold rounded shadow">
                  {advancing ? "處理中..." : `確認轉為${specialAdvanceModal.stageName}`}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* 編輯案場基本資料彈窗 */}
      {projectEditOpen && project && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4">
          <div className="bg-white rounded-2xl max-w-lg w-full p-6 shadow-2xl space-y-4">
            <div className="flex items-center justify-between border-b pb-3">
              <h3 className="font-bold text-base flex items-center gap-2 text-slate-800">
                <Edit3 className="w-5 h-5 text-blue-600" />
                編輯案場詳細資料
              </h3>
              <button
                type="button"
                onClick={() => setProjectEditOpen(false)}
                className="text-slate-400 hover:text-slate-600"
              >
                <X className="w-5 h-5" />
              </button>
            </div>
            <form onSubmit={handleSaveProjectInfo} className="space-y-3 text-xs">
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block font-semibold text-slate-700 mb-1">案場名稱 *</label>
                  <input
                    required
                    type="text"
                    value={projectEditForm.projectName}
                    onChange={(e) => setProjectEditForm({ ...projectEditForm, projectName: e.target.value })}
                    className="w-full border rounded p-2 text-xs"
                  />
                </div>
                <div>
                  <label className="block font-semibold text-slate-700 mb-1">主責業務</label>
                  <select
                    value={projectEditForm.salesRepId}
                    onChange={(e) => setProjectEditForm({ ...projectEditForm, salesRepId: e.target.value })}
                    className="w-full border rounded p-2 text-xs bg-white"
                  >
                    <option value="">未指定</option>
                    {assignees.map((u) => (
                      <option key={u.id} value={u.id}>
                        {u.name}
                      </option>
                    ))}
                  </select>
                </div>
                <div className="sm:col-span-2">
                  <label className="block font-semibold text-slate-700 mb-1">施工地址 *</label>
                  <input
                    required
                    type="text"
                    value={projectEditForm.siteAddress}
                    onChange={(e) => setProjectEditForm({ ...projectEditForm, siteAddress: e.target.value })}
                    className="w-full border rounded p-2 text-xs"
                  />
                </div>
                <div>
                  <label className="block font-semibold text-slate-700 mb-1">戶數</label>
                  <input
                    type="number"
                    value={projectEditForm.unitCount}
                    onChange={(e) => setProjectEditForm({ ...projectEditForm, unitCount: e.target.value })}
                    className="w-full border rounded p-2 text-xs"
                  />
                </div>
                <div>
                  <label className="block font-semibold text-slate-700 mb-1">進場日</label>
                  <input
                    type="date"
                    value={projectEditForm.expectedDate}
                    onChange={(e) => setProjectEditForm({ ...projectEditForm, expectedDate: e.target.value })}
                    className="w-full border rounded p-2 text-xs"
                  />
                </div>
                <div>
                  <label className="block font-semibold text-slate-700 mb-1">
                    安裝天數 <span className="text-red-500">*</span>
                  </label>
                  <input
                    type="text"
                    inputMode="numeric"
                    pattern="[0-9]*"
                    required
                    placeholder={defaultInstallDays}
                    value={projectEditForm.installDays}
                    onChange={(e) => setProjectEditForm({ ...projectEditForm, installDays: e.target.value.replace(/[^\d]/g, "") })}
                    className="w-full border rounded p-2 text-xs text-right tabular-nums"
                  />
                </div>
                <div>
                  <label className="block font-semibold text-slate-700 mb-1">
                    立帳日 {isBillingLocked && <span className="text-amber-700 font-normal">(已依 7-2 鎖定)</span>}
                  </label>
                  <input
                    type="date"
                    disabled={isBillingLocked}
                    value={projectEditForm.billingDate}
                    onChange={(e) => setProjectEditForm({ ...projectEditForm, billingDate: e.target.value })}
                    className={`w-full border rounded p-2 text-xs ${isBillingLocked ? "bg-slate-100 text-slate-500 cursor-not-allowed" : "bg-white"}`}
                  />
                  {isBillingLocked && (
                    <p className="mt-1 text-[11px] text-amber-700">
                      已完成 7-2 立帳，如需調整請至進度項目 7-2 修改
                    </p>
                  )}
                </div>
                <div>
                  <label className="block font-semibold text-slate-700 mb-1">成本金額（元）</label>
                  <input
                    type="number"
                    step="1"
                    placeholder="例如：250000"
                    value={projectEditForm.cost}
                    onChange={(e) => setProjectEditForm({ ...projectEditForm, cost: e.target.value })}
                    className="w-full border rounded p-2 text-xs text-right tabular-nums"
                  />
                </div>
                <div>
                  <label className="block font-semibold text-slate-700 mb-1">報價金額（元）</label>
                  <input
                    type="number"
                    step="1"
                    placeholder="例如：350000"
                    value={projectEditForm.quoteAmount}
                    onChange={(e) => setProjectEditForm({ ...projectEditForm, quoteAmount: e.target.value })}
                    className="w-full border rounded p-2 text-xs text-right tabular-nums"
                  />
                </div>
                <div className="sm:col-span-2">
                  <label className="block font-semibold text-slate-700 mb-1">現況說明</label>
                  <textarea
                    rows={2}
                    value={projectEditForm.siteCondition}
                    onChange={(e) => setProjectEditForm({ ...projectEditForm, siteCondition: e.target.value })}
                    placeholder="現場施工或空間現況說明..."
                    className="w-full border rounded p-2 text-xs"
                  />
                </div>
              </div>
              {projectEditError && <p className="text-red-600 font-bold">{projectEditError}</p>}
              <div className="flex justify-end gap-2 pt-2 border-t">
                <button
                  type="button"
                  onClick={() => setProjectEditOpen(false)}
                  className="px-3 py-1.5 bg-slate-200 rounded font-semibold"
                >
                  取消
                </button>
                <button
                  type="submit"
                  disabled={projectEditSaving || !projectEditForm.projectName || !projectEditForm.siteAddress || !projectEditForm.salesRepId}
                  className="px-4 py-1.5 bg-blue-600 text-white font-bold rounded shadow hover:bg-blue-700 transition-colors disabled:opacity-50"
                >
                  {projectEditSaving ? "儲存中..." : "確認儲存"}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}
