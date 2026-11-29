import { notFound } from "next/navigation";
import { requireOwner, scopeOf } from "@/lib/owner";
import { keysRepo } from "@/lib/repo";
import { sitesRepo } from "@/lib/sites";
import { SiteForm } from "@/components/SiteForm";
import { cnyPerUsd } from "@/lib/costs";

export default async function EditSitePage({ params }: { params: Promise<{ id: string }> }) {
  const id = Number((await params).id);
  const user = await requireOwner("sites", id);
  const site = sitesRepo.get(id);
  if (!site) notFound();
  const keys = keysRepo.list(scopeOf(user)).map((k) => ({ id: k.id, label: k.label, provider: k.provider, endpoint: k.endpoint }));
  return (
    <>
      <div className="page-head"><h1>Sửa website</h1></div>
      <SiteForm rate={cnyPerUsd()} site={site} keys={keys} selected={sitesRepo.keyIds(id)} />
    </>
  );
}
