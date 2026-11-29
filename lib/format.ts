export function fmtNum(n: number | null | undefined): string {
  if (n == null) return "—";
  return new Intl.NumberFormat("vi-VN").format(n);
}

export function fmtCompact(n: number | null | undefined): string {
  if (n == null) return "—";
  return new Intl.NumberFormat("en", { notation: "compact", maximumFractionDigits: 1 }).format(n);
}

export function fmtMoney(n: number | null | undefined, currency?: string | null): string {
  if (n == null) return "—";
  try {
    return new Intl.NumberFormat("vi-VN", { style: "currency", currency: currency || "USD", maximumFractionDigits: 2 }).format(n);
  } catch {
    return `${n.toFixed(2)} ${currency ?? ""}`;
  }
}

/** SQLite lưu giờ UTC dạng "YYYY-MM-DD HH:MM:SS". */
export function fmtTime(s: string | null | undefined): string {
  if (!s) return "chưa kiểm tra";
  const d = new Date(s.replace(" ", "T") + "Z");
  return d.toLocaleString("vi-VN", { timeZone: process.env.TZ || "Asia/Ho_Chi_Minh" });
}

export function fmtUsd(n: number | null | undefined, digits = 2): string {
  if (n == null) return "—";
  return "$" + new Intl.NumberFormat("en-US", { minimumFractionDigits: digits, maximumFractionDigits: digits }).format(n);
}
