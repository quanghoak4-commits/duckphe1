export function ProviderPill({ provider }: { provider: string }) {
  return <span className={`pill ${provider === "claude" ? "claude" : "gpt"}`}>{provider === "claude" ? "Claude" : "GPT"}</span>;
}

export function Status({ status }: { status: string }) {
  const text = status === "ok" ? "Hoạt động" : status === "error" ? "Lỗi" : "Đang kiểm tra";
  return <span className={`status ${status}`}>{text}</span>;
}
