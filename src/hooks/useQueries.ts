"use client";

import { useQuery } from "@tanstack/react-query";
import type { PageAccessKey } from "@/lib/page-access";
import type { MilestoneStageCode } from "@/lib/constants";
import type { ChangelogEntry } from "@/lib/changelog";
import type { SystemAnnouncement } from "@/lib/announcement";
import type {
  ApiResponse,
  ColumnItemDTO,
  CustomerDTO,
  CustomerStatsDashboardDTO,
  ManagerDashboardDTO,
  ManagerProjectStatusReportDTO,
  MilestoneDetailsDTO,
  ProjectDTO,
  TaskDTO,
  UserDTO,
  ViewsDataDTO,
  WorkbenchDashboardDTO,
} from "@/types/dto";

export interface SessionUserDTO {
  id: string;
  name: string;
  role: string;
  accessiblePages: PageAccessKey[];
  mustChangePassword?: boolean;
}

export const QUERY_KEYS = {
  session: ["session"] as const,
  users: ["users"] as const,
  customers: ["customers"] as const,
  projects: ["projects", "list"] as const,
  projectOptions: ["projects", "options"] as const,
  projectMilestones: (projectId: string) => ["projects", projectId, "milestones"] as const,
  projectTasks: (projectId: string, isCompleted: boolean) =>
    ["projects", projectId, "tasks", isCompleted ? "completed" : "active"] as const,
  columnConfig: ["projects", "columns-config"] as const,
  milestoneDefaultDays: ["projects", "milestone-default-days"] as const,
  customerTypeStartStages: ["projects", "start-stages-config"] as const,
  workbench: ["dashboard", "workbench"] as const,
  managerDashboard: () => ["dashboard", "manager"] as const,
  managerCustomerStats: ["dashboard", "manager", "customers"] as const,
  managerProjectStatus: (year?: string | number, month?: string | number) =>
    ["dashboard", "manager", "status-report", String(year || "2026"), String(month || "10")] as const,
  viewsData: ["views", "data"] as const,
  changelog: ["changelog"] as const,
  announcement: ["announcement"] as const,
};

/**
 * 取得當前使用者登入狀態與權限（全域快取 5 分鐘，避免每個頁面與導覽列重複請求）
 */
export function useSessionQuery() {
  return useQuery({
    queryKey: QUERY_KEYS.session,
    queryFn: async (): Promise<SessionUserDTO | null> => {
      const res = await fetch("/api/auth/session", { cache: "no-store" });
      if (!res.ok) return null;
      const data = (await res.json()) as ApiResponse<{ user: SessionUserDTO | null }>;
      return data?.user || null;
    },
    staleTime: 30 * 1000,
  });
}

/**
 * 取得系統使用者清單（快取 2 分鐘）
 */
export function useUsersQuery() {
  return useQuery({
    queryKey: QUERY_KEYS.users,
    queryFn: async (): Promise<UserDTO[]> => {
      const res = await fetch("/api/auth/users");
      if (!res.ok) throw new Error("無法取得使用者列表");
      const data = (await res.json()) as ApiResponse<UserDTO[]>;
      return Array.isArray(data) ? data : [];
    },
    staleTime: 2 * 60 * 1000,
  });
}

/**
 * 取得客戶主檔清單（快取 30 秒，新增/更新/刪除時主動 invalidate）
 */
export function useCustomersQuery(enabled = true) {
  return useQuery({
    queryKey: QUERY_KEYS.customers,
    queryFn: async (): Promise<CustomerDTO[]> => {
      const res = await fetch("/api/customers");
      const data = (await res.json()) as ApiResponse<CustomerDTO[]>;
      if (!res.ok || !Array.isArray(data)) {
        throw new Error(data.error || "無法取得客戶資料");
      }
      return data;
    },
    enabled,
    staleTime: 30 * 1000,
  });
}

/**
 * 取得案件全域自訂欄位設定（快取 5 分鐘）
 */
export function useColumnConfigQuery() {
  return useQuery({
    queryKey: QUERY_KEYS.columnConfig,
    queryFn: async (): Promise<ColumnItemDTO[]> => {
      const res = await fetch("/api/projects/config/columns", { cache: "no-store" });
      const data = (await res.json()) as ApiResponse<{ columns: ColumnItemDTO[] }>;
      if (!res.ok || !Array.isArray(data.columns)) {
        throw new Error(data.error || "無法取得全域案件欄位設定");
      }
      return data.columns;
    },
    staleTime: 5 * 60 * 1000,
  });
}

/**
 * 取得管理頁面設定之各客戶類型預設起始進度設定（快取 5 分鐘）
 */
/**
 * 取得管理頁面設定之各階段進度預設天數（快取 5 分鐘）
 */
export function useMilestoneDefaultDaysQuery(enabled = true) {
  return useQuery({
    queryKey: QUERY_KEYS.milestoneDefaultDays,
    queryFn: async (): Promise<Record<string, number>> => {
      const res = await fetch("/api/projects/config/stage-days", { cache: "no-store" });
      const data = (await res.json()) as ApiResponse<{ stageDays: Record<string, number> }>;
      if (!res.ok || !data.stageDays) {
        throw new Error(data.error || "無法取得各階段進度預設天數");
      }
      return data.stageDays;
    },
    enabled,
    staleTime: 30 * 1000,
  });
}

export function useCustomerTypeStartStagesQuery() {
  return useQuery({
    queryKey: QUERY_KEYS.customerTypeStartStages,
    queryFn: async (): Promise<Record<string, MilestoneStageCode>> => {
      const res = await fetch("/api/projects/config/start-stages", { cache: "no-store" });
      const data = (await res.json()) as ApiResponse<{ customerTypeStages: Record<string, MilestoneStageCode> }>;
      if (!res.ok || !data.customerTypeStages) {
        throw new Error(data.error || "無法取得各客戶類型起始進度設定");
      }
      return data.customerTypeStages;
    },
    staleTime: 5 * 60 * 1000,
  });
}

/**
 * 案場筆記儀表板資料（快取 30 秒）
 */
export function useWorkbenchQuery() {
  return useQuery({
    queryKey: QUERY_KEYS.workbench,
    queryFn: async (): Promise<WorkbenchDashboardDTO> => {
      const res = await fetch("/api/dashboard/workbench");
      const json = (await res.json()) as ApiResponse<WorkbenchDashboardDTO>;
      if (!res.ok || !json.currentUser) {
        throw new Error(json.error || "無法取得案場筆記資料");
      }
      return json;
    },
    staleTime: 30 * 1000,
  });
}

/**
 * 主管總控營運儀表板資料（快取 30 秒）
 */
export function useManagerDashboardQuery() {
  return useQuery({
    queryKey: QUERY_KEYS.managerDashboard(),
    queryFn: async (): Promise<ManagerDashboardDTO> => {
      const res = await fetch("/api/dashboard/manager");
      const json = (await res.json()) as ApiResponse<ManagerDashboardDTO>;
      if (!res.ok || !json.kpi || !Array.isArray(json.allProjectsOverview) || !Array.isArray(json.assignedTasks)) {
        throw new Error(json.error || "無法取得主管總控資料");
      }
      return json;
    },
    staleTime: 30 * 1000,
  });
}

/**
 * 主管總控客戶統計資料（快取 30 秒）
 */
export function useManagerCustomerStatsQuery() {
  return useQuery({
    queryKey: QUERY_KEYS.managerCustomerStats,
    queryFn: async (): Promise<CustomerStatsDashboardDTO> => {
      const res = await fetch("/api/dashboard/manager/customers");
      const json = (await res.json()) as CustomerStatsDashboardDTO & { error?: string };
      if (!res.ok || json.error) {
        throw new Error(json.error || "獲取客戶統計失敗");
      }
      return json;
    },
    staleTime: 30 * 1000,
  });
}

/**
 * 主管總控案件現況統計（經營會議報告：已簽約/已報價/估價中）
 */
export function useManagerProjectStatusQuery(year?: string | number, month?: string | number) {
  return useQuery({
    queryKey: QUERY_KEYS.managerProjectStatus(year, month),
    queryFn: async (): Promise<ManagerProjectStatusReportDTO> => {
      const params = new URLSearchParams();
      if (year) params.set("year", String(year));
      if (month) params.set("month", String(month));
      const res = await fetch(`/api/dashboard/manager/status-report?${params.toString()}`);
      const json = (await res.json()) as ManagerProjectStatusReportDTO & { error?: string };
      if (!res.ok || json.error) {
        throw new Error(json.error || "獲取案件現況統計報告失敗");
      }
      return json;
    },
    staleTime: 30 * 1000,
  });
}

/**
 * 視覺時程資料（快取 30 秒）
 */
export function useViewsDataQuery() {
  return useQuery({
    queryKey: QUERY_KEYS.viewsData,
    queryFn: async (): Promise<ViewsDataDTO> => {
      const res = await fetch("/api/views/data", { cache: "no-store" });
      const json = (await res.json()) as ApiResponse<ViewsDataDTO>;
      if (!res.ok) {
        throw new Error(json.error || "無法取得視覺時程資料");
      }
      return json;
    },
    staleTime: 30 * 1000,
  });
}

/**
 * 取得所有專案清單（快取 1 分鐘，供選取器使用）
 */
export function useProjectsQuery() {
  return useQuery({
    queryKey: QUERY_KEYS.projects,
    queryFn: async (): Promise<ProjectDTO[]> => {
      const res = await fetch("/api/projects");
      const data = (await res.json()) as ApiResponse<ProjectDTO[]>;
      if (!res.ok || !Array.isArray(data)) {
        throw new Error(data.error || "無法取得專案列表");
      }
      return data;
    },
    staleTime: 60 * 1000,
  });
}

export interface ProjectOptionDTO {
  id: string;
  projectName: string;
}

/**
 * 取得案場快速切換清單（輕量端點，僅撈取 id 與 projectName，快取 5 分鐘）
 */
export function useProjectOptionsQuery(enabled = true) {
  return useQuery({
    queryKey: QUERY_KEYS.projectOptions,
    queryFn: async (): Promise<ProjectOptionDTO[]> => {
      const res = await fetch("/api/projects?fields=options");
      const data = (await res.json()) as ApiResponse<ProjectOptionDTO[]>;
      if (!res.ok || !Array.isArray(data)) {
        return [];
      }
      return data;
    },
    enabled,
    staleTime: 5 * 60 * 1000,
  });
}

/**
 * 取得指定案場之里程碑明細（快取 30 秒）
 */
export function useProjectMilestonesQuery(projectId: string) {
  return useQuery({
    queryKey: QUERY_KEYS.projectMilestones(projectId),
    queryFn: async (): Promise<MilestoneDetailsDTO> => {
      const res = await fetch(`/api/projects/${projectId}/milestones`);
      const data = (await res.json()) as ApiResponse<MilestoneDetailsDTO>;
      if (!res.ok || !data.project) {
        throw new Error(data.error || "無法取得案件里程碑資料");
      }
      return data;
    },
    enabled: Boolean(projectId),
    staleTime: 30 * 1000,
  });
}

/**
 * 取得指定案場之待辦任務（快取 30 秒）
 */
export function useProjectTasksQuery(projectId: string, isCompleted: boolean) {
  return useQuery({
    queryKey: QUERY_KEYS.projectTasks(projectId, isCompleted),
    queryFn: async (): Promise<TaskDTO[]> => {
      const res = await fetch(`/api/tasks?projectId=${encodeURIComponent(projectId)}&isCompleted=${isCompleted}`);
      const data = (await res.json()) as ApiResponse<TaskDTO[]>;
      if (!res.ok || !Array.isArray(data)) {
        throw new Error(data.error || "無法取得待辦任務");
      }
      return data;
    },
    enabled: Boolean(projectId),
    staleTime: 30 * 1000,
  });
}

export interface ChangelogResponseDTO {
  success: boolean;
  changelogs: ChangelogEntry[];
  latestVersion: string;
}

/**
 * 取得系統改版資訊與更新歷程
 * 依身分（ADMIN / USER）切分快取，杜絕跨身分快取穿透
 */
export function useChangelogQuery(role?: string) {
  return useQuery({
    queryKey: role ? ["changelog", role] : QUERY_KEYS.changelog,
    queryFn: async (): Promise<ChangelogResponseDTO> => {
      const res = await fetch("/api/changelog", {
        cache: "no-store",
        headers: { "Cache-Control": "no-cache" },
      });
      if (!res.ok) {
        throw new Error("無法讀取改版資訊");
      }
      return (await res.json()) as ChangelogResponseDTO;
    },
    staleTime: 0,
  });
}

export interface AnnouncementResponseDTO {
  success: boolean;
  announcement: SystemAnnouncement | null;
  acknowledgedId: string | null;
}

/**
 * 取得目前啟用中的全體登入公告與當前使用者已讀狀態
 */
export function useAnnouncementQuery(enabled = true) {
  return useQuery({
    queryKey: QUERY_KEYS.announcement,
    queryFn: async (): Promise<AnnouncementResponseDTO> => {
      const res = await fetch("/api/announcement", {
        cache: "no-store",
        headers: { "Cache-Control": "no-cache" },
      });
      if (!res.ok) {
        throw new Error("無法讀取系統公告");
      }
      return (await res.json()) as AnnouncementResponseDTO;
    },
    enabled,
    staleTime: 30 * 1000,
  });
}
