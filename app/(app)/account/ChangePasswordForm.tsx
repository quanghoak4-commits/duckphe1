"use client";
import { useActionState } from "react";
import { changeOwnPasswordAction, type UserState } from "@/app/actions";
import { SubmitButton } from "@/components/SubmitButton";

export default function ChangePasswordForm() {
  const [state, action] = useActionState<UserState, FormData>(changeOwnPasswordAction, {});
  return (
    <form action={action}>
      {state.error && <div className="alert error">{state.error}</div>}
      {state.ok && <div className="alert ok">{state.ok}</div>}
      <div className="field"><label>Mật khẩu hiện tại</label><input name="current" type="password" required /></div>
      <div className="field"><label>Mật khẩu mới</label><input name="next" type="password" minLength={8} required autoComplete="new-password" /></div>
      <SubmitButton>Đổi mật khẩu</SubmitButton>
    </form>
  );
}
