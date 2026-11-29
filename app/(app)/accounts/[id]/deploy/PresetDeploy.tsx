"use client";
import { useActionState } from "react";
import { deployPresetAction, type PresetState } from "@/app/actions";
import { SubmitButton } from "@/components/SubmitButton";

const REGION_LABEL: Record<string, string> = { eastus2: "US East 2", swedencentral: "Sweden Central" };

/** Nút triển khai sẵn cả bộ model của region (giữ nguyên, bấm 1 phát tạo hết). */
export default function PresetDeploy({ connectionId, accountId, location, count }: { connectionId: number; accountId: string; location: string; count: number }) {
  const [state, action] = useActionState<PresetState, FormData>(deployPresetAction.bind(null, connectionId, accountId), {});
  return (
    <form action={action} className="card" style={{ marginBottom: 16 }}>
      <input type="hidden" name="location" value={location} />
      <input type="hidden" name="mode" value="all" />
      {state.error && <div className="alert error">{state.error}</div>}
      {state.ok && <div className="alert ok">{state.ok}</div>}
      {state.deployed && state.deployed.length > 0 && (
        <ul className="small" style={{ margin: "4px 0" }}>{state.deployed.map((d, i) => <li key={i}>✓ {d}</li>)}</ul>
      )}
      {state.skipped && state.skipped.length > 0 && (
        <ul className="small" style={{ margin: "4px 0", color: "var(--err)" }}>{state.skipped.map((d, i) => <li key={i}>✕ {d.label}: {d.reason}</li>)}</ul>
      )}
      <div className="row" style={{ gap: 16, marginBottom: 10 }}>
        <label style={{ cursor: "pointer" }}><input type="radio" name="sku" value="global" defaultChecked style={{ marginRight: 6 }} />Global Standard</label>
        <label style={{ cursor: "pointer" }}><input type="radio" name="sku" value="datazone" style={{ marginRight: 6 }} />Data Zone Standard</label>
      </div>
      <div className="row" style={{ alignItems: "center" }}>
        <SubmitButton className="primary" pendingText="Đang triển khai (vài phút)...">Triển khai sẵn bộ model {REGION_LABEL[location] || location} ({count} model)</SubmitButton>
        <span className="faint small">Deploy nhanh toàn bộ model của region này. Model Azure không có sẽ bị bỏ qua.</span>
      </div>
    </form>
  );
}
