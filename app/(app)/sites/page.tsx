import Link from "next/link";
import { requireAdmin } from "@/lib/auth";
import { scopeOf } from "@/lib/owner";
import { siteSummaries } from "@/lib/sites";
import { cnyPerUsd } from "@/lib/costs";
import { fmtUsd } from "@/lib/format";
import { ProviderTabs, parseFilter, filterLabel } from "@/components/ProviderTabs";
import { RateNote } from "@/components/CostCells";
import { SitePrice } from "@/components/SitePrice";

export default async function SitesPage({ searchParams }: { searchParams: Promise<{ p?: string }> }) {
  const user = await requireAdmin();
  const filter = parseFilter((await searchParams).p);
  const tag = filter === "all" ? "" : ` ${filterLabel(filter)}`;
  const sites = siteSummaries(scopeOf(user)).filter((s) => filter === "all" || s.keys.some((k) => k.provider === filter));
  const sum = (f: (s: (typeof sites)[number]) => number | null) => sites.reduce((a, s) => a + (f(s) || 0), 0);

  return (
    <>
      <div className="page-head">
        <div>
          <h1>Website</h1>
          <p className="sub">Mỗi bàn chạy key nào, chi tiêu bao nhiêu và thực nhận bao nhiêu</p>
        </div>
        {<Link className="btn primary" href="/sites/new">Thêm website</Link>}
      </div>

      <ProviderTabs base="/sites" current={filter} />

      <div className="stats" style={{ gridTemplateColumns: "repeat(3, 1fr)" }}>
        <div className="card stat"><div className="label">Chi phí{tag} hôm nay</div><div className="value">{fmtUsd(sum((s) => s.cost[filter].today))}</div></div>
        <div className="card stat"><div className="label">Chi phí{tag} tổng</div><div className="value">{fmtUsd(sum((s) => s.cost[filter].total))}</div></div>
        <div className="card stat"><div className="label">Thực nhận{tag}</div><div className="value" style={{ color: "var(--ok)" }}>{fmtUsd(sum((s) => s.received[filter].total))}</div></div>
      </div>

      {sites.length === 0 ? (
        <div className="card muted">Chưa có website nào. {<Link href="/sites/new" style={{ color: "var(--accent)" }}>Thêm website đầu tiên</Link>}</div>
      ) : (
        <div className="table"><div className="table-scroll">
          <table>
            <thead><tr><th>Website</th><th>Key đang chạy</th><th className="num">Giá</th><th className="num">Hôm nay</th><th className="num">/ giờ</th><th className="num">Chi phí tổng</th><th className="num">Thực nhận</th></tr></thead>
            <tbody>
              {sites.map((s) => (
                <tr key={s.id} className="link">
                  <td>
                    <Link href={`/sites/${s.id}${filter === "all" ? "" : `?p=${filter}`}`}>
                      <div className="name">{s.name}</div>
                      {s.domain && s.domain !== s.name && <div className="muted small">{s.domain}</div>}
                    </Link>
                  </td>
                  <td>
                    <div className="row" style={{ gap: 6 }}>
                      {s.keys.filter((k) => filter === "all" || k.provider === filter).map((k) => (
                        <span key={k.id} className={`pill ${k.provider}`} title={k.endpoint}>{k.label || `Key #${k.id}`}</span>
                      ))}
                      {s.keys.length === 0 && <span className="faint">—</span>}
                    </div>
                  </td>
                  <td className="num muted"><SitePrice gpt={s.price_cny} claude={s.price_claude_cny} filter={filter} /></td>
                  <td className="num">{fmtUsd(s.cost[filter].today)}</td>
                  <td className="num muted">{fmtUsd(s.cost[filter].perHour)}</td>
                  <td className="num">{fmtUsd(s.cost[filter].total)}</td>
                  <td className="num name" style={{ color: "var(--ok)" }}>{fmtUsd(s.received[filter].total)}</td>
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
