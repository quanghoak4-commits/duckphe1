"use client";
import { useState } from "react";
import { bumpTpmAction } from "@/app/actions";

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
  return (
    <div className="card" style={{ marginBottom: 16 }}>
      <div className="name" style={{ marginBottom: 8 }}>Model đã triển khai</div>
      {msg.ok && <div className="alert ok">{msg.ok}</div>}
      {msg.error && <div className="alert error">{msg.error}</div>}
      <div className="table"><div className="table-scroll"><table>
        <thead><tr><th>Deployment</th><th>Model</th><th className="num">TPM</th><th></th></tr></thead>
        <tbody>
          {deps.map((d) => (
            <tr key={d.name}>
              <td className="name">{d.name}</td>
              <td className="muted">{d.model}{d.modelVersion ? ` (${d.modelVersion})` : ""}</td>
              <td className="num">{d.tpm != null ? d.tpm.toLocaleString() : "—"}</td>
              <td className="num"><button type="button" className="ghost" disabled={busy === d.name} onClick={() => bump(d.name)}>{busy === d.name ? "Đang kéo..." : "Kéo max TPM"}</button></td>
            </tr>
          ))}
        </tbody>
      </table></div></div>
    </div>
  );
}
