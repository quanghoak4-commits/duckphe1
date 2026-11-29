"use client";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { deleteResourceAction } from "@/app/actions";

export default function DeleteResource({ connectionId, accountId, name }: { connectionId: number; accountId: string; name: string }) {
  const router = useRouter();
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const del = async () => {
    if (!confirm(`Xoá resource ${name}? Sẽ xoá tất cả model và key của resource này.`)) return;
    setBusy(true); setErr(null);
    const r = await deleteResourceAction(connectionId, accountId);
    setBusy(false);
    if (r.error) setErr(r.error);
    else router.push(`/accounts/${connectionId}`);
  };
  return (
    <>
      <button type="button" className="btn danger" disabled={busy} onClick={del}>{busy ? "Đang xoá..." : "Xoá resource"}</button>
      {err && <span className="small" style={{ color: "var(--err)", marginLeft: 8 }}>{err}</span>}
    </>
  );
}
