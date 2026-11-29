"use client";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { deleteKeyAction } from "@/app/actions";

/** Gỡ 1 resource KHÔNG có model khỏi website (chỉ xoá bản ghi local, không đụng Azure). */
export default function RemoveFromWebBtn({ id, name }: { id: number; name: string | null }) {
  const router = useRouter();
  const [busy, setBusy] = useState(false);
  const del = async () => {
    if (!confirm(`Gỡ resource ${name || ""} khỏi website? Resource trên Azure KHÔNG bị xoá, chỉ ẩn khỏi danh sách ở đây.`)) return;
    setBusy(true);
    try { await deleteKeyAction(id); } catch { /* redirect ném lỗi điều hướng, bỏ qua */ }
    router.push("/");
  };
  return (
    <button type="button" className="ghost danger" disabled={busy} onClick={del}>{busy ? "Đang xoá..." : "Xoá khỏi web"}</button>
  );
}
