"use client";
import { useActionState } from "react";
import { addConnectionAction, type ConnState } from "@/app/actions";
import { SubmitButton } from "@/components/SubmitButton";

export default function AddConnectionForm() {
  const [state, action] = useActionState<ConnState, FormData>(addConnectionAction, {});
  return (
    <form action={action}>
      {state.error && <div className="alert error">{state.error}</div>}
      {state.ok && <div className="alert ok">{state.ok}</div>}
      <div className="field"><label>Tên</label><input name="name" placeholder="Ví dụ: Tài khoản công ty" /></div>
      <div className="field"><label>Tenant ID (Directory ID)</label><input name="tenantId" required autoComplete="off" /></div>
      <div className="field"><label>Client ID (Application ID)</label><input name="clientId" required autoComplete="off" /></div>
      <div className="field"><label>Client secret</label><input name="clientSecret" type="password" required autoComplete="new-password" /></div>
      <SubmitButton pendingText="Đang kiểm tra kết nối...">Kết nối</SubmitButton>
    </form>
  );
}
