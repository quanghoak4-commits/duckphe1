"use client";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { deleteResourceAction } from "@/app/actions";

/** Nút xoá resource ngay trên đầu trang resource (xoá hẳn trên Azure, kèm model + key). */
export default function DeleteResourceBtn({ connectionId, accountId, name }: { connectionId: number; accountId: string; name: string | null }) {
  const router = useRouter();
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const del = async () => {
    if (!confirm(`Xoá hẳn resource ${name || ""} trên Azure? Sẽ xoá cả model và key của nó. Không hoàn tác được.`)) return;
    setBusy(true); setErr(null);
    const r = await deleteResourceAction(connectionId, accountId);
    setBusy(false);
    if (r.error) setErr(r.error);
    else router.push("/");
  };
  return (
    <div className="row" style={{ gap: 8, alignItems: "center" }}>
      <button type="button" className="danger" disabled={busy} onClick={del}>{busy ? "Đang xoá..." : "Xoá trên Azure"}</button>
      {err && <span className="small" style={{ color: "var(--err)" }}>{err}</span>}
    </div>
  );
}
