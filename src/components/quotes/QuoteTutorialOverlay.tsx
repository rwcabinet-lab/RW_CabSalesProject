"use client";

import { useEffect, useState } from "react";
import { ChevronLeft, ChevronRight, GraduationCap, X } from "lucide-react";

export interface QuoteTourStep {
  id: string;
  target: string; // matches [data-tour="..."]
  title: string;
  description: string;
  actionHint: string;
}

interface QuoteTutorialOverlayProps {
  steps: QuoteTourStep[];
  stepIndex: number;
  onPrev: () => void;
  onNext: () => void;
  onClose: () => void;
}

interface RectBox {
  top: number;
  left: number;
  width: number;
  height: number;
}

const PAD = 6;

export function QuoteTutorialOverlay({
  steps,
  stepIndex,
  onPrev,
  onNext,
  onClose,
}: QuoteTutorialOverlayProps) {
  const step = steps[stepIndex];
  const [rect, setRect] = useState<RectBox | null>(null);
  const [vp, setVp] = useState({ w: 1280, h: 720 });

  useEffect(() => {
    if (!step) return;

    const updateRect = () => {
      setVp({ w: window.innerWidth, h: window.innerHeight });
      const el = document.querySelector(`[data-tour="${step.target}"]`) as HTMLElement | null;
      if (!el) {
        setRect(null);
        return;
      }
      const r = el.getBoundingClientRect();
      if (r.width === 0 && r.height === 0) {
        setRect(null);
        return;
      }
      setRect({
        top: Math.max(0, r.top - PAD),
        left: Math.max(0, r.left - PAD),
        width: r.width + PAD * 2,
        height: r.height + PAD * 2,
      });
    };

    const el = document.querySelector(`[data-tour="${step.target}"]`) as HTMLElement | null;
    if (el) {
      el.scrollIntoView({ behavior: "smooth", block: "center", inline: "nearest" });
    }
    const timer = window.setTimeout(updateRect, 250);
    updateRect();

    window.addEventListener("resize", updateRect);
    window.addEventListener("scroll", updateRect, true);
    return () => {
      window.clearTimeout(timer);
      window.removeEventListener("resize", updateRect);
      window.removeEventListener("scroll", updateRect, true);
    };
  }, [step]);

  if (!step) return null;

  const isFirst = stepIndex === 0;
  const isLast = stepIndex === steps.length - 1;

  // 計算說明卡片安全位置（不遮擋聚光燈、不出界）
  const cardW = Math.min(360, vp.w - 24);
  const cardH = 210;
  let cardTop = Math.max(16, (vp.h - cardH) / 2);
  let cardLeft = Math.max(12, (vp.w - cardW) / 2);

  if (rect) {
    const spaceBelow = vp.h - (rect.top + rect.height);
    const spaceAbove = rect.top;
    const spaceRight = vp.w - (rect.left + rect.width);

    if (spaceBelow >= cardH + 16) {
      cardTop = rect.top + rect.height + 12;
      cardLeft = Math.min(Math.max(12, rect.left), vp.w - cardW - 12);
    } else if (spaceAbove >= cardH + 16) {
      cardTop = Math.max(12, rect.top - cardH - 12);
      cardLeft = Math.min(Math.max(12, rect.left), vp.w - cardW - 12);
    } else if (spaceRight >= cardW + 20) {
      cardTop = Math.min(Math.max(12, rect.top), vp.h - cardH - 12);
      cardLeft = rect.left + rect.width + 12;
    } else {
      cardTop = Math.max(12, vp.h - cardH - 16);
      cardLeft = Math.max(12, vp.w - cardW - 16);
    }
  }

  return (
    <div className="pointer-events-none fixed inset-0 z-[60] no-print">
      {/* 四邊半透明遮罩，保留聚光燈區域可直接使用滑鼠點擊與拖曳 */}
      {rect ? (
        <>
          <div
            className="pointer-events-auto fixed bg-slate-900/45 transition-all duration-200"
            style={{ top: 0, left: 0, width: "100vw", height: rect.top }}
          />
          <div
            className="pointer-events-auto fixed bg-slate-900/45 transition-all duration-200"
            style={{ top: rect.top, left: 0, width: rect.left, height: rect.height }}
          />
          <div
            className="pointer-events-auto fixed bg-slate-900/45 transition-all duration-200"
            style={{
              top: rect.top,
              left: rect.left + rect.width,
              width: Math.max(0, vp.w - (rect.left + rect.width)),
              height: rect.height,
            }}
          />
          <div
            className="pointer-events-auto fixed bg-slate-900/45 transition-all duration-200"
            style={{
              top: rect.top + rect.height,
              left: 0,
              width: "100vw",
              height: Math.max(0, vp.h - (rect.top + rect.height)),
            }}
          />
          {/* 聚光燈外框 */}
          <div
            className="pointer-events-none fixed rounded-lg ring-4 ring-blue-500 ring-offset-2 transition-all duration-200"
            style={{
              top: rect.top,
              left: rect.left,
              width: rect.width,
              height: rect.height,
            }}
          />
        </>
      ) : (
        <div className="pointer-events-auto fixed inset-0 bg-slate-900/45" />
      )}

      {/* 步驟說明卡片 */}
      <div
        className="pointer-events-auto fixed z-[61] rounded-xl border border-blue-200 bg-white p-4 shadow-2xl transition-all duration-200"
        style={{ top: cardTop, left: cardLeft, width: cardW }}
      >
        <div className="flex items-start justify-between gap-2">
          <div className="flex items-center gap-1.5 text-[11px] font-bold text-blue-700">
            <GraduationCap className="h-4 w-4" />
            <span>
              範例練習教學 ・ 步驟 {stepIndex + 1} / {steps.length}
            </span>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="rounded p-0.5 text-slate-400 hover:bg-slate-100 hover:text-slate-700"
            title="結束練習並還原"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <h3 className="mt-1.5 text-sm font-extrabold text-slate-900">{step.title}</h3>
        <p className="mt-1 text-xs leading-relaxed text-slate-600">{step.description}</p>
        <div className="mt-2 rounded-md bg-blue-50 px-2.5 py-1.5 text-[11px] font-semibold text-blue-800">
          試試看：{step.actionHint}
        </div>

        <div className="mt-3 flex items-center justify-between gap-2">
          <button
            type="button"
            onClick={onClose}
            className="text-[11px] font-semibold text-slate-500 hover:text-slate-800"
          >
            結束練習並還原
          </button>
          <div className="flex items-center gap-1.5">
            <button
              type="button"
              disabled={isFirst}
              onClick={onPrev}
              className="flex h-7 items-center gap-0.5 rounded-md border border-slate-300 bg-white px-2 text-xs font-bold text-slate-700 hover:bg-slate-100 disabled:opacity-40"
            >
              <ChevronLeft className="h-3.5 w-3.5" /> 上一步
            </button>
            <button
              type="button"
              onClick={isLast ? onClose : onNext}
              className="flex h-7 items-center gap-0.5 rounded-md bg-blue-600 px-3 text-xs font-bold text-white hover:bg-blue-700"
            >
              {isLast ? "完成練習" : "下一步"}
              {!isLast && <ChevronRight className="h-3.5 w-3.5" />}
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
