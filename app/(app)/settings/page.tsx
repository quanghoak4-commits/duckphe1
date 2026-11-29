import Link from "next/link";
import { requireAdmin } from "@/lib/auth";
import { cnyPerUsd, getSetting } from "@/lib/costs";
import { getBotToken, linkedChats, reportHour, checkToken } from "@/lib/telegram";
import RateForm from "./RateForm";
import TelegramSettings from "./TelegramSettings";
import { keysRepo } from "@/lib/repo";
import { aiOptions, getAiSetting, resolveAi } from "@/lib/botAi";

export default async function SettingsPage() {
  await requireAdmin();
  const token = getBotToken();
  let botName: string | null = null;
  if (token) botName = await checkToken(token).catch(() => getSetting("telegram_bot_name", "bot"));
  return (
    <>
      <div className="page-head">
        <div>
          <h1>Cài đặt</h1>
          <p className="sub">Tài khoản Azure quản lý ở trang <Link href="/accounts" style={{ color: "var(--accent)" }}>Tài khoản Azure</Link>.</p>
        </div>
      </div>
      <div className="card" style={{ marginBottom: 16 }}>
        <h2 style={{ marginTop: 0 }}>Tỉ giá</h2>
        <RateForm rate={cnyPerUsd()} />
      </div>
      <div className="card">
        <h2 style={{ marginTop: 0 }}>Bot Telegram</h2>
        <TelegramSettings botName={botName} chats={linkedChats()} hour={reportHour()} ai={aiProps()} />
      </div>
    </>
  );
}

function aiProps() {
  const s = getAiSetting();
  const active = resolveAi();
  return {
    claudeKeys: keysRepo.list().filter((k) => k.provider === "claude").map((k) => ({ id: k.id, label: k.label || k.resource_name || `Key #${k.id}` })),
    options: [
      ...aiOptions().map((o) => ({ value: `${o.keyId}|${o.deployment}`, label: o.label })),
      ...(s && s !== "off" && !aiOptions().some((o) => o.keyId === s.keyId && o.deployment === s.deployment) ? [{ value: `${s.keyId}|${s.deployment}`, label: `${s.deployment} · Key #${s.keyId}` }] : []),
    ],
    current: s === "off" ? "off" : s ? `${s.keyId}|${s.deployment}` : "auto",
    active: active ? active.deployment : null,
  };
}
