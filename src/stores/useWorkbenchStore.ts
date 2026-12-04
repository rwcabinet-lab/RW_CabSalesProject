import { create } from "zustand";
import type { TaskDTO, WorkbenchProjectDTO } from "@/types/dto";

export interface ProjectFormData {
  projectName: string;
  customerId: string;
  siteAddress: string;
  siteCondition: string;
  expectedDate: string;
  installDays: string;
  billingDate: string;
  unitCount: string;
  cost: string;
  quoteAmount: string;
  salesRepId: string;
}

export interface TaskFormData {
  projectId: string;
  subject: string;
  taskType: string;
  dueDatetime: string;
  priority: string;
}

export type EditableProjectTarget = {
  id: string;
  projectName: string;
  customerId?: string;
  siteAddress?: string;
  siteCondition?: string;
  expectedDate?: string | null;
  installDays?: number | null;
  billingDate?: string | null;
  isBillingCompleted?: boolean;
  unitCount?: number;
  cost?: number;
  quoteAmount?: number;
  salesRepId?: string | null;
};

export type AddPhaseProjectTarget = {
  id: string;
  projectName: string;
  expectedDate?: string | null;
  installDays?: number | null;
  billingDate?: string | null;
  salesRepId?: string | null;
  quoteAmount?: number | null;
  cost?: number | null;
  unitCount?: number | null;
  phases?: Array<{ phaseNumber?: number | null }> | null;
};

interface WorkbenchState {
  // 篩選與排序
  searchQuery: string;
  statusFilter: string;
  stageFilter: string;
  dateSort: "NONE" | "ASC" | "DESC";
  dateSortField: "expectedDate" | "billingDate";
  statusSort: "NONE" | "URGENT_FIRST" | "NORMAL_FIRST";

  // 專案面板
  isProjectPanelOpen: boolean;
  editingProjectId: string | null;
  editingProjectBillingLocked: boolean;
  newProjectData: ProjectFormData;

  // 待辦 Modal
  showTaskModal: boolean;
  newTaskData: TaskFormData;
  taskToComplete: TaskDTO | null;
  completionNotes: string;
  completionDate: string;

  // 項目推進 Modal
  projectToAdvance: WorkbenchProjectDTO | null;
  advanceNotes: string;
  advanceDate: string;

  // 新增期數 Modal
  projectToAddPhase: AddPhaseProjectTarget | null;
  setProjectToAddPhase: (project: AddPhaseProjectTarget | null) => void;

  // Actions
  setSearchQuery: (val: string) => void;
  setStatusFilter: (val: string) => void;
  setStageFilter: (val: string) => void;
  setDateSort: (val: "NONE" | "ASC" | "DESC") => void;
  setStatusSort: (val: "NONE" | "URGENT_FIRST" | "NORMAL_FIRST") => void;
  toggleDateSort: (field?: "expectedDate" | "billingDate") => void;
  toggleStatusSort: () => void;
  resetFilters: () => void;
  initFromStorage: () => void;

  setProjectPanelOpen: (open: boolean) => void;
  setEditingProjectId: (id: string | null) => void;
  setNewProjectData: (data: Partial<ProjectFormData> | ((prev: ProjectFormData) => ProjectFormData)) => void;
  openAddProject: (defaultCustomerId?: string, defaultSalesRepId?: string) => void;
  openEditProject: (project: EditableProjectTarget) => void;
  closeEditProject: () => void;

  setShowTaskModal: (show: boolean) => void;
  setNewTaskData: (data: Partial<TaskFormData> | ((prev: TaskFormData) => TaskFormData)) => void;
  setTaskToComplete: (task: TaskDTO | null) => void;
  setCompletionNotes: (notes: string) => void;
  setCompletionDate: (date: string) => void;
  resetTaskModal: () => void;

  setProjectToAdvance: (project: WorkbenchProjectDTO | null) => void;
  setAdvanceNotes: (notes: string) => void;
  setAdvanceDate: (date: string) => void;
  resetAdvanceModal: () => void;
}

const getDefaultTaskDueDatetime = () =>
  new Date(Date.now() - new Date().getTimezoneOffset() * 60_000).toISOString().slice(0, 16);

const getTodayDate = () =>
  new Date(Date.now() - new Date().getTimezoneOffset() * 60_000).toISOString().slice(0, 10);

const initialProjectForm: ProjectFormData = {
  projectName: "",
  customerId: "",
  siteAddress: "",
  siteCondition: "",
  expectedDate: "",
  installDays: "",
  billingDate: "",
  unitCount: "",
  cost: "",
  quoteAmount: "",
  salesRepId: "",
};

const initialTaskForm: TaskFormData = {
  projectId: "",
  subject: "",
  taskType: "SITE_VISIT",
  dueDatetime: getDefaultTaskDueDatetime(),
  priority: "HIGH",
};

const WORKBENCH_STORAGE_KEY = "cab_sales_workbench_filters";

interface WorkbenchFilterFields {
  searchQuery: string;
  statusFilter: string;
  stageFilter: string;
  dateSort: "NONE" | "ASC" | "DESC";
  dateSortField: "expectedDate" | "billingDate";
  statusSort: "NONE" | "URGENT_FIRST" | "NORMAL_FIRST";
}

const DEFAULT_WORKBENCH_FILTERS: WorkbenchFilterFields = {
  searchQuery: "",
  statusFilter: "",
  stageFilter: "ACTIVE",
  dateSort: "NONE",
  dateSortField: "expectedDate",
  statusSort: "NONE",
};

function saveWorkbenchFilters(partial: Partial<WorkbenchFilterFields>) {
  if (typeof window === "undefined") return;
  try {
    const raw = localStorage.getItem(WORKBENCH_STORAGE_KEY);
    const existing = raw ? JSON.parse(raw) : DEFAULT_WORKBENCH_FILTERS;
    localStorage.setItem(WORKBENCH_STORAGE_KEY, JSON.stringify({ ...existing, ...partial }));
  } catch {
    // fallback
  }
}

export const useWorkbenchStore = create<WorkbenchState>((set) => ({
  ...DEFAULT_WORKBENCH_FILTERS,

  isProjectPanelOpen: false,
  editingProjectId: null,
  editingProjectBillingLocked: false,
  newProjectData: initialProjectForm,

  showTaskModal: false,
  newTaskData: initialTaskForm,
  taskToComplete: null,
  completionNotes: "",
  completionDate: getTodayDate(),

  projectToAdvance: null,
  advanceNotes: "",
  advanceDate: getTodayDate(),

  projectToAddPhase: null,
  setProjectToAddPhase: (project) => set({ projectToAddPhase: project }),

  setSearchQuery: (val) => {
    set({ searchQuery: val });
    saveWorkbenchFilters({ searchQuery: val });
  },
  setStatusFilter: (val) => {
    set({ statusFilter: val });
    saveWorkbenchFilters({ statusFilter: val });
  },
  setStageFilter: (val) => {
    set({ stageFilter: val });
    saveWorkbenchFilters({ stageFilter: val });
  },
  setDateSort: (val) => {
    set({ dateSort: val });
    saveWorkbenchFilters({ dateSort: val });
  },
  setStatusSort: (val) => {
    set({ statusSort: val });
    saveWorkbenchFilters({ statusSort: val });
  },
  toggleDateSort: (field = "expectedDate") =>
    set((state) => {
      const next =
        state.dateSort === "NONE" || state.dateSortField !== field
          ? "ASC"
          : state.dateSort === "ASC"
          ? "DESC"
          : "NONE";
      const nextField = next === "NONE" ? "expectedDate" : field;
      saveWorkbenchFilters({ dateSort: next, dateSortField: nextField });
      return { dateSort: next, dateSortField: nextField };
    }),
  toggleStatusSort: () =>
    set((state) => {
      const next =
        state.statusSort === "NONE"
          ? "URGENT_FIRST"
          : state.statusSort === "URGENT_FIRST"
          ? "NORMAL_FIRST"
          : "NONE";
      saveWorkbenchFilters({ statusSort: next });
      return { statusSort: next };
    }),
  resetFilters: () => {
    set(DEFAULT_WORKBENCH_FILTERS);
    if (typeof window !== "undefined") {
      try {
        localStorage.setItem(WORKBENCH_STORAGE_KEY, JSON.stringify(DEFAULT_WORKBENCH_FILTERS));
      } catch {}
    }
  },
  initFromStorage: () => {
    if (typeof window === "undefined") return;
    try {
      const raw = localStorage.getItem(WORKBENCH_STORAGE_KEY);
      if (raw) {
        const parsed = JSON.parse(raw);
        set({
          searchQuery: typeof parsed.searchQuery === "string" ? parsed.searchQuery : "",
          statusFilter: typeof parsed.statusFilter === "string" ? parsed.statusFilter : "",
          stageFilter: typeof parsed.stageFilter === "string" ? parsed.stageFilter : "ACTIVE",
          dateSort: ["NONE", "ASC", "DESC"].includes(parsed.dateSort) ? parsed.dateSort : "NONE",
          dateSortField:
            parsed.dateSortField === "billingDate" || parsed.dateSortField === "expectedDate"
              ? parsed.dateSortField
              : "expectedDate",
          statusSort: ["NONE", "URGENT_FIRST", "NORMAL_FIRST"].includes(parsed.statusSort) ? parsed.statusSort : "NONE",
        });
      }
    } catch {
      // fallback
    }
  },

  setProjectPanelOpen: (open) => set({ isProjectPanelOpen: open }),
  setEditingProjectId: (id) => set({ editingProjectId: id }),
  setNewProjectData: (data) =>
    set((state) => ({
      newProjectData: typeof data === "function" ? data(state.newProjectData) : { ...state.newProjectData, ...data },
    })),
  openAddProject: (defaultCustomerId = "", defaultSalesRepId = "") =>
    set({
      editingProjectId: null,
      editingProjectBillingLocked: false,
      newProjectData: { ...initialProjectForm, customerId: defaultCustomerId, salesRepId: defaultSalesRepId },
      isProjectPanelOpen: true,
    }),
  openEditProject: (p) =>
    set((state) => {
      if (state.editingProjectId === p.id) {
        return { editingProjectId: null, editingProjectBillingLocked: false };
      }
      return {
        editingProjectId: p.id,
        editingProjectBillingLocked: Boolean(p.isBillingCompleted),
        newProjectData: {
          projectName: p.projectName,
          customerId: p.customerId || "",
          siteAddress: p.siteAddress || "",
          siteCondition: p.siteCondition || "",
          expectedDate: p.expectedDate ? p.expectedDate.slice(0, 10) : "",
          installDays: p.installDays != null ? String(p.installDays) : "",
          billingDate: p.billingDate ? p.billingDate.slice(0, 10) : "",
          unitCount: p.unitCount != null ? String(p.unitCount) : "",
          cost: p.cost != null ? String(Math.round(Number(p.cost))) : "",
          quoteAmount: p.quoteAmount != null ? String(Math.round(Number(p.quoteAmount))) : "",
          salesRepId: p.salesRepId || "",
        },
      };
    }),
  closeEditProject: () => set({ editingProjectId: null, editingProjectBillingLocked: false }),

  setShowTaskModal: (show) => set({ showTaskModal: show }),
  setNewTaskData: (data) =>
    set((state) => ({
      newTaskData: typeof data === "function" ? data(state.newTaskData) : { ...state.newTaskData, ...data },
    })),
  setTaskToComplete: (task) => {
    const isDispatch =
      task?.milestoneStageCode === "4-3" ||
      task?.milestoneStageCode === "5-3" ||
      task?.subject === "派工" ||
      task?.subject?.includes("派工");
    const isDrawingConfirm =
      task?.milestoneStageCode === "4-5" ||
      Boolean(task?.milestoneId && task?.subject === "對圖");
    set({
      taskToComplete: task,
      completionNotes: "",
      completionDate: isDispatch || isDrawingConfirm ? "" : getTodayDate(),
    });
  },
  setCompletionNotes: (notes) => set({ completionNotes: notes }),
  setCompletionDate: (date) => set({ completionDate: date }),
  resetTaskModal: () =>
    set({
      showTaskModal: false,
      newTaskData: { ...initialTaskForm, dueDatetime: getDefaultTaskDueDatetime() },
    }),

  setProjectToAdvance: (project) => {
    const isDispatch =
      project?.activeMilestone?.stageCode === "4-3" ||
      project?.activeMilestone?.stageCode === "5-3" ||
      project?.activeMilestone?.stageName === "派工";
    const isDrawingConfirm =
      project?.activeMilestone?.stageCode === "4-5" ||
      project?.activeMilestone?.stageName === "對圖";
    set({
      projectToAdvance: project,
      advanceNotes: "",
      advanceDate: isDispatch || isDrawingConfirm ? "" : getTodayDate(),
    });
  },
  setAdvanceNotes: (notes) => set({ advanceNotes: notes }),
  setAdvanceDate: (date) => set({ advanceDate: date }),
  resetAdvanceModal: () =>
    set({
      projectToAdvance: null,
      advanceNotes: "",
      advanceDate: getTodayDate(),
    }),
}));
