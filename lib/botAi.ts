/**
 * Trợ lý AI cho bot Telegram: người dùng nhắn bình thường (không cần lệnh),
 * bot hỏi Claude (chạy trên chính key Azure Foundry của bạn) kèm công cụ đọc số liệu của web.
 */
import { getDb } from "./db";
import { getSetting, setSetting, cnyPerUsd, keyCosts, emptyCost, todayUtc } from "./costs";
import { keysRepo } from "./repo";
import { normalizeEndpoint } from "./azure";
import { siteSummaries } from "./sites";

export type AiTarget = { keyId: number; deployment: string };
export type AiOption = AiTarget & { label: string };

/** Mọi deployment Claude đang có (để chọn trong Cài đặt). */
export function aiOptions(): AiOption[] {
  const keys = new Map(keysRepo.list().map((k) => [k.id, k]));
  return keysRepo
    .deployments()
    .filter((d) => /claude/i.test(`${d.model || ""} ${d.name}`) && keys.has(d.key_id))
    .map((d) => {
      const k = keys.get(d.key_id)!;
      return { keyId: k.id, deployment: d.name, label: `${d.name} · ${k.label || k.resource_name || `Key #${k.id}`}${k.status === "error" ? " (lỗi)" : ""}` };
    });
}

export function getAiSetting(): AiTarget | "off" | null {
  const v = getSetting("bot_ai", "");
  if (v === "off") return "off";
  try {
    const t = JSON.parse(v) as AiTarget;
    return t.keyId && t.deployment ? t : null;
  } catch {
    return null;
  }
}
export function setAiSetting(v: AiTarget | "off" | null) {
  setSetting("bot_ai", v === "off" ? "off" : v ? JSON.stringify(v) : "");
}

/** Model đang dùng: theo Cài đặt, nếu để "Tự động" thì chọn deployment Claude tốt nhất của key đang hoạt động. */
export function resolveAi(): AiTarget | null {
  const s = getAiSetting();
  if (s === "off") return null;
  if (s) return s;
  const keys = new Map(keysRepo.list().map((k) => [k.id, k]));
  const rank = (n: string) => (/sonnet/i.test(n) ? 0 : /opus/i.test(n) ? 1 : /haiku/i.test(n) ? 2 : 3);
  const opts = aiOptions()
    .filter((o) => keys.get(o.keyId)?.status !== "error")
    .sort((a, b) => rank(a.deployment) - rank(b.deployment));
  return opts[0] ?? null;
}

// ───── Công cụ cho AI ─────
const r2 = (n: number | null | undefined) => (n == null ? null : Math.round(n * 100) / 100);

function siteShares() {
  const links = getDb().prepare("SELECT site_id, key_id FROM site_keys").all() as { site_id: number; key_id: number }[];
  const share = new Map<number, number>();
  for (const l of links) share.set(l.key_id, (share.get(l.key_id) || 0) + 1);
  return { links, share };
}

function toolOverview() {
  const keys = keysRepo.list();
  const costs = keyCosts();
  const sum = (p?: string) =>
    keys
      .filter((k) => !p || k.provider === p)
      .reduce((a, k) => {
        const c = costs.get(k.id) || emptyCost();
        return { hom_nay: a.hom_nay + c.today, moi_gio: a.moi_gio + c.perHour, tong: a.tong + c.total };
      }, { hom_nay: 0, moi_gio: 0, tong: 0 });
  const round = (o: { hom_nay: number; moi_gio: number; tong: number }) => ({ hom_nay: r2(o.hom_nay), moi_gio: r2(o.moi_gio), tong: r2(o.tong) });
  const sites = siteSummaries();
  const rec = (p: "all" | "gpt" | "claude") => r2(sites.reduce((s, x) => s + (x.received[p].total || 0), 0));
  return {
    don_vi: "USD",
    ngay_utc: todayUtc(),
    ti_gia_te_moi_usd: cnyPerUsd(),
    tat_ca: { ...round(sum()), thuc_nhan_tong: rec("all") },
    gpt: { ...round(sum("gpt")), thuc_nhan_tong: rec("gpt") },
    claude: { ...round(sum("claude")), thuc_nhan_tong: rec("claude") },
    so_key: keys.length,
    so_key_loi: keys.filter((k) => k.status === "error").length,
    so_ban: sites.length,
  };
}

function toolSites(filter?: string) {
  let sites = siteSummaries();
  if (filter) {
    const f = filter.toLowerCase();
    sites = sites.filter((s) => s.name.toLowerCase().includes(f) || s.domain.toLowerCase().includes(f));
  }
  return sites.map((s) => ({
    ten: s.name,
    ten_mien: s.domain,
    gia_gpt_te: s.price_cny,
    gia_claude_te: s.price_claude_cny,
    chi_phi: {
      tat_ca: { hom_nay: r2(s.cost.all.today), moi_gio: r2(s.cost.all.perHour), tong: r2(s.cost.all.total) },
      gpt: { hom_nay: r2(s.cost.gpt.today), tong: r2(s.cost.gpt.total) },
      claude: { hom_nay: r2(s.cost.claude.today), tong: r2(s.cost.claude.total) },
    },
    thuc_nhan: {
      tat_ca: { hom_nay: r2(s.received.all.today), tong: r2(s.received.all.total) },
      gpt: { hom_nay: r2(s.received.gpt.today), tong: r2(s.received.gpt.total) },
      claude: { hom_nay: r2(s.received.claude.today), tong: r2(s.received.claude.total) },
    },
    key: s.keys.map((k) => ({
      ten: k.label || `Key #${k.id}`,
      loai: k.provider,
      endpoint: k.endpoint,
      region: k.region,
      trang_thai: k.status,
      dung_chung_so_ban: k.shareCount,
      chi_phi_cua_ban_nay: { hom_nay: r2(k.siteCost.today), tong: r2(k.siteCost.total) },
    })),
  }));
}

function toolKeys(filter?: string) {
  const costs = keyCosts();
  const deps = keysRepo.deployments();
  const { links, share } = siteShares();
  const siteNames = new Map((getDb().prepare("SELECT id, name FROM sites").all() as { id: number; name: string }[]).map((s) => [s.id, s.name]));
  let keys = keysRepo.list();
  if (filter) {
    const f = filter.toLowerCase();
    keys = keys.filter((k) => `${k.label} ${k.endpoint} ${k.resource_name || ""} ${k.region || ""} ${k.provider}`.toLowerCase().includes(f));
  }
  return keys.map((k) => {
    const c = costs.get(k.id) || emptyCost();
    return {
      ten: k.label || `Key #${k.id}`,
      loai: k.provider,
      endpoint: k.endpoint,
      region: k.region,
      trang_thai: k.status,
      loi: k.status === "error" ? (k.last_error || "").slice(0, 200) : undefined,
      kiem_tra_luc: k.last_checked_at,
      deployments: deps.filter((d) => d.key_id === k.id).map((d) => d.model || d.name),
      chi_phi: { hom_nay: r2(c.today), moi_gio: r2(c.perHour), tong: r2(c.total) },
      ban: links.filter((l) => l.key_id === k.id).map((l) => siteNames.get(l.site_id)),
      dung_chung_so_ban: share.get(k.id) || 0,
    };
  });
}

function toolDaily(days = 7, site?: string, provider?: string) {
  const n = Math.min(90, Math.max(1, Math.floor(days)));
  const from = new Date(Date.now() - (n - 1) * 86400_000).toISOString().slice(0, 10);
  const rows = getDb()
    .prepare("SELECT c.key_id, c.day, c.cost, k.provider FROM cost_daily c JOIN api_keys k ON k.id = c.key_id WHERE c.day >= ? ORDER BY c.day")
    .all(from) as { key_id: number; day: string; cost: number; provider: string }[];
  const rate = cnyPerUsd();
  let weight: Map<number, number> | null = null; // key -> hệ số chia cho bàn
  let price: { gpt: number | null; claude: number | null } | null = null;
  if (site) {
    const f = site.toLowerCase();
    const s = (getDb().prepare("SELECT * FROM sites").all() as { id: number; name: string; domain: string; price_cny: number | null; price_claude_cny: number | null }[]).find(
      (x) => x.name.toLowerCase().includes(f) || x.domain.toLowerCase().includes(f),
    );
    if (!s) return { loi: `Không có bàn nào khớp "${site}"` };
    const { links, share } = siteShares();
    weight = new Map(links.filter((l) => l.site_id === s.id).map((l) => [l.key_id, 1 / (share.get(l.key_id) || 1)]));
    price = { gpt: s.price_cny, claude: s.price_claude_cny };
  }
  const byDay = new Map<string, { gpt: number; claude: number }>();
  for (const r of rows) {
    if (provider && r.provider !== provider) continue;
    const w = weight ? weight.get(r.key_id) : 1;
    if (!w) continue;
    const d = byDay.get(r.day) || { gpt: 0, claude: 0 };
    d[r.provider === "claude" ? "claude" : "gpt"] += r.cost * w;
    byDay.set(r.day, d);
  }
  return {
    don_vi: "USD",
    ban: site ?? "tất cả",
    ngay: [...byDay.entries()].map(([day, d]) => ({
      ngay: day,
      gpt: r2(d.gpt),
      claude: r2(d.claude),
      tong: r2(d.gpt + d.claude),
      ...(price
        ? { thuc_nhan: r2((price.gpt != null ? (d.gpt * price.gpt) / rate : 0) + (price.claude != null ? (d.claude * price.claude) / rate : 0)) }
        : {}),
    })),
  };
}

const TOOLS = [
  { name: "tong_quan", description: "Tổng chi phí hôm nay, ước tính mỗi giờ, tổng mọi ngày và thực nhận, tách GPT/Claude. Kèm số key, key lỗi, số bàn.", input_schema: { type: "object", properties: {} } },
  {
    name: "xem_ban",
    description: "Danh sách bàn (website bán API, vd abc.com): giá bán tệ, chi phí, thực nhận, các key đang chạy. Có thể lọc theo tên/tên miền.",
    input_schema: { type: "object", properties: { loc: { type: "string", description: "Một phần tên hoặc tên miền bàn" } } },
  },
  {
    name: "xem_key",
    description: "Danh sách key API: loại (gpt/claude), endpoint, region, trạng thái, lỗi, deployment, chi phí, thuộc bàn nào. Có thể lọc theo tên/endpoint/region.",
    input_schema: { type: "object", properties: { loc: { type: "string" } } },
  },
  {
    name: "chi_phi_theo_ngay",
    description: "Chi phí từng ngày (USD, ngày theo UTC) trong N ngày gần nhất, tách GPT/Claude. Lọc theo bàn thì kèm thực nhận từng ngày.",
    input_schema: {
      type: "object",
      properties: {
        so_ngay: { type: "integer", description: "Mặc định 7, tối đa 90" },
        ban: { type: "string", description: "Tên hoặc tên miền bàn" },
        loai: { type: "string", enum: ["gpt", "claude"] },
      },
    },
  },
  { name: "cap_nhat", description: "Lấy số liệu mới từ Azure ngay (mất khoảng 10-60 giây). Chỉ dùng khi người dùng yêu cầu cập nhật/làm mới.", input_schema: { type: "object", properties: {} } },
];

async function runTool(name: string, input: Record<string, any>): Promise<unknown> {
  switch (name) {
    case "tong_quan":
      return toolOverview();
    case "xem_ban":
      return toolSites(input.loc);
    case "xem_key":
      return toolKeys(input.loc);
    case "chi_phi_theo_ngay":
      return toolDaily(input.so_ngay ?? 7, input.ban, input.loai);
    case "cap_nhat": {
      const { refreshAll } = await import("./refresh");
      await refreshAll();
      return { ok: true, ...toolOverview() };
    }
    default:
      return { loi: "Không có công cụ này" };
  }
}

// ───── Hội thoại ─────
type Msg = { role: "user" | "assistant"; content: any };
const g = globalThis as unknown as { __akmAiHistory?: Map<number, Msg[]> };
const history = (g.__akmAiHistory ??= new Map());

const SYSTEM = () =>
  [
    "Bạn là trợ lý trong bot Telegram của Key Manager, web quản lý key API Azure AI Foundry (GPT và Claude) của một nhóm bán API.",
    "Luôn trả lời bằng tiếng Việt, ngắn gọn, dễ đọc trên điện thoại. Không dùng Markdown (không **, #, bảng); xuống dòng và dấu • là đủ.",
    "Khi câu hỏi cần số liệu, gọi công cụ để lấy, không đoán. Tiền ghi dạng $12.34.",
    "Thuật ngữ: 'bàn' = website bán API (vd abc.com). 'Thực nhận' = chi phí × giá bàn (tệ cho mỗi $1) ÷ tỉ giá (tệ/$). Giá GPT và Claude của mỗi bàn tách riêng.",
    "Số liệu chi phí Azure thường chậm vài giờ; 'hôm nay' tính theo ngày UTC.",
    "Bạn chỉ đọc được số liệu và làm mới số liệu. Nếu được nhờ thêm/sửa/xoá key, bàn, tài khoản, hãy nói người dùng làm trên web https://duckpheai.com.",
    `Giờ hiện tại (Việt Nam): ${new Date(Date.now() + 7 * 3600_000).toISOString().slice(0, 16).replace("T", " ")}.`,
  ].join("\n");

export function clearHistory(chatId: number) {
  history.delete(chatId);
}

/** Trả lời 1 tin nhắn tự do. Trả về văn bản thuần (chưa escape HTML). */
export async function askAi(chatId: number, text: string, onWorking?: () => void): Promise<string> {
  const target = resolveAi();
  if (!target) {
    return getAiSetting() === "off"
      ? "Trợ lý AI đang tắt. Dùng lệnh /chiphi, /ban, /key, /capnhat, hoặc bật lại trong Cài đặt trên web."
      : "Chưa có deployment Claude nào để bot dùng. Hãy deploy 1 model Claude (vd Sonnet) trong tab Tài khoản Azure, hoặc chọn model trong Cài đặt → Bot Telegram.";
  }
  const key = keysRepo.get(target.keyId);
  if (!key) return "Key dùng cho trợ lý AI không còn. Chọn lại model trong Cài đặt → Bot Telegram.";
  const apiKey = keysRepo.secret(key.id);
  const url = `${normalizeEndpoint(key.endpoint)}/anthropic/v1/messages`;

  const past = history.get(chatId) || [];
  const msgs: Msg[] = [...past, { role: "user", content: text }];

  for (let step = 0; step < 6; step++) {
    const res = await fetch(url, {
      method: "POST",
      headers: { "x-api-key": apiKey, "anthropic-version": "2023-06-01", "content-type": "application/json" },
      body: JSON.stringify({ model: target.deployment, max_tokens: 1500, system: SYSTEM(), tools: TOOLS, messages: msgs }),
      signal: AbortSignal.timeout(90_000),
      cache: "no-store",
    });
    if (!res.ok) {
      const body = (await res.text()).slice(0, 300);
      throw new Error(`Claude (${target.deployment}) lỗi ${res.status}: ${body}`);
    }
    const j = (await res.json()) as { content: any[]; stop_reason: string };
    msgs.push({ role: "assistant", content: j.content });
    if (j.stop_reason !== "tool_use") {
      const answer = j.content.filter((b) => b.type === "text").map((b) => b.text).join("\n").trim();
      // Chỉ nhớ câu hỏi + câu trả lời (không lưu kết quả công cụ), giữ 10 lượt gần nhất.
      history.set(chatId, [...past, { role: "user", content: text }, { role: "assistant", content: answer || "..." }].slice(-20));
      return answer || "(không có câu trả lời)";
    }
    const results = [];
    for (const b of j.content.filter((b) => b.type === "tool_use")) {
      if (b.name === "cap_nhat") onWorking?.();
      let out: unknown;
      try {
        out = await runTool(b.name, b.input || {});
      } catch (e) {
        out = { loi: (e as Error).message };
      }
      results.push({ type: "tool_result", tool_use_id: b.id, content: JSON.stringify(out) });
    }
    msgs.push({ role: "user", content: results });
  }
  return "Câu hỏi này cần quá nhiều bước, bạn hỏi cụ thể hơn giúp mình nhé.";
}
