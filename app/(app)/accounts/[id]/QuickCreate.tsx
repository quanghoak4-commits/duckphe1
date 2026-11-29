"use client";
import { useActionState } from "react";
import { quickCreateResourceAction, type ManageState } from "@/app/actions";
import { SubmitButton } from "@/components/SubmitButton";

/** Tạo resource nhanh: chỉ chọn region, tên tự random. Xong tự chuyển sang trang triển khai model. */
export default function QuickCreate({ id }: { id: number }) {
  const [state, action] = useActionState<ManageState, FormData>(quickCreateResourceAction.bind(null, id), {});
  return (
    <form action={action} className="card" style={{ marginBottom: 20 }}>
      <div className="name" style={{ marginBottom: 8 }}>Tạo resource nhanh</div>
      {state.error && <div className="alert error">{state.error}</div>}
      <div className="row" style={{ alignItems: "flex-end" }}>
        <div style={{ width: 240 }}>
          <label>Region</label>
          <select name="location" defaultValue="eastus2">
            <option value="eastus2">East US 2</option>
            <option value="swedencentral">Sweden Central</option>
          </select>
        </div>
        <SubmitButton className="primary" pendingText="Đang tạo (1–2 phút)...">Tạo resource</SubmitButton>
        <span className="faint small">Tên resource tự đặt ngẫu nhiên. Tạo xong sẽ sang bước chọn model.</span>
      </div>
    </form>
  );
}
