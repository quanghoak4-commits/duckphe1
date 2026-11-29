import { redirect } from "next/navigation";
import { currentUser } from "@/lib/auth";
import LoginForm from "./LoginForm";

export const dynamic = "force-dynamic";

export default async function LoginPage() {
  if (await currentUser()) redirect("/");
  return (
    <div className="login card">
      <h1>Đăng nhập</h1><p className="sub" style={{ marginBottom: 20 }}>Key Manager</p>
      <LoginForm />
    </div>
  );
}
