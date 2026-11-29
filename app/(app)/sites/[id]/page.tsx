import Link from "next/link";
import { notFound } from "next/navigation";
import { requireUser } from "@/lib/auth";
import { siteSummaries } from "@/lib/sites";
import { cnyPerUsd } from "@/lib/costs";
import { fmtUsd } from "@/lib/format";
import { ProviderPill, Status } from "@/components/Badges";
import { ProviderTabs, parseFilter, filterLabel } from "@/components/ProviderTabs";
import { RateNote } from "@/components/CostCells";
import { SitePrice } from "@/components/SitePrice";

export default async function SitePage({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Promise<{ p?: string }> }) {
  const user = await requireUser();
  const id = Number((await params).id);
  const filter = parseFilter((await searchParams).p);
  const tag = filter === "all" ? "" : ` ${filterLabel(filter)}`;
  const site = siteSummaries().find((s) => s.id === id);
  if (!site) notFound();
  const keys = site.keys.filter((k) => filter === "all" || k.provider === filter);
  const counts = { all: site.keys.length, gpt: site.keys.filter((k) => k.provider === "gpt").length, claude: site.keys.filter((k) => k.provider === "claude").length };
  const rate = cnyPerUsd();
  const cost = site.cost[filter];
  const rec = site.received[filter];

  return (
    <>
      <p style={{ margin: "0 0 16px" }}><Link href="/sites" className="muted">← Website</Link></p>
      <div className="page-head">
        <div>
          <h1>{site.name}</h1>
          <p className="sub">
            {site.domain && <>{site.domain} · </>}
            giá <SitePrice gpt={site.price_cny} claude={site.price_claude_cny} filter="all" /> / 1 $ · {site.activeKeys}/{site.keys.length} key hoạt động
          </p>
        </div>
        {user.role === "admin" && <Link className="btn" href={`/sites/${id}/edit`}>Sửa</Link>}
      </div>

      <ProviderTabs base={`/sites/${id}`} current={filter} counts={counts} />

      <div className="stats">
        <div className="card stat"><div className="label">Chi phí{tag} hôm nay</div><div className="value">{fmtUsd(cost.today)}</div></div>
        <div className="card stat"><div className="label">Ước tính / giờ</div><div className="value">{fmtUsd(cost.perHour)}</div></div>
        <div className="card stat"><div className="label">Chi phí{tag} tổng</div><div className="value">{fmtUsd(cost.total)}</div><div className="hint">{cost.days} ngày có chi tiêu</div></div>
        <div className="card stat">
          <div className="label">Thực nhận{tag}</div>
          <div className="value" style={{ color: "var(--ok)" }}>{fmtUsd(rec.total)}</div>
          <div className="hint">
            {filter !== "claude" && site.price_cny != null && <div>GPT: {fmtUsd(site.cost.gpt.total)} × {site.price_cny} ÷ {rate} = {fmtUsd(site.received.gpt.total)}</div>}
            {filter !== "gpt" && site.price_claude_cny != null && <div>Claude: {fmtUsd(site.cost.claude.total)} × {site.price_claude_cny} ÷ {rate} = {fmtUsd(site.received.claude.total)}</div>}
          </div>
        </div>
      </div>

      {keys.length === 0 ? <div className="card muted">Website này chưa dùng key{tag} nào.</div> : (
        <div className="table"><div className="table-scroll">
          <table>
            <thead><tr><th>Key</th><th>Endpoint</th><th className="num">Hôm nay</th><th className="num">/ giờ</th><th className="num">Chi phí tổng</th><th>Trạng thái</th></tr></thead>
            <tbody>
              {keys.map((k) => (
                <tr key={k.id}>
                  <td><Link href={`/keys/${k.id}`} className="cell-row"><span className="name">{k.label || `Key #${k.id}`}</span><ProviderPill provider={k.provider} /></Link></td>
                  <td className="mono muted">{k.endpoint.replace(/^https?:\/\//, "")}</td>
                  <td className="num">{fmtUsd(k.siteCost.today)}</td>
                  <td className="num muted">{fmtUsd(k.siteCost.perHour)}</td>
                  <td className="num">
                    {fmtUsd(k.siteCost.total)}
                    {k.shareCount > 1 && <div className="faint small" title={`Tổng của key: ${fmtUsd(k.keyCost.total)}`}>chia đều {k.shareCount} website</div>}
                  </td>
                  <td><Status status={k.status} /></td>
                </tr>
              ))}
              <tr>
                <td className="name">Tổng{tag}</td><td />
                <td className="num name">{fmtUsd(cost.today)}</td>
                <td className="num name">{fmtUsd(cost.perHour)}</td>
                <td className="num name">{fmtUsd(cost.total)}</td><td />
              </tr>
            </tbody>
          </table>
        </div></div>
      )}
      {site.notes && <p className="muted">{site.notes}</p>}
      <RateNote rate={rate} />
    </>
  );
}
