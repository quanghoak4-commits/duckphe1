"use client";
import { useActionState } from "react";
import { saveRateAction, type RateState } from "@/app/actions";
import { SubmitButton } from "@/components/SubmitButton";

export default function RateForm({ rate }: { rate: number }) {
  const [state, action] = useActionState<RateState, FormData>(saveRateAction, {});
  return (
    <form action={action}>
      {state.error && <div className="alert error">{state.error}</div>}
      {state.ok && <div className="alert ok">{state.ok}</div>}
      <div className="row" style={{ alignItems: "flex-end" }}>
        <div style={{ width: 200 }}>
          <label>Số tệ cho 1 $</label>
          <input name="rate" inputMode="decimal" defaultValue={rate} />
        </div>
        <SubmitButton>Lưu</SubmitButton>
      </div>
      <p className="faint small" style={{ marginBottom: 0 }}>Tỉ giá dùng chung cho cả GPT và Claude. Giá bàn GPT và Claude nhập riêng ở từng website. Ví dụ bàn GPT giá 2 tệ, chi tiêu 10 $: thực nhận = 10 × 2 ÷ {rate} = {(20 / rate).toFixed(2)} $</p>
    </form>
  );
}
