"use client";
import { useActionState, useState } from "react";
import { saveBotTokenAction, removeBotAction, linkCodeAction, unlinkChatAction, reportHourAction, testBotAction, type BotState } from "@/app/actions";
import { SubmitButton } from "@/components/SubmitButton";

export default function TelegramSettings({ botName, chats, hour }: { botName: string | null; chats: { id: number; name: string }[]; hour: number }) {
  const [state, action] = useActionState<BotState, FormData>(saveBotTokenAction, {});
  const [code, setCode] = useState<string | null>(null);
  const [test, setTest] = useState<string | null>(null);

  if (!botName) {
    return (
      <form action={action}>
        {state.error && <div className="alert error">{state.error}</div>}
        <p className="muted" style={{ marginTop: 0 }}>Tạo bot bằng @BotFather trên Telegram, rồi dán token vào đây. Token được mã hoá trước khi lưu.</p>
        <div className="row" style={{ alignItems: "flex-end" }}>
          <div style={{ flex: 1, maxWidth: 460 }}><label>Token bot</label><input name="token" type="password" placeholder="123456789:AA..." autoComplete="off" /></div>
          <SubmitButton pendingText="Đang kiểm tra...">Kết nối bot</SubmitButton>
        </div>
      </form>
    );
  }

  return (
    <div>
      {state.ok && <div className="alert ok">{state.ok}</div>}
      <div className="row" style={{ justifyContent: "space-between", marginBottom: 12 }}>
        <div>Bot: <strong>@{botName}</strong> <span className="status ok">Đang chạy</span></div>
        <form action={removeBotAction}><SubmitButton className="ghost" confirm="Ngắt kết nối bot?">Ngắt bot</SubmitButton></form>
      </div>

      <div className="name" style={{ margin: "16px 0 6px" }}>Chat nhận tin</div>
      {chats.length === 0 ? <div className="muted small">Chưa có chat nào.</div> : chats.map((c) => (
        <div key={c.id} className="row" style={{ justifyContent: "space-between", padding: "6px 0", borderBottom: "1px solid var(--border)" }}>
          <span>{c.name} <span className="faint small mono">{c.id}</span></span>
          <form action={unlinkChatAction.bind(null, c.id)}><SubmitButton className="ghost">Gỡ</SubmitButton></form>
        </div>
      ))}
      <div className="row" style={{ marginTop: 12 }}>
        <button type="button" onClick={async () => setCode(await linkCodeAction())}>Tạo mã liên kết</button>
        {chats.length > 0 && <button type="button" onClick={async () => setTest(await testBotAction())}>Gửi tin thử</button>}
        {test && <span className="muted small">{test}</span>}
      </div>
      {code && (
        <div className="alert ok" style={{ marginTop: 12 }}>
          Mở chat với @{botName} (hoặc nhóm có bot) và gửi: <span className="mono" style={{ fontSize: 15 }}><b>/link {code}</b></span> · mã hết hạn sau 10 phút
        </div>
      )}

      <form action={reportHourAction} className="row" style={{ alignItems: "flex-end", marginTop: 16 }}>
        <div style={{ width: 220 }}><label>Gửi báo cáo hằng ngày lúc (giờ VN)</label><input name="hour" type="number" min={0} max={23} defaultValue={hour} /></div>
        <SubmitButton className="">Lưu</SubmitButton>
      </form>
      <p className="faint small" style={{ marginBottom: 0 }}>Lệnh bot: /chiphi, /ban, /ban tên-bàn, /key, /capnhat. Bot tự báo khi có key bị lỗi.</p>
    </div>
  );
}
