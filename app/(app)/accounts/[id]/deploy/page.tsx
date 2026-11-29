import Link from "next/link";
import { notFound } from "next/navigation";
import { requireOwner, scopeOf } from "@/lib/owner";
import { connectionsRepo } from "@/lib/repo";
import { tokenForConnection } from "@/lib/azureAuth";
import { listCognitiveAccounts, type ArmAccount } from "@/lib/azure";
import { listAvailableModels, type AvailableModel } from "@/lib/azureManage";
import DeployForm from "./DeployForm";

export default async function DeployPage({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Promise<{ r?: string; created?: string }> }) {
  const id = Number((await params).id);
  await requireOwner("connections", id);
  const sp = await searchParams;
  const conn = connectionsRepo.list().find((c) => c.id === id);
  if (!conn) notFound();
  let error: string | null = null;
  let resources: ArmAccount[] = [];
  let models: AvailableModel[] = [];
  let selected: ArmAccount | undefined;
  try {
    const token = await tokenForConnection(id);
    resources = (await listCognitiveAccounts(token)).filter((a) => a.kind === "AIServices" || a.kind === "OpenAI");
    selected = resources.find((a) => a.id.toLowerCase() === sp.r?.toLowerCase());
    if (selected) models = await listAvailableModels(token, selected.subscriptionId, selected.location);
  } catch (e) {
    error = (e as Error).message;
  }

  return (
    <>
      <p style={{ margin: "0 0 16px" }}><Link href={`/accounts/${id}`} className="muted">← {conn.name}</Link></p>
      <div className="page-head"><div><h1>Triển khai model</h1><p className="sub">Chọn resource, rồi chọn model GPT hoặc Claude để triển khai. Key sẽ được tự thêm.</p></div></div>
      {sp.created && selected && <div className="alert ok">Đã tạo resource {selected.name}. Giờ chọn model để triển khai.</div>}
      {error && <div className="alert error">{error}</div>}

      <h2 style={{ marginTop: 0 }}>1. Resource</h2>
      {resources.length === 0 && !error ? (
        <div className="card muted">Chưa có resource nào. <Link href={`/accounts/${id}/create`} style={{ color: "var(--accent)" }}>Tạo resource mới</Link></div>
      ) : (
        <div className="row" style={{ gap: 8, marginBottom: 8 }}>
          {resources.map((a) => (
            <Link key={a.id} href={`?r=${encodeURIComponent(a.id)}`} className={`btn${selected?.id === a.id ? " primary" : ""}`}>
              {a.name} <span className={selected?.id === a.id ? "" : "faint"}>· {a.location}</span>
            </Link>
          ))}
          <Link href={`/accounts/${id}/create`} className="btn" style={{ borderStyle: "dashed" }}>+ Tạo resource mới</Link>
        </div>
      )}

      {selected && (
        <>
          <h2>2. Model</h2>
          {models.length === 0 ? <div className="card muted">Region {selected.location} không có model GPT/Claude nào triển khai được.</div> : (
            <DeployForm connectionId={id} accountId={selected.id} models={models} />
          )}
        </>
      )}
    </>
  );
}
