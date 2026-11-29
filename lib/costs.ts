import { getDb } from "./db";

export type CostStat = { today: number; total: number; perHour: number; days: number };
export const emptyCost = (): CostStat => ({ today: 0, total: 0, perHour: 0, days: 0 });

/** Ngày hôm nay theo UTC (Azure Cost Management tính ngày theo UTC). */
export const todayUtc = () => new Date().toISOString().slice(0, 10);

export function saveDailyCosts(keyId: number, rows: { day: string; cost: number; currency: string }[]) {
  const db = getDb();
  const up = db.prepare(
    "INSERT INTO cost_daily (key_id, day, cost, currency) VALUES (?, ?, ?, ?) ON CONFLICT(key_id, day) DO UPDATE SET cost = excluded.cost, currency = excluded.currency",
  );
  db.transaction(() => rows.forEach((r) => up.run(keyId, r.day, r.cost, r.currency)))();
}

export function hasCostHistory(keyIds: number[]): boolean {
  if (!keyIds.length) return false;
  const r = getDb()
    .prepare(`SELECT COUNT(*) AS c FROM cost_daily WHERE key_id IN (${keyIds.map(() => "?").join(",")})`)
    .get(...keyIds) as { c: number };
  return r.c > 0;
}

/**
 * Chi phí từng key: hôm nay, tổng mọi ngày, và ước tính theo giờ.
 * Ước tính/giờ = chi phí hôm nay / số giờ đã qua trong ngày; nếu hôm nay Azure chưa cập nhật thì lấy hôm qua / 24.
 */
export function keyCosts(): Map<number, CostStat> {
  const today = todayUtc();
  const yesterday = new Date(Date.now() - 86400_000).toISOString().slice(0, 10);
  const now = new Date();
  const hoursToday = Math.max(1, now.getUTCHours() + now.getUTCMinutes() / 60);
  const rows = getDb()
    .prepare(
      `SELECT key_id, SUM(cost) AS total, COUNT(*) AS days,
         SUM(CASE WHEN day = ? THEN cost ELSE 0 END) AS today,
         SUM(CASE WHEN day = ? THEN cost ELSE 0 END) AS yesterday
       FROM cost_daily GROUP BY key_id`,
    )
    .all(today, yesterday) as { key_id: number; total: number; days: number; today: number; yesterday: number }[];
  const out = new Map<number, CostStat>();
  for (const r of rows) {
    out.set(r.key_id, {
      today: r.today,
      total: r.total,
      days: r.days,
      perHour: r.today > 0 ? r.today / hoursToday : r.yesterday / 24,
    });
  }
  return out;
}

export function addCost(a: CostStat, b: CostStat, factor = 1): CostStat {
  return { today: a.today + b.today * factor, total: a.total + b.total * factor, perHour: a.perHour + b.perHour * factor, days: Math.max(a.days, b.days) };
}

// ───── Cài đặt chung ─────
export function getSetting(key: string, fallback: string): string {
  const r = getDb().prepare("SELECT value FROM app_settings WHERE key = ?").get(key) as { value: string } | undefined;
  return r?.value ?? fallback;
}
export function setSetting(key: string, value: string) {
  getDb().prepare("INSERT INTO app_settings (key, value) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value").run(key, value);
}
export const cnyPerUsd = () => Number(getSetting("cny_per_usd", "6.7")) || 6.7;

/** Thực nhận (USD) = chi phí (USD) × giá bán (tệ cho mỗi 1$) ÷ tỉ giá (tệ/1$). */
export function received(costUsd: number, priceCny: number | null | undefined, rate = cnyPerUsd()): number | null {
  if (priceCny == null) return null;
  return (costUsd * priceCny) / rate;
}
