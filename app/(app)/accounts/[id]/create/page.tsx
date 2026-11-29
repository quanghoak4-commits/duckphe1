import Link from "next/link";
import { notFound } from "next/navigation";
import { requireOwner, scopeOf } from "@/lib/owner";
import { connectionsRepo } from "@/lib/repo";
import { tokenForConnection } from "@/lib/azureAuth";
import { listSubscriptions, listResourceGroups, REGIONS } from "@/lib/azureManage";
import CreateResourceForm from "./CreateResourceForm";

export default async function CreateResourcePage({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Promise<{ s?: string }> }) {
  const id = Number((await params).id);
  await requireOwner("connections", id);
  const conn = connectionsRepo.list().find((c) => c.id === id);
  if (!conn) notFound();
  let error: string | null = null;
  let subs: { subscriptionId: string; displayName: string }[] = [];
  let rgs: { name: string; location: string }[] = [];
  let sub = (await searchParams).s;
  try {
    const token = await tokenForConnection(id);
    subs = (await listSubscriptions(token)).filter((s) => !s.state || s.state === "Enabled");
    sub = sub && subs.some((s) => s.subscriptionId === sub) ? sub : subs[0]?.subscriptionId;
    if (sub) rgs = await listResourceGroups(token, sub);
  } catch (e) {
    error = (e as Error).message;
  }
  return (
    <>
      <p style={{ margin: "0 0 16px" }}><Link href={`/accounts/${id}`} className="muted">← {conn.name}</Link></p>
      <div className="page-head"><div><h1>Tạo resource mới</h1><p className="sub">Tạo resource Azure AI Foundry, dùng được cho cả GPT và Claude.</p></div></div>
      {error ? <div className="alert error">{error}</div> : subs.length === 0 ? (
        <div className="card muted">Tài khoản này không có subscription nào đang hoạt động.</div>
      ) : (
        <CreateResourceForm connectionId={id} subs={subs} sub={sub!} rgs={rgs} regions={REGIONS} />
      )}
    </>
  );
}
