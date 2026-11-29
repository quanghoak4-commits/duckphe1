"use client";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { deleteAllAction } from "@/app/actions";

/** 3 nút xoá tất cả resource của tài khoản đang mở: chỉ web / trên Azure / cả hai. */
export default function DeleteAllButtons({ connectionId, count }: { connectionId: number; count: number }) {
  const router = useRouter();
  const [busy, setBusy] = useState<string | null>(null);
  const [msg, setMsg] = useState<{ ok?: string; error?: string }>({});

  const run = async (mode: "web" | "azure" | "both", confirmText: string) => {
    if (!confirm(confirmText)) return;
    setBusy(mode); setMsg({});
    const r = await deleteAllAction(connectionId, mode);
    setBusy(null); setMsg(r);
    router.refresh();
  };

  if (!count) return null;
  return (
    <div className="card" style={{ marginTop: 16 }}>
      <div className="name" style={{ marginBottom: 4 }}>Xoá tất cả ({count} resource/key của tài khoản này)</div>
      <p className="muted small" style={{ marginTop: 0 }}>Chọn đúng kiểu xoá bạn muốn. Chỉ áp dụng cho tài khoản đang mở.</p>
      {msg.ok && <div className="alert ok">{msg.ok}</div>}
      {msg.error && <div className="alert error">{msg.error}</div>}
      <div className="row" style={{ gap: 8, flexWrap: "wrap" }}>
        <button type="button" className="ghost danger" disabled={!!busy}
          onClick={() => run("web", `Gỡ TẤT CẢ ${count} key của tài khoản này khỏi website? Resource trên Azure KHÔNG bị xoá, có thể lấy lại bằng nút import.`)}>
          {busy === "web" ? "Đang xoá..." : "Xoá tất cả khỏi web"}
        </button>
        <button type="button" className="danger" disabled={!!busy}
          onClick={() => run("azure", `XOÁ THẬT tất cả resource của tài khoản này TRÊN AZURE (kèm model + key)? KHÔNG hoàn tác được!`)}>
          {busy === "azure" ? "Đang xoá..." : "Xoá tất cả trên Azure"}
        </button>
        <button type="button" className="danger" disabled={!!busy}
          onClick={() => run("both", `Xoá tất cả CẢ trên Azure LẪN website? Resource + model + key sẽ mất hẳn, KHÔNG hoàn tác được!`)}>
          {busy === "both" ? "Đang xoá..." : "Xoá tất cả (web + Azure)"}
        </button>
      </div>
    </div>
  );
}
