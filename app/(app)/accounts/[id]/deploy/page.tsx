import { Suspense } from "react";
import Link from "next/link";
import { notFound } from "next/navigation";
import { requireOwner } from "@/lib/owner";
import { connectionsRepo } from "@/lib/repo";
import { tokenForConnection } from "@/lib/azureAuth";
import { listCognitiveAccounts, listArmDeployments, type ArmAccount, type DetectedDeployment } from "@/lib/azure";
import { listAvailableModels, type AvailableModel, PRESETS, getQuotaTier, tierLabel } from "@/lib/azureManage";
import DeployForm from "./DeployForm";
import PresetDeploy from "./PresetDeploy";
import CustomDeploy from "./CustomDeploy";
import Deployments from "./Deployments";
import DeleteResource from "./DeleteResource";

export default async function DeployPage({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Promise<{ r?: string; created?: string }> }) {
  const id = Number((await params).id);
  await requireOwner("connections", id);
  const sp = await searchParams;
  const conn = connectionsRepo.list().find((c) => c.id === id);
  if (!conn) notFound();

  return (
    <>
      <p style={{ margin: "0 0 16px" }}><Link href={`/accounts/${id}`} className="muted">← {conn.name}</Link></p>
      <div className="page-head"><div><h1>Triển khai model</h1><p className="sub">Chọn resource, bấm triển khai sẵn cả bộ model của region. Key sẽ được tự thêm.</p></div></div>
      {/* Phần dưới gọi Azure nên để Suspense: trang chuyển ngay, dữ liệu tải sau. */}
      <Suspense key={sp.r || "none"} fallback={<div className="card muted">Đang tải resource từ Azure…</div>}>
        <DeployBody id={id} r={sp.r} created={sp.created} />
      </Suspense>
    </>
  );
}

async function DeployBody({ id, r, created }: { id: number; r?: string; created?: string }) {
  let error: string | null = null;
  let resources: ArmAccount[] = [];
  let models: AvailableModel[] = [];
  let deps: DetectedDeployment[] = [];
  let selected: ArmAccount | undefined;
  let tier: string | null = null;
  let nextTier: string | null = null;
  try {
    const token = await tokenForConnection(id);
    resources = (await listCognitiveAccounts(token)).filter((a) => a.kind === "AIServices" || a.kind === "OpenAI");
    selected = resources.find((a) => a.id.toLowerCase() === r?.toLowerCase());
    if (selected) {
      models = await listAvailableModels(token, selected.subscriptionId, selected.location);
      deps = await listArmDeployments(token, selected.id);
      const qt = await getQuotaTier(token, selected.subscriptionId);
      tier = tierLabel(qt.tier);
      nextTier = qt.nextTier && !/free/i.test(qt.tier || "") ? tierLabel(qt.nextTier) : null;
    }
  } catch (e) {
    error = (e as Error).message;
  }

  return (
    <>
      {created && selected && <div className="alert ok">Đã tạo resource {selected.name}. Giờ chọn model để triển khai.</div>}
      {selected && tier && (
        <div className="card" style={{ marginBottom: 12 }}>
          Tier tài khoản (theo Azure): <strong>{tier}</strong>. Mỗi model có mức TPM tối đa riêng theo tier — lúc triển khai hệ thống tự kéo đúng quota thật của từng model.
          {nextTier && <div className="small" style={{ color: "var(--ok)", marginTop: 4 }}>Azure có thể nâng lên <strong>{nextTier}</strong>. Hệ thống không tự kéo — bấm "Kéo max TPM" để áp dụng quota mới.</div>}
        </div>
      )}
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
          <div className="row" style={{ marginBottom: 12 }}><DeleteResource connectionId={id} accountId={selected.id} name={selected.name} /></div>
          {deps.length > 0 && <Deployments connectionId={id} accountId={selected.id} deps={deps.map((d) => ({ name: d.name, model: d.model ?? null, modelVersion: d.modelVersion ?? null, tpm: d.tpm ?? null }))} />}
          <h2>2. Model</h2>
          {PRESETS[selected.location] && <PresetDeploy connectionId={id} accountId={selected.id} location={selected.location} count={PRESETS[selected.location].length} />}
          {PRESETS[selected.location] && <CustomDeploy connectionId={id} accountId={selected.id} location={selected.location} presets={PRESETS[selected.location].map((p) => ({ label: p.label, deploymentName: p.deploymentName }))} deployed={deps.map((d) => d.name)} />}
          {models.length === 0 ? <div className="card muted">Region {selected.location} không có model GPT nào triển khai được.</div> : (
            <details className="card"><summary>Triển khai thủ công từng model</summary>
              <div style={{ marginTop: 12 }}><DeployForm connectionId={id} accountId={selected.id} models={models} /></div>
            </details>
          )}
        </>
      )}
    </>
  );
}
