import Link from "next/link";
import { requireUser } from "@/lib/auth";
import { keysRepo, connectionsRepo } from "@/lib/repo";
import { keyCosts, emptyCost, cnyPerUsd } from "@/lib/costs";
import { siteSummaries } from "@/lib/sites";
import { fmtUsd } from "@/lib/format";
import { refreshAllAction } from "@/app/actions";
import { SubmitButton } from "@/components/SubmitButton";
import { ProviderPill, Status } from "@/components/Badges";
import { ProviderTabs, parseFilter, filterLabel } from "@/components/ProviderTabs";
import { RateNote } from "@/components/CostCells";
import { SitePrice } from "@/components/SitePrice";

export default async function Dashboard({ searchParams }: { searchParams: Promise<{ added?: string; error?: string; p?: string; a?: string }> }) {
  const user = await requireUser();
  const sp = await searchParams;
  const filter = parseFilter(sp.p);
  const tag = filter === "all" ? "" : ` ${filterLabel(filter)}`;

  const conns = connectionsRepo.list();
  const acc = conns.find((c) => String(c.id) === sp.a);
  const allKeys = keysRepo.list().filter((k) => !acc || k.connection_id === acc.id);
  const keys = filter === "all" ? allKeys : allKeys.filter((k) => k.provider === filter);
  const costs = keyCosts();
  const c = (id: number) => costs.get(id) || emptyCost();
  const today = keys.reduce((s, k) => s + c(k.id).today, 0);
  const perHour = keys.reduce((s, k) => s + c(k.id).perHour, 0);
  const total = keys.reduce((s, k) => s + c(k.id).total, 0);

  const sites = siteSummaries().filter((s) => (filter === "all" || s.keys.some((k) => k.provider === filter)) && (!acc || s.keys.some((k) => k.connection_id === acc.id)));
  const priced = sites.filter((s) => s.price_cny != null || s.price_claude_cny != null);
  const receivedTotal = priced.length ? priced.reduce((s, x) => s + (x.received[filter].total || 0), 0) : null;
  const counts = { all: allKeys.length, gpt: allKeys.filter((k) => k.provider === "gpt").length, claude: allKeys.filter((k) => k.provider === "claude").length };

  return (
    <>
      <div className="page-head">
        <div>
          <h1>Tổng quan</h1>
          <p className="sub">Chi tiêu của tất cả key Azure Foundry</p>
        </div>
        <div className="row">
          <form action={refreshAllAction}><SubmitButton className="" pendingText="Đang cập nhật...">Cập nhật</SubmitButton></form>
          {user.role === "admin" && <Link className="btn primary" href="/keys/new">Thêm key</Link>}
        </div>
      </div>

      {sp.added && <div className="alert ok">Đã thêm {sp.added} key. Thông tin sẽ hiện ra sau vài giây.</div>}
      {sp.error === "forbidden" && <div className="alert error">Chỉ admin mới làm được thao tác này.</div>}

      <div className="row" style={{ justifyContent: "space-between", alignItems: "flex-start" }}>
        <ProviderTabs base="/" current={filter} counts={counts} extra={{ a: acc ? String(acc.id) : undefined }} />
        {conns.length > 1 && (
          <div className="tabs">
            <span className="faint" style={{ padding: "6px 4px" }}>Tài khoản:</span>
            {[{ id: 0, name: "Tất cả" }, ...conns].map((c) => {
              const q = new URLSearchParams(Object.entries({ p: filter === "all" ? undefined : filter, a: c.id ? String(c.id) : undefined }).filter(([, v]) => v) as [string, string][]).toString();
              return <Link key={c.id} href={q ? `/?${q}` : "/"} className={(acc?.id ?? 0) === c.id ? "active" : ""}>{c.name}</Link>;
            })}
          </div>
        )}
      </div>

      <div className="stats">
        <div className="card stat"><div className="label">Chi phí{tag} hôm nay</div><div className="value">{fmtUsd(today)}</div></div>
        <div className="card stat"><div className="label">Ước tính / giờ</div><div className="value">{fmtUsd(perHour)}</div></div>
        <div className="card stat"><div className="label">Chi phí{tag} tổng</div><div className="value">{fmtUsd(total)}</div></div>
        <div className="card stat"><div className="label">Thực nhận{tag}</div><div className="value" style={{ color: "var(--ok)" }}>{fmtUsd(receivedTotal)}</div></div>
      </div>

      <div className="page-head" style={{ marginBottom: 12 }}>
        <h2 style={{ margin: 0 }}>Website đang chạy{acc && <span className="faint small" style={{ fontWeight: 400 }}> · có dùng key của {acc.name}, số liệu tính trên toàn bộ key của website</span>}</h2>
        <Link href="/sites" className="muted">Xem tất cả →</Link>
      </div>
      {sites.length === 0 ? (
        <div className="card muted">Chưa có website nào. {user.role === "admin" && <Link href="/sites/new" style={{ color: "var(--accent)" }}>Thêm website</Link>}</div>
      ) : (
        <div className="table"><div className="table-scroll">
          <table>
            <thead><tr><th>Website</th><th className="num">Giá</th><th className="num">Hôm nay</th><th className="num">Chi phí tổng</th><th className="num">Thực nhận</th></tr></thead>
            <tbody>
              {sites.map((s) => (
                <tr key={s.id} className="link">
                  <td><Link href={`/sites/${s.id}${filter === "all" ? "" : `?p=${filter}`}`}><span className="name">{s.name}</span>{s.domain && s.domain !== s.name && <span className="muted"> · {s.domain}</span>}</Link></td>
                  <td className="num muted"><SitePrice gpt={s.price_cny} claude={s.price_claude_cny} filter={filter} /></td>
                  <td className="num">{fmtUsd(s.cost[filter].today)}</td>
                  <td className="num">{fmtUsd(s.cost[filter].total)}</td>
                  <td className="num name" style={{ color: "var(--ok)" }}>{fmtUsd(s.received[filter].total)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div></div>
      )}

      <h2>Key{tag}</h2>
      {keys.length === 0 ? (
        <div className="card muted">Chưa có key nào. {user.role === "admin" && <Link href="/keys/new" style={{ color: "var(--accent)" }}>Thêm key</Link>}</div>
      ) : (
        <div className="table"><div className="table-scroll">
          <table>
            <thead><tr><th>Key</th><th>Region</th><th className="num">Hôm nay</th><th className="num">/ giờ</th><th className="num">Chi phí tổng</th><th>Trạng thái</th></tr></thead>
            <tbody>
              {keys.map((k) => (
                <tr key={k.id} className="link">
                  <td><Link href={`/keys/${k.id}`} className="cell-row"><span className="name">{k.label || k.resource_name || `Key #${k.id}`}</span><ProviderPill provider={k.provider} /></Link></td>
                  <td className="muted">{k.region || "—"}</td>
                  <td className="num">{fmtUsd(c(k.id).today)}</td>
                  <td className="num muted">{fmtUsd(c(k.id).perHour)}</td>
                  <td className="num">{fmtUsd(c(k.id).total)}</td>
                  <td><Status status={k.status} /></td>
                </tr>
              ))}
            </tbody>
          </table>
        </div></div>
      )}
      <RateNote rate={cnyPerUsd()} />
    </>
  );
}
