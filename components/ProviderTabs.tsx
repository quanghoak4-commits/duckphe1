// Web chỉ còn GPT: không hiện tab GPT/Claude nữa. Giữ kiểu "all" để các trang dùng chung một chế độ.
export type Filter = "all";
export const parseFilter = (_p?: string): Filter => "all";
export const filterLabel = (_f: Filter) => "Tất cả";
export function ProviderTabs(_: { base: string; current: Filter; counts?: Partial<Record<string, number>>; extra?: Record<string, string | undefined> }) {
  return null;
}
