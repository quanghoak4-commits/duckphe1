"use client";
import { useState } from "react";
import { createWebAppAction } from "@/app/actions";

/** Bật đăng nhập kiểu chuyển trang: tạo 1 app đăng nhập trong Entra bằng 1 tài khoản đã kết nối. */
export default function EnableRedirect({ accounts }: { accounts: { id: number; email: string }[] }) {
  const [id, setId] = useState(accounts[0]?.id);
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<{ ok?: string; error?: string }>({});
  return (
    <div>
      {msg.ok && <div className="alert ok">{msg.ok}</div>}
      {msg.error && <div className="alert error">{msg.error}</div>}
      <div className="row" style={{ alignItems: "flex-end" }}>
        <div style={{ flex: 1, maxWidth: 360 }}>
          <label>Tạo app đăng nhập bằng tài khoản</label>
          <select value={id} onChange={(e) => setId(Number(e.target.value))}>
            {accounts.map((a) => <option key={a.id} value={a.id}>{a.email}</option>)}
          </select>
        </div>
        <button type="button" className="primary" disabled={busy || !id} onClick={async () => { setBusy(true); setMsg(await createWebAppAction(id!)); setBusy(false); }}>
          {busy ? "Đang tạo..." : "Bật đăng nhập chuyển trang"}
        </button>
      </div>
    </div>
  );
}
