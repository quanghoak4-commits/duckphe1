/** Hiện giá bàn theo tab: GPT, Claude, hoặc cả hai. */
export function SitePrice({ gpt, claude, filter }: { gpt: number | null; claude: number | null; filter: "all" | "gpt" | "claude" }) {
  const parts: React.ReactNode[] = [];
  if (filter !== "claude" && gpt != null) parts.push(<span key="g"><span className="pill gpt">GPT</span> {gpt} tệ</span>);
  if (filter !== "gpt" && claude != null) parts.push(<span key="c"><span className="pill claude">Claude</span> {claude} tệ</span>);
  if (!parts.length) return <span className="faint">—</span>;
  return <span className="row" style={{ gap: 10, justifyContent: "flex-end", display: "inline-flex" }}>{parts}</span>;
}
