import { getDb } from "./db";
import { keysRepo, type ApiKeyRow, type Provider } from "./repo";
import { keyCosts, emptyCost, addCost, received, cnyPerUsd, type CostStat } from "./costs";

export type SiteRow = { id: number; owner_id: number | null; name: string; domain: string; notes: string; price_cny: number | null; price_claude_cny: number | null; created_at: string };

/** Một key trong 1 website. Key dùng chung nhiều website thì chi phí được chia đều. */
export type SiteKey = ApiKeyRow & { shareCount: number; keyCost: CostStat; siteCost: CostStat };

type ByProvider<T> = { all: T; gpt: T; claude: T };

export type SiteSummary = SiteRow & {
  keys: SiteKey[];
  cost: ByProvider<CostStat>;
  received: ByProvider<{ today: number | null; total: number | null }>;
  activeKeys: number;
};

export const sitesRepo = {
  list(owner?: number | null): SiteRow[] {
    if (owner != null) return getDb().prepare("SELECT * FROM sites WHERE owner_id = ? ORDER BY name").all(owner) as SiteRow[];
    return getDb().prepare("SELECT * FROM sites ORDER BY name").all() as SiteRow[];
  },
  get(id: number): SiteRow | undefined {
    return getDb().prepare("SELECT * FROM sites WHERE id = ?").get(id) as SiteRow | undefined;
  },
  keyIds(siteId: number): number[] {
    return (getDb().prepare("SELECT key_id FROM site_keys WHERE site_id = ?").all(siteId) as { key_id: number }[]).map((r) => r.key_id);
  },
  save(id: number | null, input: { name: string; domain: string; notes: string; priceCny: number | null; priceClaudeCny: number | null; keyIds: number[] }, ownerId?: number): number {
    const db = getDb();
    return db.transaction(() => {
      let siteId = id;
      if (siteId == null) {
        siteId = Number(db.prepare("INSERT INTO sites (name, domain, notes, price_cny, price_claude_cny, owner_id) VALUES (?, ?, ?, ?, ?, ?)").run(input.name, input.domain, input.notes, input.priceCny, input.priceClaudeCny, ownerId ?? null).lastInsertRowid);
      } else {
        db.prepare("UPDATE sites SET name = ?, domain = ?, notes = ?, price_cny = ?, price_claude_cny = ? WHERE id = ?").run(input.name, input.domain, input.notes, input.priceCny, input.priceClaudeCny, siteId);
        db.prepare("DELETE FROM site_keys WHERE site_id = ?").run(siteId);
      }
      const ins = db.prepare("INSERT OR IGNORE INTO site_keys (site_id, key_id) VALUES (?, ?)");
      for (const k of input.keyIds) ins.run(siteId, k);
      return siteId;
    })();
  },
  remove(id: number) {
    getDb().prepare("DELETE FROM sites WHERE id = ?").run(id);
  },
};

/** Tổng hợp chi tiêu và thực nhận của mọi website. */
export function siteSummaries(owner?: number | null): SiteSummary[] {
  const db = getDb();
  const links = db.prepare("SELECT site_id, key_id FROM site_keys").all() as { site_id: number; key_id: number }[];
  const share = new Map<number, number>();
  for (const l of links) share.set(l.key_id, (share.get(l.key_id) || 0) + 1);
  const keys = new Map(keysRepo.list().map((k) => [k.id, k]));
  const costs = keyCosts();
  const rate = cnyPerUsd();

  return sitesRepo.list(owner).map((s) => {
    const siteKeys: SiteKey[] = links
      .filter((l) => l.site_id === s.id && keys.has(l.key_id))
      .map((l) => {
        const k = keys.get(l.key_id)!;
        const n = share.get(k.id) || 1;
        const kc = costs.get(k.id) || emptyCost();
        return { ...k, shareCount: n, keyCost: kc, siteCost: addCost(emptyCost(), kc, 1 / n) };
      });
    const sum = (p?: Provider) => siteKeys.filter((k) => !p || k.provider === p).reduce((a, k) => addCost(a, k.siteCost), emptyCost());
    const cost = { all: sum(), gpt: sum("gpt"), claude: sum("claude") };
    // GPT và Claude có giá bàn riêng (Claude thường cao hơn).
    const rec = (c: CostStat, price: number | null) => ({ today: received(c.today, price, rate), total: received(c.total, price, rate) });
    const gpt = rec(cost.gpt, s.price_cny);
    const claude = rec(cost.claude, s.price_claude_cny);
    const add = (a: number | null, b: number | null) => (a == null && b == null ? null : (a || 0) + (b || 0));
    return {
      ...s,
      keys: siteKeys,
      cost,
      received: { all: { today: add(gpt.today, claude.today), total: add(gpt.total, claude.total) }, gpt, claude },
      activeKeys: siteKeys.filter((k) => k.status === "ok").length,
    };
  });
}
