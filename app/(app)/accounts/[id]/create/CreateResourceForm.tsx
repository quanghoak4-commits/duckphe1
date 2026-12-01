"use client";
import { useActionState, useState } from "react";
import { useRouter } from "next/navigation";
import { createResourceAction, type ManageState } from "@/app/actions";
import { SubmitButton } from "@/components/SubmitButton";
import MfaRelogin from "../MfaRelogin";

export default function CreateResourceForm({ connectionId, subs, sub, rgs, regions }: {
  connectionId: number;
  subs: { subscriptionId: string; displayName: string }[];
  sub: string;
  rgs: { name: string; location: string }[];
  regions: string[];
}) {
  const [state, action] = useActionState<ManageState, FormData>(createResourceAction.bind(null, connectionId), {});
  const [rg, setRg] = useState(rgs[0]?.name ?? "__new__");
  const router = useRouter();
  return (
    <form action={action} className="card">
      {state.error && <div className="alert error">{state.error}</div>}
      {state.mfa && <MfaRelogin connectionId={connectionId} claims={state.mfaClaims} />}
      <div className="fields-2">
        <div className="field">
          <label>Subscription</label>
          <select name="subscriptionId" defaultValue={sub} onChange={(e) => router.push(`?s=${e.target.value}`)}>
            {subs.map((s) => <option key={s.subscriptionId} value={s.subscriptionId}>{s.displayName}</option>)}
          </select>
        </div>
        <div className="field">
          <label>Region</label>
          <select name="location" defaultValue="eastus2">{regions.map((r) => <option key={r} value={r}>{r}</option>)}</select>
        </div>
        <div className="field">
          <label>Resource group</label>
          <select name="resourceGroup" value={rg} onChange={(e) => setRg(e.target.value)}>
            {rgs.map((g) => <option key={g.name} value={g.name}>{g.name} ({g.location})</option>)}
            <option value="__new__">+ Tạo resource group mới</option>
          </select>
          {rg === "__new__" && <input name="newResourceGroup" placeholder="rg-ai" style={{ marginTop: 8 }} />}
        </div>
        <div className="field">
          <label>Tên resource</label>
          <input name="name" placeholder="vi-du-ai-01" pattern="[a-z0-9][a-z0-9-]{1,62}[a-z0-9]" required />
          <div className="faint small" style={{ marginTop: 4 }}>Chữ thường, số, gạch ngang. Tên này cũng là endpoint: ten.services.ai.azure.com</div>
        </div>
      </div>
      <SubmitButton pendingText="Đang tạo trên Azure (khoảng 1 phút)...">Tạo resource</SubmitButton>
    </form>
  );
}
