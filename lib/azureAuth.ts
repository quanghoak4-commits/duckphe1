/**
 * Đăng nhập Azure bằng tài khoản Microsoft (cùng tài khoản dùng ở ai.azure.com / portal.azure.com).
 *
 * Hai cách:
 *  1. Chuyển hướng (khuyên dùng): bấm "Đăng nhập" → trang Microsoft → quay về web. Cần 1 "app đăng nhập"
 *     (Entra app registration) có redirect https://<domain>/api/azure/callback. Admin tạo tự động 1 lần trong Cài đặt.
 *  2. Mã thiết bị (dự phòng): web hiện mã, nhập ở microsoft.com/devicelogin.
 *
 * Server giữ refresh token (đã mã hoá) và tự lấy token mới; mọi lệnh gọi của tài khoản đi qua proxy riêng nếu có.
 */
import crypto from "node:crypto";
import { getDb } from "./db";
import { encrypt, decrypt } from "./crypto";
import { getArmToken, AzureError, LOGIN_URL } from "./azure";
import { getSetting, setSetting } from "./costs";
import { netFetch, rememberTokenProxy } from "./net";

// Client công khai của Azure CLI (giống `az login`), dùng cho cách mã thiết bị.
const CLI_CLIENT_ID = process.env.AZURE_LOGIN_CLIENT_ID || "04b07795-8ddb-461a-bbee-02f9e1bf7b46";
const LOGIN = LOGIN_URL;
const ARM_SCOPE = "https://management.azure.com/user_impersonation offline_access openid profile";
const GRAPH = process.env.AZURE_GRAPH_URL || "https://graph.microsoft.com";

type Pending = { deviceCode: string; interval: number; expiresAt: number; proxy: string | null; ownerId: number; reloginId?: number };
type PendingWeb = { verifier: string; expiresAt: number; proxy: string | null; redirectUri: string; ownerId: number; reloginId?: number };
const g = globalThis as unknown as { __akmPending?: Map<string, Pending>; __akmPendingWeb?: Map<string, PendingWeb> };
const pending = (g.__akmPending ??= new Map());
const pendingWeb = (g.__akmPendingWeb ??= new Map());

async function post(url: string, body: Record<string, string>, proxy: string | null = null) {
  const res = await netFetch(
    url,
    {
      method: "POST",
      headers: { "content-type": "application/x-www-form-urlencoded" },
      body: new URLSearchParams(body).toString(),
      signal: AbortSignal.timeout(20_000),
    },
    proxy,
  );
  return { ok: res.ok, status: res.status, json: (await res.json().catch(() => ({}))) as Record<string, any> };
}

function decodeJwt(token: string): Record<string, any> {
  try {
    return JSON.parse(Buffer.from(token.split(".")[1], "base64url").toString("utf8"));
  } catch {
    return {};
  }
}

// ───── App đăng nhập (cho cách chuyển hướng) ─────
export type WebApp = { clientId: string; secret: string };
export function getWebApp(): WebApp | null {
  if (process.env.AZURE_WEB_CLIENT_ID && process.env.AZURE_WEB_CLIENT_SECRET) {
    return { clientId: process.env.AZURE_WEB_CLIENT_ID, secret: process.env.AZURE_WEB_CLIENT_SECRET };
  }
  const v = getSetting("azure_web_app", "");
  if (!v) return null;
  try {
    const j = JSON.parse(v) as { clientId: string; secretEnc: string };
    return { clientId: j.clientId, secret: decrypt(j.secretEnc) };
  } catch {
    return null;
  }
}

/**
 * Tạo app đăng nhập trong Entra bằng tài khoản Microsoft đã kết nối (qua Microsoft Graph).
 * App cho phép mọi tổ chức đăng nhập và chỉ xin quyền Azure Resource Manager (user_impersonation).
 */
export async function createWebApp(connectionId: number, redirectUri: string): Promise<string> {
  const row = connRow(connectionId);
  if (row.auth_type !== "user" || !row.refresh_token_enc) throw new AzureError("Cần 1 tài khoản đã đăng nhập bằng Microsoft.");
  const proxy = row.proxy_enc ? decrypt(row.proxy_enc) : null;
  const t = await post(
    `${LOGIN}/${encodeURIComponent(row.tenant_id)}/oauth2/v2.0/token`,
    { grant_type: "refresh_token", client_id: row.client_id, refresh_token: decrypt(row.refresh_token_enc), scope: `${GRAPH}/.default` },
    proxy,
  );
  if (!t.ok) throw new AzureError(`Không lấy được quyền Microsoft Graph: ${t.json.error_description?.split("\n")[0] || t.json.error}`, t.status);
  const graph = async (path: string, body: unknown) => {
    const res = await netFetch(
      `${GRAPH}/v1.0${path}`,
      { method: "POST", headers: { authorization: `Bearer ${t.json.access_token}`, "content-type": "application/json" }, body: JSON.stringify(body), signal: AbortSignal.timeout(20_000) },
      proxy,
    );
    const j = (await res.json().catch(() => ({}))) as any;
    if (!res.ok) throw new AzureError(`Tạo app đăng nhập thất bại: ${j.error?.message || res.status}`, res.status);
    return j;
  };
  const app = await graph("/applications", {
    displayName: `Key Manager (${new URL(redirectUri).host})`,
    signInAudience: "AzureADMultipleOrgs",
    web: { redirectUris: [redirectUri] },
    requiredResourceAccess: [
      // Azure Service Management → user_impersonation
      { resourceAppId: "797f4846-ba00-4fd7-ba43-dac1f8f63013", resourceAccess: [{ id: "41094075-9dad-400e-a0bd-54e686782033", type: "Scope" }] },
      // Microsoft Graph → User.Read (đọc email người đăng nhập)
      { resourceAppId: "00000003-0000-0000-c000-000000000000", resourceAccess: [{ id: "e1fe6dd8-ba31-4d61-89e7-88639da4683d", type: "Scope" }] },
    ],
  });
  const pw = await graph(`/applications/${app.id}/addPassword`, {
    passwordCredential: { displayName: "key-manager", endDateTime: new Date(Date.now() + 2 * 365 * 86400_000).toISOString() },
  });
  setSetting("azure_web_app", JSON.stringify({ clientId: app.appId, secretEnc: encrypt(pw.secretText), redirectUri }));
  return app.appId as string;
}

/** Bước 1 của cách chuyển hướng: tạo URL đăng nhập Microsoft. */
export function startWebLogin(redirectUri: string, proxy: string | null, ownerId: number, reloginId?: number, claimsChallenge?: string): string {
  const app = getWebApp();
  if (!app) throw new AzureError("Chưa có app đăng nhập.");
  const state = crypto.randomBytes(16).toString("hex");
  const verifier = crypto.randomBytes(32).toString("base64url");
  const challenge = crypto.createHash("sha256").update(verifier).digest("base64url");
  pendingWeb.set(state, { verifier, expiresAt: Date.now() + 15 * 60_000, proxy, redirectUri, ownerId, reloginId });
  const q = new URLSearchParams({
    client_id: app.clientId,
    response_type: "code",
    redirect_uri: redirectUri,
    response_mode: "query",
    scope: ARM_SCOPE,
    state,
    code_challenge: challenge,
    code_challenge_method: "S256",
    // Khi đăng nhập lại để lấy token CÓ MFA: ép xác thực lại từ đầu để Microsoft bắt buộc hỏi mã 2FA.
    prompt: reloginId ? "login" : "select_account",
  });
  // Ép Microsoft bắt buộc xác minh 2 bước (MFA) cho lần đăng nhập lại này.
  if (reloginId) {
    // Ưu tiên claims challenge Azure trả về lúc chặn (giống hệt nút "Sign in with MFA" của cổng Azure).
    // Nếu không có thì dùng claims acr = chính sách MFA làm phương án dự phòng.
    q.set(
      "claims",
      claimsChallenge || JSON.stringify({ access_token: { amr: { essential: true, values: ["mfa"] } } }),
    );
  }
  return `${LOGIN}/organizations/oauth2/v2.0/authorize?${q}`;
}

/** Bước 2: Microsoft chuyển về kèm code → đổi lấy token và lưu tài khoản. */
export async function finishWebLogin(state: string, code: string, userId: number): Promise<{ email: string; connectionId: number }> {
  const p = pendingWeb.get(state);
  pendingWeb.delete(state);
  if (!p || Date.now() > p.expiresAt || p.ownerId !== userId) throw new AzureError("Phiên đăng nhập đã hết hạn, hãy bấm đăng nhập lại.");
  const app = getWebApp();
  if (!app) throw new AzureError("Chưa có app đăng nhập.");
  const r = await post(
    `${LOGIN}/organizations/oauth2/v2.0/token`,
    { grant_type: "authorization_code", client_id: app.clientId, client_secret: app.secret, code, redirect_uri: p.redirectUri, code_verifier: p.verifier, scope: ARM_SCOPE },
    p.proxy,
  );
  if (!r.ok) throw new AzureError(r.json.error_description?.split("\n")[0] || r.json.error || "Đăng nhập thất bại", r.status);
  if (p.reloginId) return updateLogin(r.json, app.clientId, app.secret, p.proxy, p.reloginId);
  return saveLogin(r.json, app.clientId, app.secret, p.proxy, p.ownerId);
}

// ───── Đăng nhập ngầm bằng email + mật khẩu (ROPC) ─────
/**
 * Đăng nhập trực tiếp bằng email + mật khẩu (không chuyển trang, không mã).
 * Chỉ chạy khi tài khoản KHÔNG bật xác minh 2 bước. Nếu bị chặn, trả lỗi để web chuyển sang cách khác.
 * Dùng client công khai của Azure CLI (ROPC chỉ cho phép public client).
 */
export async function passwordLogin(email: string, password: string, proxy: string | null, ownerId: number): Promise<{ email: string; connectionId: number }> {
  const r = await post(
    `${LOGIN}/organizations/oauth2/v2.0/token`,
    { grant_type: "password", client_id: CLI_CLIENT_ID, username: email, password, scope: ARM_SCOPE },
    proxy,
  );
  if (!r.ok) {
    const err = String(r.json.error_description || r.json.error || "");
    if (/AADSTS50076|AADSTS50079|AADSTS50158|interaction_required/.test(err))
      throw new AzureError("Tài khoản này bật xác minh 2 bước (2FA) nên không đăng nhập ngầm được. Hãy dùng cách đăng nhập chuyển trang.", 401, "mfa");
    if (/AADSTS50126/.test(err)) throw new AzureError("Sai email hoặc mật khẩu.", 401);
    if (/AADSTS50034/.test(err)) throw new AzureError("Không tìm thấy tài khoản này.", 401);
    if (/AADSTS700016|AADSTS65001/.test(err)) throw new AzureError("Tài khoản chặn ứng dụng đăng nhập dòng lệnh. Hãy dùng cách chuyển trang.", 401, "mfa");
    throw new AzureError(err.split("\n")[0] || "Đăng nhập thất bại", r.status);
  }
  return saveLogin(r.json, CLI_CLIENT_ID, "", proxy, ownerId);
}

// ───── Cách mã thiết bị ─────
export async function startDeviceLogin(proxy: string | null, ownerId: number, reloginId?: number) {
  const r = await post(`${LOGIN}/organizations/oauth2/v2.0/devicecode`, { client_id: CLI_CLIENT_ID, scope: ARM_SCOPE }, proxy);
  if (!r.ok) throw new AzureError(r.json.error_description || "Không bắt đầu được đăng nhập Microsoft", r.status);
  const id = crypto.randomBytes(16).toString("hex");
  pending.set(id, { deviceCode: r.json.device_code, interval: r.json.interval || 5, expiresAt: Date.now() + (r.json.expires_in || 900) * 1000, proxy, ownerId, reloginId });
  return { id, userCode: r.json.user_code as string, verificationUri: r.json.verification_uri as string, interval: (r.json.interval || 5) as number };
}

export type PollResult = { state: "pending" } | { state: "expired" } | { state: "error"; error: string } | { state: "done"; email: string; connectionId: number };

export async function pollDeviceLogin(id: string, userId: number): Promise<PollResult> {
  const p = pending.get(id);
  if (!p || Date.now() > p.expiresAt || p.ownerId !== userId) {
    pending.delete(id);
    return { state: "expired" };
  }
  const r = await post(
    `${LOGIN}/organizations/oauth2/v2.0/token`,
    { grant_type: "urn:ietf:params:oauth:grant-type:device_code", client_id: CLI_CLIENT_ID, device_code: p.deviceCode },
    p.proxy,
  );
  if (!r.ok) {
    const err = r.json.error;
    if (err === "authorization_pending" || err === "slow_down") return { state: "pending" };
    pending.delete(id);
    if (err === "expired_token") return { state: "expired" };
    return { state: "error", error: r.json.error_description || err || "Đăng nhập thất bại" };
  }
  pending.delete(id);
  const saved = p.reloginId
    ? updateLogin(r.json, CLI_CLIENT_ID, "", p.proxy, p.reloginId)
    : saveLogin(r.json, CLI_CLIENT_ID, "", p.proxy, p.ownerId);
  return { state: "done", ...saved };
}

// ───── Lưu tài khoản ─────
function saveLogin(tok: Record<string, any>, clientId: string, secret: string, proxy: string | null, ownerId: number) {
  const claims = decodeJwt(tok.id_token || tok.access_token);
  const email: string = claims.preferred_username || claims.upn || claims.email || "Tài khoản Microsoft";
  const tenantId: string = claims.tid || decodeJwt(tok.access_token).tid || "organizations";
  const db = getDb();
  // Bộ lọc trùng tuyệt đối: 1 tài khoản Azure (theo email) chỉ vào hệ thống ĐÚNG 1 LẦN.
  // Dù là người khác hay chính chủ cũng không thêm/đăng nhập lại được khi email đã tồn tại.
  // (Việc làm mới token tự động vẫn chạy qua refresh token, không đi qua đây.)
  const sameEmail = db
    .prepare("SELECT id FROM connections WHERE auth_type = 'user' AND lower(account_email) = lower(?)")
    .get(email) as { id: number } | undefined;
  if (sameEmail) {
    throw new AzureError(`Tài khoản Azure ${email} đã có trong hệ thống. Mỗi tài khoản Azure chỉ được thêm 1 lần. Nếu cần đăng nhập lại (ví dụ đổi mật khẩu), hãy xoá kết nối cũ rồi thêm lại.`);
  }
  const connectionId = Number(
    db.prepare(
      "INSERT INTO connections (name, tenant_id, client_id, client_secret_enc, auth_type, refresh_token_enc, account_email, proxy_enc, owner_id, status, last_checked_at) VALUES (?, ?, ?, ?, 'user', ?, ?, ?, ?, 'ok', datetime('now'))",
    ).run(email, tenantId, clientId, encrypt(secret), encrypt(tok.refresh_token), email, proxy ? encrypt(proxy) : null, ownerId).lastInsertRowid,
  );
  tokenCache.delete(connectionId);
  const proxyNow = connectionProxy(connectionId);
  tokenCache.set(connectionId, { token: tok.access_token, exp: Date.now() + (tok.expires_in || 3600) * 1000 });
  rememberTokenProxy(tok.access_token, proxyNow);
  return { email, connectionId };
}

// Đăng nhập lại cho 1 kết nối đã có (ví dụ để lấy token CÓ MFA khi Azure bắt buộc 2FA lúc quản lý resource).
// Chỉ cập nhật refresh token của kết nối đó, KHÔNG tạo kết nối mới (nên không vướng bộ lọc trùng).
function updateLogin(tok: Record<string, any>, clientId: string, secret: string, _proxy: string | null, connectionId: number) {
  const claims = decodeJwt(tok.id_token || tok.access_token);
  const email: string = claims.preferred_username || claims.upn || claims.email || "";
  const tenantId: string = claims.tid || decodeJwt(tok.access_token).tid || "organizations";
  const db = getDb();
  const row = db.prepare("SELECT account_email FROM connections WHERE id = ?").get(connectionId) as { account_email: string } | undefined;
  if (!row) throw new AzureError("Không tìm thấy kết nối để đăng nhập lại.");
  if (email && row.account_email && email.toLowerCase() !== row.account_email.toLowerCase()) {
    throw new AzureError(`Bạn đăng nhập bằng ${email} nhưng kết nối này là ${row.account_email}. Hãy đăng nhập đúng tài khoản của resource.`);
  }
  db.prepare(
    "UPDATE connections SET tenant_id = ?, client_id = ?, client_secret_enc = ?, refresh_token_enc = ?, status = 'ok', last_checked_at = datetime('now') WHERE id = ?",
  ).run(tenantId, clientId, encrypt(secret), encrypt(tok.refresh_token), connectionId);
  tokenCache.delete(connectionId);
  const proxyNow = connectionProxy(connectionId);
  tokenCache.set(connectionId, { token: tok.access_token, exp: Date.now() + (tok.expires_in || 3600) * 1000 });
  rememberTokenProxy(tok.access_token, proxyNow);
  return { email: row.account_email, connectionId };
}

type ConnRow = { tenant_id: string; client_id: string; client_secret_enc: string; auth_type: string; refresh_token_enc: string | null; proxy_enc: string | null };
function connRow(id: number): ConnRow {
  return getDb().prepare("SELECT tenant_id, client_id, client_secret_enc, auth_type, refresh_token_enc, proxy_enc FROM connections WHERE id = ?").get(id) as ConnRow;
}

export function connectionProxy(id: number): string | null {
  const r = getDb().prepare("SELECT proxy_enc FROM connections WHERE id = ?").get(id) as { proxy_enc: string | null } | undefined;
  try {
    return r?.proxy_enc ? decrypt(r.proxy_enc) : null;
  } catch {
    return null;
  }
}
export function setConnectionProxy(id: number, proxy: string | null) {
  getDb().prepare("UPDATE connections SET proxy_enc = ? WHERE id = ?").run(proxy ? encrypt(proxy) : null, id);
  tokenCache.delete(id); // token mới sẽ đi qua proxy mới
}

const tokenCache = new Map<number, { token: string; exp: number }>();

/** Lấy token ARM cho 1 kết nối, dù là service principal hay tài khoản Microsoft. */
export async function tokenForConnection(id: number): Promise<string> {
  const row = connRow(id);
  const proxy = row.proxy_enc ? decrypt(row.proxy_enc) : null;
  if (row.auth_type !== "user") {
    const t = await getArmToken({ tenantId: row.tenant_id, clientId: row.client_id, clientSecret: decrypt(row.client_secret_enc) });
    rememberTokenProxy(t, proxy);
    return t;
  }
  const hit = tokenCache.get(id);
  if (hit && hit.exp > Date.now() + 60_000) return hit.token;
  if (!row.refresh_token_enc) throw new AzureError("Kết nối chưa đăng nhập. Hãy đăng nhập Microsoft lại.");
  const secret = row.client_secret_enc ? decrypt(row.client_secret_enc) : "";
  const r = await post(
    `${LOGIN}/${encodeURIComponent(row.tenant_id)}/oauth2/v2.0/token`,
    {
      grant_type: "refresh_token",
      client_id: row.client_id,
      ...(secret ? { client_secret: secret } : {}),
      refresh_token: decrypt(row.refresh_token_enc),
      scope: ARM_SCOPE,
    },
    proxy,
  );
  if (!r.ok) throw new AzureError(`Phiên đăng nhập Microsoft đã hết hạn, hãy đăng nhập lại (${r.json.error_description?.split("\n")[0] || r.json.error})`, r.status);
  if (r.json.refresh_token) {
    getDb().prepare("UPDATE connections SET refresh_token_enc = ? WHERE id = ?").run(encrypt(r.json.refresh_token), id);
  }
  tokenCache.set(id, { token: r.json.access_token, exp: Date.now() + (r.json.expires_in || 3600) * 1000 });
  rememberTokenProxy(r.json.access_token, proxy);
  return r.json.access_token;
}
