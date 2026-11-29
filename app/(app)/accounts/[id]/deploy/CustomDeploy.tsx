"use client";
import { useActionState, useState } from "react";
import { deployPresetAction, type PresetState } from "@/app/actions";
import { SubmitButton } from "@/components/SubmitButton";

type PresetItem = { label: string; deploymentName: string };

/** Deploy theo ý muốn: tick chọn model nào cần tạo rồi triển khai đúng những model đó (riêng biệt với nút cả bộ).
 *  deployed = các deploymentName đã có trên resource này; mặc định tick sẵn những model CHƯA tạo. */
export default function CustomDeploy({ connectionId, accountId, location, presets, deployed = [] }: { connectionId: number; accountId: string; location: string; presets: PresetItem[]; deployed?: string[] }) {
  const [state, action] = useActionState<PresetState, FormData>(deployPresetAction.bind(null, connectionId, accountId), {});
  const has = (dn: string) => deployed.some((d) => d.toLowerCase() === dn.toLowerCase());
  const missing = presets.filter((p) => !has(p.deploymentName));
  // Mặc định tick sẵn toàn bộ model chưa tạo, để bấm triển khai được ngay.
  const [picked, setPicked] = useState<string[]>(missing.map((p) => p.deploymentName));
  const toggle = (dn: string) => setPicked((s) => (s.includes(dn) ? s.filter((x) => x !== dn) : [...s, dn]));
  const allMissingChecked = missing.length > 0 && missing.every((p) => picked.includes(p.deploymentName));

  return (
    <form action={action} id="tao-them-model" className="card" style={{ marginBottom: 16 }}>
      <input type="hidden" name="location" value={location} />
      <input type="hidden" name="mode" value="selected" />
      <div className="row" style={{ justifyContent: "space-between", marginBottom: 8 }}>
        <div className="name">Tạo thêm model — chọn model cần tạo</div>
        {missing.length > 0 && (
          <button type="button" className="ghost small" onClick={() => setPicked(allMissingChecked ? [] : missing.map((p) => p.deploymentName))}>
            {allMissingChecked ? "Bỏ chọn hết" : "Chọn hết"}
          </button>
        )}
      </div>
      {missing.length === 0 ? (
        <div className="muted small" style={{ marginBottom: 4 }}>Resource này đã tạo đủ toàn bộ model của region. Không còn model nào để tạo thêm.</div>
      ) : (
        <div className="faint small" style={{ marginBottom: 10 }}>Đã tick sẵn {missing.length} model chưa tạo. Bỏ tick model nào không cần rồi bấm triển khai.</div>
      )}
      {state.error && <div className="alert error">{state.error}</div>}
      {state.ok && <div className="alert ok">{state.ok}</div>}
      {state.deployed && state.deployed.length > 0 && (
        <ul className="small" style={{ margin: "4px 0" }}>{state.deployed.map((d, i) => <li key={i}>✓ {d}</li>)}</ul>
      )}
      {state.skipped && state.skipped.length > 0 && (
        <ul className="small" style={{ margin: "4px 0", color: "var(--err)" }}>{state.skipped.map((d, i) => <li key={i}>✕ {d.label}: {d.reason}</li>)}</ul>
      )}

      {missing.length > 0 && (
        <div className="row" style={{ gap: 16, marginBottom: 10 }}>
          <label style={{ cursor: "pointer" }}><input type="radio" name="sku" value="global" defaultChecked style={{ marginRight: 6 }} />Global Standard</label>
          <label style={{ cursor: "pointer" }}><input type="radio" name="sku" value="datazone" style={{ marginRight: 6 }} />Data Zone Standard</label>
        </div>
      )}

      <div className="row" style={{ gap: 8, flexWrap: "wrap", marginBottom: 12 }}>
        {presets.map((p) => {
          const already = has(p.deploymentName);
          if (already) {
            return (
              <span key={p.deploymentName} className="btn" style={{ opacity: 0.5, cursor: "default" }} title="Model này đã có trên resource">
                ✓ {p.label} <span className="faint small">· đã có</span>
              </span>
            );
          }
          return (
            <label key={p.deploymentName} className={`btn${picked.includes(p.deploymentName) ? " primary" : ""}`} style={{ cursor: "pointer", userSelect: "none" }}>
              <input type="checkbox" name="models" value={p.deploymentName} checked={picked.includes(p.deploymentName)} onChange={() => toggle(p.deploymentName)} style={{ marginRight: 6 }} />
              {p.label}
            </label>
          );
        })}
      </div>

      {missing.length > 0 && (
        <div className="row" style={{ alignItems: "center", gap: 8, flexWrap: "wrap" }}>
          <SubmitButton className="primary" pendingText="Đang triển khai..." disabled={picked.length === 0}>
            Triển khai {picked.length > 0 ? `${picked.length} ` : ""}model đã chọn
          </SubmitButton>
          <span className="faint small">Chỉ tạo đúng model bạn tick. Mỗi model kéo max TPM; model cũ cùng loại được kéo về 1k trước để nhường quota.</span>
        </div>
      )}
    </form>
  );
}
