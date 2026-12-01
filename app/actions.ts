"use server";

import { redirect } from "next/navigation";
import { revalidatePath } from "next/cache";
import bcrypt from "bcryptjs";
import { login, logout, requireAdmin, requireUser } from "@/lib/auth";
import { audit, getDb } from "@/lib/db";
import { keysRepo, connectionsRepo, type Provider } from "@/lib/repo";
import { refreshAll, refreshKeys } from "@/lib/refresh";
import { sitesRepo } from "@/lib/sites";
import { setSetting } from "@/lib/costs";
import { renameConnection, importKeysFromAccount } from "@/lib/accounts";
import { createAiResource, deployModel, quickCreateResource, deployPreset, bumpDeploymentToMax, deleteDeployment, deleteResource } from "@/lib/azureManage";
import { tokenForConnection } from "@/lib/azureAuth";
import { setAiSetting } from "@/lib/botAi";
import { checkToken, setBotToken, newLinkCode, unlinkChat, linkedChats, notifyAll, costText } from "@/lib/telegram";
import { startDeviceLogin, pollDeviceLogin, type PollResult, getWebApp, startWebLogin, createWebApp, setConnectionProxy, passwordLogin, connectionProxy } from "@/lib/azureAuth";
import { normalizeProxy, testProxy, maskProxy } from "@/lib/net";
import { headers } from "next/headers";
import { requireOwner, scopeOf, canAccess } from "@/lib/owner";
import { normalizeEndpoint, getArmToken, listCognitiveAccounts, regenerateAccountKey } from "@/lib/azure";

const str = (f: FormData, k: string) => String(f.get(k) ?? "").trim();
const asProvider = (v: unknown): Provider => (v === "claude" ? "claude" : "gpt");

// ───── Đăng nhập ─────
export async function loginAction(_: unknown, form: FormData) {
  const ok = await login(str(form, "email"), String(form.get("password") ?? ""));
  if (!ok) return { error: "Tên đăng nhập hoặc mật khẩu không đúng." };
  redirect("/");
}

export async function logoutAction() {
  await logout();
  redirect("/login");
}

// ───── API key ─────
export type AddKeysState = { error?: string; added?: number };

export async function addKeysAction(_: AddKeysState, form: FormData): Promise<AddKeysState> {
  const user = await requireAdmin();
  const endpoints = form.getAll("endpoint").map(String);
  const keys = form.getAll("apiKey").map(String);
  const labels = form.getAll("label").map(String);
  const providers = form.getAll("provider").map(asProvider);
  const rows = endpoints
    .map((endpoint, i) => ({
      provider: providers[i] ?? "gpt",
      endpoint: endpoint.trim(),
      apiKey: (keys[i] ?? "").trim(),
      label: (labels[i] ?? "").trim(),
    }))
    .filter((r) => r.endpoint || r.apiKey);
  if (!rows.length) return { error: "Hãy điền ít nhất 1 dòng endpoint và key." };
  for (const [i, r] of rows.entries()) {
    if (!r.endpoint || !r.apiKey) return { error: `Dòng ${i + 1}: cần điền cả endpoint và key.` };
    try {
      normalizeEndpoint(r.endpoint);
    } catch {
      return { error: `Dòng ${i + 1}: endpoint không hợp lệ.` };
    }
  }
  const ids = rows.map((r) => keysRepo.create(r, user.id));
  audit(user.id, "keys.add", `${ids.length} key: ${ids.join(",")}`);
  // Phát hiện region/TPM ngay, không bắt người dùng chờ.
  refreshKeys(ids).catch((e) => console.error("[refresh]", e));
  revalidatePath("/");
  redirect(`/?added=${ids.length}`);
}

export async function updateKeyAction(id: number, form: FormData) {
  const user = await requireOwner("api_keys", id);
  keysRepo.update(id, {
    provider: asProvider(str(form, "provider")),
    label: str(form, "label"),
    endpoint: str(form, "endpoint"),
    notes: str(form, "notes"),
    apiKey: str(form, "apiKey") || undefined,
  });
  audit(user.id, "keys.update", String(id));
  await refreshKeys([id]);
  revalidatePath(`/keys/${id}`);
  revalidatePath("/");
}

export async function deleteKeyAction(id: number) {
  const user = await requireOwner("api_keys", id);
  keysRepo.remove(id);
  audit(user.id, "keys.delete", String(id));
  revalidatePath("/");
  redirect("/");
}

export async function revealKeyAction(id: number): Promise<string> {
  const user = await requireOwner("api_keys", id);
  audit(user.id, "keys.reveal", String(id));
  return keysRepo.secret(id);
}

export async function refreshKeyAction(id: number) {
  await requireOwner("api_keys", id);
  await refreshKeys([id]);
  revalidatePath(`/keys/${id}`);
  revalidatePath("/");
}

/** Reset API key: Azure cấp key mới, thay thẳng vào key đang lưu. Key cũ ngừng hoạt động ngay. */
export async function resetKeyAction(id: number): Promise<{ ok?: string; error?: string; key?: string }> {
  const user = await requireOwner("api_keys", id);
  const k = keysRepo.get(id);
  if (!k) return { error: "Không tìm thấy key." };
  if (!k.connection_id || !k.resource_id) return { error: "Key này chưa gắn với resource Azure nên không reset được." };
  try {
    const token = await tokenForConnection(k.connection_id);
    const newKey = await regenerateAccountKey(token, k.resource_id, "Key1");
    if (!newKey) return { error: "Azure không trả về key mới." };
    keysRepo.setSecret(id, newKey);
    audit(user.id, "keys.reset", String(id));
    revalidatePath(`/keys/${id}`);
    revalidatePath("/");
    return { ok: "Đã reset key. Key mới đã thay vào phần Thông tin.", key: newKey };
  } catch (e) {
    return { error: (e as Error).message };
  }
}

export async function refreshAllAction() {
  const user = await requireUser();
  const scope = scopeOf(user);
  if (scope == null) await refreshAll();
  else await refreshKeys(keysRepo.list(scope).map((k) => k.id));
  revalidatePath("/");
}

// ───── Kết nối Azure (service principal) ─────
export type ConnState = { error?: string; ok?: string };

export async function addConnectionAction(_: ConnState, form: FormData): Promise<ConnState> {
  const user = await requireUser();
  const input = {
    name: str(form, "name") || "Azure",
    tenantId: str(form, "tenantId"),
    clientId: str(form, "clientId"),
    clientSecret: str(form, "clientSecret"),
  };
  if (!input.tenantId || !input.clientId || !input.clientSecret) return { error: "Cần điền Tenant ID, Client ID và Client secret." };
  let found = 0;
  try {
    const token = await getArmToken(input);
    found = (await listCognitiveAccounts(token)).length;
  } catch (e) {
    return { error: (e as Error).message };
  }
  const id = connectionsRepo.create(input, user.id);
  connectionsRepo.setStatus(id, "ok", null);
  audit(user.id, "connections.add", `${id} ${input.name}`);
  refreshAll().catch((e) => console.error("[refresh]", e));
  revalidatePath("/settings");
  revalidatePath("/accounts");
  return { ok: `Đã kết nối. Tìm thấy ${found} resource AI. Đang cập nhật dữ liệu cho các key...` };
}

export async function deleteConnectionAction(id: number) {
  const user = await requireOwner("connections", id);
  connectionsRepo.remove(id);
  audit(user.id, "connections.delete", String(id));
  revalidatePath("/settings");
  revalidatePath("/accounts");
}

// ───── Người dùng ─────
export type UserState = { error?: string; ok?: string };

export async function addUserAction(_: UserState, form: FormData): Promise<UserState> {
  const admin = await requireAdmin();
  const email = str(form, "email").toLowerCase();
  const password = String(form.get("password") ?? "");
  const role = str(form, "role") === "admin" ? "admin" : "member";
  if (!/^[a-z0-9._@+-]{3,100}$/.test(email)) return { error: "Tên đăng nhập/email chỉ gồm chữ, số và . _ @ + - (ít nhất 3 ký tự)." };
  if (password.length < 8) return { error: "Mật khẩu cần ít nhất 8 ký tự." };
  try {
    getDb()
      .prepare("INSERT INTO users (email, name, password_hash, role) VALUES (?, ?, ?, ?)")
      .run(email, str(form, "name"), bcrypt.hashSync(password, 10), role);
  } catch {
    return { error: "Email này đã tồn tại." };
  }
  audit(admin.id, "users.add", `${email} (${role})`);
  revalidatePath("/users");
  return { ok: `Đã tạo tài khoản ${email}.` };
}

export async function toggleUserAction(id: number) {
  const admin = await requireAdmin();
  if (id === admin.id) return;
  getDb().prepare("UPDATE users SET disabled = 1 - disabled WHERE id = ?").run(id);
  audit(admin.id, "users.toggle", String(id));
  revalidatePath("/users");
}

export async function setRoleAction(id: number, role: "admin" | "member") {
  const admin = await requireAdmin();
  if (id === admin.id) return;
  getDb().prepare("UPDATE users SET role = ? WHERE id = ?").run(role, id);
  audit(admin.id, "users.role", `${id} -> ${role}`);
  revalidatePath("/users");
}

export async function resetPasswordAction(id: number, form: FormData) {
  const admin = await requireAdmin();
  const password = String(form.get("password") ?? "");
  if (password.length < 8) return;
  getDb().prepare("UPDATE users SET password_hash = ? WHERE id = ?").run(bcrypt.hashSync(password, 10), id);
  audit(admin.id, "users.reset_password", String(id));
  revalidatePath("/users");
}

export async function changeOwnPasswordAction(_: UserState, form: FormData): Promise<UserState> {
  const user = await requireUser();
  const current = String(form.get("current") ?? "");
  const next = String(form.get("next") ?? "");
  const row = getDb().prepare("SELECT password_hash FROM users WHERE id = ?").get(user.id) as { password_hash: string };
  if (!bcrypt.compareSync(current, row.password_hash)) return { error: "Mật khẩu hiện tại không đúng." };
  if (next.length < 8) return { error: "Mật khẩu mới cần ít nhất 8 ký tự." };
  getDb().prepare("UPDATE users SET password_hash = ? WHERE id = ?").run(bcrypt.hashSync(next, 10), user.id);
  return { ok: "Đã đổi mật khẩu." };
}

// ───── Website ─────
export type SiteState = { error?: string };

export async function saveSiteAction(id: number | null, _: SiteState, form: FormData): Promise<SiteState> {
  const user = id ? await requireOwner("sites", id) : await requireAdmin();
  const name = str(form, "name");
  const domain = str(form, "domain").replace(/^https?:\/\//i, "").replace(/\/.*$/, "");
  if (!name && !domain) return { error: "Hãy điền tên hoặc domain của website." };
  // Thành viên chỉ gắn được key của chính mình.
  const keyIds = form.getAll("keyId").map(Number).filter((k) => k && canAccess(user, "api_keys", k));
  const price = (field: string) => {
    const raw = str(form, field).replace(",", ".");
    return raw === "" ? null : Number(raw);
  };
  const priceCny = price("priceCny");
  const priceClaudeCny = price("priceClaudeCny");
  for (const v of [priceCny, priceClaudeCny]) if (v != null && (!Number.isFinite(v) || v < 0)) return { error: "Giá không hợp lệ." };
  const siteId = sitesRepo.save(id, { name: name || domain, domain, notes: str(form, "notes"), priceCny, priceClaudeCny, keyIds }, user.id);
  audit(user.id, id ? "sites.update" : "sites.add", `${siteId} ${domain}`);
  revalidatePath("/sites");
  revalidatePath("/");
  redirect(`/sites/${siteId}`);
}

export async function deleteSiteAction(id: number) {
  const user = await requireOwner("sites", id);
  sitesRepo.remove(id);
  audit(user.id, "sites.delete", String(id));
  revalidatePath("/sites");
  redirect("/sites");
}

// ───── Đăng nhập Microsoft (device code) ─────
/** Địa chỉ quay về sau khi đăng nhập Microsoft, lấy theo tên miền đang truy cập. */
async function azureRedirectUri() {
  const h = await headers();
  const host = h.get("x-forwarded-host") || h.get("host") || "localhost:3000";
  const proto = h.get("x-forwarded-proto") || (host.startsWith("localhost") ? "http" : "https");
  return `${proto}://${host}/api/azure/callback`;
}

export type MsStart =
  | { ok: true; mode: "redirect"; url: string }
  | { ok: true; mode: "code"; id: string; userCode: string; verificationUri: string; interval: number }
  | { ok: false; error: string };

export async function startMicrosoftLoginAction(proxyRaw = "", forceCode = false): Promise<MsStart> {
  const user = await requireUser();
  try {
    const proxy = normalizeProxy(proxyRaw);
    if (proxy) await testProxy(proxy).catch((e) => { throw new Error(`Proxy không dùng được: ${(e as Error).message}`); });
    if (!forceCode && getWebApp()) return { ok: true, mode: "redirect", url: startWebLogin(await azureRedirectUri(), proxy, user.id) };
    return { ok: true, mode: "code", ...(await startDeviceLogin(proxy, user.id)) };
  } catch (e) {
    return { ok: false, error: (e as Error).message };
  }
}

export type PwLoginState = { ok?: string; error?: string; mfa?: boolean };

/** Đăng nhập ngầm bằng email + mật khẩu Azure (chỉ chạy nếu tài khoản không bật 2FA). */
export async function passwordLoginAction(_: PwLoginState, form: FormData): Promise<PwLoginState> {
  const user = await requireUser();
  const email = str(form, "email");
  const password = String(form.get("password") ?? "");
  if (!email || !password) return { error: "Hãy nhập email và mật khẩu Azure." };
  try {
    const proxy = normalizeProxy(str(form, "proxy"));
    if (proxy) await testProxy(proxy).catch((e) => { throw new Error(`Proxy không dùng được: ${(e as Error).message}`); });
    const r = await passwordLogin(email, password, proxy, user.id);
    audit(user.id, "connections.password_login", r.email);
    refreshAll().catch((e) => console.error("[refresh]", e));
    revalidatePath("/accounts");
    return { ok: `Đã kết nối ${r.email}. Đang lấy dữ liệu...` };
  } catch (e) {
    const err = e as { message: string; code?: string };
    return { error: err.message, mfa: (err as any).code === "mfa" };
  }
}

export async function createWebAppAction(connectionId: number): Promise<{ ok?: string; error?: string }> {
  const user = await requireAdmin();
  try {
    const appId = await createWebApp(connectionId, await azureRedirectUri());
    audit(user.id, "azure.web_app", appId);
    revalidatePath("/accounts");
    return { ok: "Đã bật đăng nhập kiểu chuyển trang. Chờ khoảng 1 phút để Microsoft cập nhật rồi thử." };
  } catch (e) {
    return { error: (e as Error).message };
  }
}

export async function setProxyAction(connectionId: number, _: unknown, form: FormData): Promise<{ ok?: string; error?: string }> {
  const user = await requireOwner("connections", connectionId);
  try {
    const proxy = normalizeProxy(str(form, "proxy"));
    let ip = "";
    if (proxy) ip = await testProxy(proxy).catch((e) => { throw new Error(`Proxy không dùng được: ${(e as Error).message}`); });
    setConnectionProxy(connectionId, proxy);
    audit(user.id, "connections.proxy", `${connectionId} ${maskProxy(proxy)}`);
    revalidatePath(`/accounts/${connectionId}`);
    return { ok: proxy ? `Đã lưu proxy. IP ra ngoài: ${ip}` : "Đã bỏ proxy, tài khoản đi thẳng từ server." };
  } catch (e) {
    return { error: (e as Error).message };
  }
}

export async function pollMicrosoftLoginAction(id: string): Promise<PollResult> {
  const user = await requireUser();
  const r = await pollDeviceLogin(id, user.id);
  if (r.state === "done") {
    audit(user.id, "connections.microsoft_login", r.email);
    refreshAll().catch((e) => console.error("[refresh]", e));
    revalidatePath("/settings");
  revalidatePath("/accounts");
  }
  return r;
}

// ───── Cài đặt chung ─────
export type RateState = { error?: string; ok?: string };

export async function saveRateAction(_: RateState, form: FormData): Promise<RateState> {
  const user = await requireAdmin();
  const v = Number(str(form, "rate").replace(",", "."));
  if (!Number.isFinite(v) || v <= 0) return { error: "Tỉ giá không hợp lệ." };
  setSetting("cny_per_usd", String(v));
  audit(user.id, "settings.rate", String(v));
  revalidatePath("/", "layout");
  return { ok: `Đã lưu tỉ giá ${v} tệ = 1 $.` };
}

// ───── Nhiều tài khoản Azure ─────
export async function renameConnectionAction(id: number, form: FormData) {
  const user = await requireOwner("connections", id);
  const name = str(form, "name");
  if (!name) return;
  renameConnection(id, name);
  audit(user.id, "connections.rename", `${id} ${name}`);
  revalidatePath("/accounts");
}

export type ImportState = { error?: string; ok?: string };

export async function importKeysAction(id: number, _: ImportState): Promise<ImportState> {
  const user = await requireOwner("connections", id);
  try {
    const r = await importKeysFromAccount(id, user.id);
    if (r.added.length) await refreshKeys(r.added);
    revalidatePath("/accounts");
    revalidatePath("/");
    const parts = [`Đã quét ${r.scanned} resource, thêm ${r.added.length} key mới.`];
    if (r.noPermission) parts.push(`${r.noPermission} resource không lấy được key (tài khoản cần quyền Owner hoặc Contributor).`);
    return { ok: parts.join(" ") };
  } catch (e) {
    return { error: (e as Error).message };
  }
}

export async function refreshAccountAction(id: number) {
  await requireOwner("connections", id);
  const ids = keysRepo.list().filter((k) => k.connection_id === id).map((k) => k.id);
  await refreshKeys(ids.length ? ids : undefined);
  revalidatePath("/accounts");
}

// ───── Tạo resource / triển khai model trên Azure ─────
export type ManageState = { error?: string; ok?: string; mfa?: boolean; mfaClaims?: string };

/** Lỗi do Azure bắt buộc MFA khi quản lý resource (token hiện tại chưa qua xác minh 2 bước). */
function isMfaError(msg: string) {
  return /through MFA|MFAforAzure|multi-?factor|interaction_required|AADSTS50076|AADSTS50079|AADSTS53003/i.test(msg || "");
}

/** Bắt đầu đăng nhập lại (có 2FA) cho đúng tài khoản của kết nối, để lấy token có MFA. Chỉ dùng khi gặp lỗi MFA.
 *  claimsChallenge: chuỗi claims mà Azure trả về lúc chặn (giống nút "Sign in with MFA" của cổng Azure). */
export async function startReloginAction(connectionId: number, forceCode = true, claimsChallenge?: string): Promise<MsStart> {
  const user = await requireOwner("connections", connectionId);
  try {
    const proxy = connectionProxy(connectionId);
    if (!forceCode && getWebApp()) return { ok: true, mode: "redirect", url: startWebLogin(await azureRedirectUri(), proxy, user.id, connectionId, claimsChallenge) };
    return { ok: true, mode: "code", ...(await startDeviceLogin(proxy, user.id, connectionId)) };
  } catch (e) {
    return { ok: false, error: (e as Error).message };
  }
}

export async function createResourceAction(connectionId: number, _: ManageState, form: FormData): Promise<ManageState> {
  const user = await requireOwner("connections", connectionId);
  const rgChoice = str(form, "resourceGroup");
  const newRg = rgChoice === "__new__";
  const input = {
    subscriptionId: str(form, "subscriptionId"),
    resourceGroup: newRg ? str(form, "newResourceGroup") : rgChoice,
    newResourceGroup: newRg,
    location: str(form, "location"),
    name: str(form, "name").toLowerCase(),
  };
  if (!input.subscriptionId || !input.resourceGroup || !input.location || !input.name) return { error: "Hãy điền đủ các ô." };
  let id: string;
  try {
    const token = await tokenForConnection(connectionId);
    id = await createAiResource(token, input);
  } catch (e) {
    const msg = (e as Error).message;
    return { error: msg, mfa: isMfaError(msg), mfaClaims: (e as { claims?: string }).claims };
  }
  audit(user.id, "azure.create_resource", id);
  redirect(`/accounts/${connectionId}/deploy?r=${encodeURIComponent(id)}&created=1`);
}

export async function quickCreateResourceAction(connectionId: number, _: ManageState, form: FormData): Promise<ManageState> {
  const user = await requireOwner("connections", connectionId);
  const location = str(form, "location");
  try {
    const token = await tokenForConnection(connectionId);
    const id = await quickCreateResource(token, location);
    audit(user.id, "azure.quick_create", id);
    redirect(`/accounts/${connectionId}/deploy?r=${encodeURIComponent(id)}&created=1`);
  } catch (e) {
    if (((e as { digest?: string }).digest ?? "").startsWith("NEXT_REDIRECT")) throw e;
    const msg = (e as Error).message;
    return { error: msg, mfa: isMfaError(msg), mfaClaims: (e as { claims?: string }).claims };
  }
}

export async function deployModelAction(connectionId: number, accountId: string, _: ManageState, form: FormData): Promise<ManageState> {
  const user = await requireOwner("connections", connectionId);
  const [format, model, version] = str(form, "model").split("|");
  const input = {
    deploymentName: str(form, "deploymentName") || model,
    format,
    model,
    version,
    sku: str(form, "sku"),
    capacity: Math.max(1, Math.floor(Number(str(form, "capacity")) || 1)),
  };
  if (!format || !model || !input.sku) return { error: "Hãy chọn model và loại triển khai." };
  try {
    const token = await tokenForConnection(connectionId);
    await deployModel(token, accountId, input);
    audit(user.id, "azure.deploy_model", `${accountId} ${input.deploymentName}`);
    // Tự thêm key (GPT hoặc Claude) cho resource nếu chưa có, rồi cập nhật thông tin.
    const r = await importKeysFromAccount(connectionId, user.id, accountId);
    const ids = keysRepo.list().filter((k) => k.resource_id?.toLowerCase() === accountId.toLowerCase()).map((k) => k.id);
    await refreshKeys([...new Set([...r.added, ...ids])]);
    revalidatePath("/");
    revalidatePath(`/accounts/${connectionId}`);
    return {
      ok: `Đã triển khai ${input.deploymentName}.${r.added.length ? ` Đã tự thêm ${r.added.length} key mới.` : ""}${r.noPermission ? " Không lấy được key (cần quyền Owner/Contributor)." : ""}`,
    };
  } catch (e) {
    return { error: (e as Error).message };
  }
}

export type PresetState = { ok?: string; error?: string; deployed?: string[]; skipped?: { label: string; reason: string }[] };

/** Triển khai cả bộ model dựng sẵn của region vào 1 resource, rồi tự thêm key. */
export async function deployPresetAction(connectionId: number, accountId: string, _: PresetState, form: FormData): Promise<PresetState> {
  const user = await requireOwner("connections", connectionId);
  const location = str(form, "location");
  const mode = str(form, "mode");
  const skuKind = str(form, "sku") === "datazone" ? "datazone" : "global";
  const picked = form.getAll("models").map((x) => String(x)).filter(Boolean);
  try {
    const token = await tokenForConnection(connectionId);
    const only = mode === "all" ? undefined : picked;
    const r = await deployPreset(token, accountId, location, only, skuKind);
    audit(user.id, "azure.deploy_preset", `${accountId} ${r.deployed.length}/${r.deployed.length + r.skipped.length}`);
    const imp = await importKeysFromAccount(connectionId, user.id, accountId);
    const ids = keysRepo.list().filter((k) => k.resource_id?.toLowerCase() === accountId.toLowerCase()).map((k) => k.id);
    await refreshKeys([...new Set([...imp.added, ...ids])]);
    revalidatePath("/");
    revalidatePath(`/accounts/${connectionId}`);
    const shrunkMsg = r.shrunk && r.shrunk.length ? ` Đã kéo ${r.shrunk.length} model cũ cùng loại về 1k TPM để nhường quota.` : "";
    return { ok: `Đã triển khai ${r.deployed.length} model.${shrunkMsg}`, deployed: r.deployed, skipped: r.skipped };
  } catch (e) {
    return { error: (e as Error).message };
  }
}

export async function bumpTpmAction(connectionId: number, accountId: string, deploymentName: string): Promise<{ ok?: string; error?: string }> {
  const user = await requireOwner("connections", connectionId);
  try {
    const token = await tokenForConnection(connectionId);
    const r = await bumpDeploymentToMax(token, accountId, deploymentName, true);
    if (!r.ok) return { error: r.error };
    const ids = keysRepo.list().filter((k) => k.resource_id?.toLowerCase() === accountId.toLowerCase()).map((k) => k.id);
    await refreshKeys(ids);
    audit(user.id, "azure.bump_tpm", `${deploymentName} -> ${r.capacity}`);
    revalidatePath(`/accounts/${connectionId}/deploy`);
    revalidatePath(`/keys`);
    const shrinkMsg = r.shrunk && r.shrunk.length ? ` Đã hạ ${r.shrunk.length} model cùng loại ở resource khác về 1k để dồn quota.` : "";
    return { ok: `Đã kéo ${deploymentName} lên ${(r.capacity || 0) * 1000} TPM.${shrinkMsg}` };
  } catch (e) {
    return { error: (e as Error).message };
  }
}

export async function bumpAllTpmAction(connectionId: number, accountId: string): Promise<{ ok?: string; error?: string }> {
  const user = await requireOwner("connections", connectionId);
  try {
    const token = await tokenForConnection(connectionId);
    const { listArmDeployments } = await import("@/lib/azure");
    const deps = await listArmDeployments(token, accountId);
    let done = 0;
    const oks: string[] = [];
    const fails: string[] = [];
    for (const d of deps) {
      const r = await bumpDeploymentToMax(token, accountId, d.name, true);
      if (r.ok) { done++; oks.push(`${d.name} → ${((r.capacity || 0) * 1000).toLocaleString()} TPM`); }
      else fails.push(`${d.name}: ${(r.error || "").slice(0, 80)}`);
    }
    const ids = keysRepo.list().filter((k) => k.resource_id?.toLowerCase() === accountId.toLowerCase()).map((k) => k.id);
    await refreshKeys(ids);
    audit(user.id, "azure.bump_all_tpm", `${accountId} ${done}/${deps.length}`);
    revalidatePath(`/accounts/${connectionId}/deploy`);
    const okMsg = oks.length ? `Đã kéo ${done}/${deps.length} model lên max thật: ${oks.join("; ")}.` : "Không kéo được model nào.";
    return fails.length ? { ok: `${okMsg} Lỗi: ${fails.join("; ")}` } : { ok: okMsg };
  } catch (e) {
    return { error: (e as Error).message };
  }
}

export async function deleteDeploymentAction(connectionId: number, accountId: string, deploymentName: string): Promise<{ ok?: string; error?: string }> {
  const user = await requireOwner("connections", connectionId);
  try {
    const token = await tokenForConnection(connectionId);
    await deleteDeployment(token, accountId, deploymentName);
    audit(user.id, "azure.delete_deployment", `${accountId} ${deploymentName}`);
    const ids = keysRepo.list().filter((k) => k.resource_id?.toLowerCase() === accountId.toLowerCase()).map((k) => k.id);
    await refreshKeys(ids);
    revalidatePath(`/accounts/${connectionId}/deploy`);
    return { ok: `Đã xoá model ${deploymentName}.` };
  } catch (e) {
    return { error: (e as Error).message };
  }
}

export async function deleteResourceAction(connectionId: number, accountId: string): Promise<{ ok?: string; error?: string }> {
  const user = await requireOwner("connections", connectionId);
  try {
    const token = await tokenForConnection(connectionId);
    await deleteResource(token, accountId);
    // Xoá luôn các key của resource này trong web.
    for (const k of keysRepo.list().filter((k) => k.resource_id?.toLowerCase() === accountId.toLowerCase())) keysRepo.remove(k.id);
    audit(user.id, "azure.delete_resource", accountId);
    revalidatePath(`/accounts/${connectionId}`);
    revalidatePath(`/accounts/${connectionId}/deploy`);
    return { ok: `Đã xoá resource.` };
  } catch (e) {
    return { error: (e as Error).message };
  }
}

/** Xoá tất cả resource/key của 1 tài khoản. mode: "web" = chỉ gỡ khỏi web; "azure" = xoá trên Azure; "both" = cả hai. */
export async function deleteAllAction(connectionId: number, mode: "web" | "azure" | "both"): Promise<{ ok?: string; error?: string }> {
  const user = await requireOwner("connections", connectionId);
  const keys = keysRepo.list().filter((k) => k.connection_id === connectionId);
  if (!keys.length) return { ok: "Tài khoản này chưa có key nào." };
  try {
    if (mode === "web") {
      for (const k of keys) keysRepo.remove(k.id);
      audit(user.id, "keys.delete_all_web", `${connectionId}: ${keys.length}`);
      revalidatePath(`/accounts/${connectionId}`);
      revalidatePath("/");
      return { ok: `Đã gỡ ${keys.length} key khỏi website (Azure giữ nguyên).` };
    }
    // azure / both: xoá resource thật trên Azure rồi gỡ key local.
    const token = await tokenForConnection(connectionId);
    const resourceIds = [...new Set(keys.map((k) => k.resource_id).filter(Boolean) as string[])];
    const fails: string[] = [];
    let done = 0;
    for (const rid of resourceIds) {
      try { await deleteResource(token, rid); done++; }
      catch (e) { fails.push(`${rid.split("/").pop()}: ${(e as Error).message.slice(0, 60)}`); }
    }
    for (const k of keys) keysRepo.remove(k.id); // both và azure đều gỡ key local (key đã chết)
    audit(user.id, "keys.delete_all_azure", `${connectionId}: ${done}/${resourceIds.length}`);
    revalidatePath(`/accounts/${connectionId}`);
    revalidatePath("/");
    const base = `Đã xoá ${done}/${resourceIds.length} resource trên Azure và gỡ ${keys.length} key khỏi website.`;
    return fails.length ? { ok: `${base} Lỗi: ${fails.join("; ")}` } : { ok: base };
  } catch (e) {
    return { error: (e as Error).message };
  }
}

// ───── Bot Telegram ─────
export type BotState = { error?: string; ok?: string; code?: string };

export async function saveBotTokenAction(_: BotState, form: FormData): Promise<BotState> {
  const user = await requireAdmin();
  const token = str(form, "token");
  if (!token) return { error: "Hãy dán token bot (lấy từ @BotFather)." };
  try {
    const username = await checkToken(token);
    setBotToken(token);
    audit(user.id, "telegram.token", username);
    revalidatePath("/settings");
    return { ok: `Đã kết nối bot @${username}. Bấm "Tạo mã liên kết" để thêm chat.` };
  } catch (e) {
    return { error: `Token không hợp lệ: ${(e as Error).message}` };
  }
}

export async function removeBotAction() {
  const user = await requireAdmin();
  setBotToken(null);
  audit(user.id, "telegram.remove", "");
  revalidatePath("/settings");
}

export async function linkCodeAction(): Promise<string> {
  await requireAdmin();
  return newLinkCode();
}

export async function unlinkChatAction(id: number) {
  await requireAdmin();
  unlinkChat(id);
  revalidatePath("/settings");
}

export async function reportHourAction(form: FormData) {
  await requireAdmin();
  const h = Math.min(23, Math.max(0, Math.floor(Number(str(form, "hour")))));
  setSetting("telegram_report_hour", String(h));
  revalidatePath("/settings");
}

export async function botAiAction(form: FormData) {
  const user = await requireAdmin();
  const v = str(form, "ai");
  if (v === "off") setAiSetting("off");
  else if (v === "manual" && str(form, "deployment")) setAiSetting({ keyId: Number(str(form, "key")), deployment: str(form, "deployment") });
  else if (v.includes("|")) {
    const [id, ...rest] = v.split("|");
    setAiSetting({ keyId: Number(id), deployment: rest.join("|") });
  } else setAiSetting(null);
  audit(user.id, "telegram.ai", v);
  revalidatePath("/settings");
}

export async function testBotAction(): Promise<string> {
  await requireAdmin();
  const chats = linkedChats();
  if (!chats.length) return "Chưa có chat nào được liên kết.";
  await notifyAll(`🔔 Tin thử từ Key Manager\n\n${costText()}`);
  return `Đã gửi tới ${chats.length} chat.`;
}
