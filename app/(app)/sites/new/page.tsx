import { requireAdmin } from "@/lib/auth";
import { scopeOf } from "@/lib/owner";
import { keysRepo } from "@/lib/repo";
import { SiteForm } from "@/components/SiteForm";
import { cnyPerUsd } from "@/lib/costs";

export default async function NewSitePage() {
  const user = await requireAdmin();
  const keys = keysRepo.list(scopeOf(user)).map((k) => ({ id: k.id, label: k.label, provider: k.provider, endpoint: k.endpoint }));
  return (
    <>
      <div className="page-head"><div><h1>Thêm website</h1><p className="sub">Chọn các key mà website này đang dùng. Chi phí sẽ được cộng theo key.</p></div></div>
      <SiteForm rate={cnyPerUsd()} keys={keys} selected={[]} />
    </>
  );
}
