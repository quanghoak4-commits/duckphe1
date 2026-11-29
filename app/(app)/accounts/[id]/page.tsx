import Link from "next/link";
import { Suspense } from "react";
import { notFound } from "next/navigation";
import { requireOwner, scopeOf } from "@/lib/owner";
import { accountSummaries } from "@/lib/accounts";
import { keysRepo } from "@/lib/repo";
import { keyCosts, emptyCost } from "@/lib/costs";
import { fmtTime, fmtUsd } from "@/lib/format";
import { deleteConnectionAction, refreshAccountAction, renameConnectionAction } from "@/app/actions";
import { SubmitButton } from "@/components/SubmitButton";
import { ProviderPill, Status } from "@/components/Badges";
import { tokenForConnection } from "@/lib/azureAuth";
import { listSubscriptions, getQuotaTier, tierLabel } from "@/lib/azureManage";
import ImportKeys from "./ImportKeys";
import ProxyForm from "./ProxyForm";
import QuickCreate from "./QuickCreate";
import DeleteAllButtons from "./DeleteAllButtons";
import { connectionProxy } from "@/lib/azureAuth";
import { maskProxy } from "@/lib/net";

export default async function AccountPage({ params }: { params: Promise<{ id: string }> }) {
  const id = Number((await params).id);
  await requireOwner("connections", id);
  const a = accountSummaries().find((x) => x.id === id);
  if (!a) notFound();
  const keys = keysRepo.list().filter((k) => k.connection_id === id);
  const costs = keyCosts();
  const c = (kid: number) => costs.get(kid) || emptyCost();

  return (
    <>
      <p style={{ margin: "0 0 16px" }}><Link href="/accounts" className="muted">← Tài khoản Azure</Link></p>
      <div className="page-head">
        <div>
          <h1>{a.name}</h1>
          <p className="sub">
            {a.auth_type === "user" ? a.account_email : "Service principal"} · <Status status={a.status} /> · <Suspense fallback={<span className="faint">đang lấy tier…</span>}><TierBadge id={id} /></Suspense> · cập nhật {fmtTime(a.last_checked_at)}
          </p>
        </div>
        <div className="row">
          <form action={refreshAccountAction.bind(null, id)}><SubmitButton className="" pendingText="Đang cập nhật...">Cập nhật</SubmitButton></form>
          <Link className="btn" href={`/accounts/${id}/create`}>Tạo resource (nâng cao)</Link>
          <Link className="btn primary" href={`/accounts/${id}/deploy`}>Triển khai model</Link>
        </div>
      </div>
      {a.last_error && <div className="alert error">{a.last_error}</div>}
      <QuickCreate id={id} />
      <div className="card" style={{ marginBottom: 20 }}>
        <ProxyForm id={id} current={maskProxy(connectionProxy(id))} />
      </div>

      <div className="stats" style={{ gridTemplateColumns: "repeat(3, 1fr)" }}>
        <div className="card stat"><div className="label">Key</div><div className="value">{a.activeKeys}<span className="faint" style={{ fontSize: 18 }}> / {a.keyCount}</span></div></div>
        <div className="card stat"><div className="label">Chi phí hôm nay</div><div className="value">{fmtUsd(a.cost.today)}</div></div>
        <div className="card stat"><div className="label">Chi phí tổng</div><div className="value">{fmtUsd(a.cost.total)}</div></div>
      </div>

      <div className="card" style={{ marginBottom: 20 }}>
        <div className="name" style={{ marginBottom: 4 }}>Tự lấy key từ tài khoản này</div>
        <p className="muted" style={{ marginTop: 0 }}>Quét mọi resource AI trong tài khoản và tự thêm key GPT còn thiếu, không cần chép tay.</p>
        <ImportKeys id={id} />
      </div>

      <h2>Key thuộc tài khoản này</h2>
      {keys.length === 0 ? <div className="card muted">Chưa có key nào khớp với tài khoản này.</div> : (
        <div className="table"><div className="table-scroll">
          <table>
            <thead><tr><th>Key</th><th>Region</th><th className="num">Hôm nay</th><th className="num">Chi phí tổng</th><th>Trạng thái</th></tr></thead>
            <tbody>
              {keys.map((k) => (
                <tr key={k.id} className="link">
                  <td><Link href={`/keys/${k.id}`} className="cell-row"><span className="name">{k.label || `Key #${k.id}`}</span><ProviderPill provider={k.provider} /></Link></td>
                  <td className="muted">{k.region || "—"}</td>
                  <td className="num">{fmtUsd(c(k.id).today)}</td>
                  <td className="num">{fmtUsd(c(k.id).total)}</td>
                  <td><Status status={k.status} /></td>
                </tr>
              ))}
            </tbody>
          </table>
        </div></div>
      )}

      {keys.length > 0 && <DeleteAllButtons connectionId={id} count={keys.length} />}

      <h2>Quản lý</h2>
      <div className="card">
        <form action={renameConnectionAction.bind(null, id)} className="row" style={{ alignItems: "flex-end", marginBottom: 16 }}>
          <div style={{ flex: 1, maxWidth: 360 }}><label>Tên hiển thị</label><input name="name" defaultValue={a.name} /></div>
          <SubmitButton className="">Đổi tên</SubmitButton>
        </form>
        <p className="muted small">Phiên đăng nhập hết hạn? Bấm &quot;+ Thêm tài khoản Azure&quot; ở trang trước và đăng nhập lại đúng tài khoản này, hệ thống sẽ tự cập nhật.</p>
        <form action={deleteConnectionAction.bind(null, id)}>
          <SubmitButton className="danger" confirm="Ngắt kết nối tài khoản này? Key vẫn được giữ lại.">Ngắt kết nối</SubmitButton>
        </form>
      </div>
    </>
  );
}

/** Tier lấy từ Azure — tách riêng để trang hiện ngay, tier tải sau (không bắt chờ). */
async function TierBadge({ id }: { id: number }) {
  try {
    const token = await tokenForConnection(id);
    const subs = await listSubscriptions(token);
    if (subs[0]) {
      const tier = tierLabel((await getQuotaTier(token, subs[0].subscriptionId)).tier);
      if (tier) return <><strong>{tier}</strong> (theo Azure)</>;
    }
  } catch { /* không lấy được tier thì thôi */ }
  return <span className="faint">tier: —</span>;
}
