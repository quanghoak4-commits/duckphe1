"use client";
import { useActionState } from "react";
import { setProxyAction } from "@/app/actions";
import { SubmitButton } from "@/components/SubmitButton";

export default function ProxyForm({ id, current }: { id: number; current: string }) {
  const [state, action] = useActionState<{ ok?: string; error?: string }, FormData>(setProxyAction.bind(null, id), {});
  return (
    <form action={action}>
      {state.ok && <div className="alert ok">{state.ok}</div>}
      {state.error && <div className="alert error">{state.error}</div>}
      <div className="row" style={{ alignItems: "flex-end" }}>
        <div style={{ flex: 1, maxWidth: 460 }}>
          <label>Proxy {current ? <span className="faint small mono">(đang dùng {current})</span> : <span className="faint small">(chưa có, đi thẳng từ server)</span>}</label>
          <input name="proxy" placeholder="Server:Port:Username:Password · để trống rồi Lưu để bỏ proxy" autoComplete="off" />
        </div>
        <SubmitButton pendingText="Đang kiểm tra...">Lưu proxy</SubmitButton>
      </div>
    </form>
  );
}
