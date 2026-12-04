export async function register() {
  if (process.env.NEXT_RUNTIME === "nodejs") {
    const { startProductionAutoSettleScheduler } = await import(
      "@/lib/production-scheduler"
    );
    startProductionAutoSettleScheduler();
  }
}
