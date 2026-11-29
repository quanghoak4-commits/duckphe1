export async function register() {
  if (process.env.NEXT_RUNTIME !== "nodejs") return;
  const minutes = Number(process.env.REFRESH_INTERVAL_MINUTES ?? 60);
  const { getDb } = await import("./lib/db");
  getDb(); // chạy migration + tạo admin đầu tiên ngay khi khởi động
  if (process.env.TELEGRAM_DISABLED !== "true") {
    const { startTelegramBot } = await import("./lib/telegram");
    startTelegramBot();
  }
  if (!minutes || minutes <= 0) return;
  const { refreshAll } = await import("./lib/refresh");
  const run = () => refreshAll().catch((e) => console.error("[refresh]", e));
  setTimeout(run, 30_000);
  setInterval(run, minutes * 60_000);
}
