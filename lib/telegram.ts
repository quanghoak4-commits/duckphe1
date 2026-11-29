/**
 * Bot Telegram: xem chi phí, các bàn, trạng thái key và nhận báo cáo/cảnh báo.
 * Dùng long polling (getUpdates) nên không cần mở cổng hay webhook.
 */
import crypto from "node:crypto";
import { getSetting, setSetting, keyCosts, emptyCost, cnyPerUsd } from "./costs";
import { encrypt, decrypt } from "./crypto";
import { keysRepo } from "./repo";
import { siteSummaries } from "./sites";
import { fmtUsd } from "./format";
import { askAi, clearHistory } from "./botAi";

const API = process.env.TELEGRAM_API_URL || "https://api.telegram.org";

// ───── Cấu hình (lưu trong app_settings) ─────
export function getBotToken(): string | null {
  const enc = getSetting("telegram_token_enc", "");
  // Token nhập trên web được ưu tiên; nếu chưa có thì dùng TELEGRAM_BOT_TOKEN trong .env.
  if (!enc) return process.env.TELEGRAM_BOT_TOKEN?.trim() || null;
  try {
    return decrypt(enc);
  } catch {
    return null;
  }
}
export function setBotToken(token: string | null) {
  setSetting("telegram_token_enc", token ? encrypt(token) : "");
  setSetting("telegram_offset", "0");
}
export type LinkedChat = { id: number; name: string };
export function linkedChats(): LinkedChat[] {
  try {
    return JSON.parse(getSetting("telegram_chats", "[]"));
  } catch {
    return [];
  }
}
function saveChats(chats: LinkedChat[]) {
  setSetting("telegram_chats", JSON.stringify(chats));
}
export function unlinkChat(id: number) {
  saveChats(linkedChats().filter((c) => c.id !== id));
}
export const reportHour = () => Number(getSetting("telegram_report_hour", "9"));

/** Mã liên kết dùng 1 lần, hết hạn sau 10 phút. */
export function newLinkCode(): string {
  const code = crypto.randomBytes(3).toString("hex").toUpperCase();
  setSetting("telegram_link", JSON.stringify({ code, exp: Date.now() + 10 * 60_000 }));
  return code;
}

// ───── Gọi Telegram API ─────
async function tg<T = any>(token: string, method: string, body?: Record<string, unknown>, timeoutMs = 15_000): Promise<T> {
  const res = await fetch(`${API}/bot${token}/${method}`, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify(body ?? {}),
    signal: AbortSignal.timeout(timeoutMs),
    cache: "no-store",
  });
  const j = (await res.json()) as { ok: boolean; result: T; description?: string };
  if (!j.ok) throw new Error(j.description || `Telegram lỗi ${res.status}`);
  return j.result;
}

export async function checkToken(token: string): Promise<string> {
  const me = await tg<{ username: string }>(token, "getMe");
  return me.username;
}

async function send(token: string, chatId: number, text: string) {
  // Telegram giới hạn 4096 ký tự / tin.
  for (let i = 0; i < text.length; i += 4000) {
    await tg(token, "sendMessage", { chat_id: chatId, text: text.slice(i, i + 4000), parse_mode: "HTML", disable_web_page_preview: true });
  }
}

/** Gửi tới mọi chat đã liên kết. Lỗi được bỏ qua để không làm hỏng việc khác. */
export async function notifyAll(text: string) {
  const token = getBotToken();
  if (!token) return;
  for (const c of linkedChats()) await send(token, c.id, text).catch((e) => console.warn("[telegram]", e.message));
}

// ───── Nội dung tin nhắn ─────
const esc = (s: string) => s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");

export function costText(): string {
  const keys = keysRepo.list();
  const costs = keyCosts();
  const sum = (p?: string) => {
    const ks = keys.filter((k) => !p || k.provider === p);
    return ks.reduce((a, k) => {
      const c = costs.get(k.id) || emptyCost();
      return { today: a.today + c.today, hour: a.hour + c.perHour, total: a.total + c.total };
    }, { today: 0, hour: 0, total: 0 });
  };
  const sites = siteSummaries();
  const rec = (p: "all" | "gpt" | "claude") => sites.reduce((s, x) => s + (x.received[p].total || 0), 0);
  const line = (label: string, c: ReturnType<typeof sum>, r: number) =>
    `<b>${label}</b>\nHôm nay: ${fmtUsd(c.today)} · ~${fmtUsd(c.hour)}/giờ\nTổng: ${fmtUsd(c.total)} · Thực nhận: ${fmtUsd(r)}`;
  return [
    "💰 <b>Chi phí</b>",
    line("Tất cả", sum(), rec("all")),
    line("GPT", sum("gpt"), rec("gpt")),
    line("Claude", sum("claude"), rec("claude")),
    `<i>Tỉ giá ${cnyPerUsd()} tệ = 1 $. Số liệu Azure chậm vài giờ.</i>`,
  ].join("\n\n");
}

export function sitesText(filter?: string): string {
  let sites = siteSummaries();
  if (filter) {
    const f = filter.toLowerCase();
    sites = sites.filter((s) => s.name.toLowerCase().includes(f) || s.domain.toLowerCase().includes(f));
    if (!sites.length) return `Không tìm thấy bàn nào khớp "${esc(filter)}".`;
  }
  if (!sites.length) return "Chưa có bàn nào.";
  return sites
    .map((s) => {
      const head = `🖥 <b>${esc(s.name)}</b>${s.domain && s.domain !== s.name ? ` (${esc(s.domain)})` : ""}`;
      const price = [s.price_cny != null ? `GPT ${s.price_cny} tệ` : null, s.price_claude_cny != null ? `Claude ${s.price_claude_cny} tệ` : null].filter(Boolean).join(" · ");
      const body = `Hôm nay: ${fmtUsd(s.cost.all.today)} · Tổng: ${fmtUsd(s.cost.all.total)}\nThực nhận: <b>${fmtUsd(s.received.all.total)}</b>${price ? `\nGiá: ${price}` : ""}`;
      const keys = filter ? "\n" + s.keys.map((k) => `• ${esc(k.label || `Key #${k.id}`)} [${k.provider === "claude" ? "Claude" : "GPT"}]: ${fmtUsd(k.siteCost.total)}${k.status === "error" ? " ⚠️" : ""}`).join("\n") : "";
      return `${head}\n${body}${keys}`;
    })
    .join("\n\n");
}

export function keysText(): string {
  const keys = keysRepo.list();
  if (!keys.length) return "Chưa có key nào.";
  const bad = keys.filter((k) => k.status === "error");
  const head = `🔑 <b>Key</b>: ${keys.length - bad.length}/${keys.length} hoạt động`;
  if (!bad.length) return `${head}\nTất cả key đều ổn ✅`;
  return `${head}\n\n<b>Key lỗi:</b>\n${bad.map((k) => `⚠️ ${esc(k.label || `Key #${k.id}`)}: ${esc((k.last_error || "").slice(0, 150))}`).join("\n")}`;
}

const HELP = [
  "Cứ nhắn bình thường, vd: <i>hôm nay tiêu bao nhiêu?</i>, <i>bàn abc.com thực nhận được bao nhiêu?</i>, <i>key nào đang lỗi?</i>",
  "",
  "<b>Hoặc dùng lệnh:</b>",
  "/chiphi – chi phí hôm nay, theo giờ, tổng và thực nhận (GPT/Claude)",
  "/ban – danh sách bàn",
  "/ban tên – chi tiết 1 bàn",
  "/key – trạng thái key, key lỗi",
  "/capnhat – lấy số liệu mới từ Azure",
  "/moi – bắt đầu cuộc trò chuyện mới với trợ lý",
].join("\n");

// ───── Xử lý tin nhắn ─────
async function handle(token: string, msg: { chat: { id: number; title?: string; first_name?: string; username?: string }; text?: string }) {
  const chatId = msg.chat.id;
  const text = (msg.text || "").trim();
  const [cmdRaw, ...rest] = text.split(/\s+/);
  const cmd = cmdRaw.toLowerCase().replace(/@.*$/, "");
  const arg = rest.join(" ");
  const allowed = linkedChats().some((c) => c.id === chatId);

  if (cmd === "/link" || (cmd === "/start" && arg)) {
    const code = (cmd === "/link" ? arg : arg).toUpperCase();
    const link = JSON.parse(getSetting("telegram_link", "{}")) as { code?: string; exp?: number };
    if (link.code && link.code === code && (link.exp || 0) > Date.now()) {
      const name = msg.chat.title || msg.chat.first_name || msg.chat.username || String(chatId);
      saveChats([...linkedChats().filter((c) => c.id !== chatId), { id: chatId, name }]);
      setSetting("telegram_link", "{}");
      return send(token, chatId, `✅ Đã liên kết với Key Manager.\n\n${HELP}`);
    }
    return send(token, chatId, "Mã liên kết sai hoặc đã hết hạn. Lấy mã mới ở trang Cài đặt trên web.");
  }
  if (!allowed) {
    return send(token, chatId, "Chat này chưa được liên kết. Vào trang Cài đặt trên web, bấm \"Tạo mã liên kết\" rồi gửi /link MÃ cho bot.");
  }
  switch (cmd) {
    case "/start":
    case "/help":
      return send(token, chatId, HELP);
    case "/chiphi":
      return send(token, chatId, costText());
    case "/ban":
      return send(token, chatId, sitesText(arg || undefined));
    case "/key":
      return send(token, chatId, keysText());
    case "/capnhat": {
      await send(token, chatId, "⏳ Đang lấy số liệu mới từ Azure...");
      const { refreshAll } = await import("./refresh");
      await refreshAll();
      return send(token, chatId, costText());
    }
    case "/moi":
      clearHistory(chatId);
      return send(token, chatId, "Đã bắt đầu cuộc trò chuyện mới.");
    default: {
      if (text.startsWith("/")) return send(token, chatId, HELP);
      // Tin nhắn thường: hỏi trợ lý AI.
      const typing = () => tg(token, "sendChatAction", { chat_id: chatId, action: "typing" }).catch(() => {});
      typing();
      const timer = setInterval(typing, 5000);
      try {
        const answer = await askAi(chatId, text, () => send(token, chatId, "⏳ Đang lấy số liệu mới từ Azure...").catch(() => {}));
        return await send(token, chatId, esc(answer));
      } catch (e) {
        return await send(token, chatId, `⚠️ Trợ lý AI lỗi: ${esc((e as Error).message)}\n\nBạn vẫn dùng được lệnh /chiphi, /ban, /key.`);
      } finally {
        clearInterval(timer);
      }
    }
  }
}

// ───── Vòng chạy nền ─────
const g = globalThis as unknown as { __akmBot?: boolean };

export function startTelegramBot() {
  if (g.__akmBot) return;
  g.__akmBot = true;
  let lastTokenSetAt = "";
  (async function loop() {
    for (;;) {
      const token = getBotToken();
      if (!token) {
        await new Promise((r) => setTimeout(r, 15_000));
        continue;
      }
      try {
        if (lastTokenSetAt !== token) {
          await tg(token, "setMyCommands", {
            commands: [
              { command: "chiphi", description: "Chi phí hôm nay, tổng, thực nhận" },
              { command: "ban", description: "Danh sách bàn / chi tiết 1 bàn" },
              { command: "key", description: "Trạng thái key" },
              { command: "capnhat", description: "Lấy số liệu mới từ Azure" },
            ],
          }).catch(() => {});
          lastTokenSetAt = token;
        }
        const offset = Number(getSetting("telegram_offset", "0"));
        const updates = await tg<{ update_id: number; message?: any }[]>(token, "getUpdates", { offset, timeout: 30, allowed_updates: ["message"] }, 40_000);
        for (const u of updates) {
          setSetting("telegram_offset", String(u.update_id + 1));
          if (u.message?.text) await handle(token, u.message).catch((e) => console.warn("[telegram]", e.message));
        }
      } catch (e) {
        console.warn("[telegram]", (e as Error).message);
        await new Promise((r) => setTimeout(r, 10_000));
      }
    }
  })();

  // Báo cáo hằng ngày theo giờ Việt Nam.
  setInterval(() => {
    const now = new Date(Date.now() + 7 * 3600_000); // UTC+7
    const today = now.toISOString().slice(0, 10);
    if (now.getUTCHours() !== reportHour() || getSetting("telegram_last_report", "") === today) return;
    setSetting("telegram_last_report", today);
    notifyAll(`📊 <b>Báo cáo ngày ${today}</b>\n\n${costText()}\n\n${keysText()}`).catch(() => {});
  }, 60_000);
}
