import Link from "next/link";
import { requireAdmin } from "@/lib/auth";
import { accountSummaries } from "@/lib/accounts";
import { fmtTime, fmtUsd } from "@/lib/format";
import { Status } from "@/components/Badges";
import MicrosoftLogin from "./MicrosoftLogin";
import AddConnectionForm from "./AddConnectionForm";

export default async function AccountsPage() {
  await requireAdmin();
  const accounts = accountSummaries();
  const total = accounts.reduce((s, a) => s + a.cost.total, 0);
  const today = accounts.reduce((s, a) => s + a.cost.today, 0);

  return (
    <>
      <div className="page-head">
        <div>
          <h1>Tài khoản Azure</h1>
          <p className="sub">Kết nối nhiều tài khoản cùng lúc. Mỗi tài khoản tự lấy key, region và chi phí riêng.</p>
        </div>
      </div>

      <div className="card" style={{ marginBottom: 20 }}>
        <MicrosoftLogin />
        <p className="faint small" style={{ marginBottom: 0 }}>
          Đăng nhập bằng tài khoản dùng ở ai.azure.com. Muốn thêm tài khoản thứ 2, ở trang Microsoft chọn &quot;Dùng tài khoản khác&quot; (hoặc mở link trong cửa sổ ẩn danh) để không bị tự đăng nhập vào tài khoản cũ.
        </p>
      </div>

      {accounts.length > 0 && (
        <div className="stats" style={{ gridTemplateColumns: "repeat(3, 1fr)" }}>
          <div className="card stat"><div className="label">Tài khoản đã kết nối</div><div className="value">{accounts.length}</div></div>
          <div className="card stat"><div className="label">Chi phí hôm nay</div><div className="value">{fmtUsd(today)}</div></div>
          <div className="card stat"><div className="label">Chi phí tổng</div><div className="value">{fmtUsd(total)}</div></div>
        </div>
      )}

      {accounts.length === 0 ? (
        <div className="card muted">Chưa có tài khoản nào. Bấm &quot;+ Thêm tài khoản Azure&quot; ở trên để bắt đầu.</div>
      ) : (
        <div className="table"><div className="table-scroll">
          <table>
            <thead><tr><th>Tài khoản</th><th className="num">Key</th><th className="num">Hôm nay</th><th className="num">Chi phí tổng</th><th>Trạng thái</th><th>Cập nhật lúc</th></tr></thead>
            <tbody>
              {accounts.map((a) => (
                <tr key={a.id} className="link">
                  <td>
                    <Link href={`/accounts/${a.id}`}>
                      <div className="name">{a.name}</div>
                      <div className="muted small">{a.auth_type === "user" ? a.account_email : `Service principal · ${a.client_id.slice(0, 8)}…`}</div>
                    </Link>
                  </td>
                  <td className="num">{a.activeKeys}/{a.keyCount}</td>
                  <td className="num">{fmtUsd(a.cost.today)}</td>
                  <td className="num">{fmtUsd(a.cost.total)}</td>
                  <td><Status status={a.status} />{a.last_error && <div className="small" style={{ color: "var(--err)", maxWidth: 260 }}>{a.last_error}</div>}</td>
                  <td className="small muted">{fmtTime(a.last_checked_at)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div></div>
      )}

      <details className="card" style={{ marginTop: 20 }}>
        <summary>Nâng cao: thêm tài khoản bằng service principal</summary>
        <p className="muted small" style={{ marginTop: 0 }}>Dành cho trường hợp không muốn dùng tài khoản cá nhân. Cần quyền Reader và Cost Management Reader trên subscription.</p>
        <AddConnectionForm />
      </details>
    </>
  );
}
