"use client";
import { useState } from "react";
import { bumpTpmAction, bumpAllTpmAction, deleteDeploymentAction } from "@/app/actions";

type Dep = { name: string; model: string | null; tpm: number | null; maxTpm: number | null; createdAt: string | null };

const fmt = (n: number | null) => {
  if (n == null) return "—";
  if (n >= 1_000_000) return `${+(n / 1_000_000).toFixed(n % 1_000_000 ? 1 : 0)}M`;
  if (n >= 1_000) return `${Math.round(n / 1_000)}k`;
  return n.toLocaleString();
};

/** Ngày + giờ tạo model theo giờ Việt Nam. */
const fmtCreated = (s: string | null) => {
  if (!s) return "—";
  const d = new Date(s);
  if (isNaN(d.getTime())) return "—";
  return d.toLocaleString("vi-VN", { timeZone: "Asia/Ho_Chi_Minh", day: "2-digit", month: "2-digit", year: "numeric", hour: "2-digit", minute: "2-digit" });
};

/** Bảng model: TPM hiện tại + mức tối đa thật, nút kéo max / xoá model. */
export default function KeyModels({ connectionId, accountId, deps }: { connectionId: number; accountId: string; deps: Dep[] }) {
  const [busy, setBusy] = useState<string | null>(null);
  const [msg, setMsg] = useState<{ ok?: string; error?: string }>({});
  if (!deps.length) return null;
  const run = async (kbusy: string, fn: () => Promise<{ ok?: string; error?: string }>) => {
    setBusy(kbusy); setMsg({});
    setMsg(await fn());
    setBusy(null);
  };
  const atMax = (d: Dep) => d.maxTpm != null && d.tpm != null && d.tpm >= d.maxTpm;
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
        <thead><tr><th>Model</th><th>TPM hiện tại</th><th>Tối đa</th><th>Chênh lệch</th><th>Ngày tạo</th><th></th><th></th></tr></thead>
        <tbody>
          {deps.map((d) => {
            const gap = d.maxTpm != null && d.tpm != null ? d.maxTpm - d.tpm : null;
            return (
            <tr key={d.name}>
              <td className="name">{d.name}</td>
              <td><strong>{d.tpm != null ? d.tpm.toLocaleString() : "—"}</strong></td>
              <td className="muted">{d.maxTpm != null ? d.maxTpm.toLocaleString() : "—"}</td>
              <td>{gap == null ? "—" : gap > 0 ? <span style={{ color: "var(--accent)", fontWeight: 600 }}>+{gap.toLocaleString()}</span> : <span className="muted">0</span>}</td>
              <td className="small muted">{fmtCreated(d.createdAt)}</td>
              <td className="num">
                {atMax(d)
                  ? <span className="status ok">Đã max</span>
                  : <button type="button" className="ghost" disabled={!!busy} onClick={() => run(d.name, () => bumpTpmAction(connectionId, accountId, d.name))}>{busy === d.name ? "Đang kéo..." : `Kéo max${d.maxTpm != null ? ` (${fmt(d.maxTpm)})` : ""}`}</button>}
              </td>
              <td className="num"><button type="button" className="ghost danger" disabled={!!busy} onClick={() => { if (confirm(`Xoá model ${d.name}?`)) run("del:" + d.name, () => deleteDeploymentAction(connectionId, accountId, d.name)); }}>{busy === "del:" + d.name ? "Đang xoá..." : "Xoá model"}</button></td>
            </tr>
          );})}
        </tbody>
      </table></div></div>
      <p className="faint small" style={{ marginBottom: 0 }}>“Tối đa” là quota thật Azure cấp cho tài khoản (theo tier). “Chênh lệch” là phần TPM còn kéo được — khi Azure nâng tier thì số này tăng, bấm “Kéo max” để áp dụng. “Ngày tạo” là lúc tạo model (giờ VN), để biết khi nào Azure sẽ nâng tier.</p>
    </div>
  );
}
