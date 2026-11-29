import { fmtUsd } from "@/lib/format";

export function RateNote({ rate }: { rate: number }) {
  return (
    <p className="faint small" style={{ marginTop: 12 }}>
      Thực nhận = chi phí × giá bàn GPT hoặc Claude (tệ) ÷ tỉ giá ({rate} tệ = 1 $). Chi phí lấy từ Azure, thường chậm vài giờ so với thực tế.
    </p>
  );
}

export function Money({ v, strong }: { v: number | null | undefined; strong?: boolean }) {
  return <span className={strong ? "name" : undefined}>{fmtUsd(v)}</span>;
}
