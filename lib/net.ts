/**
 * Gọi mạng qua proxy riêng của từng tài khoản Azure (nếu có).
 * Hỗ trợ proxy HTTP/HTTPS dạng http://user:pass@host:port.
 */
import { ProxyAgent, fetch as undiciFetch } from "undici";

const agents = new Map<string, ProxyAgent>();

const PROXY_HELP = "Proxy sai định dạng. Nhập dạng ip:port:user:pass (hoặc chỉ ip:port), hệ thống tự hiểu.";

/** Chuẩn hoá chuỗi proxy người dùng nhập. Trả về null nếu để trống. Ném lỗi nếu sai định dạng.
 *  Chấp nhận: ip:port:user:pass, ip:port, user:pass@ip:port, http(s)://... — mặc định HTTP, không cần chọn kiểu. */
export function normalizeProxy(raw: string | null | undefined): string | null {
  let s = (raw || "").trim().replace(/\s+/g, "");
  if (!s) return null;

  // Nếu chưa có scheme: tự dựng URL http:// từ các dạng người dùng hay nhập.
  if (!/^[a-z0-9]+:\/\//i.test(s)) {
    const parts = s.split(":");
    if (parts.length >= 2 && /^\d+$/.test(parts[1])) {
      // dạng ip:port[:user:pass] — trường thứ 2 là cổng. Phần sau user là mật khẩu (có thể chứa ':' hoặc '@').
      const [host, port, user, ...passRest] = parts;
      const auth = user ? `${encodeURIComponent(user)}:${encodeURIComponent(passRest.join(":"))}@` : "";
      s = `http://${auth}${host}:${port}`;
    } else if (s.includes("@")) {
      // dạng user:pass@ip:port
      s = `http://${s}`;
    } else {
      throw new Error(PROXY_HELP);
    }
  }

  let u: URL;
  try {
    u = new URL(s);
  } catch {
    throw new Error(PROXY_HELP);
  }
  if (!/^https?:$/.test(u.protocol)) throw new Error("Proxy chỉ hỗ trợ HTTP/HTTPS. Nhập dạng ip:port:user:pass.");
  if (!u.hostname || !u.port) throw new Error("Proxy cần có địa chỉ và cổng, vd 1.2.3.4:8080:user:pass");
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
