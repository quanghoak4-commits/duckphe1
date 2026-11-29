/** Giá bàn (chỉ GPT). */
export function SitePrice({ gpt }: { gpt: number | null; claude?: number | null; filter?: string }) {
  if (gpt == null) return <span className="faint">—</span>;
  return <span>{gpt} tệ</span>;
}
