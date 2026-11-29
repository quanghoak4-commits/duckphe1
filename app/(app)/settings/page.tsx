import Link from "next/link";
import { requireAdmin } from "@/lib/auth";
import { cnyPerUsd, getSetting } from "@/lib/costs";
import { getBotToken, linkedChats, reportHour, checkToken } from "@/lib/telegram";
import RateForm from "./RateForm";
import TelegramSettings from "./TelegramSettings";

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
        <TelegramSettings botName={botName} chats={linkedChats()} hour={reportHour()} />
      </div>
    </>
  );
}
