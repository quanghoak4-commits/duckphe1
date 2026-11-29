import Link from "next/link";
import { notFound } from "next/navigation";
import { requireOwner, scopeOf } from "@/lib/owner";
import { keysRepo, connectionsRepo } from "@/lib/repo";
import { fmtTime, fmtUsd } from "@/lib/format";
import { keyCosts, emptyCost } from "@/lib/costs";
import { deleteKeyAction, refreshKeyAction, updateKeyAction } from "@/app/actions";
import { SubmitButton } from "@/components/SubmitButton";
import { ProviderPill, Status } from "@/components/Badges";
import RevealKey from "./RevealKey";
import DeleteResourceBtn from "./DeleteResourceBtn";
import { tokenForConnection } from "@/lib/azureAuth";
import { getQuotaUsages } from "@/lib/azureManage";
import KeyModels from "./KeyModels";

export default async function KeyPage({ params }: { params: Promise<{ id: string }> }) {
  const id = Number((await params).id);
  const user = await requireOwner("api_keys", id);
  const k = keysRepo.get(id);
  if (!k) notFound();
  const deps = keysRepo.deployments(id);
  const isAdmin = !!user; // chủ key hoặc admin (đã kiểm tra ở requireOwner)
  const cost = keyCosts().get(id) || emptyCost();
  const conn = k.connection_id ? connectionsRepo.list().find((c) => c.id === k.connection_id) : undefined;
  // Mức TPM tối đa thật của từng model (đọc quota region), để biết còn kéo được tới đâu.
  const maxTpm = new Map<string, number>();
  if (k.connection_id && k.resource_id && k.region && deps.length) {
    try {
      const token = await tokenForConnection(k.connection_id);
      const sub = k.resource_id.split("/")[2];
      const usages = await getQuotaUsages(token, sub, k.region);
      for (const d of deps) {
        const skuL = (d.sku || "globalstandard").toLowerCase().replace(/\s/g, "");
        const mdl = (d.model || "").toLowerCase();
        const q = usages.find((u) => u.name.includes(skuL) && mdl && u.name.includes(mdl));
        if (q && q.limit) maxTpm.set(d.name, q.limit * 1000);
      }
    } catch { /* không đọc được quota thì thôi */ }
  }

  return (
    <>
      <p style={{ margin: "0 0 16px" }}><Link href="/" className="muted">← Tổng quan</Link></p>
      <div className="page-head">
        <div>
          <div className="cell-row"><h1>{k.label || k.resource_name || `Key #${k.id}`}</h1><ProviderPill provider={k.provider} /></div>
          <p className="sub"><Status status={k.status} />{conn?.tier && <> · <span className="pill gpt" style={{ fontSize: 15, fontWeight: 700, padding: "2px 10px" }}>{conn.tier.replace(/^T/, "Tier ")}</span></>}{k.region ? ` · ${k.region}` : ""} · kiểm tra lúc {fmtTime(k.last_checked_at)}</p>
        </div>
        <div className="row" style={{ gap: 8 }}>
          <form action={refreshKeyAction.bind(null, id)}><SubmitButton className="" pendingText="Đang kiểm tra...">Kiểm tra lại</SubmitButton></form>
          {isAdmin && k.connection_id && k.resource_id && <DeleteResourceBtn connectionId={k.connection_id} accountId={k.resource_id} name={k.resource_name} />}
        </div>
      </div>
      {k.last_error && <div className="alert error">{k.last_error}</div>}

      <div className="stats">
        <div className="card stat"><div className="label">Chi phí hôm nay</div><div className="value">{fmtUsd(cost.today)}</div></div>
        <div className="card stat"><div className="label">Ước tính / giờ</div><div className="value">{fmtUsd(cost.perHour)}</div></div>
        <div className="card stat"><div className="label">Chi phí tổng</div><div className="value">{fmtUsd(cost.total)}</div><div className="hint">{cost.days} ngày có chi tiêu</div></div>
        <div className="card stat"><div className="label">Region</div><div className="value" style={{ fontSize: 20 }}>{k.region || "—"}</div></div>
      </div>

      {deps.length > 0 && (
        <>
          <h2>Model đang triển khai</h2>
          {k.connection_id && k.resource_id ? (
            <KeyModels connectionId={k.connection_id} accountId={k.resource_id} deps={deps.map((d) => ({ name: d.name, model: d.model, tpm: d.tpm, maxTpm: maxTpm.get(d.name) ?? null, createdAt: d.created_at }))} />
          ) : (
            <div className="row" style={{ gap: 8 }}>
              {deps.map((d) => <span key={d.id} className={`pill ${k.provider}`} style={{ fontSize: 13, padding: "3px 10px" }}>{d.name}{d.tpm != null ? ` · ${d.tpm.toLocaleString()} TPM` : ""}</span>)}
            </div>
          )}
        </>
      )}

      <h2>Thông tin</h2>
      <div className="card">
        <dl className="kv">
          <dt>Endpoint</dt><dd className="mono">{k.endpoint}</dd>
          <dt>API key</dt><dd>{isAdmin ? <RevealKey id={id} last4={k.key_last4} /> : <span className="mono">••••{k.key_last4}</span>}</dd>
          <dt>Resource Azure</dt><dd>{k.resource_name ? <span className="mono">{k.resource_name}</span> : <span className="muted">Chưa khớp. Cần <Link href="/accounts" style={{ color: "var(--accent)" }}>kết nối tài khoản Azure</Link>.</span>}</dd>
          {k.notes && <><dt>Ghi chú</dt><dd>{k.notes}</dd></>}
        </dl>
      </div>

      {isAdmin && (
        <>
          <h2>Quản lý key</h2>
          <details className="card">
            <summary>Sửa key</summary>
            <form action={updateKeyAction.bind(null, id)}>
              <div className="field"><label>Loại mô hình</label>
                <input type="hidden" name="provider" value="gpt" /><span className="faint">GPT (Azure OpenAI)</span>
              </div>
              <div className="field"><label>Tên gợi nhớ</label><input name="label" defaultValue={k.label} /></div>
              <div className="field"><label>Endpoint</label><input name="endpoint" defaultValue={k.endpoint} required /></div>
              <div className="field"><label>API key mới (để trống nếu không đổi)</label><input name="apiKey" type="password" autoComplete="new-password" /></div>
              <div className="field"><label>Ghi chú</label><textarea name="notes" rows={3} defaultValue={k.notes} /></div>
              <div className="row" style={{ justifyContent: "space-between" }}>
                <SubmitButton pendingText="Đang lưu...">Lưu thay đổi</SubmitButton>
                <SubmitButton className="danger" formAction={deleteKeyAction.bind(null, id)} confirm="Xoá key này khỏi hệ thống?">Xoá key</SubmitButton>
              </div>
            </form>
          </details>
        </>
      )}
    </>
  );
}
