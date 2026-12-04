"use client";

import { useEffect } from "react";
import { usePathname, useRouter } from "next/navigation";
import { RefreshCw } from "lucide-react";
import { useSessionQuery } from "@/hooks/useQueries";
import {
  canPagesAccessPath,
  isAlwaysAllowedAuthenticatedPath,
  type PageAccessKey,
} from "@/lib/page-access";

function isPublicOrExemptPath(pathname: string): boolean {
  if (!pathname) return true;
  if (pathname === "/login" || pathname === "/forbidden") return true;
  return isAlwaysAllowedAuthenticatedPath(pathname);
}

/**
 * 貫徹「各層級可瀏覽頁面」之客戶端頁面守衛：
 * 依照系統管理員於資料庫調整後的即時頁面授權清單，阻止無權限角色存取頁面或觸發未授權查詢。
 */
export function PageAccessGuard({ children }: { children: React.ReactNode }) {
  const pathname = usePathname() || "/";
  const router = useRouter();
  const exempt = isPublicOrExemptPath(pathname);
  const { data: sessionUser, isLoading } = useSessionQuery();

  const allowed =
    exempt ||
    !sessionUser ||
    canPagesAccessPath(
      sessionUser.role,
      sessionUser.accessiblePages as PageAccessKey[],
      pathname,
    );

  useEffect(() => {
    if (!exempt && sessionUser && !allowed) {
      router.replace("/forbidden");
    }
  }, [exempt, sessionUser, allowed, router]);

  if (exempt) {
    return <>{children}</>;
  }

  if (isLoading && !sessionUser) {
    return (
      <div className="flex flex-col items-center justify-center min-h-[360px] p-12">
        <RefreshCw className="w-7 h-7 text-blue-600 animate-spin mb-2" />
        <p className="text-sm text-slate-500 font-medium">正在確認頁面存取權限...</p>
      </div>
    );
  }

  if (sessionUser && !allowed) {
    return (
      <div className="flex flex-col items-center justify-center min-h-[360px] p-12">
        <RefreshCw className="w-7 h-7 text-amber-600 animate-spin mb-2" />
        <p className="text-sm text-slate-600 font-medium">目前層級無權限瀏覽此頁面，正在導向...</p>
      </div>
    );
  }

  return <>{children}</>;
}
