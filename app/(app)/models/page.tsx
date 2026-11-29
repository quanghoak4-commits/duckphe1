import Link from "next/link";
import { requireUser } from "@/lib/auth";
import { connectionsRepo } from "@/lib/repo";
import { liveCatalog, STATIC_CATALOG, STATIC_UPDATED, type CatalogEntry } from "@/lib/catalog";
import { ProviderTabs, parseFilter } from "@/components/ProviderTabs";
import { fmtTime } from "@/lib/format";

export default async function ModelsPage({ searchParams }: { searchParams: Promise<{ p?: string; a?: string; q?: string; refresh?: string }> }) {
  const user = await requireUser();
  const sp = await searchParams;
  const filter = parseFilter(sp.p);
  const conns = connectionsRepo.list().filter((c) => c.status !== "error");
  const conn = conns.find((c) => String(c.id) === sp.a) ?? conns[0];

  let entries: CatalogEntry[] = STATIC_CATALOG;
  let source = `Danh sách từ tài liệu Microsoft (cập nhật ${STATIC_UPDATED}). Kết nối tài khoản Azure để xem chính xác model và region khả dụng.`;
  let error: string | null = null;
  let live = false;
  if (conn) {
    try {
      const r = await liveCatalog(conn.id, sp.refresh === "1" && user.role === "admin");
      if (r.entries.length) {
        entries = r.entries;
        live = true;
        source = `Lấy trực tiếp từ Azure bằng tài khoản ${conn.name}, quét ${r.scanned} region lúc ${fmtTime(new Date(r.at).toISOString().replace("T", " ").slice(0, 19))}.${r.failed.length ? ` Không đọc được: ${r.failed.join(", ")}.` : ""}`;
      }
    } catch (e) {
      error = (e as Error).message;
    }
  }

  const q = (sp.q || "").toLowerCase().trim();
  const shown = entries.filter((e) => (filter === "all" || e.provider === filter) && (!q || e.name.includes(q)));
  const families = [...new Set(shown.map((e) => e.family))];
  const count = (p: "gpt" | "claude") => entries.filter((e) => e.provider === p).length;
  const extra = { a: sp.a, q: sp.q };

  return (
    <>
      <div className="page-head">
        <div>
          <h1>Danh mục model</h1>
          <p className="sub">Tất cả model GPT và Claude trên Microsoft Foundry</p>
        </div>
        {live && user.role === "admin" && <Link className="btn" href={`/models?${new URLSearchParams(Object.entries({ ...extra, p: filter === "all" ? undefined : filter, refresh: "1" }).filter(([, v]) => v) as [string, string][])}`}>Quét lại</Link>}
      </div>

      <div className="row" style={{ justifyContent: "space-between", alignItems: "flex-start" }}>
        <ProviderTabs base="/models" current={filter} counts={{ all: entries.length, gpt: count("gpt"), claude: count("claude") }} extra={extra} />
        <form className="row" style={{ gap: 6 }}>
          {filter !== "all" && <input type="hidden" name="p" value={filter} />}
          {sp.a && <input type="hidden" name="a" value={sp.a} />}
          <input name="q" defaultValue={sp.q} placeholder="Tìm model..." style={{ width: 200 }} />
        </form>
      </div>

      {error && <div className="alert error">{error}</div>}
      <p className="faint small" style={{ marginTop: 0 }}>{source}</p>

      {families.map((f) => (
        <div key={f} style={{ marginBottom: 20 }}>
          <h2 style={{ margin: "16px 0 8px" }}>{f}</h2>
          <div className="table"><div className="table-scroll">
            <table>
              <thead><tr><th style={{ width: "26%" }}>Model</th><th style={{ width: "18%" }}>Phiên bản</th><th>{live ? "Region khả dụng" : "Ghi chú"}</th><th style={{ width: "16%" }}>Loại triển khai</th></tr></thead>
              <tbody>
                {shown.filter((e) => e.family === f).map((e) => (
                  <tr key={e.name}>
                    <td><span className="cell-row"><span className="name mono" style={{ fontSize: 13, whiteSpace: "nowrap" }}>{e.name}</span>{e.note && live && <span className="faint small">{e.note}</span>}</span></td>
                    <td className="muted small">{e.versions.join(", ") || "—"}</td>
                    <td className="small">
                      {live ? (
                        <span className="muted">{e.regions.join(", ")}</span>
                      ) : <span className="muted">{e.note || "—"}</span>}
                    </td>
                    <td className="muted small">{e.skus.join(", ") || "—"}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div></div>
        </div>
      ))}
      {shown.length === 0 && <div className="card muted">Không tìm thấy model nào.</div>}
      <p className="faint small">Claude trên Foundry cần đăng ký Azure Marketplace và tính phí theo Claude Consumption Units. Một số model (Mythos, computer-use) cần được duyệt riêng nên không liệt kê.</p>
    </>
  );
}
