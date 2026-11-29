"use client";
import { useEffect, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { startMicrosoftLoginAction, pollMicrosoftLoginAction } from "@/app/actions";

type S =
  | { step: "idle"; error?: string }
  | { step: "starting" }
  | { step: "code"; id: string; userCode: string; uri: string; interval: number }
  | { step: "done"; email: string };

export default function MicrosoftLogin({ redirectMode }: { redirectMode: boolean }) {
  const [s, setS] = useState<S>({ step: "idle" });
  const [proxy, setProxy] = useState("");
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
      else if (r.state === "done") { setS({ step: "done", email: r.email }); router.refresh(); }
      else setS({ step: "idle", error: r.state === "expired" ? "Mã đã hết hạn, hãy thử lại." : r.error });
    };
    timer.current = setTimeout(tick, s.interval * 1000);
    return () => { stop = true; if (timer.current) clearTimeout(timer.current); };
  }, [s, router]);

  const start = async (forceCode = false) => {
    setS({ step: "starting" });
    const r = await startMicrosoftLoginAction(proxy, forceCode);
    if (!r.ok) return setS({ step: "idle", error: r.error });
    if (r.mode === "redirect") { window.location.href = r.url; return; }
    setS({ step: "code", id: r.id, userCode: r.userCode, uri: r.verificationUri, interval: r.interval });
  };

  if (s.step === "code") {
    return (
      <div className="ms-code">
        <div className="muted">1. Mở trang đăng nhập Microsoft và nhập mã này:</div>
        <div className="row" style={{ margin: "10px 0 14px" }}>
          <span className="code-box">{s.userCode}</span>
          <button type="button" onClick={async () => { await navigator.clipboard.writeText(s.userCode); setCopied(true); }}>{copied ? "Đã chép" : "Chép mã"}</button>
          <a className="btn primary" href={s.uri} target="_blank" rel="noreferrer">Mở trang đăng nhập</a>
        </div>
        <div className="muted">2. Đăng nhập bằng tài khoản bạn dùng ở ai.azure.com. Trang này sẽ tự cập nhật khi xong.</div>
        <div className="faint small" style={{ marginTop: 10 }}>Đang chờ đăng nhập...</div>
      </div>
    );
  }
  if (s.step === "done") return <div className="alert ok" style={{ margin: 0 }}>Đã kết nối {s.email}. Đang lấy dữ liệu cho các key...</div>;
  return (
    <div>
      {s.step === "idle" && s.error && <div className="alert error">{s.error}</div>}
      <div className="row" style={{ alignItems: "flex-end" }}>
        <div style={{ flex: 1, maxWidth: 420 }}>
          <label>Proxy cho tài khoản này (không bắt buộc)</label>
          <input value={proxy} onChange={(e) => setProxy(e.target.value)} placeholder="http://user:pass@ip:port hoặc ip:port:user:pass" autoComplete="off" />
        </div>
        <button type="button" className="primary" onClick={() => start()} disabled={s.step === "starting"}>
          {s.step === "starting" ? "Đang mở..." : redirectMode ? "Đăng nhập Microsoft" : "+ Thêm tài khoản Azure"}
        </button>
        {redirectMode && <button type="button" className="ghost" onClick={() => start(true)} disabled={s.step === "starting"}>Dùng mã thiết bị</button>}
      </div>
    </div>
  );
}
