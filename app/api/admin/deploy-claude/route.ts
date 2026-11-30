import { NextResponse, type NextRequest } from "next/server";
import { connectionsRepo } from "@/lib/repo";
import { tokenForConnection } from "@/lib/azureAuth";
import { listCognitiveAccounts, listAccountKeys, pickEndpoint } from "@/lib/azure";
import { quickCreateResource, listAvailableModels, deployMaxTpm, shrinkOldDeployments } from "@/lib/azureManage";

/**
 * Công cụ nội bộ (admin-only, KHÔNG hiển thị trên web): tạo resource và deploy các model Claude
 * cho 1 tài khoản Azure, rồi trả về endpoint + key. Claude không được thêm vào danh sách key của web.
 *
 * Bảo vệ bằng header x-admin-token === APP_SECRET (chỉ gọi nội bộ trên VPS).
 * Body JSON: { email, location?, models: string[], skuKind?: "global" | "datazone" }
 */
export async function POST(req: NextRequest) {
  const secret = process.env.APP_SECRET || "";
  const token = req.headers.get("x-admin-token") || "";
  if (!secret || token !== secret) return NextResponse.json({ error: "unauthorized" }, { status: 401 });

  let body: { email?: string; location?: string; models?: string[]; skuKind?: string; modelProviderData?: { organizationName?: string; countryCode?: string; industry?: string } };
  try {
    body = await req.json();
  } catch {
    return NextResponse.json({ error: "JSON không hợp lệ" }, { status: 400 });
  }
  const email = (body.email || "").trim().toLowerCase();
  const location = (body.location || "eastus2").trim();
  const wantIds = (body.models || []).map((m) => String(m).trim()).filter(Boolean);
  const skuKind = body.skuKind === "datazone" ? "datazone" : "global";
  // Azure bắt buộc với model Anthropic (Claude). Cho override, mặc định hợp lý.
  const mpd = {
    organizationName: body.modelProviderData?.organizationName || "Duckphe",
    countryCode: (body.modelProviderData?.countryCode || "US").toUpperCase().slice(0, 2),
    industry: (body.modelProviderData?.industry || "technology").toLowerCase(),
  };
  if (!email || wantIds.length === 0) return NextResponse.json({ error: "Cần email và danh sách models." }, { status: 400 });

  const conn = connectionsRepo.list().find((c) => (c.account_email || "").toLowerCase() === email);
  if (!conn) return NextResponse.json({ error: `Không tìm thấy tài khoản Azure ${email}` }, { status: 404 });

  const norm = (x: string) => x.toLowerCase().replace(/[^a-z0-9.]/g, "");
  const pickSku = (skus: { name: string; defaultCapacity: number; maxCapacity: number }[]) => {
    const re = skuKind === "datazone" ? /DataZoneStandard/i : /GlobalStandard/i;
    return skus.find((s) => re.test(s.name)) || skus.find((s) => /Standard/i.test(s.name)) || skus[0];
  };

  try {
    const azToken = await tokenForConnection(conn.id);
    const resourceId = await quickCreateResource(azToken, location);
    const sub = resourceId.split("/")[2];
    const available = await listAvailableModels(azToken, sub, location);
    const claude = available.filter((m) => m.provider === "claude");

    const deployed: { model: string; version: string; sku: string; capacity: number; shrunk?: string[] }[] = [];
    const failed: { model: string; reason: string }[] = [];
    const notAvailable: string[] = [];

    const deployArgs = (deploymentName: string, m: (typeof claude)[number], skuName: string, maxCap: number, defCap: number) => ({
      deploymentName,
      format: m.format,
      model: m.name,
      version: m.version,
      sku: skuName,
      maxCapacity: maxCap,
      defaultCapacity: defCap,
      location,
      modelProviderData: mpd,
    });

    for (const id of wantIds) {
      const want = norm(id);
      const m =
        claude.find((x) => norm(x.name) === want) ||
        claude.find((x) => norm(`${x.name}${x.version}`) === want || norm(`${x.name}-${x.version}`) === want) ||
        claude.find((x) => norm(x.name).includes(want) || want.includes(norm(x.name)));
      if (!m) {
        notAvailable.push(id);
        continue;
      }
      const sku = pickSku(m.skus);
      if (!sku) {
        failed.push({ model: id, reason: "Model không có SKU khả dụng." });
        continue;
      }
      // Tên deployment: dùng đúng ID người dùng đưa (đã hợp lệ ký tự), tối đa 64.
      const deploymentName = id.replace(/[^A-Za-z0-9._-]/g, "-").slice(0, 64);
      let r = await deployMaxTpm(azToken, resourceId, deployArgs(deploymentName, m, sku.name, sku.maxCapacity, sku.defaultCapacity));
      let shrunk: string[] = [];
      // Hết quota: làm như web — hạ mọi deployment Claude CÙNG MODEL ở resource/region khác về 1k để dồn quota cho resource đang làm, rồi kéo lại.
      if (!r.ok && /quota|capacity|InsufficientQuota|exceed/i.test(r.error || "")) {
        shrunk = await shrinkOldDeployments(azToken, [{ model: m.name, sku: sku.name }], { accountId: resourceId, name: deploymentName });
        if (shrunk.length) r = await deployMaxTpm(azToken, resourceId, deployArgs(deploymentName, m, sku.name, sku.maxCapacity, sku.defaultCapacity));
      }
      if (r.ok) deployed.push({ model: deploymentName, version: m.version, sku: sku.name, capacity: (r.capacity ?? 0) * 1000, ...(shrunk.length ? { shrunk } : {}) });
      else failed.push({ model: id, reason: r.error || "deploy thất bại" });
    }

    // Lấy endpoint + key của resource vừa tạo.
    const accounts = await listCognitiveAccounts(azToken);
    const acc = accounts.find((a) => a.id.toLowerCase() === resourceId.toLowerCase());
    const endpoint = acc ? pickEndpoint(acc, "claude") : null;
    const key = await listAccountKeys(azToken, resourceId);

    return NextResponse.json({
      account: email,
      location,
      resourceId,
      resourceName: resourceId.split("/").pop(),
      endpoint,
      key,
      deployed,
      failed,
      notAvailable,
      availableClaude: claude.map((m) => ({ name: m.name, version: m.version, skus: m.skus.map((s) => s.name) })),
    });
  } catch (e) {
    return NextResponse.json({ error: (e as Error).message }, { status: 500 });
  }
}
