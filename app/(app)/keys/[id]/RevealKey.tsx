"use client";
import { useState } from "react";
import { revealKeyAction, resetKeyAction } from "@/app/actions";

export default function RevealKey({ id, last4 }: { id: number; last4: string }) {
  const [key, setKey] = useState<string | null>(null);
  const [copied, setCopied] = useState(false);
  const [resetting, setResetting] = useState(false);
  const [msg, setMsg] = useState<string | null>(null);

  const reset = async () => {
    if (!confirm("Reset sẽ cấp key mới và key CŨ ngừng hoạt động ngay. Mọi nơi đang dùng key cũ phải đổi sang key mới. Tiếp tục?")) return;
    setResetting(true); setMsg(null); setCopied(false);
    const r = await resetKeyAction(id);
    setResetting(false);
    if (r.error) { setMsg("Lỗi: " + r.error); return; }
    if (r.key) setKey(r.key);
    setMsg(r.ok || "Đã reset key.");
  };

  return (
    <span className="row" style={{ display: "inline-flex", gap: 8, flexWrap: "wrap", alignItems: "center" }}>
      <code>{key ?? `••••${last4}`}</code>
      {key ? (
        <>
          <button type="button" onClick={async () => { await navigator.clipboard.writeText(key); setCopied(true); }}>{copied ? "Đã chép" : "Chép"}</button>
          <button type="button" onClick={() => { setKey(null); setCopied(false); }}>Ẩn</button>
        </>
      ) : (
        <button type="button" onClick={async () => setKey(await revealKeyAction(id))}>Hiện key</button>
      )}
      <button type="button" className="ghost danger" disabled={resetting} onClick={reset}>{resetting ? "Đang reset..." : "Reset key"}</button>
      {msg && <span className="small" style={{ color: msg.startsWith("Lỗi") ? "var(--err)" : "var(--ok, green)" }}>{msg}</span>}
    </span>
  );
}
