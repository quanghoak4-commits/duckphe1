"use client";
import { useActionState } from "react";
import { addUserAction, type UserState } from "@/app/actions";
import { SubmitButton } from "@/components/SubmitButton";

export default function AddUserForm() {
  const [state, action] = useActionState<UserState, FormData>(addUserAction, {});
  return (
    <form action={action}>
      {state.error && <div className="alert error">{state.error}</div>}
      {state.ok && <div className="alert ok">{state.ok}</div>}
      <div className="field"><label>Email hoặc tên đăng nhập</label><input name="email" type="text" required /></div>
      <div className="field"><label>Tên</label><input name="name" /></div>
      <div className="field"><label>Mật khẩu (ít nhất 8 ký tự)</label><input name="password" type="password" minLength={8} required autoComplete="new-password" /></div>
      <div className="field"><label>Vai trò</label>
        <select name="role" defaultValue="member"><option value="member">Thành viên</option><option value="admin">Admin</option></select>
      </div>
      <SubmitButton>Tạo tài khoản</SubmitButton>
    </form>
  );
}
