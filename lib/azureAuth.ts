/**
 * Đăng nhập Azure bằng tài khoản Microsoft (cùng tài khoản dùng ở ai.azure.com / portal.azure.com).
 * Dùng "device code flow": web hiện 1 mã, người dùng mở microsoft.com/devicelogin, nhập mã và đăng nhập.
 * Server giữ refresh token (đã mã hoá) để tự lấy token mới, nên chỉ cần đăng nhập 1 lần.
 */
import crypto from "node:crypto";
import { getDb } from "./db";
import { encrypt, decrypt } from "./crypto";
import { getArmToken, AzureError, LOGIN_URL } from "./azure";

// Mặc định dùng client ID công khai của Azure CLI (cũng là cách lệnh `az login` đăng nhập).
// Có thể thay bằng app của riêng bạn qua biến AZURE_LOGIN_CLIENT_ID.
const CLIENT_ID = process.env.AZURE_LOGIN_CLIENT_ID || "04b07795-8ddb-461a-bbee-02f9e1bf7b46";
const LOGIN = LOGIN_URL;
const ARM_SCOPE = "https://management.azure.com/user_impersonation offline_access openid profile";

type Pending = { deviceCode: string; interval: number; expiresAt: number; userCode: string; verificationUri: string };
const g = globalThis as unknown as { __akmPending?: Map<string, Pending> };
const pending = (g.__akmPending ??= new Map());

async function post(url: string, body: Record<string, string>) {
  const res = await fetch(url, {
    method: "POST",
    headers: { "content-type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams(body),
    signal: AbortSignal.timeout(20_000),
    cache: "no-store",
  });
  return { ok: res.ok, status: res.status, json: (await res.json().catch(() => ({}))) as Record<string, any> };
}

export async function startDeviceLogin() {
  const r = await post(`${LOGIN}/organizations/oauth2/v2.0/devicecode`, { client_id: CLIENT_ID, scope: ARM_SCOPE });
  if (!r.ok) throw new AzureError(r.json.error_description || "Không bắt đầu được đăng nhập Microsoft", r.status);
  const id = crypto.randomBytes(16).toString("hex");
  pending.set(id, {
    deviceCode: r.json.device_code,
    interval: r.json.interval || 5,
    expiresAt: Date.now() + (r.json.expires_in || 900) * 1000,
    userCode: r.json.user_code,
    verificationUri: r.json.verification_uri,
  });
  return { id, userCode: r.json.user_code as string, verificationUri: r.json.verification_uri as string, interval: (r.json.interval || 5) as number };
}

function decodeJwt(token: string): Record<string, any> {
  try {
    return JSON.parse(Buffer.from(token.split(".")[1], "base64url").toString("utf8"));
  } catch {
    return {};
  }
}

export type PollResult = { state: "pending" } | { state: "expired" } | { state: "error"; error: string } | { state: "done"; email: string; connectionId: number };

export async function pollDeviceLogin(id: string): Promise<PollResult> {
  const p = pending.get(id);
  if (!p || Date.now() > p.expiresAt) {
    pending.delete(id);
    return { state: "expired" };
  }
  const r = await post(`${LOGIN}/organizations/oauth2/v2.0/token`, {
    grant_type: "urn:ietf:params:oauth:grant-type:device_code",
    client_id: CLIENT_ID,
    device_code: p.deviceCode,
  });
  if (!r.ok) {
    const err = r.json.error;
    if (err === "authorization_pending" || err === "slow_down") return { state: "pending" };
    pending.delete(id);
    if (err === "expired_token") return { state: "expired" };
    return { state: "error", error: r.json.error_description || err || "Đăng nhập thất bại" };
  }
  pending.delete(id);
  const claims = decodeJwt(r.json.id_token || r.json.access_token);
  const email: string = claims.preferred_username || claims.upn || claims.email || "Tài khoản Microsoft";
  const tenantId: string = claims.tid || decodeJwt(r.json.access_token).tid || "organizations";
  const db = getDb();
  // Đăng nhập lại cùng tài khoản thì cập nhật kết nối cũ.
  const existing = db.prepare("SELECT id FROM connections WHERE auth_type = 'user' AND account_email = ? AND tenant_id = ?").get(email, tenantId) as { id: number } | undefined;
  let connectionId: number;
  if (existing) {
    db.prepare("UPDATE connections SET refresh_token_enc = ?, status = 'ok', last_error = NULL, last_checked_at = datetime('now') WHERE id = ?").run(encrypt(r.json.refresh_token), existing.id);
    connectionId = existing.id;
  } else {
    connectionId = Number(
      db.prepare(
        "INSERT INTO connections (name, tenant_id, client_id, client_secret_enc, auth_type, refresh_token_enc, account_email, status, last_checked_at) VALUES (?, ?, ?, ?, 'user', ?, ?, 'ok', datetime('now'))",
      ).run(email, tenantId, CLIENT_ID, encrypt(""), encrypt(r.json.refresh_token), email).lastInsertRowid,
    );
  }
  tokenCache.set(connectionId, { token: r.json.access_token, exp: Date.now() + (r.json.expires_in || 3600) * 1000 });
  return { state: "done", email, connectionId };
}

const tokenCache = new Map<number, { token: string; exp: number }>();

/** Lấy token ARM cho 1 kết nối, dù là service principal hay tài khoản Microsoft. */
export async function tokenForConnection(id: number): Promise<string> {
  const row = getDb()
    .prepare("SELECT tenant_id, client_id, client_secret_enc, auth_type, refresh_token_enc FROM connections WHERE id = ?")
    .get(id) as { tenant_id: string; client_id: string; client_secret_enc: string; auth_type: string; refresh_token_enc: string | null };
  if (row.auth_type !== "user") {
    return getArmToken({ tenantId: row.tenant_id, clientId: row.client_id, clientSecret: decrypt(row.client_secret_enc) });
  }
  const hit = tokenCache.get(id);
  if (hit && hit.exp > Date.now() + 60_000) return hit.token;
  if (!row.refresh_token_enc) throw new AzureError("Kết nối chưa đăng nhập. Hãy đăng nhập Microsoft lại.");
  const r = await post(`${LOGIN}/${encodeURIComponent(row.tenant_id)}/oauth2/v2.0/token`, {
    grant_type: "refresh_token",
    client_id: row.client_id,
    refresh_token: decrypt(row.refresh_token_enc),
    scope: ARM_SCOPE,
  });
  if (!r.ok) throw new AzureError(`Phiên đăng nhập Microsoft đã hết hạn, hãy đăng nhập lại (${r.json.error_description?.split("\n")[0] || r.json.error})`, r.status);
  if (r.json.refresh_token) {
    getDb().prepare("UPDATE connections SET refresh_token_enc = ? WHERE id = ?").run(encrypt(r.json.refresh_token), id);
  }
  tokenCache.set(id, { token: r.json.access_token, exp: Date.now() + (r.json.expires_in || 3600) * 1000 });
  return r.json.access_token;
}
