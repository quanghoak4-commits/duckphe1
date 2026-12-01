/**
 * Tất cả lệnh gọi tới Azure nằm ở file này.
 *  - Data plane: chỉ cần endpoint + API key (kiểm tra key, region, deployment, ước tính TPM).
 *  - Azure Resource Manager (ARM): cần service principal (region chính xác, TPM đã cấp,
 *    lượng token từ Azure Monitor, chi phí từ Cost Management).
 */

// Có thể đổi qua biến môi trường (ví dụ Azure Trung Quốc, hoặc server giả lập khi test).
const ARM = process.env.AZURE_ARM_URL || "https://management.azure.com";
import { netFetch, proxyForToken } from "./net";
export const LOGIN_URL = process.env.AZURE_LOGIN_URL || "https://login.microsoftonline.com";

export class AzureError extends Error {
  constructor(message: string, public status?: number, public code?: string, public claims?: string) {
    super(message);
  }
}

/**
 * Azure trả về yêu cầu xác minh thêm (vd. bắt buộc MFA khi quản lý resource) qua header
 * WWW-Authenticate kèm claims="<base64 JSON>". Đây chính là thứ nút "Sign in with MFA" của
 * cổng Azure dùng. Giải mã về chuỗi JSON để truyền vào tham số claims lúc đăng nhập lại.
 */
export function parseClaimsChallenge(header: string | null): string | undefined {
  if (!header) return undefined;
  const m = /claims="([^"]+)"/i.exec(header);
  if (!m) return undefined;
  try {
    return Buffer.from(m[1], "base64").toString("utf8");
  } catch {
    return m[1];
  }
}

async function readError(res: Response): Promise<string> {
  const text = await res.text().catch(() => "");
  try {
    const j = JSON.parse(text);
    return j?.error?.message || j?.error_description || j?.message || text.slice(0, 300);
  } catch {
    return text.slice(0, 300) || res.statusText;
  }
}

/** Lấy origin từ endpoint người dùng nhập (chấp nhận cả URL project của Foundry). */
export function normalizeEndpoint(raw: string): string {
  let s = raw.trim();
  if (!/^https?:\/\//i.test(s)) s = `https://${s}`;
  const u = new URL(s);
  return `${u.protocol}//${u.host}`;
}

export function hostOf(endpoint: string): string {
  try {
    return new URL(normalizeEndpoint(endpoint)).host.toLowerCase();
  } catch {
    return endpoint.toLowerCase();
  }
}

// ───────────────────────── Data plane (chỉ cần API key) ─────────────────────────

export type DetectedDeployment = {
  name: string;
  model?: string | null;
  modelVersion?: string | null;
  sku?: string | null;
  tpm?: number | null;
  rpm?: number | null;
  createdAt?: string | null;
  maxTpm?: number | null;
  source: "arm" | "dataplane" | "headers";
};

export type DataPlaneResult = {
  ok: boolean;
  status: number;
  error?: string;
  region?: string | null;
  deployments: DetectedDeployment[];
};

const TIMEOUT = 20_000;

function dpFetch(url: string, apiKey: string, init: RequestInit = {}) {
  return fetch(url, {
    ...init,
    headers: { "api-key": apiKey, "content-type": "application/json", ...(init.headers || {}) },
    signal: AbortSignal.timeout(TIMEOUT),
    cache: "no-store",
  });
}

export async function checkDataPlane(endpoint: string, apiKey: string): Promise<DataPlaneResult> {
  const base = normalizeEndpoint(endpoint);
  let region: string | null = null;

  // 1) Danh sách deployment (API cũ nhưng nhiều resource vẫn hỗ trợ).
  let deployments: DetectedDeployment[] = [];
  let res: Response;
  try {
    res = await dpFetch(`${base}/openai/deployments?api-version=2022-12-01`, apiKey);
  } catch (e) {
    return { ok: false, status: 0, error: `Không kết nối được tới endpoint: ${(e as Error).message}`, deployments: [] };
  }
  region = res.headers.get("x-ms-region") || region;
  if (res.status === 401 || res.status === 403) {
    return { ok: false, status: res.status, error: `Key không hợp lệ hoặc bị từ chối: ${await readError(res)}`, region, deployments: [] };
  }
  if (res.ok) {
    const j = (await res.json()) as { data?: { id: string; model?: string; status?: string }[] };
    deployments = (j.data || []).map((d) => ({ name: d.id, model: d.model ?? null, source: "dataplane" as const }));
  } else {
    await res.body?.cancel();
  }

  // 2) Nếu chưa xác thực được key, thử endpoint models (luôn có ở Azure OpenAI / Foundry).
  if (!res.ok) {
    try {
      const r2 = await dpFetch(`${base}/openai/models?api-version=2024-10-21`, apiKey);
      region = r2.headers.get("x-ms-region") || region;
      if (r2.status === 401 || r2.status === 403) {
        return { ok: false, status: r2.status, error: `Key không hợp lệ hoặc bị từ chối: ${await readError(r2)}`, region, deployments: [] };
      }
      if (!r2.ok) {
        return { ok: false, status: r2.status, error: await readError(r2), region, deployments: [] };
      }
      await r2.body?.cancel();
    } catch (e) {
      return { ok: false, status: 0, error: (e as Error).message, region, deployments: [] };
    }
  }

  return { ok: true, status: 200, region, deployments };
}

/** Kiểm tra key Claude trên Azure Foundry (API kiểu Anthropic tại /anthropic/v1/messages). */
export async function checkClaude(endpoint: string, apiKey: string): Promise<DataPlaneResult> {
  const base = normalizeEndpoint(endpoint);
  try {
    // Gọi với model không tồn tại: key đúng thì Azure trả 400/404, key sai thì 401/403. Không tốn token.
    const res = await fetch(`${base}/anthropic/v1/messages`, {
      method: "POST",
      headers: { "x-api-key": apiKey, "anthropic-version": "2023-06-01", "content-type": "application/json" },
      body: JSON.stringify({ model: "__akm_probe__", max_tokens: 1, messages: [{ role: "user", content: "hi" }] }),
      signal: AbortSignal.timeout(TIMEOUT),
      cache: "no-store",
    });
    const region = res.headers.get("x-ms-region");
    if (res.status === 401 || res.status === 403) {
      return { ok: false, status: res.status, error: `Key không hợp lệ hoặc bị từ chối: ${await readError(res)}`, region, deployments: [] };
    }
    await res.body?.cancel();
    if (res.status >= 500) return { ok: false, status: res.status, error: `Azure lỗi ${res.status}`, region, deployments: [] };
    return { ok: true, status: 200, region, deployments: [] };
  } catch (e) {
    return { ok: false, status: 0, error: `Không kết nối được tới endpoint: ${(e as Error).message}`, deployments: [] };
  }
}

export const isClaudeModel = (model?: string | null) => /claude/i.test(model || "");

/**
 * Ước tính TPM bằng header rate limit: gửi 1 request chat rất nhỏ (max_tokens = 1).
 * Azure trả về x-ratelimit-limit-tokens (nếu có) hoặc x-ratelimit-remaining-tokens.
 */
export async function probeRateLimit(
  endpoint: string,
  apiKey: string,
  deployment: string,
): Promise<{ tpm: number | null; rpm: number | null; region: string | null } | null> {
  const base = normalizeEndpoint(endpoint);
  try {
    const res = await dpFetch(
      `${base}/openai/deployments/${encodeURIComponent(deployment)}/chat/completions?api-version=2024-10-21`,
      apiKey,
      { method: "POST", body: JSON.stringify({ messages: [{ role: "user", content: "hi" }], max_tokens: 1 }) },
    );
    const h = res.headers;
    const num = (k: string) => {
      const v = h.get(k);
      return v && /^\d+$/.test(v) ? Number(v) : null;
    };
    await res.body?.cancel();
    const tpm = num("x-ratelimit-limit-tokens") ?? num("x-ratelimit-remaining-tokens");
    const rpm = num("x-ratelimit-limit-requests") ?? num("x-ratelimit-remaining-requests");
    if (tpm === null && rpm === null) return null;
    return { tpm, rpm, region: h.get("x-ms-region") };
  } catch {
    return null;
  }
}

// ───────────────────────── ARM (cần service principal) ─────────────────────────

export type SpCredentials = { tenantId: string; clientId: string; clientSecret: string };

const tokenCache = new Map<string, { token: string; exp: number }>();

export async function getArmToken(c: SpCredentials): Promise<string> {
  const cacheKey = `${c.tenantId}:${c.clientId}`;
  const hit = tokenCache.get(cacheKey);
  if (hit && hit.exp > Date.now() + 60_000) return hit.token;
  const res = await fetch(`${LOGIN_URL}/${encodeURIComponent(c.tenantId)}/oauth2/v2.0/token`, {
    method: "POST",
    headers: { "content-type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({
      grant_type: "client_credentials",
      client_id: c.clientId,
      client_secret: c.clientSecret,
      scope: `${ARM}/.default`,
    }),
    signal: AbortSignal.timeout(TIMEOUT),
    cache: "no-store",
  });
  if (!res.ok) throw new AzureError(`Đăng nhập service principal thất bại: ${await readError(res)}`, res.status);
  const j = (await res.json()) as { access_token: string; expires_in: number };
  tokenCache.set(cacheKey, { token: j.access_token, exp: Date.now() + j.expires_in * 1000 });
  return j.access_token;
}

export async function arm<T>(token: string, pathOrUrl: string, init: RequestInit = {}): Promise<T> {
  const url = pathOrUrl.startsWith("http") ? pathOrUrl : `${ARM}${pathOrUrl}`;
  for (let attempt = 0; attempt < 3; attempt++) {
    const res = await netFetch(url, {
      ...init,
      headers: { authorization: `Bearer ${token}`, "content-type": "application/json", ...(init.headers || {}) },
      signal: AbortSignal.timeout(TIMEOUT),
      cache: "no-store",
    }, proxyForToken(token));
    if (res.status === 429 && attempt < 2) {
      const wait = Number(res.headers.get("retry-after") || res.headers.get("x-ms-ratelimit-microsoft.costmanagement-entity-retry-after") || 5);
      await res.body?.cancel();
      await new Promise((r) => setTimeout(r, Math.min(wait, 30) * 1000));
      continue;
    }
    if (!res.ok) {
      const claims = parseClaimsChallenge(res.headers.get("www-authenticate"));
      throw new AzureError(await readError(res), res.status, undefined, claims);
    }
    return (await res.json()) as T;
  }
  throw new AzureError("Azure trả về 429 quá nhiều lần", 429);
}

export async function armList<T>(token: string, path: string): Promise<T[]> {
  const out: T[] = [];
  let next: string | undefined = path;
  while (next) {
    const page: { value: T[]; nextLink?: string } = await arm(token, next);
    out.push(...page.value);
    next = page.nextLink;
  }
  return out;
}

export type ArmAccount = {
  id: string;
  name: string;
  kind: string;
  location: string;
  subscriptionId: string;
  endpoints: string[];
  customSubDomainName?: string;
  createdAt?: string;
};

export async function listSubscriptions(token: string) {
  return armList<{ subscriptionId: string; displayName: string; state: string }>(token, "/subscriptions?api-version=2022-12-01");
}

export async function listCognitiveAccounts(token: string): Promise<ArmAccount[]> {
  const subs = await listSubscriptions(token);
  const all: ArmAccount[] = [];
  for (const s of subs) {
    if (s.state && s.state !== "Enabled") continue;
    type Raw = {
      id: string;
      name: string;
      kind: string;
      location: string;
      systemData?: { createdAt?: string };
      properties?: { endpoint?: string; endpoints?: Record<string, string>; customSubDomainName?: string };
    };
    let raws: Raw[] = [];
    try {
      raws = await armList<Raw>(token, `/subscriptions/${s.subscriptionId}/providers/Microsoft.CognitiveServices/accounts?api-version=2024-10-01`);
    } catch {
      continue;
    }
    for (const r of raws) {
      const endpoints = [r.properties?.endpoint, ...Object.values(r.properties?.endpoints || {})].filter(Boolean) as string[];
      all.push({
        id: r.id,
        name: r.name,
        kind: r.kind,
        location: r.location,
        subscriptionId: s.subscriptionId,
        endpoints,
        customSubDomainName: r.properties?.customSubDomainName,
        createdAt: r.systemData?.createdAt,
      });
    }
  }
  return all;
}

export function matchAccount(endpoint: string, accounts: ArmAccount[]): ArmAccount | undefined {
  const host = hostOf(endpoint);
  return (
    accounts.find((a) => a.endpoints.some((e) => hostOf(e) === host)) ||
    accounts.find((a) => a.customSubDomainName && host.startsWith(`${a.customSubDomainName.toLowerCase()}.`))
  );
}

export async function listArmDeployments(token: string, accountId: string): Promise<DetectedDeployment[]> {
  type Raw = {
    name: string;
    sku?: { name?: string; capacity?: number };
    systemData?: { createdAt?: string };
    properties?: {
      model?: { name?: string; version?: string };
      rateLimits?: { key: string; count: number; renewalPeriod: number }[];
      createdAt?: string;
    };
  };
  const raws = await armList<Raw>(token, `${accountId}/deployments?api-version=2024-10-01`);
  return raws.map((d) => {
    const perMinute = (key: string) => {
      const r = d.properties?.rateLimits?.find((x) => x.key === key);
      if (!r) return null;
      return Math.round((r.count * 60) / (r.renewalPeriod || 60));
    };
    // Với deployment tiêu chuẩn, capacity tính theo đơn vị 1.000 TPM.
    const tpm = perMinute("token") ?? (d.sku?.capacity != null ? d.sku.capacity * 1000 : null);
    return {
      name: d.name,
      model: d.properties?.model?.name ?? null,
      modelVersion: d.properties?.model?.version ?? null,
      sku: d.sku?.name ?? null,
      tpm,
      rpm: perMinute("request"),
      createdAt: d.systemData?.createdAt ?? d.properties?.createdAt ?? null,
      source: "arm" as const,
    };
  });
}

/** Tổng token 30 ngày qua từ Azure Monitor. Tên metric khác nhau tuỳ loại resource. */
export async function getTokenUsage30d(token: string, accountId: string): Promise<{ input: number; output: number } | null> {
  const end = new Date();
  const start = new Date(end.getTime() - 30 * 24 * 3600 * 1000);
  const timespan = `${start.toISOString()}/${end.toISOString()}`;
  const total = async (metric: string): Promise<number | null> => {
    try {
      const j = await arm<{ value: { timeseries: { data: { total?: number }[] }[] }[] }>(
        token,
        `${accountId}/providers/Microsoft.Insights/metrics?api-version=2023-10-01&metricnames=${metric}&timespan=${encodeURIComponent(timespan)}&interval=P1D&aggregation=Total`,
      );
      let sum = 0;
      for (const v of j.value) for (const ts of v.timeseries) for (const d of ts.data) sum += d.total || 0;
      return Math.round(sum);
    } catch {
      return null;
    }
  };
  for (const [inName, outName] of [
    ["ProcessedPromptTokens", "GeneratedTokens"],
    ["InputTokens", "OutputTokens"],
  ]) {
    const [i, o] = await Promise.all([total(inName), total(outName)]);
    if (i !== null || o !== null) return { input: i ?? 0, output: o ?? 0 };
  }
  return null;
}

/** Chi phí từ đầu tháng tới nay, gom theo ResourceId, cho 1 subscription. */
export async function getMonthToDateCost(
  token: string,
  subscriptionId: string,
): Promise<Map<string, { cost: number; currency: string }>> {
  const body = {
    type: "ActualCost",
    timeframe: "MonthToDate",
    dataset: {
      granularity: "None",
      aggregation: { totalCost: { name: "Cost", function: "Sum" } },
      grouping: [{ type: "Dimension", name: "ResourceId" }],
      filter: { dimensions: { name: "ResourceType", operator: "In", values: ["microsoft.cognitiveservices/accounts"] } },
    },
  };
  const j = await arm<{ properties: { columns: { name: string }[]; rows: unknown[][] } }>(
    token,
    `/subscriptions/${subscriptionId}/providers/Microsoft.CostManagement/query?api-version=2023-11-01`,
    { method: "POST", body: JSON.stringify(body) },
  );
  const cols = j.properties.columns.map((c) => c.name.toLowerCase());
  const iCost = cols.findIndex((c) => c === "cost" || c === "totalcost");
  const iRes = cols.indexOf("resourceid");
  const iCur = cols.indexOf("currency");
  const out = new Map<string, { cost: number; currency: string }>();
  for (const row of j.properties.rows) {
    const id = String(row[iRes]).toLowerCase();
    const prev = out.get(id);
    out.set(id, { cost: (prev?.cost || 0) + Number(row[iCost]), currency: String(row[iCur] ?? "USD") });
  }
  return out;
}

/** Chi phí theo ngày (UTC), gom theo ResourceId, cho 1 subscription. Ngày dạng YYYY-MM-DD. */
export async function getDailyCosts(
  token: string,
  subscriptionId: string,
  from: Date,
  to: Date,
): Promise<{ resourceId: string; day: string; cost: number; currency: string }[]> {
  const body = {
    type: "ActualCost",
    timeframe: "Custom",
    timePeriod: { from: from.toISOString().slice(0, 10) + "T00:00:00Z", to: to.toISOString().slice(0, 10) + "T23:59:59Z" },
    dataset: {
      granularity: "Daily",
      aggregation: { totalCost: { name: "Cost", function: "Sum" } },
      grouping: [{ type: "Dimension", name: "ResourceId" }],
      filter: { dimensions: { name: "ResourceType", operator: "In", values: ["microsoft.cognitiveservices/accounts"] } },
    },
  };
  const out: { resourceId: string; day: string; cost: number; currency: string }[] = [];
  let url: string | undefined = `/subscriptions/${subscriptionId}/providers/Microsoft.CostManagement/query?api-version=2023-11-01`;
  while (url) {
    const j: { properties: { columns: { name: string }[]; rows: unknown[][]; nextLink?: string | null } } = await arm(token, url, {
      method: "POST",
      body: JSON.stringify(body),
    });
    const cols = j.properties.columns.map((c) => c.name.toLowerCase());
    const iCost = cols.findIndex((c) => c === "cost" || c === "totalcost");
    const iDate = cols.indexOf("usagedate");
    const iRes = cols.indexOf("resourceid");
    const iCur = cols.indexOf("currency");
    for (const row of j.properties.rows) {
      const d = String(row[iDate]);
      out.push({
        resourceId: String(row[iRes]).toLowerCase(),
        day: `${d.slice(0, 4)}-${d.slice(4, 6)}-${d.slice(6, 8)}`,
        cost: Number(row[iCost]),
        currency: String(row[iCur] ?? "USD"),
      });
    }
    url = j.properties.nextLink || undefined;
  }
  return out;
}

/** Lấy API key của 1 resource (cần quyền Owner/Contributor hoặc Cognitive Services Contributor). */
export async function listAccountKeys(token: string, accountId: string): Promise<string | null> {
  try {
    const j = await arm<{ key1?: string; key2?: string }>(token, `${accountId}/listKeys?api-version=2024-10-01`, { method: "POST" });
    return j.key1 || j.key2 || null;
  } catch {
    return null;
  }
}

/** Tạo lại API key của resource (Azure cấp key mới, key cũ ngừng hoạt động ngay). Trả về key mới. */
export async function regenerateAccountKey(token: string, accountId: string, keyName: "Key1" | "Key2" = "Key1"): Promise<string | null> {
  const j = await arm<{ key1?: string; key2?: string }>(token, `${accountId}/regenerateKey?api-version=2024-10-01`, {
    method: "POST",
    body: JSON.stringify({ keyName }),
  });
  return (keyName === "Key1" ? j.key1 : j.key2) || j.key1 || j.key2 || null;
}

/** Chọn endpoint phù hợp cho GPT (Azure OpenAI) hoặc Claude (Foundry) từ danh sách endpoint của resource. */
export function pickEndpoint(acc: ArmAccount, provider: "gpt" | "claude"): string | undefined {
  const host = (e: string) => hostOf(e);
  if (provider === "claude") return acc.endpoints.find((e) => host(e).endsWith(".services.ai.azure.com")) || acc.endpoints[0];
  return acc.endpoints.find((e) => host(e).endsWith(".openai.azure.com")) || acc.endpoints.find((e) => host(e).endsWith(".cognitiveservices.azure.com")) || acc.endpoints[0];
}
