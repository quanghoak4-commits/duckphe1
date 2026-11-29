/**
 * Tạo resource Azure AI và triển khai model ngay từ web (qua Azure Resource Manager).
 * Tài khoản đăng nhập cần quyền Contributor (hoặc Owner) trên subscription.
 */
import { arm, armList, listSubscriptions, AzureError } from "./azure";

const CS_API = "2025-06-01";

// Chỉ dùng 2 region: East US 2 và Sweden Central. Muốn thêm region thì thêm vào danh sách này.
export const REGIONS = ["eastus2", "swedencentral"];

export { listSubscriptions };

export async function listResourceGroups(token: string, subscriptionId: string) {
  return armList<{ name: string; location: string }>(token, `/subscriptions/${subscriptionId}/resourcegroups?api-version=2021-04-01`);
}

async function waitProvisioned(token: string, path: string, timeoutMs = 240_000) {
  const start = Date.now();
  while (Date.now() - start < timeoutMs) {
    const r = await arm<{ properties?: { provisioningState?: string } }>(token, path);
    const st = r.properties?.provisioningState;
    if (st === "Succeeded") return r;
    if (st === "Failed" || st === "Canceled") throw new AzureError(`Azure báo trạng thái ${st}`);
    await new Promise((res) => setTimeout(res, 5000));
  }
  throw new AzureError("Azure vẫn đang tạo, hãy tải lại trang sau ít phút.");
}

export const NAME_RE = /^[a-z0-9][a-z0-9-]{1,62}[a-z0-9]$/;

/** Tạo resource group (nếu cần) và resource AI Services (dùng được cả GPT lẫn Claude). */
export async function createAiResource(
  token: string,
  input: { subscriptionId: string; resourceGroup: string; newResourceGroup: boolean; location: string; name: string },
): Promise<string> {
  const { subscriptionId, resourceGroup, location, name } = input;
  if (!NAME_RE.test(name)) throw new AzureError("Tên resource chỉ gồm chữ thường, số và dấu gạch ngang (3–64 ký tự).");
  if (input.newResourceGroup) {
    await arm(token, `/subscriptions/${subscriptionId}/resourcegroups/${encodeURIComponent(resourceGroup)}?api-version=2021-04-01`, {
      method: "PUT",
      body: JSON.stringify({ location }),
    });
  }
  const id = `/subscriptions/${subscriptionId}/resourceGroups/${resourceGroup}/providers/Microsoft.CognitiveServices/accounts/${name}`;
  await arm(token, `${id}?api-version=${CS_API}`, {
    method: "PUT",
    body: JSON.stringify({
      location,
      kind: "AIServices",
      sku: { name: "S0" },
      identity: { type: "SystemAssigned" },
      properties: { customSubDomainName: name, publicNetworkAccess: "Enabled", allowProjectManagement: true },
    }),
  });
  await waitProvisioned(token, `${id}?api-version=${CS_API}`);
  return id;
}

/** Chỉ dùng GPT từ bản 5.6 trở lên (gpt-5.6, gpt-6, gpt-6.1, gpt-6.2...). */
/** Tạo nhanh 1 resource: tự chọn subscription, tự tạo resource group, tên random. Chỉ cần region. */
export async function quickCreateResource(token: string, location: string): Promise<string> {
  if (!REGIONS.includes(location)) throw new AzureError("Chỉ hỗ trợ East US 2 và Sweden Central.");
  const subs = (await listSubscriptions(token)).filter((s) => !s.state || s.state === "Enabled");
  if (!subs.length) throw new AzureError("Tài khoản không có subscription nào đang hoạt động.");
  const subscriptionId = subs[0].subscriptionId;
  const rand = Math.random().toString(36).slice(2, 8);
  const name = `ai-${location === "eastus2" ? "eus2" : "swc"}-${rand}`;
  const resourceGroup = `rg-${name}`;
  return createAiResource(token, { subscriptionId, resourceGroup, newResourceGroup: true, location, name });
}

export const MIN_GPT_VERSION = 5.6;
export function isAllowedGpt(name: string): boolean {
  const m = name.match(/^gpt-(\d+(?:\.\d+)?)(?:-|$)/);
  return !!m && Number(m[1]) >= MIN_GPT_VERSION - 1e-9;
}

export type AvailableModel = {
  format: string;
  name: string;
  version: string;
  provider: "gpt" | "claude" | "other";
  skus: { name: string; defaultCapacity: number; maxCapacity: number }[];
};

/** Danh sách model triển khai được trong 1 region. */
export async function listAvailableModels(token: string, subscriptionId: string, location: string): Promise<AvailableModel[]> {
  type Raw = {
    model: {
      format: string;
      name: string;
      version: string;
      lifecycleStatus?: string;
      deprecation?: { inference?: string };
      skus?: { name: string; capacity?: { default?: number; maximum?: number }; deprecationDate?: string }[];
    };
  };
  const raws = await armList<Raw>(token, `/subscriptions/${subscriptionId}/providers/Microsoft.CognitiveServices/locations/${location}/models?api-version=2024-10-01`);
  const now = Date.now();
  const out: AvailableModel[] = [];
  const seen = new Set<string>();
  for (const { model: m } of raws) {
    if (m.deprecation?.inference && Date.parse(m.deprecation.inference) < now) continue;
    const provider = /claude/i.test(m.name) || m.format === "Anthropic" ? "claude" : m.format === "OpenAI" ? "gpt" : "other";
    if (provider === "other") continue;
    if (provider === "gpt" && !isAllowedGpt(m.name)) continue;
    const skus = (m.skus || [])
      .filter((s) => !s.deprecationDate || Date.parse(s.deprecationDate) > now)
      .map((s) => ({ name: s.name, defaultCapacity: s.capacity?.default ?? 10, maxCapacity: s.capacity?.maximum ?? 1000 }));
    if (!skus.length) continue;
    const key = `${m.format}/${m.name}/${m.version}`;
    if (seen.has(key)) continue;
    seen.add(key);
    out.push({ format: m.format, name: m.name, version: m.version, provider, skus });
  }
  return out.sort((a, b) => a.provider.localeCompare(b.provider) || a.name.localeCompare(b.name) || b.version.localeCompare(a.version));
}

/** Tier quota của subscription, đọc thẳng từ Azure (Foundry quota tiers). VD "Tier-1", "Free-Tier". */
export async function getQuotaTier(token: string, subscriptionId: string): Promise<{ tier: string | null; nextTier?: string }> {
  try {
    const r = await arm<{ properties?: { currentTierName?: string; tierUpgradeEligibilityInfo?: { nextTierName?: string } } }>(
      token,
      `/subscriptions/${subscriptionId}/providers/Microsoft.CognitiveServices/quotaTiers/default?api-version=2025-10-01-preview`,
    );
    return { tier: r.properties?.currentTierName ?? null, nextTier: r.properties?.tierUpgradeEligibilityInfo?.nextTierName };
  } catch {
    return { tier: null };
  }
}

/** Đổi "Tier-1" / "Free-Tier" sang chữ hiển thị gọn. */
export function tierLabel(name: string | null | undefined): string | null {
  if (!name) return null;
  if (/free/i.test(name)) return "Tier 0 (Free)";
  const m = name.match(/(\d+)/);
  return m ? `Tier ${m[1]}` : name;
}

/** Xoá 1 deployment (model) khỏi resource. */
export async function deleteDeployment(token: string, accountId: string, deploymentName: string): Promise<void> {
  await arm(token, `${accountId}/deployments/${encodeURIComponent(deploymentName)}?api-version=2024-10-01`, { method: "DELETE" });
}

/** Xoá cả resource (xoá hết deployment trước cho chắc). */
export async function deleteResource(token: string, accountId: string): Promise<void> {
  const { listArmDeployments } = await import("./azure");
  try {
    const deps = await listArmDeployments(token, accountId);
    for (const d of deps) await deleteDeployment(token, accountId, d.name).catch(() => {});
  } catch { /* vẫn thử xoá resource */ }
  await arm(token, `${accountId}?api-version=${CS_API}`, { method: "DELETE" });
}

/** Bộ model dựng sẵn cho từng region. Mỗi mục: nhãn hiển thị + token để khớp với model Azure thật. */
export type Preset = { label: string; deploymentName: string; version: string; codename: string };
export const PRESETS: Record<string, Preset[]> = {
  eastus2: [
    { label: "GPT 5.6 Sol", deploymentName: "gpt-5.6-sol", version: "5.6", codename: "sol" },
    { label: "GPT 5.6 Luna", deploymentName: "gpt-5.6-luna", version: "5.6", codename: "luna" },
    { label: "GPT 5.6 Terra", deploymentName: "gpt-5.6-terra", version: "5.6", codename: "terra" },
    { label: "GPT 6 Astra", deploymentName: "gpt-6-astra", version: "6", codename: "astra" },
    { label: "GPT 6 Sol", deploymentName: "gpt-6-sol", version: "6", codename: "sol" },
    { label: "GPT 6 Luna", deploymentName: "gpt-6-luna", version: "6", codename: "luna" },
    { label: "GPT 6.1 Sol", deploymentName: "gpt-6.1-sol", version: "6.1", codename: "sol" },
  ],
  swedencentral: [
    { label: "GPT 6.2 Astra", deploymentName: "gpt-6.2-astra", version: "6.2", codename: "astra" },
    { label: "GPT 6.2 Sol", deploymentName: "gpt-6.2-sol", version: "6.2", codename: "sol" },
  ],
};

const norm = (x: string) => x.toLowerCase().replace(/[^a-z0-9.]/g, "");
/** Tìm model Azure khớp 1 preset: tên model chứa codename và đúng số phiên bản. */
function matchModel(models: AvailableModel[], p: Preset): AvailableModel | undefined {
  // Khớp theo "gpt<version><codename>" (vd gpt6sol, gpt5.6sol) để version phải đúng, không nhầm 6 với 5.6.
  const want = norm(`gpt ${p.version} ${p.codename}`);
  return models.find((m) => m.provider === "gpt" && (norm(m.name).includes(want) || norm(`${m.name}${m.version}`).includes(want)));
}

export type PresetResult = { deployed: string[]; skipped: { label: string; reason: string }[] };

/** Triển khai cả bộ model của region vào 1 resource. Model nào Azure không có thì bỏ qua và ghi lại. */
export async function deployPreset(token: string, accountId: string, location: string): Promise<PresetResult> {
  const preset = PRESETS[location];
  if (!preset) throw new AzureError("Region này không có bộ model dựng sẵn.");
  const sub = accountId.split("/")[2];
  const models = await listAvailableModels(token, sub, location);
  const deployed: string[] = [];
  const skipped: { label: string; reason: string }[] = [];
  for (const p of preset) {
    const m = matchModel(models, p);
    if (!m) {
      skipped.push({ label: p.label, reason: "Azure không có model này trong region" });
      continue;
    }
    const sku = m.skus.find((s) => /GlobalStandard/i.test(s.name)) || m.skus.find((s) => /Standard/i.test(s.name)) || m.skus[0];
    // Lúc tạo model: kéo max TPM luôn (thiếu quota thì tự hạ). Sau này tier lên thì KHÔNG tự kéo, phải bấm nút.
    const r = await deployMaxTpm(token, accountId, { deploymentName: p.deploymentName, format: m.format, model: m.name, version: m.version, sku: sku.name, maxCapacity: sku.maxCapacity, defaultCapacity: sku.defaultCapacity });
    if (r.ok) deployed.push(`${p.label} → ${m.name} ${m.version} (TPM ${r.capacity! * 1000})`);
    else skipped.push({ label: p.label, reason: r.error!.slice(0, 140) });
  }
  return { deployed, skipped };
}

/** Deploy 1 model ở TPM tối đa; thiếu quota thì hạ dần. capacity tính theo đơn vị 1.000 TPM. */
export async function deployMaxTpm(
  token: string,
  accountId: string,
  m: { deploymentName: string; format: string; model: string; version: string; sku: string; maxCapacity: number; defaultCapacity: number },
): Promise<{ ok: boolean; capacity?: number; error?: string }> {
  const caps = [...new Set([m.maxCapacity, Math.floor(m.maxCapacity / 2), Math.floor(m.maxCapacity / 4), m.defaultCapacity, 1].filter((c) => c >= 1))].sort((a, b) => b - a);
  let lastErr = "";
  for (const cap of caps) {
    try {
      await deployModel(token, accountId, { deploymentName: m.deploymentName, format: m.format, model: m.model, version: m.version, sku: m.sku, capacity: cap });
      return { ok: true, capacity: cap };
    } catch (e) {
      lastErr = (e as Error).message;
      if (!/quota|capacity|InsufficientQuota|exceed/i.test(lastErr)) break;
    }
  }
  return { ok: false, error: lastErr };
}

/** Kéo 1 deployment đã có lên TPM tối đa. Tìm maxCapacity + format từ catalog region. */
export async function bumpDeploymentToMax(token: string, accountId: string, deploymentName: string): Promise<{ ok: boolean; capacity?: number; error?: string }> {
  const { listArmDeployments } = await import("./azure");
  const dep = (await listArmDeployments(token, accountId)).find((d) => d.name === deploymentName);
  if (!dep || !dep.model) return { ok: false, error: "Không tìm thấy deployment." };
  const sub = accountId.split("/")[2];
  const models = await listAvailableModels(token, sub, await regionOfAccount(token, accountId));
  const m = models.find((x) => x.name === dep.model && (!dep.modelVersion || x.version === dep.modelVersion)) || models.find((x) => x.name === dep.model);
  if (!m) return { ok: false, error: `Catalog không còn model ${dep.model}.` };
  const sku = m.skus.find((s) => s.name === dep.sku) || m.skus.find((s) => /GlobalStandard/i.test(s.name)) || m.skus[0];
  return deployMaxTpm(token, accountId, { deploymentName, format: m.format, model: m.name, version: m.version, sku: sku.name, maxCapacity: sku.maxCapacity, defaultCapacity: sku.defaultCapacity });
}

async function regionOfAccount(token: string, accountId: string): Promise<string> {
  const acc = await arm<{ location: string }>(token, `${accountId}?api-version=${CS_API}`);
  return acc.location;
}

/** Triển khai 1 model vào resource. capacity tính theo đơn vị 1.000 TPM với GPT. */
export async function deployModel(
  token: string,
  accountId: string,
  input: { deploymentName: string; format: string; model: string; version: string; sku: string; capacity: number },
) {
  if (!/^[A-Za-z0-9._-]{2,64}$/.test(input.deploymentName)) throw new AzureError("Tên deployment chỉ gồm chữ, số, dấu chấm, gạch ngang, gạch dưới.");
  const path = `${accountId}/deployments/${encodeURIComponent(input.deploymentName)}?api-version=2024-10-01`;
  await arm(token, path, {
    method: "PUT",
    body: JSON.stringify({
      sku: { name: input.sku, capacity: input.capacity },
      properties: { model: { format: input.format, name: input.model, version: input.version } },
    }),
  });
  await waitProvisioned(token, path);
}
