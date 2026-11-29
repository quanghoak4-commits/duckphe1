"use client";
import { useActionState } from "react";
import { loginAction } from "@/app/actions";
import { SubmitButton } from "@/components/SubmitButton";

export default function LoginForm() {
  const [state, action] = useActionState(loginAction, undefined);
  return (
    <form action={action}>
      {state?.error && <div className="alert error">{state.error}</div>}
      <div className="field"><label>Email hoặc tên đăng nhập</label><input name="email" type="text" autoComplete="username" required autoFocus /></div>
      <div className="field"><label>Mật khẩu</label><input name="password" type="password" autoComplete="current-password" required /></div>
      <SubmitButton pendingText="Đang đăng nhập...">Đăng nhập</SubmitButton>
    </form>
  );
}
