"use client";
import { useEffect, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { startReloginAction, pollMicrosoftLoginAction } from "@/app/actions";

type S =
  | { step: "idle"; error?: string }
  | { step: "starting" }
  | { step: "waiting" }
  | { step: "code"; id: string; userCode: string; uri: string; interval: number }
  | { step: "done" };

/**
 * Hiện khi tạo/sửa resource bị Azure chặn vì chưa qua MFA.
 * Cho đăng nhập lại đúng tài khoản của kết nối (nhập mã 2FA trên trang Microsoft),
 * token mới có dấu MFA → bấm tạo resource lại là chạy.
 */
export default function MfaRelogin({ connectionId, claims }: { connectionId: number; claims?: string }) {
  const [s, setS] = useState<S>({ step: "idle" });
  const [copied, setCopied] = useState(false);
  const router = useRouter();
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(() => {
    if (s.step !== "code") return;
    let stop = false;
    const tick = async () => {
      const r = await pollMicrosoftLoginAction(s.id);
      if (stop) return;
      if (r.state === "pending") timer.current = setTimeout(tick, s.interval * 1000);
      else if (r.state === "done") { setS({ step: "done" }); router.refresh(); }
      else setS({ step: "idle", error: r.state === "expired" ? "Mã đã hết hạn, bấm thử lại." : r.error });
    };
    timer.current = setTimeout(tick, s.interval * 1000);
    return () => { stop = true; if (timer.current) clearTimeout(timer.current); };
  }, [s, router]);

  const start = async () => {
    // Mở sẵn 1 tab trống NGAY trong cú click để tránh bị trình duyệt chặn popup.
    const win = window.open("", "_blank");
    setS({ step: "starting" });
    // Ưu tiên đăng nhập chuyển trang (ép hỏi mã 2FA). Nếu chưa bật app đăng nhập thì rơi về mã thiết bị.
    const r = await startReloginAction(connectionId, false, claims);
    if (!r.ok) { win?.close(); return setS({ step: "idle", error: r.error }); }
    if (r.mode === "code") {
      win?.close();
      setS({ step: "code", id: r.id, userCode: r.userCode, uri: r.verificationUri, interval: r.interval });
    } else {
      // Mở trang đăng nhập Microsoft ở TAB MỚI, không cuốn trang web hiện tại đi.
      if (win) win.location.href = r.url;
      else window.open(r.url, "_blank");
      setS({ step: "waiting" });
    }
  };

  if (s.step === "done")
    return <div className="alert ok" style={{ marginTop: 10 }}>Đã xác minh 2FA xong. Bấm &quot;Tạo resource&quot; lại là chạy.</div>;

  if (s.step === "waiting")
    return (
      <div className="ms-code" style={{ marginTop: 12 }}>
        <div className="muted">Đã mở trang đăng nhập Microsoft ở <b>tab mới</b>. Đăng nhập lại đúng tài khoản này và nhập mã 2FA ở đó.</div>
        <div className="row" style={{ marginTop: 10, gap: 10, flexWrap: "wrap" }}>
          <button type="button" className="primary" onClick={() => { setS({ step: "done" }); router.refresh(); }}>Tôi đã xác minh xong</button>
          <button type="button" className="ghost" onClick={() => setS({ step: "idle" })}>Mở lại trang đăng nhập</button>
        </div>
        <div className="faint small" style={{ marginTop: 8 }}>Xong ở tab kia thì quay lại đây bấm &quot;Tôi đã xác minh xong&quot;, rồi bấm Tạo resource.</div>
      </div>
    );

  if (s.step === "code")
    return (
      <div className="ms-code" style={{ marginTop: 12 }}>
        <div className="muted">1. Mở trang Microsoft và nhập mã này (trang sẽ hỏi mật khẩu + mã 2FA của bạn):</div>
        <div className="row" style={{ margin: "10px 0 12px", gap: 10, flexWrap: "wrap" }}>
          <span className="code-box">{s.userCode}</span>
          <button type="button" onClick={async () => { await navigator.clipboard.writeText(s.userCode); setCopied(true); }}>{copied ? "Đã chép" : "Chép mã"}</button>
          <a className="btn primary" href={s.uri} target="_blank" rel="noreferrer">Mở trang đăng nhập</a>
        </div>
        <div className="faint small">Đăng nhập đúng tài khoản Azure của resource này. Trang tự cập nhật khi xong.</div>
      </div>
    );

  return (
    <div style={{ marginTop: 12 }}>
      {s.step === "idle" && s.error && <div className="alert error" style={{ marginBottom: 8 }}>{s.error}</div>}
      <button type="button" className="primary" onClick={start} disabled={s.step === "starting"}>
        {s.step === "starting" ? "Đang mở..." : "Xác minh 2FA (đăng nhập lại)"}
      </button>
      <div className="faint small" style={{ marginTop: 6 }}>
        Tài khoản này cần xác minh 2FA mới tạo/sửa được resource. Bấm để đăng nhập lại kèm 2FA, xong quay lại tạo resource.
      </div>
    </div>
  );
}
