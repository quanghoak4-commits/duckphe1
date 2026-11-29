/**
 * Danh mục model GPT và Claude trên Microsoft Foundry.
 *  - Nếu có tài khoản Azure đã kết nối: quét trực tiếp từ Azure theo từng region (chính xác nhất).
 *  - Nếu chưa: dùng danh sách tĩnh lấy từ tài liệu Microsoft Learn (cập nhật 2026-11-29).
 */
import { tokenForConnection } from "./azureAuth";
import { listSubscriptions } from "./azure";
import { listAvailableModels, REGIONS, isAllowedGpt } from "./azureManage";

export type CatalogEntry = {
  name: string;
  provider: "gpt" | "claude";
  family: string;
  versions: string[];
  regions: string[];
  skus: string[];
  note?: string;
};

export const STATIC_UPDATED = "2026-11-29";

const G = (family: string, name: string, versions: string[], note?: string): CatalogEntry => ({ name, provider: "gpt", family, versions, regions: [], skus: [], note });
const C = (family: string, name: string, note?: string): CatalogEntry => ({ name, provider: "claude", family, versions: [], regions: [], skus: ["GlobalStandard"], note });

// Nguồn: learn.microsoft.com/azure/foundry/foundry-models/concepts/models-sold-directly-by-azure và .../claude-models
const ALL_STATIC: CatalogEntry[] = [
  G("GPT-6.2", "gpt-6.2-astra", ["2026-11-17"]),
  G("GPT-6.2", "gpt-6.2-sol", ["2026-11-17"]),
  G("GPT-6.1", "gpt-6.1-sol", ["2026-09-29"]),
  G("GPT-6.1", "gpt-6.1-terra", ["2026-10-26"]),
  G("GPT-6", "gpt-6-astra", ["2026-09-03"]),
  G("GPT-6", "gpt-6-luna", ["2026-09-22"]),
  G("GPT-6", "gpt-6-sol", ["2026-09-22"]),
  G("GPT-5.6", "gpt-5.6-sol", ["2026-07-09"]),
  G("GPT-5.6", "gpt-5.6-terra", ["2026-07-09"]),
  G("GPT-5.6", "gpt-5.6-luna", ["2026-07-09"]),
  G("GPT-chat-latest", "gpt-chat-latest", ["2026-10-07"], "Preview"),
  G("GPT-5.5", "gpt-5.5", ["2026-04-24"]),
  G("GPT-5.4", "gpt-5.4", ["2026-03-05"]),
  G("GPT-5.4", "gpt-5.4-pro", ["2026-03-05"]),
  G("GPT-5.4", "gpt-5.4-mini", ["2026-03-17"]),
  G("GPT-5.4", "gpt-5.4-nano", ["2026-03-17"]),
  G("GPT-5.3", "gpt-5.3-codex", ["2026-02-24"]),
  G("GPT-5.2", "gpt-5.2", ["2025-12-11"]),
  G("GPT-5.2", "gpt-5.2-codex", ["2026-01-14"]),
  G("GPT-5.1", "gpt-5.1", ["2025-11-13"]),
  G("GPT-5.1", "gpt-5.1-codex", ["2025-11-13"]),
  G("GPT-5.1", "gpt-5.1-codex-mini", ["2025-11-13"]),
  G("GPT-5.1", "gpt-5.1-codex-max", ["2025-12-04"]),
  G("GPT-5", "gpt-5", ["2025-08-07"]),
  G("GPT-5", "gpt-5-mini", ["2025-08-07"]),
  G("GPT-5", "gpt-5-nano", ["2025-08-07"]),
  G("GPT-5", "gpt-5-pro", ["2025-10-06"]),
  G("GPT-5", "gpt-5-codex", ["2025-09-11"]),
  G("GPT-4.1", "gpt-4.1", ["2025-04-14"]),
  G("GPT-4.1", "gpt-4.1-mini", ["2025-04-14"]),
  G("GPT-4.1", "gpt-4.1-nano", ["2025-04-14"]),
  G("o-series", "o3-pro", ["2025-06-10"]),
  G("o-series", "o3", ["2025-04-16"]),
  G("o-series", "o4-mini", ["2025-04-16"]),
  G("o-series", "o3-mini", ["2025-01-31"]),
  G("o-series", "o1", ["2024-12-17"]),
  G("o-series", "codex-mini", ["2025-05-16"]),
  G("GPT-4o", "gpt-4o", ["2024-11-20", "2024-08-06", "2024-05-13"]),
  G("GPT-4o", "gpt-4o-mini", ["2024-07-18"]),
  G("gpt-oss", "gpt-oss-120b", [], "Preview, cần Foundry project"),
  G("gpt-oss", "gpt-oss-20b", [], "Preview"),
  C("Claude 5.x", "claude-opus-5-5", "Chạy trên Azure + Anthropic"),
  C("Claude 5.x", "claude-opus-5-5-fast", "Chạy trên Azure"),
  C("Claude 5.x", "claude-sonnet-5-5", "Chạy trên Azure + Anthropic"),
  C("Claude 5.x", "claude-haiku-5-5", "Chạy trên Azure + Anthropic"),
  C("Claude 5.x", "claude-opus-5", "Chạy trên Azure + Anthropic"),
  C("Claude 5.x", "claude-sonnet-5", "Chạy trên Azure + Anthropic"),
  C("Claude 5.x", "claude-fable-5-2", "Preview, chạy trên Anthropic"),
  C("Claude 5.x", "claude-fable-5-2-fast", "Preview, chạy trên Anthropic"),
  C("Claude 5.x", "claude-fable-5-1", "Preview, chạy trên Anthropic"),
  C("Claude 5.x", "claude-fable-5", "Preview, chạy trên Anthropic"),
  C("Claude 4.x", "claude-opus-4-8", "Chạy trên Azure + Anthropic"),
  C("Claude 4.x", "claude-opus-4-7", "Chạy trên Anthropic"),
  C("Claude 4.x", "claude-opus-4-6", "Chạy trên Anthropic"),
  C("Claude 4.x", "claude-opus-4-5", "Chạy trên Anthropic"),
  C("Claude 4.x", "claude-sonnet-4-6", "Chạy trên Anthropic"),
  C("Claude 4.x", "claude-sonnet-4-5", "Chạy trên Anthropic"),
  C("Claude 4.x", "claude-haiku-4-5", "Chạy trên Azure + Anthropic"),
];

export const STATIC_CATALOG = ALL_STATIC.filter((e) => e.provider === "claude" || isAllowedGpt(e.name));

function familyOf(name: string, provider: "gpt" | "claude"): string {
  if (provider === "claude") {
    const c = name.match(/^claude-[a-z]+-(\d+)/);
    return c ? `Claude ${c[1]}.x` : "Claude";
  }
  const m = name.match(/^gpt-(\d+(?:\.\d+)?)/);
  if (m) return `GPT-${m[1]}`;
  if (/^o\d|codex-mini/.test(name)) return "o-series";
  return "Khác";
}

type Cache = { at: number; entries: CatalogEntry[]; scanned: number; failed: string[] };
const g = globalThis as unknown as { __akmCatalog?: Map<number, Cache> };
const cache = (g.__akmCatalog ??= new Map());
const TTL = 6 * 3600_000;

/** Quét model triển khai được ở mọi region bằng 1 tài khoản Azure. Kết quả lưu tạm 6 giờ. */
export async function liveCatalog(connectionId: number, force = false): Promise<Cache> {
  const hit = cache.get(connectionId);
  if (hit && !force && Date.now() - hit.at < TTL) return hit;
  const token = await tokenForConnection(connectionId);
  const sub = (await listSubscriptions(token)).find((s) => !s.state || s.state === "Enabled");
  if (!sub) throw new Error("Tài khoản này không có subscription nào đang hoạt động.");
  const map = new Map<string, CatalogEntry>();
  const failed: string[] = [];
  const queue = [...REGIONS];
  await Promise.all(
    Array.from({ length: 5 }, async () => {
      while (queue.length) {
        const region = queue.shift()!;
        try {
          for (const m of await listAvailableModels(token, sub.subscriptionId, region)) {
            if (m.provider === "other") continue;
            const e = map.get(m.name) || { name: m.name, provider: m.provider, family: familyOf(m.name, m.provider), versions: [], regions: [], skus: [] };
            if (m.version && !e.versions.includes(m.version)) e.versions.push(m.version);
            if (!e.regions.includes(region)) e.regions.push(region);
            for (const s of m.skus) if (!e.skus.includes(s.name)) e.skus.push(s.name);
            map.set(m.name, e);
          }
        } catch {
          failed.push(region);
        }
      }
    }),
  );
  const notes = new Map(STATIC_CATALOG.map((s) => [s.name, s.note]));
  const entries = [...map.values()].map((e) => ({
    ...e,
    versions: e.versions.sort().reverse(),
    regions: e.regions.sort(),
    note: notes.get(e.name),
  }));
  const result = { at: Date.now(), entries, scanned: REGIONS.length, failed };
  cache.set(connectionId, result);
  return result;
}
