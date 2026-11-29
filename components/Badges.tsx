// Web chỉ còn GPT nên không gắn nhãn provider nữa.
export function ProviderPill(_: { provider?: string }) {
  return null;
}

export function Status({ status }: { status: string }) {
  const text = status === "ok" ? "Hoạt động" : status === "error" ? "Lỗi" : "Đang kiểm tra";
  return <span className={`status ${status}`}>{text}</span>;
}
