"use client";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { deleteKeyAction, deleteResourceAction } from "@/app/actions";

/** Nút xoá hiện rõ: xoá key khỏi web, hoặc xoá hẳn resource trên Azure (kèm model + key). */
export default function KeyActions({ id, connectionId, resourceId, resourceName }: { id: number; connectionId: number | null; resourceId: string | null; resourceName: string | null }) {
  const router = useRouter();
  const [busy, setBusy] = useState<string | null>(null);
  const [err, setErr] = useState<string | null>(null);

  const delKey = async () => {
    if (!confirm("Xoá key này khỏi web? (không đụng tới Azure)")) return;
    setBusy("key"); setErr(null);
    await deleteKeyAction(id); // action tự redirect về "/"
  };
  const delResource = async () => {
    if (!connectionId || !resourceId) return;
    if (!confirm(`Xoá hẳn resource ${resourceName || ""} trên Azure? Sẽ xoá cả model và key của nó. Không hoàn tác được.`)) return;
    setBusy("res"); setErr(null);
    const r = await deleteResourceAction(connectionId, resourceId);
    setBusy(null);
    if (r.error) setErr(r.error);
    else router.push("/");
  };

  return (
    <div className="card">
      {err && <div className="alert error">{err}</div>}
      <div className="row" style={{ gap: 10, flexWrap: "wrap" }}>
        <button type="button" className="danger" disabled={!!busy} onClick={delKey}>{busy === "key" ? "Đang xoá..." : "Xoá key khỏi web"}</button>
        {connectionId && resourceId && (
          <button type="button" className="danger" disabled={!!busy} onClick={delResource}>{busy === "res" ? "Đang xoá resource..." : "Xoá resource trên Azure"}</button>
        )}
      </div>
      <p className="faint small" style={{ marginBottom: 0 }}>“Xoá key khỏi web” chỉ bỏ khỏi danh sách, không đụng Azure. “Xoá resource trên Azure” xoá hẳn resource (kèm model) trên tài khoản Azure.</p>
    </div>
  );
}
