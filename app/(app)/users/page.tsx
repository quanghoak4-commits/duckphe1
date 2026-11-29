import { requireAdmin } from "@/lib/auth";
import { usersRepo } from "@/lib/repo";
import { fmtTime } from "@/lib/format";
import { resetPasswordAction, setRoleAction, toggleUserAction } from "@/app/actions";
import { SubmitButton } from "@/components/SubmitButton";
import AddUserForm from "./AddUserForm";

export default async function UsersPage() {
  const me = await requireAdmin();
  const users = usersRepo.list();
  return (
    <>
      <div className="page-head"><h1>Người dùng</h1></div>
      <p className="muted">Admin: thêm/sửa/xoá key, xem key gốc, quản lý kết nối và người dùng. Thành viên: chỉ xem tổng quan, không thấy key gốc.</p>
      <div className="table" style={{ marginBottom: 16 }}><div className="table-scroll">
        <table>
          <thead><tr><th>Email</th><th>Tên</th><th>Vai trò</th><th>Trạng thái</th><th>Tạo lúc</th><th>Thao tác</th></tr></thead>
          <tbody>
            {users.map((u) => (
              <tr key={u.id}>
                <td>{u.email}</td>
                <td>{u.name}</td>
                <td>{u.role === "admin" ? "Admin" : "Thành viên"}</td>
                <td>{u.disabled ? <span className="status error">Đã khoá</span> : <span className="status ok">Hoạt động</span>}</td>
                <td className="small muted">{fmtTime(u.created_at)}</td>
                <td>
                  {u.id === me.id ? <span className="muted small">(bạn)</span> : (
                    <div className="row" style={{ gap: 6 }}>
                      <form action={setRoleAction.bind(null, u.id, u.role === "admin" ? "member" : "admin")}>
                        <SubmitButton className="">{u.role === "admin" ? "Hạ thành viên" : "Lên admin"}</SubmitButton>
                      </form>
                      <form action={toggleUserAction.bind(null, u.id)}>
                        <SubmitButton className="">{u.disabled ? "Mở khoá" : "Khoá"}</SubmitButton>
                      </form>
                      <form action={resetPasswordAction.bind(null, u.id)} className="row" style={{ gap: 6 }}>
                        <input name="password" type="password" placeholder="Mật khẩu mới" minLength={8} style={{ width: 140 }} required />
                        <SubmitButton className="">Đặt lại</SubmitButton>
                      </form>
                    </div>
                  )}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div></div>
      <h2>Thêm người dùng</h2>
      <div className="card"><AddUserForm /></div>
    </>
  );
}
