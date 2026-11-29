"use client";
import { useState } from "react";
import { bumpTpmAction, bumpAllTpmAction, deleteDeploymentAction } from "@/app/actions";

type Dep = { name: string; model: string | null; tpm: number | null };

/** Bảng model của key + nút kéo max TPM / xoá model (dùng resource_id của key). */
export default function KeyModels({ connectionId, accountId, deps }: { connectionId: number; accountId: string; deps: Dep[] }) {
  const [busy, setBusy] = useState<string | null>(null);
  const [msg, setMsg] = useState<{ ok?: string; error?: string }>({});
  if (!deps.length) return null;
  const run = async (kbusy: string, fn: () => Promise<{ ok?: string; error?: string }>) => {
    setBusy(kbusy); setMsg({});
    setMsg(await fn());
    setBusy(null);
  };
  return (
    <div className="card" style={{ marginBottom: 12 }}>
      <div className="row" style={{ justifyContent: "space-between", marginBottom: 8 }}>
        <div className="name">TPM từng model</div>
        <button type="button" className="primary" disabled={!!busy} onClick={() => run("__all__", () => bumpAllTpmAction(connectionId, accountId))}>
          {busy === "__all__" ? "Đang kéo tất cả..." : "Kéo tất cả về max TPM"}
        </button>
      </div>
      {msg.ok && <div className="alert ok">{msg.ok}</div>}
      {msg.error && <div className="alert error">{msg.error}</div>}
      <div className="table"><div className="table-scroll"><table>
        <thead><tr><th>Model</th><th className="num">TPM</th><th></th><th></th></tr></thead>
        <tbody>
          {deps.map((d) => (
            <tr key={d.name}>
              <td className="name">{d.name}</td>
              <td className="num">{d.tpm != null ? d.tpm.toLocaleString() : "—"}</td>
              <td className="num"><button type="button" className="ghost" disabled={!!busy} onClick={() => run(d.name, () => bumpTpmAction(connectionId, accountId, d.name))}>{busy === d.name ? "Đang kéo..." : "Kéo max TPM"}</button></td>
              <td className="num"><button type="button" className="ghost danger" disabled={!!busy} onClick={() => { if (confirm(`Xoá model ${d.name}?`)) run("del:" + d.name, () => deleteDeploymentAction(connectionId, accountId, d.name)); }}>{busy === "del:" + d.name ? "Đang xoá..." : "Xoá model"}</button></td>
            </tr>
          ))}
        </tbody>
      </table></div></div>
      <p className="faint small" style={{ marginBottom: 0 }}>TPM tự cập nhật theo lịch. Kéo max để áp mức tối đa Azure cho phép (vd khi lên tier mới).</p>
    </div>
  );
}
