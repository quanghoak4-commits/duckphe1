"use client";
import { useState } from "react";
import { bumpTpmAction, bumpAllTpmAction, deleteDeploymentAction } from "@/app/actions";

type Dep = { name: string; model: string | null; modelVersion: string | null; tpm: number | null };

/** Danh sách deployment đang có + nút kéo max TPM. */
export default function Deployments({ connectionId, accountId, deps }: { connectionId: number; accountId: string; deps: Dep[] }) {
  const [busy, setBusy] = useState<string | null>(null);
  const [msg, setMsg] = useState<{ ok?: string; error?: string }>({});
  if (!deps.length) return null;
  const bump = async (name: string) => {
    setBusy(name); setMsg({});
    setMsg(await bumpTpmAction(connectionId, accountId, name));
    setBusy(null);
  };
  const del = async (name: string) => {
    if (!confirm(`Xoá model ${name}?`)) return;
    setBusy("del:" + name); setMsg({});
    setMsg(await deleteDeploymentAction(connectionId, accountId, name));
    setBusy(null);
  };
  const bumpAll = async () => { setBusy("__all__"); setMsg({}); setMsg(await bumpAllTpmAction(connectionId, accountId)); setBusy(null); };
  return (
    <div className="card" style={{ marginBottom: 16 }}>
      <div className="row" style={{ justifyContent: "space-between", marginBottom: 8 }}>
        <div className="name">Model đã triển khai</div>
        <button type="button" className="primary" disabled={!!busy} onClick={bumpAll}>{busy === "__all__" ? "Đang kéo tất cả..." : "Kéo tất cả về max TPM"}</button>
      </div>
      {msg.ok && <div className="alert ok">{msg.ok}</div>}
      {msg.error && <div className="alert error">{msg.error}</div>}
      <div className="table"><div className="table-scroll"><table>
        <thead><tr><th>Deployment</th><th>Model</th><th className="num">TPM</th><th></th><th></th></tr></thead>
        <tbody>
          {deps.map((d) => (
            <tr key={d.name}>
              <td className="name">{d.name}</td>
              <td className="muted">{d.model}{d.modelVersion ? ` (${d.modelVersion})` : ""}</td>
              <td className="num">{d.tpm != null ? d.tpm.toLocaleString() : "—"}</td>
              <td className="num"><button type="button" className="ghost" disabled={!!busy} onClick={() => bump(d.name)}>{busy === d.name ? "Đang kéo..." : "Kéo max TPM"}</button></td>
              <td className="num"><button type="button" className="ghost danger" disabled={!!busy} onClick={() => del(d.name)}>{busy === "del:" + d.name ? "Đang xoá..." : "Xoá model"}</button></td>
            </tr>
          ))}
        </tbody>
      </table></div></div>
    </div>
  );
}
