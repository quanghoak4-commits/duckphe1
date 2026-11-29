import { NextResponse, type NextRequest } from "next/server";
import { currentUser } from "@/lib/auth";
import { finishWebLogin } from "@/lib/azureAuth";
import { audit } from "@/lib/db";
import { refreshAll } from "@/lib/refresh";

/** Microsoft chuyển về đây sau khi đăng nhập. */
export async function GET(req: NextRequest) {
  const u = req.nextUrl;
  const host = req.headers.get("x-forwarded-host") || req.headers.get("host") || u.host;
  const proto = req.headers.get("x-forwarded-proto") || u.protocol.replace(":", "");
  const back = (q: Record<string, string>) => NextResponse.redirect(`${proto}://${host}/accounts?${new URLSearchParams(q)}`);
  const user = await currentUser();
  if (!user || user.role !== "admin") return NextResponse.redirect(`${proto}://${host}/login`);
  const err = u.searchParams.get("error_description") || u.searchParams.get("error");
  if (err) return back({ err: err.split("\n")[0].slice(0, 300) });
  try {
    const r = await finishWebLogin(u.searchParams.get("state") || "", u.searchParams.get("code") || "");
    audit(user.id, "connections.microsoft_login", r.email);
    refreshAll().catch((e) => console.error("[refresh]", e));
    return back({ ok: r.email });
  } catch (e) {
    return back({ err: (e as Error).message.slice(0, 300) });
  }
}
