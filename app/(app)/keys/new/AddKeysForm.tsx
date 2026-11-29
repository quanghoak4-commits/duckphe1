"use client";
import { useActionState, useState } from "react";
import { addKeysAction, type AddKeysState } from "@/app/actions";
import { SubmitButton } from "@/components/SubmitButton";

type Row = { id: number };

export default function AddKeysForm() {
  const [state, action] = useActionState<AddKeysState, FormData>(addKeysAction, {});
  const [rows, setRows] = useState<Row[]>([{ id: 0 }, { id: 1 }]);
  const [nextId, setNextId] = useState(2);

  return (
    <form action={action}>
      {state.error && <div className="alert error">{state.error}</div>}
      {rows.map((row, idx) => (
        <div className="key-card" key={row.id}>
          <input type="hidden" name="provider" value="gpt" />
          <div className="top">
            <div className="name">Key GPT {idx + 1}</div>
            {rows.length > 1 && (
              <button type="button" className="ghost small" onClick={() => setRows((r) => r.filter((x) => x.id !== row.id))}>Xoá</button>
            )}
          </div>
          <div className="fields">
            <div><label>Tên gợi nhớ</label><input name="label" placeholder={`Key ${idx + 1}`} /></div>
            <div><label>Endpoint</label><input name="endpoint" placeholder="https://ten-resource.openai.azure.com" autoComplete="off" /></div>
            <div><label>API key</label><input name="apiKey" type="password" placeholder="••••••••" autoComplete="new-password" /></div>
          </div>
        </div>
      ))}
      <button type="button" className="add-row"
        onClick={() => { setRows((r) => [...r, { id: nextId }]); setNextId((n) => n + 1); }}>
        + Thêm dòng
      </button>
      <SubmitButton pendingText="Đang lưu...">Lưu tất cả</SubmitButton>
    </form>
  );
}
