"use client";
import { useActionState } from "react";
import { importKeysAction, type ImportState } from "@/app/actions";
import { SubmitButton } from "@/components/SubmitButton";

export default function ImportKeys({ id }: { id: number }) {
  const [state, action] = useActionState<ImportState, FormData>(importKeysAction.bind(null, id), {});
  return (
    <form action={action}>
      {state.error && <div className="alert error">{state.error}</div>}
      {state.ok && <div className="alert ok">{state.ok}</div>}
      <SubmitButton pendingText="Đang quét tài khoản...">Lấy key tự động</SubmitButton>
    </form>
  );
}
