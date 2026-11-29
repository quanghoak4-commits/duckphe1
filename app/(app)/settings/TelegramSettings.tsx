"use client";
import { useActionState, useState } from "react";
import { saveBotTokenAction, removeBotAction, linkCodeAction, unlinkChatAction, reportHourAction, testBotAction, botAiAction, type BotState } from "@/app/actions";
import { SubmitButton } from "@/components/SubmitButton";

type Ai = { options: { value: string; label: string }[]; claudeKeys: { id: number; label: string }[]; current: string; active: string | null };

export default function TelegramSettings({ botName, chats, hour, ai }: { botName: string | null; chats: { id: number; name: string }[]; hour: number; ai: Ai }) {
  const [state, action] = useActionState<BotState, FormData>(saveBotTokenAction, {});
  const [code, setCode] = useState<string | null>(null);
  const [test, setTest] = useState<string | null>(null);
  const [aiSel, setAiSel] = useState(ai.current);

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
      <form action={botAiAction} className="row" style={{ alignItems: "flex-end", marginTop: 16 }}>
        <div style={{ flex: 1, maxWidth: 460 }}>
          <label>Trợ lý AI (trả lời tin nhắn thường)</label>
          <select name="ai" value={aiSel} onChange={(e) => setAiSel(e.target.value)}>
            <option value="auto">Tự động chọn model Claude</option>
            {ai.options.map((o) => <option key={o.value} value={o.value}>{o.label}</option>)}
            {ai.claudeKeys.length > 0 && <option value="manual">Nhập tay tên deployment...</option>}
            <option value="off">Tắt (chỉ dùng lệnh)</option>
          </select>
        </div>
        {aiSel === "manual" && (
          <>
            <div style={{ width: 220 }}><label>Key Claude</label>
              <select name="key">{ai.claudeKeys.map((k) => <option key={k.id} value={k.id}>{k.label}</option>)}</select>
            </div>
            <div style={{ width: 200 }}><label>Tên deployment</label><input name="deployment" placeholder="claude-sonnet-4-5" required /></div>
          </>
        )}
        <SubmitButton className="">Lưu</SubmitButton>
      </form>
      <p className="faint small">
        {ai.active ? <>Đang dùng: <span className="mono">{ai.active}</span>. Chi phí AI tính vào key đó.</> : ai.current === "off" ? "Trợ lý AI đang tắt." : "Chưa có deployment Claude nào. Deploy 1 model Claude (vd Sonnet) trong tab Tài khoản Azure."}
      </p>
      <p className="faint small" style={{ marginBottom: 0 }}>Nhắn bình thường cho bot, hoặc dùng lệnh: /chiphi, /ban, /ban tên-bàn, /key, /capnhat. Bot tự báo khi có key bị lỗi.</p>
    </div>
  );
}
