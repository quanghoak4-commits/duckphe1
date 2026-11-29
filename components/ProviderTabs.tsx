import Link from "next/link";

export type Filter = "all" | "gpt" | "claude";
export const parseFilter = (p?: string): Filter => (p === "gpt" || p === "claude" ? p : "all");
export const filterLabel = (f: Filter) => (f === "all" ? "Tất cả" : f === "gpt" ? "GPT" : "Claude");

export function ProviderTabs({ base, current, counts, extra = {} }: { base: string; current: Filter; counts?: Partial<Record<Filter, number>>; extra?: Record<string, string | undefined> }) {
  const href = (p: Filter) => {
    const q = new URLSearchParams(Object.entries({ ...extra, p: p === "all" ? undefined : p }).filter(([, v]) => v) as [string, string][]).toString();
    return q ? `${base}?${q}` : base;
  };
  return (
    <div className="tabs">
      {(["all", "gpt", "claude"] as Filter[]).map((p) => (
        <Link key={p} href={href(p)} className={current === p ? "active" : ""}>
          {filterLabel(p)}{counts?.[p] != null && <span className="faint"> {counts[p]}</span>}
        </Link>
      ))}
    </div>
  );
}
