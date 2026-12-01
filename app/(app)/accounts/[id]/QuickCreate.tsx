"use client";
import { useActionState } from "react";
import { quickCreateResourceAction, type ManageState } from "@/app/actions";
import { SubmitButton } from "@/components/SubmitButton";
import MfaRelogin from "./MfaRelogin";

/** Hai nút tạo resource theo region. Tên resource tự random, tạo xong sang bước triển khai model. */
export default function QuickCreate({ id }: { id: number }) {
  const [state, action] = useActionState<ManageState, FormData>(quickCreateResourceAction.bind(null, id), {});
  return (
    <div className="card" style={{ marginBottom: 20 }}>
      <div className="name" style={{ marginBottom: 8 }}>Tạo resource</div>
      {state.error && <div className="alert error">{state.error}</div>}
      {state.mfa && <MfaRelogin connectionId={id} claims={state.mfaClaims} />}
      <div className="row" style={{ gap: 10, flexWrap: "wrap" }}>
        <form action={action}>
          <input type="hidden" name="location" value="eastus2" />
          <SubmitButton className="primary" pendingText="Đang tạo US East 2...">Tạo resource US East 2</SubmitButton>
        </form>
        <form action={action}>
          <input type="hidden" name="location" value="swedencentral" />
          <SubmitButton className="primary" pendingText="Đang tạo Sweden...">Tạo resource Sweden Central</SubmitButton>
        </form>
        <span className="faint small">Tên resource tự đặt ngẫu nhiên. Tạo xong (1–2 phút) sẽ sang bước triển khai bộ model.</span>
      </div>
    </div>
  );
}
