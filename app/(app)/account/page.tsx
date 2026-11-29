import { requireUser } from "@/lib/auth";
import ChangePasswordForm from "./ChangePasswordForm";

export default async function AccountPage() {
  const user = await requireUser();
  return (
    <>
      <div className="page-head"><h1>Tài khoản của tôi</h1></div>
      <div className="card">
        <div><span className="muted">Email:</span> {user.email}</div>
        <div><span className="muted">Vai trò:</span> {user.role === "admin" ? "Admin" : "Thành viên"}</div>
      </div>
      <h2>Đổi mật khẩu</h2>
      <div className="card"><ChangePasswordForm /></div>
    </>
  );
}
