"use client";
import { useActionState, useState } from "react";
import { addKeysAction, type AddKeysState } from "@/app/actions";
import { SubmitButton } from "@/components/SubmitButton";

type Provider = "gpt" | "claude";
type Row = { id: number; provider: Provider };

const PLACEHOLDER: Record<Provider, string> = {
  gpt: "https://ten-resource.openai.azure.com",
  claude: "https://ten-resource.services.ai.azure.com",
};

export default function AddKeysForm() {
  const [state, action] = useActionState<AddKeysState, FormData>(addKeysAction, {});
  const [rows, setRows] = useState<Row[]>([{ id: 0, provider: "gpt" }, { id: 1, provider: "gpt" }]);
  const [nextId, setNextId] = useState(2);

  const setProvider = (id: number, provider: Provider) => setRows((r) => r.map((x) => (x.id === id ? { ...x, provider } : x)));

  return (
    <form action={action}>
      {state.error && <div className="alert error">{state.error}</div>}
      {rows.map((row, idx) => (
        <div className="key-card" key={row.id}>
          <input type="hidden" name="provider" value={row.provider} />
          <div className="top">
            <div className="seg" role="radiogroup" aria-label="Loại mô hình">
              <button type="button" className={row.provider === "gpt" ? "on" : ""} onClick={() => setProvider(row.id, "gpt")}>GPT (Azure OpenAI)</button>
              <button type="button" className={row.provider === "claude" ? "on" : ""} onClick={() => setProvider(row.id, "claude")}>Claude</button>
            </div>
            {rows.length > 1 && (
              <button type="button" className="ghost small" onClick={() => setRows((r) => r.filter((x) => x.id !== row.id))}>Xoá</button>
            )}
          </div>
          <div className="fields">
            <div><label>Tên gợi nhớ</label><input name="label" placeholder={`Key ${idx + 1}`} /></div>
            <div><label>Endpoint</label><input name="endpoint" placeholder={PLACEHOLDER[row.provider]} autoComplete="off" /></div>
            <div><label>API key</label><input name="apiKey" type="password" placeholder="••••••••" autoComplete="new-password" /></div>
          </div>
        </div>
      ))}
      <button type="button" className="add-row"
        onClick={() => { setRows((r) => [...r, { id: nextId, provider: r[r.length - 1]?.provider ?? "gpt" }]); setNextId((n) => n + 1); }}>
        + Thêm dòng
      </button>
      <SubmitButton pendingText="Đang lưu...">Lưu tất cả</SubmitButton>
    </form>
  );
}
