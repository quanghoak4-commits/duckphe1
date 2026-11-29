"use client";
import { useActionState, useMemo, useState } from "react";
import { deployModelAction, type ManageState } from "@/app/actions";
import { SubmitButton } from "@/components/SubmitButton";

type M = { format: string; name: string; version: string; provider: "gpt" | "claude" | "other"; skus: { name: string; defaultCapacity: number; maxCapacity: number }[] };

export default function DeployForm({ connectionId, accountId, models }: { connectionId: number; accountId: string; models: M[] }) {
  const [state, action] = useActionState<ManageState, FormData>(deployModelAction.bind(null, connectionId, accountId), {});
  const hasClaude = models.some((m) => m.provider === "claude");
  const [provider, setProvider] = useState<"gpt" | "claude">("gpt");
  const list = useMemo(() => models.filter((m) => m.provider === provider), [models, provider]);
  const [modelKey, setModelKey] = useState(() => (list[0] ? `${list[0].format}|${list[0].name}|${list[0].version}` : ""));
  const model = list.find((m) => `${m.format}|${m.name}|${m.version}` === modelKey) ?? list[0];
  const [skuName, setSkuName] = useState<string>("");
  const sku = model?.skus.find((s) => s.name === skuName) ?? model?.skus.find((s) => s.name === "GlobalStandard") ?? model?.skus[0];

  const pick = (p: "gpt" | "claude") => {
    setProvider(p);
    const first = models.find((m) => m.provider === p);
    setModelKey(first ? `${first.format}|${first.name}|${first.version}` : "");
    setSkuName("");
  };

  return (
    <form action={action} className="card">
      {state.error && <div className="alert error">{state.error}</div>}
      {state.ok && <div className="alert ok">{state.ok}</div>}
      <div className="seg" style={{ marginBottom: 16 }}>
        <button type="button" className={provider === "gpt" ? "on" : ""} onClick={() => pick("gpt")}>GPT</button>
        <button type="button" className={provider === "claude" ? "on" : ""} onClick={() => pick("claude")} disabled={!hasClaude} title={hasClaude ? "" : "Region này chưa có Claude"}>Claude</button>
      </div>
      {!model ? <div className="muted">Không có model nào.</div> : (
        <>
          <div className="fields-2">
            <div className="field">
              <label>Model</label>
              <select name="model" value={`${model.format}|${model.name}|${model.version}`} onChange={(e) => { setModelKey(e.target.value); setSkuName(""); }}>
                {list.map((m) => <option key={`${m.format}|${m.name}|${m.version}`} value={`${m.format}|${m.name}|${m.version}`}>{m.name} ({m.version})</option>)}
              </select>
            </div>
            <div className="field">
              <label>Tên deployment</label>
              <input name="deploymentName" key={model.name} defaultValue={model.name} />
            </div>
            <div className="field">
              <label>Loại triển khai</label>
              <select name="sku" value={sku?.name} onChange={(e) => setSkuName(e.target.value)}>
                {model.skus.map((s) => <option key={s.name} value={s.name}>{s.name}</option>)}
              </select>
            </div>
            <div className="field">
              <label>Capacity {provider === "gpt" ? "(× 1.000 TPM)" : ""}</label>
              <input name="capacity" type="number" min={1} max={sku?.maxCapacity} key={`${model.name}-${sku?.name}`} defaultValue={sku?.defaultCapacity} />
              <div className="faint small" style={{ marginTop: 4 }}>Tối đa {sku?.maxCapacity}</div>
            </div>
          </div>
          <SubmitButton pendingText="Đang triển khai trên Azure...">Triển khai</SubmitButton>
        </>
      )}
    </form>
  );
}
