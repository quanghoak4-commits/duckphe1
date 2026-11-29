/**
 * Gọi mạng qua proxy riêng của từng tài khoản Azure (nếu có).
 * Hỗ trợ proxy HTTP/HTTPS dạng http://user:pass@host:port.
 */
import { ProxyAgent, fetch as undiciFetch } from "undici";

const agents = new Map<string, ProxyAgent>();

/** Chuẩn hoá chuỗi proxy người dùng nhập. Trả về null nếu để trống. Ném lỗi nếu sai định dạng. */
export function normalizeProxy(raw: string | null | undefined): string | null {
  let s = (raw || "").trim();
  if (!s) return null;
  // Cho phép dạng host:port:user:pass hay gặp khi mua proxy.
  const parts = s.split(":");
  if (!s.includes("://") && !s.includes("@") && parts.length === 4) s = `http://${encodeURIComponent(parts[2])}:${encodeURIComponent(parts[3])}@${parts[0]}:${parts[1]}`;
  if (!s.includes("://")) s = `http://${s}`;
  const u = new URL(s);
  if (!/^https?:$/.test(u.protocol)) throw new Error("Chỉ hỗ trợ proxy HTTP/HTTPS (http://user:pass@ip:port).");
  if (!u.hostname || !u.port) throw new Error("Proxy cần có địa chỉ và cổng, vd http://user:pass@1.2.3.4:8080");
  return u.toString().replace(/\/$/, "");
}

/** Hiển thị proxy mà không lộ mật khẩu. */
export function maskProxy(p: string | null | undefined): string {
  if (!p) return "";
  try {
    const u = new URL(p);
    return `${u.protocol}//${u.username ? `${decodeURIComponent(u.username)}:***@` : ""}${u.host}`;
  } catch {
    return "***";
  }
}

export function netFetch(url: string, init: RequestInit = {}, proxy?: string | null): Promise<Response> {
  if (!proxy) return fetch(url, init);
  let agent = agents.get(proxy);
  if (!agent) agents.set(proxy, (agent = new ProxyAgent(proxy)));
  const { cache: _c, ...rest } = init;
  return undiciFetch(url, { ...(rest as any), dispatcher: agent }) as unknown as Promise<Response>;
}

// Token ARM của tài khoản nào thì đi qua proxy của tài khoản đó.
const g = globalThis as unknown as { __akmTokenProxy?: Map<string, string> };
const tokenProxy = (g.__akmTokenProxy ??= new Map());
export function rememberTokenProxy(token: string, proxy: string | null) {
  if (proxy) tokenProxy.set(token, proxy);
  else tokenProxy.delete(token);
  if (tokenProxy.size > 500) tokenProxy.delete(tokenProxy.keys().next().value!);
}
export const proxyForToken = (token: string) => tokenProxy.get(token) ?? null;

/** Kiểm tra proxy chạy được: trả về IP ra ngoài. */
export async function testProxy(proxy: string): Promise<string> {
  const res = await netFetch("https://api.ipify.org?format=json", { signal: AbortSignal.timeout(15_000) }, proxy);
  if (!res.ok) throw new Error(`Proxy trả về ${res.status}`);
  return ((await res.json()) as { ip: string }).ip;
}
