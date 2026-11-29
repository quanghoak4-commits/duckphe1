"use client";
import { useState } from "react";
import PasswordLogin from "./PasswordLogin";
import MicrosoftLogin from "./MicrosoftLogin";

/** Mặc định đăng nhập ngầm (email + mật khẩu). Nếu tài khoản bật 2FA thì chuyển sang bấm nút. */
export default function AccountLogin({ redirectMode }: { redirectMode: boolean }) {
  const [mode, setMode] = useState<"password" | "interactive">("password");
  return (
    <div>
      <div className="tabs" style={{ marginBottom: 14 }}>
        <button type="button" className={mode === "password" ? "active" : ""} onClick={() => setMode("password")}>Đăng nhập ngầm (email + mật khẩu)</button>
        <button type="button" className={mode === "interactive" ? "active" : ""} onClick={() => setMode("interactive")}>Đăng nhập bằng cách bấm nút</button>
      </div>
      {mode === "password" ? (
        <PasswordLogin onFallback={() => setMode("interactive")} />
      ) : (
        <>
          <MicrosoftLogin redirectMode={redirectMode} />
          <p className="faint small" style={{ marginBottom: 0 }}>
            {redirectMode ? "Bấm nút, đăng nhập trên trang Microsoft, xong tự quay về. Dùng cho tài khoản bật 2FA." : "Hiện mã để nhập ở microsoft.com/devicelogin. Dùng cho tài khoản bật 2FA."}
          </p>
        </>
      )}
    </div>
  );
}
