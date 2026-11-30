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
/** Dạng ngắn: "T1", "T0". */
export function tierShort(name: string | null | undefined): string | null {
  if (!name) return null;
  if (/free/i.test(name)) return "T0";
  const m = name.match(/(\d+)/);
  return m ? `T${m[1]}` : name;
}
/** Format TPM gọn: 250000 -> "250k", 1000000 -> "1M". */
export function fmtTpm(n: number | null | undefined): string {
  if (n == null) return "—";
  if (n >= 1_000_000) return `${+(n / 1_000_000).toFixed(n % 1_000_000 ? 1 : 0)}M`;
  if (n >= 1_000) return `${Math.round(n / 1_000)}k`;
  return String(n);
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

/**
 * Kéo mọi deployment CŨ cùng loại model (bất kể region/resource trong tài khoản) về mức thấp nhất (capacity 1 = 1k TPM),
 * để giải phóng quota trước khi triển khai model mới ở TPM tối đa.
 * targets: danh sách tên model (vd "gpt-5.6-sol") sắp triển khai.
 */
export async function shrinkOldDeployments(
  token: string,
  targets: { model: string; sku: string }[],
  except?: { accountId: string; name: string },
): Promise<string[]> {
  const { listCognitiveAccounts, listArmDeployments, isClaudeModel } = await import("./azure");
  const wantModels = new Set(targets.map((t) => t.model.toLowerCase()));
  const shrunk: string[] = [];
  let accounts: Awaited<ReturnType<typeof listCognitiveAccounts>> = [];
  try { accounts = await listCognitiveAccounts(token); } catch { return shrunk; }
  for (const acc of accounts) {
    let deps: Awaited<ReturnType<typeof listArmDeployments>> = [];
    try { deps = await listArmDeployments(token, acc.id); } catch { continue; }
    for (const d of deps) {
      if (!d.model || !wantModels.has(d.model.toLowerCase())) continue;
      if (except && acc.id.toLowerCase() === except.accountId.toLowerCase() && d.name === except.name) continue; // không đụng model đang kéo
      const cap = d.tpm != null ? Math.round(d.tpm / 1000) : 0;
      if (cap <= 1) continue; // đã ở mức thấp nhất
      try {
        await deployModel(token, acc.id, {
          deploymentName: d.name,
          format: isClaudeModel(d.model) ? "Anthropic" : "OpenAI",
          model: d.model,
          version: d.modelVersion || "",
          sku: d.sku || "GlobalStandard",
          capacity: 1,
        });
        shrunk.push(`${acc.name}/${d.name}`);
      } catch { /* kéo không được thì bỏ qua, vẫn thử triển khai model mới */ }
    }
  }
  return shrunk;
}

export type PresetResult = { deployed: string[]; skipped: { label: string; reason: string }[]; shrunk?: string[] };

export type SkuKind = "global" | "datazone";
/** Chọn SKU theo ý người dùng: GlobalStandard hoặc DataZoneStandard. */
function pickSku(skus: AvailableModel["skus"], kind: SkuKind) {
  if (kind === "datazone") return skus.find((s) => /DataZone.*Standard/i.test(s.name)) || skus.find((s) => /DataZone/i.test(s.name));
  return skus.find((s) => /GlobalStandard/i.test(s.name)) || skus.find((s) => /^Standard$/i.test(s.name));
}

/** Triển khai bộ model của region vào 1 resource. only = chỉ triển khai các deploymentName này (bỏ trống = cả bộ). skuKind = global/datazone. */
export async function deployPreset(token: string, accountId: string, location: string, only?: string[], skuKind: SkuKind = "global"): Promise<PresetResult> {
  let preset = PRESETS[location];
  if (!preset) throw new AzureError("Region này không có bộ model dựng sẵn.");
  if (only && only.length) preset = preset.filter((p) => only.includes(p.deploymentName));
  if (!preset.length) throw new AzureError("Chưa chọn model nào để triển khai.");
  const sub = accountId.split("/")[2];
  const models = await listAvailableModels(token, sub, location);
  const deployed: string[] = [];
  const skipped: { label: string; reason: string }[] = [];
  const kindLabel = skuKind === "datazone" ? "DataZone" : "Global";

  // Khớp trước các model sắp triển khai để biết tên model + sku.
  const plan: { p: Preset; m: AvailableModel; sku: { name: string; defaultCapacity: number; maxCapacity: number } }[] = [];
  for (const p of preset) {
    const m = matchModel(models, p);
    if (!m) { skipped.push({ label: p.label, reason: "Azure không có model này trong region" }); continue; }
    const sku = pickSku(m.skus, skuKind);
    if (!sku) { skipped.push({ label: p.label, reason: `Model này không có SKU ${kindLabel} trong region` }); continue; }
    plan.push({ p, m, sku });
  }

  // Giải phóng quota: CHỈ kéo model cũ về 1k nếu quota của model đó đang thực sự bị dùng (current > 0).
  // Model nào quota còn trống thì triển khai thẳng ở max, không đụng tới deployment cũ.
  const usages = await getQuotaUsages(token, sub, location);
  const needShrink = plan.filter((x) => {
    const skuL = x.sku.name.toLowerCase().replace(/\s/g, "");
    const mdl = x.m.name.toLowerCase();
    const q = usages.find((u) => u.name.includes(skuL) && u.name.includes(mdl));
    return q && q.current > 0; // quota model này đã bị dùng
  });
  const shrunk = needShrink.length ? await shrinkOldDeployments(token, needShrink.map((x) => ({ model: x.m.name, sku: x.sku.name }))) : [];

  for (const { p, m, sku } of plan) {
    // Lúc tạo model: kéo max TPM luôn (thiếu quota thì tự hạ). Sau này tier lên thì KHÔNG tự kéo, phải bấm nút.
    const r = await deployMaxTpm(token, accountId, { deploymentName: p.deploymentName, format: m.format, model: m.name, version: m.version, sku: sku.name, maxCapacity: sku.maxCapacity, defaultCapacity: sku.defaultCapacity, location });
    if (r.ok) deployed.push(`${p.label} → ${m.name} ${m.version} (TPM ${r.capacity! * 1000})`);
    else skipped.push({ label: p.label, reason: r.error!.slice(0, 140) });
  }
  return { deployed, skipped, shrunk };
}

/** Deploy 1 model ở TPM tối đa; thiếu quota thì hạ dần. capacity tính theo đơn vị 1.000 TPM. */
/** Đọc quota thật của region: mỗi dòng là 1 loại (sku+model) với mức đã dùng (current) và trần (limit), đơn vị capacity (×1.000 TPM). */
export async function getQuotaUsages(token: string, sub: string, location: string): Promise<{ name: string; limit: number; current: number }[]> {
  try {
    const r = await arm<{ value: { name?: { value?: string }; currentValue?: number; limit?: number }[] }>(
      token,
      `/subscriptions/${sub}/providers/Microsoft.CognitiveServices/locations/${location}/usages?api-version=2024-10-01`,
    );
    return (r.value || []).map((u) => ({ name: (u.name?.value || "").toLowerCase(), limit: u.limit ?? 0, current: u.currentValue ?? 0 }));
  } catch {
    return [];
  }
}

/** Mức capacity tối đa còn kéo được cho 1 (sku, model) tại tài khoản này, theo quota thật. null nếu không đọc được. */
function availableCapacity(usages: { name: string; limit: number; current: number }[], sku: string, model: string, currentCapacity: number): number | null {
  const s = sku.toLowerCase(), mdl = model.toLowerCase();
  const q = usages.find((u) => u.name.includes(s.replace(/\s/g, "")) && u.name.includes(mdl)) || usages.find((u) => u.name.endsWith(mdl) && u.name.includes(s));
  if (!q || !q.limit) return null;
  // PUT thay thế deployment hiện tại nên phần capacity nó đang chiếm được trả lại trước.
  return Math.max(1, Math.floor(q.limit - q.current + currentCapacity));
}

/**
 * Deploy 1 model ở TPM tối đa THỰC TẾ tài khoản kéo được (đọc quota của region), không đoán.
 * currentCapacity = capacity deployment đang có (đơn vị ×1.000 TPM), 0 nếu tạo mới.
 */
export async function deployMaxTpm(
  token: string,
  accountId: string,
  m: { deploymentName: string; format: string; model: string; version: string; sku: string; maxCapacity: number; defaultCapacity: number; location: string; currentCapacity?: number; modelProviderData?: ModelProviderData },
): Promise<{ ok: boolean; capacity?: number; error?: string }> {
  const sub = accountId.split("/")[2];
  const usages = await getQuotaUsages(token, sub, m.location);
  const avail = availableCapacity(usages, m.sku, m.model, m.currentCapacity ?? 0);
  // Mức muốn kéo: theo quota thật nếu đọc được, nếu không thì dùng max của catalog.
  const want = avail != null ? Math.min(m.maxCapacity || avail, avail) : m.maxCapacity;
  // Thử từ mức mong muốn, lỡ lệch thì hạ dần nhẹ (90%) vài lần cho khớp quota.
  const caps: number[] = [];
  let c = Math.max(1, want);
  for (let i = 0; i < 6 && c >= 1; i++) { caps.push(c); c = Math.floor(c * 0.9); }
  if (!caps.includes(m.defaultCapacity) && m.defaultCapacity >= 1) caps.push(m.defaultCapacity);
  caps.push(1);
  let lastErr = "";
  for (const cap of [...new Set(caps)].sort((a, b) => b - a)) {
    try {
      await deployModel(token, accountId, { deploymentName: m.deploymentName, format: m.format, model: m.model, version: m.version, sku: m.sku, capacity: cap, modelProviderData: m.modelProviderData });
      return { ok: true, capacity: cap };
    } catch (e) {
      lastErr = (e as Error).message;
      if (!/quota|capacity|InsufficientQuota|exceed/i.test(lastErr)) break;
    }
  }
  return { ok: false, error: lastErr };
}

/**
 * Kéo 1 deployment đã có lên TPM tối đa.
 * consolidate = true: trước khi kéo, hạ mọi deployment CÙNG LOẠI model ở mọi resource/region khác về 1k để dồn quota.
 */
export async function bumpDeploymentToMax(token: string, accountId: string, deploymentName: string, consolidate = false): Promise<{ ok: boolean; capacity?: number; error?: string; shrunk?: string[] }> {
  const { listArmDeployments } = await import("./azure");
  const dep = (await listArmDeployments(token, accountId)).find((d) => d.name === deploymentName);
  if (!dep || !dep.model) return { ok: false, error: "Không tìm thấy deployment." };
  const sub = accountId.split("/")[2];
  const location = await regionOfAccount(token, accountId);
  const models = await listAvailableModels(token, sub, location);
  const m = models.find((x) => x.name === dep.model && (!dep.modelVersion || x.version === dep.modelVersion)) || models.find((x) => x.name === dep.model);
  if (!m) return { ok: false, error: `Catalog không còn model ${dep.model}.` };
  const sku = m.skus.find((s) => s.name === dep.sku) || m.skus.find((s) => /GlobalStandard/i.test(s.name)) || m.skus[0];
  // Dồn quota: hạ mọi deployment cùng model (trừ chính nó) về 1k.
  let shrunk: string[] = [];
  if (consolidate) shrunk = await shrinkOldDeployments(token, [{ model: m.name, sku: sku.name }], { accountId, name: deploymentName });
  const currentCapacity = dep.tpm != null ? Math.round(dep.tpm / 1000) : 0;
  const r = await deployMaxTpm(token, accountId, { deploymentName, format: m.format, model: m.name, version: m.version, sku: sku.name, maxCapacity: sku.maxCapacity, defaultCapacity: sku.defaultCapacity, location, currentCapacity });
  return { ...r, shrunk };
}

/** Tên resource do app tự tạo: ai-eus2-xxxx hoặc ai-swc-xxxx. */
const APP_RESOURCE_RE = /^ai-(eus2|swc)-[a-z0-9]+$/i;
/**
 * Tự xoá trên Azure các resource TRỐNG (0 model) do app tạo, sau khi quá hạn chờ (mặc định 30 phút kể từ lúc tạo).
 * Resource có model, hoặc resource tạo tay ngoài app, đều được giữ nguyên.
 */
export async function cleanupEmptyResources(token: string, graceMinutes = 30): Promise<string[]> {
  const { listCognitiveAccounts, listArmDeployments } = await import("./azure");
  const deleted: string[] = [];
  let accounts: Awaited<ReturnType<typeof listCognitiveAccounts>> = [];
  try { accounts = await listCognitiveAccounts(token); } catch { return deleted; }
  const cutoff = Date.now() - graceMinutes * 60_000;
  for (const acc of accounts) {
    if (acc.kind !== "AIServices" && acc.kind !== "OpenAI") continue;
    if (!APP_RESOURCE_RE.test(acc.name)) continue; // chỉ đụng resource do app tạo
    if (!acc.createdAt || Date.parse(acc.createdAt) > cutoff) continue; // chưa quá hạn chờ, để user kịp deploy
    let deps: Awaited<ReturnType<typeof listArmDeployments>> = [];
    try { deps = await listArmDeployments(token, acc.id); } catch { continue; }
    if (deps.length) continue; // có model thì giữ
    try { await deleteResource(token, acc.id); deleted.push(acc.name); } catch { /* xoá không được thì thử lần sau */ }
  }
  return deleted;
}

async function regionOfAccount(token: string, accountId: string): Promise<string> {
  const acc = await arm<{ location: string }>(token, `${accountId}?api-version=${CS_API}`);
  return acc.location;
}

export type ModelProviderData = { organizationName: string; countryCode: string; industry: string };

/** Triển khai 1 model vào resource. capacity tính theo đơn vị 1.000 TPM với GPT.
 *  Model Anthropic (Claude) cần modelProviderData + api-version preview; nếu deployment đang Failed thì xoá rồi tạo lại. */
export async function deployModel(
  token: string,
  accountId: string,
  input: { deploymentName: string; format: string; model: string; version: string; sku: string; capacity: number; modelProviderData?: ModelProviderData },
) {
  if (!/^[A-Za-z0-9._-]{2,64}$/.test(input.deploymentName)) throw new AzureError("Tên deployment chỉ gồm chữ, số, dấu chấm, gạch ngang, gạch dưới.");
  const isAnthropic = /anthropic/i.test(input.format);
  const apiVersion = isAnthropic ? "2025-10-01-preview" : "2024-10-01";
  const path = `${accountId}/deployments/${encodeURIComponent(input.deploymentName)}?api-version=${apiVersion}`;
  const properties: Record<string, unknown> = { model: { format: input.format, name: input.model, version: input.version } };
  if (isAnthropic) {
    // Azure bắt buộc với model Anthropic. Mặc định hợp lý, có thể override qua input.
    properties.modelProviderData = input.modelProviderData ?? { organizationName: "Duckphe", countryCode: "US", industry: "technology" };
  }
  const body = JSON.stringify({ sku: { name: input.sku, capacity: input.capacity }, properties });
  const put = () => arm(token, path, { method: "PUT", body });
  try {
    await put();
  } catch (e) {
    const msg = (e as AzureError).message || "";
    // Deployment cũ đang Failed: Azure yêu cầu xoá trước khi tạo lại.
    if (/delete it before creating|already exists|Failed/i.test(msg)) {
      await deleteDeployment(token, accountId, input.deploymentName).catch(() => {});
      await waitDeleted(token, path);
      await put();
    } else {
      throw e;
    }
  }
  await waitProvisioned(token, path);
}

/** Chờ 1 deployment biến mất hẳn (GET trả 404) sau khi xoá, trước khi tạo lại. */
async function waitDeleted(token: string, path: string, timeoutMs = 120_000) {
  const start = Date.now();
  while (Date.now() - start < timeoutMs) {
    try {
      await arm(token, path);
    } catch (e) {
      if ((e as AzureError).status === 404) return;
    }
    await new Promise((res) => setTimeout(res, 3000));
  }
}
