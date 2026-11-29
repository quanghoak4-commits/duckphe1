"use client";
import { useActionState } from "react";
import { saveSiteAction, deleteSiteAction, type SiteState } from "@/app/actions";
import { SubmitButton } from "@/components/SubmitButton";

type KeyOpt = { id: number; label: string; provider: string; endpoint: string };

export function SiteForm({ site, keys, selected, rate }: {
  site?: { id: number; name: string; domain: string; notes: string; price_cny: number | null; price_claude_cny: number | null };
  rate: number;
  keys: KeyOpt[];
  selected: number[];
}) {
  const [state, action] = useActionState<SiteState, FormData>(saveSiteAction.bind(null, site?.id ?? null), {});
  const group = (p: string, title: string) => {
    const list = keys.filter((k) => k.provider === p);
    return (
      <div>
        <label>{title}</label>
        {list.length === 0 ? <div className="faint small">Chưa có key nào</div> : list.map((k) => (
          <label key={k.id} className="check">
            <input type="checkbox" name="keyId" value={k.id} defaultChecked={selected.includes(k.id)} />
            <span><span className="name" style={{ color: "var(--text)" }}>{k.label || `Key #${k.id}`}</span> <span className="faint mono">{k.endpoint.replace(/^https?:\/\//, "")}</span></span>
          </label>
        ))}
      </div>
    );
  };
  return (
    <form action={action} className="card">
      {state.error && <div className="alert error">{state.error}</div>}
      <div className="fields-2">
        <div className="field"><label>Tên website</label><input name="name" defaultValue={site?.name} placeholder="Ví dụ: Shop ABC" /></div>
        <div className="field"><label>Domain</label><input name="domain" defaultValue={site?.domain} placeholder="abc.com" /></div>
      </div>
      <div className="fields-2">
        <div className="field">
          <label><span className="pill gpt">GPT</span> Giá bàn GPT (tệ / 1 $)</label>
          <input name="priceCny" inputMode="decimal" defaultValue={site?.price_cny ?? ""} placeholder="Ví dụ: 2" />
        </div>
        <div className="field">
          <label><span className="pill claude">Claude</span> Giá bàn Claude (tệ / 1 $)</label>
          <input name="priceClaudeCny" inputMode="decimal" defaultValue={site?.price_claude_cny ?? ""} placeholder="Ví dụ: 3.5" />
        </div>
      </div>
      <div className="faint small" style={{ marginTop: -6, marginBottom: 8 }}>Thực nhận = chi phí GPT × giá GPT ÷ {rate} + chi phí Claude × giá Claude ÷ {rate} (tỉ giá sửa ở trang Cài đặt)</div>
      <h2 style={{ marginTop: 8 }}>Website này đang chạy key nào?</h2>
      <div className="fields-2">
        {group("gpt", "GPT")}
        {group("claude", "Claude")}
      </div>
      <div className="field" style={{ marginTop: 16 }}><label>Ghi chú</label><textarea name="notes" rows={2} defaultValue={site?.notes} /></div>
      <div className="row" style={{ justifyContent: "space-between" }}>
        <SubmitButton pendingText="Đang lưu...">Lưu</SubmitButton>
        {site && <SubmitButton className="danger" formAction={deleteSiteAction.bind(null, site.id)} confirm="Xoá website này? (key không bị xoá)">Xoá website</SubmitButton>}
      </div>
    </form>
  );
}
