import {
  checkDataPlane,
  checkClaude,
  isClaudeModel,
  probeRateLimit,
  listCognitiveAccounts,
  matchAccount,
  listArmDeployments,
  listSubscriptions,
  getTokenUsage30d,
  getDailyCosts,
  type ArmAccount,
  type DetectedDeployment,
} from "./azure";
import { keysRepo, connectionsRepo } from "./repo";
import { tokenForConnection } from "./azureAuth";
import { saveDailyCosts, hasCostHistory } from "./costs";

type ConnCtx = { id: number; token: string; accounts: ArmAccount[] };

/** Đăng nhập mọi service principal và lấy danh sách resource. Lỗi được ghi lại theo từng kết nối. */
async function loadConnections(): Promise<ConnCtx[]> {
  const out: ConnCtx[] = [];
  for (const c of connectionsRepo.list()) {
    try {
      const token = await tokenForConnection(c.id);
      // Subscription chết / bị vô hiệu hoá: đăng nhập được nhưng không còn subscription nào đang hoạt động.
      const subs = await listSubscriptions(token).catch(() => []);
      const enabled = subs.filter((s) => !s.state || s.state === "Enabled");
      if (subs.length && !enabled.length) {
        connectionsRepo.setStatus(c.id, "error", "Subscription đã chết hoặc bị vô hiệu hoá.");
        continue;
      }
      const accounts = await listCognitiveAccounts(token);
      connectionsRepo.setStatus(c.id, "ok", accounts.length ? null : "Đăng nhập được nhưng không thấy resource nào (kiểm tra quyền Reader).");
      // Tier tài khoản: đọc lại từ Azure mỗi 24 giờ 1 lần (Azure nâng tier thì tự cập nhật).
      const stale = !c.tier_checked_at || Date.now() - Date.parse(c.tier_checked_at + "Z") > 24 * 3600_000;
      if (stale && accounts[0]) {
        const { getQuotaTier, tierShort } = await import("./azureManage");
        const qt = await getQuotaTier(token, accounts[0].subscriptionId);
        connectionsRepo.setTier(c.id, tierShort(qt.tier));
      }
      out.push({ id: c.id, token, accounts });
    } catch (e) {
      const msg = (e as Error).message;
      // Lỗi đăng nhập = vấn đề TÀI KHOẢN (đổi mật khẩu / bị khoá), khác với subscription chết ở trên.
      const friendly = /invalid_grant|AADSTS|password|MFA|locked|lock|unauthorized|forbidden|401|403|interaction_required|expired/i.test(msg)
        ? "Tài khoản lỗi (đổi mật khẩu hoặc bị khoá)."
        : msg;
      connectionsRepo.setStatus(c.id, "error", friendly);
    }
  }
  return out;
}

async function refreshOne(keyId: number, conns: ConnCtx[]) {
  const key = keysRepo.get(keyId);
  if (!key) return;
  const secret = keysRepo.secret(keyId);
  const isClaude = key.provider === "claude";
  const dp = isClaude ? await checkClaude(key.endpoint, secret) : await checkDataPlane(key.endpoint, secret);

  let region = dp.region ?? null;
  let deployments: DetectedDeployment[] = dp.deployments;
  let match: { conn: ConnCtx; acc: ArmAccount } | undefined;
  for (const conn of conns) {
    const acc = matchAccount(key.endpoint, conn.accounts);
    if (acc) {
      match = { conn, acc };
      break;
    }
  }

  let tokensIn: number | null = null;
  let tokensOut: number | null = null;
  const notes: string[] = [];

  if (match) {
    region = match.acc.location;
    try {
      // Cùng 1 resource có thể có cả GPT lẫn Claude: chỉ giữ deployment đúng loại của key.
      deployments = (await listArmDeployments(match.conn.token, match.acc.id)).filter((d) => isClaudeModel(d.model) === isClaude);
      // Lưu sẵn mức TPM tối đa thật (quota region) cho từng model để trang không phải gọi Azure lúc tải.
      try {
        const { getQuotaUsages } = await import("./azureManage");
        const usages = await getQuotaUsages(match.conn.token, match.acc.subscriptionId, match.acc.location);
        for (const d of deployments) {
          const skuL = (d.sku || "globalstandard").toLowerCase().replace(/\s/g, "");
          const mdl = (d.model || "").toLowerCase();
          const q = usages.find((u) => u.name.includes(skuL) && mdl && u.name.includes(mdl));
          if (q && q.limit) d.maxTpm = q.limit * 1000;
        }
      } catch { /* không đọc được quota thì bỏ qua */ }
    } catch (e) {
      notes.push(`Không đọc được deployment qua ARM: ${(e as Error).message}`);
    }
    const usage = await getTokenUsage30d(match.conn.token, match.acc.id);
    if (usage) {
      tokensIn = usage.input;
      tokensOut = usage.output;
    }
  } else if (dp.ok && !isClaude && process.env.PROBE_TPM !== "false") {
    // Không có ARM: ước tính TPM bằng header rate limit.
    for (const d of deployments) {
      if (d.model && /embedding|dall-e|whisper|tts|image/i.test(d.model)) continue;
      const p = await probeRateLimit(key.endpoint, secret, d.name);
      if (p) {
        d.tpm = p.tpm;
        d.rpm = p.rpm;
        d.source = "headers";
        region = region || p.region;
      }
    }
  }

  keysRepo.saveDetection(keyId, {
    status: dp.ok ? "ok" : "error",
    lastError: [dp.error, ...notes].filter(Boolean).join(" | ") || null,
    region,
    connectionId: match?.conn.id ?? null,
    subscriptionId: match?.acc.subscriptionId ?? null,
    resourceId: match?.acc.id ?? null,
    resourceName: match?.acc.name ?? null,
    kind: match?.acc.kind ?? null,
    tokensIn,
    tokensOut,
    // Giữ deployment cũ nếu lần này không đọc được gì (ví dụ lỗi mạng).
    deployments: dp.ok || match ? deployments : null,
  });
}

async function refreshCosts(conns: ConnCtx[], keyIds?: number[]) {
  const keys = keysRepo.list().filter((k) => k.resource_id && k.subscription_id && (!keyIds || keyIds.includes(k.id)));
  const bySub = new Map<string, { conn: ConnCtx; keys: typeof keys }>();
  for (const k of keys) {
    const conn = conns.find((c) => c.id === k.connection_id);
    if (!conn) continue;
    const entry = bySub.get(k.subscription_id!) || { conn, keys: [] };
    entry.keys.push(k);
    bySub.set(k.subscription_id!, entry);
  }
  const to = new Date();
  for (const [sub, { conn, keys: ks }] of bySub) {
    // Lần đầu lấy lại 90 ngày, sau đó chỉ cần 7 ngày gần nhất (Azure có thể sửa số liệu vài ngày trước).
    const days = hasCostHistory(ks.map((k) => k.id)) ? 7 : 90;
    const from = new Date(to.getTime() - days * 86400_000);
    try {
      const rows = await getDailyCosts(conn.token, sub, from, to);
      for (const k of ks) {
        const rid = k.resource_id!.toLowerCase();
        saveDailyCosts(k.id, rows.filter((r) => r.resourceId === rid));
      }
    } catch (e) {
      console.warn(`[refresh] Không lấy được chi phí cho subscription ${sub}: ${(e as Error).message}`);
    }
  }
}

let running: Promise<void> | null = null;

export async function refreshKeys(keyIds?: number[]) {
  const conns = await loadConnections();
  const ids = keyIds ?? keysRepo.list().map((k) => k.id);
  const before = new Map(keysRepo.list().map((k) => [k.id, k.status]));
  // Chạy song song tối đa 4 key một lúc.
  const queue = [...ids];
  await Promise.all(
    Array.from({ length: Math.min(4, queue.length) }, async () => {
      while (queue.length) {
        const id = queue.shift()!;
        try {
          await refreshOne(id, conns);
        } catch (e) {
          keysRepo.setError(id, (e as Error).message);
        }
      }
    }),
  );
  await refreshCosts(conns, keyIds);

  // Dọn resource trống (0 model) do app tạo, quá 30 phút kể từ lúc tạo — chỉ khi làm mới toàn bộ.
  if (!keyIds) {
    const { cleanupEmptyResources } = await import("./azureManage");
    for (const conn of conns) {
      try {
        const removed = await cleanupEmptyResources(conn.token, 30);
        if (removed.length) console.log(`[cleanup] Đã xoá resource trống: ${removed.join(", ")}`);
      } catch (e) { console.warn("[cleanup]", (e as Error).message); }
    }
  }

  // Cảnh báo qua Telegram khi key chuyển sang lỗi hoặc hồi phục.
  const changes = keysRepo
    .list()
    .filter((k) => ids.includes(k.id) && before.get(k.id) && before.get(k.id) !== "unknown" && before.get(k.id) !== k.status)
    .map((k) => (k.status === "error" ? `⚠️ Key <b>${k.label || k.id}</b> bị lỗi: ${(k.last_error || "").slice(0, 150)}` : `✅ Key <b>${k.label || k.id}</b> hoạt động lại`));
  if (changes.length) {
    const { notifyAll } = await import("./telegram");
    await notifyAll(changes.join("\n")).catch(() => {});
  }
}

/** Cập nhật toàn bộ, không chạy chồng nhau. */
export function refreshAll(): Promise<void> {
  if (!running) {
    running = refreshKeys().finally(() => {
      running = null;
    });
  }
  return running;
}
