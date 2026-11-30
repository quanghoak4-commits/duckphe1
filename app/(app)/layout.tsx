import Link from "next/link";
import { requireUser } from "@/lib/auth";
import { logoutAction } from "@/app/actions";
import { NavLink } from "@/components/NavLink";

export const dynamic = "force-dynamic";

export default async function AppLayout({ children }: { children: React.ReactNode }) {
  const user = await requireUser();
  const isAdmin = user.role === "admin";
  return (
    <div className="shell">
      <aside className="side">
        <Link href="/" className="brand">Key Manager</Link>
        <NavLink href="/">Tổng quan</NavLink>
        {/* Acc con (Thành viên) chỉ thấy Tổng quan + Tài khoản Azure; ẩn Website và Thêm key. */}
        {isAdmin && <NavLink href="/sites">Website</NavLink>}
        {isAdmin && <NavLink href="/keys/new">Thêm key</NavLink>}
        <NavLink href="/accounts">Tài khoản Azure</NavLink>
        {isAdmin && <NavLink href="/settings">Cài đặt</NavLink>}
        {isAdmin && <NavLink href="/users">Người dùng</NavLink>}
        <div className="bottom">
          <Link href="/account" className="who">
            <div>{user.name || user.email}</div>
            <div className="muted">{isAdmin ? "Admin" : "Thành viên"}</div>
          </Link>
          <form action={logoutAction}><button type="submit">Đăng xuất</button></form>
        </div>
      </aside>
      <main>{children}</main>
    </div>
  );
}
