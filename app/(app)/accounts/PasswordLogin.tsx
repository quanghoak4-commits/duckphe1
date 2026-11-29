"use client";
import { useActionState, useState } from "react";
import { passwordLoginAction, type PwLoginState } from "@/app/actions";
import { SubmitButton } from "@/components/SubmitButton";

/** Đăng nhập ngầm: nhập email + mật khẩu Azure, server tự đăng nhập, không chuyển trang. */
export default function PasswordLogin({ onFallback }: { onFallback: () => void }) {
  const [state, action] = useActionState<PwLoginState, FormData>(passwordLoginAction, {});
  const [show, setShow] = useState(false);
  return (
    <form action={action}>
      {state.ok && <div className="alert ok">{state.ok}</div>}
      {state.error && <div className="alert error">{state.error}</div>}
      {state.mfa && (
        <div className="row" style={{ marginBottom: 10 }}>
          <button type="button" className="primary" onClick={onFallback}>Chuyển sang đăng nhập bằng cách bấm nút →</button>
        </div>
      )}
      <div className="row" style={{ flexWrap: "wrap", alignItems: "flex-end" }}>
        <div style={{ flex: 1, minWidth: 240 }}><label>Email Azure</label><input name="email" type="text" placeholder="user@công-ty.onmicrosoft.com" autoComplete="off" /></div>
        <div style={{ flex: 1, minWidth: 200 }}>
          <label>Mật khẩu Azure</label>
          <div className="row" style={{ gap: 6 }}>
            <input name="password" type={show ? "text" : "password"} autoComplete="off" style={{ flex: 1 }} />
            <button type="button" className="ghost" onClick={() => setShow((v) => !v)}>{show ? "Ẩn" : "Hiện"}</button>
          </div>
        </div>
        <div style={{ flex: 1, minWidth: 200 }}><label>Proxy (không bắt buộc)</label><input name="proxy" placeholder="Server:Port:Username:Password" autoComplete="off" /></div>
        <SubmitButton className="primary" pendingText="Đang đăng nhập...">Đăng nhập</SubmitButton>
      </div>
      <p className="faint small" style={{ marginBottom: 0 }}>
        Server tự đăng nhập tài khoản này, user không phải làm gì trên máy họ. Chỉ chạy với tài khoản tổ chức (Entra) không bật xác minh 2 bước.
      </p>
    </form>
  );
}
