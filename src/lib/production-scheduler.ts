import { getTaiwanDateString } from "@/lib/schedule-engine";
import { MilestoneService } from "@/lib/services/milestone-service";

const TAIPEI_OFFSET_MS = 8 * 60 * 60 * 1000;
const MIDNIGHT_SETTLE_GRACE_MS = 5 * 1000; // 台灣時間凌晨 00:00:05 執行，避免臨界秒差

const globalForScheduler = globalThis as unknown as {
  productionSchedulerStarted?: boolean;
  productionMidnightTimer?: ReturnType<typeof setTimeout>;
};

/**
 * 計算距離下一次台灣時間 (UTC+8) 凌晨 00:00:05 所需的毫秒數
 */
export function msUntilNextTaiwanMidnight(now: Date = new Date()): number {
  const taipeiNowMs = now.getTime() + TAIPEI_OFFSET_MS;
  const currentDateStr = getTaiwanDateString(now);
  const [year, month, day] = currentDateStr.split("-").map(Number);
  const nextMidnightTaipeiUtcMs = Date.UTC(year, month - 1, day + 1, 0, 0, 0, 0);
  const diffMs = nextMidnightTaipeiUtcMs - taipeiNowMs + MIDNIGHT_SETTLE_GRACE_MS;
  return Math.max(1000, diffMs);
}

/**
 * 啟動常駐排程器：
 * - 服務啟動時若當日尚未執行每日結算，非同步執行一次備援批次檢查
 * - 精準對齊台灣時間每日凌晨 00:00:05 主動批次結算 5-1 生產 ➔ 5-2 出貨，即使無人登入亦準時切換
 */
export function startProductionAutoSettleScheduler(): void {
  if (typeof process === "undefined" || process.env.VITEST) return;
  if (globalForScheduler.productionSchedulerStarted) return;
  globalForScheduler.productionSchedulerStarted = true;

  const armNextMidnightTimer = () => {
    const delayMs = msUntilNextTaiwanMidnight(new Date());
    const timer = setTimeout(async () => {
      try {
        await MilestoneService.settleAllDueProductionMilestones(new Date(), "scheduler");
      } catch (err) {
        console.error("[ProductionScheduler] Midnight auto-settle failed:", err);
      } finally {
        armNextMidnightTimer();
      }
    }, delayMs);

    if (typeof timer.unref === "function") {
      timer.unref();
    }
    globalForScheduler.productionMidnightTimer = timer;
  };

  // 啟動後非同步執行一次當日備援結算（不阻塞 Next.js server 啟動）
  setTimeout(() => {
    void MilestoneService.settleAllDueProductionMilestones(new Date(), "fallback").catch((err) => {
      console.error("[ProductionScheduler] Startup catch-up settle failed:", err);
    });
  }, 3000).unref?.();

  armNextMidnightTimer();
}
