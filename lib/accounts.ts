/** Quản lý nhiều tài khoản Azure: thống kê theo tài khoản và tự nhập key từ tài khoản. */
import { getDb, audit } from "./db";
import { keysRepo, connectionsRepo, type ConnectionRow, type Provider } from "./repo";
import { keyCosts, emptyCost, addCost, type CostStat } from "./costs";
import { tokenForConnection } from "./azureAuth";
import { listCognitiveAccounts, listArmDeployments, listAccountKeys, pickEndpoint, hostOf, isClaudeModel } from "./azure";

export type AccountSummary = ConnectionRow & { keyCount: number; activeKeys: number; cost: CostStat };

export function accountSummaries(owner?: number | null): AccountSummary[] {
  const keys = keysRepo.list();
  const costs = keyCosts();
  return connectionsRepo.list(owner).map((c) => {
    const ks = keys.filter((k) => k.connection_id === c.id);
    return {
      ...c,
      keyCount: ks.length,
      activeKeys: ks.filter((k) => k.status === "ok").length,
      cost: ks.reduce((a, k) => addCost(a, costs.get(k.id) || emptyCost()), emptyCost()),
    };
  });
}

export function renameConnection(id: number, name: string) {
  getDb().prepare("UPDATE connections SET name = ? WHERE id = ?").run(name, id);
}

/**
 * Quét mọi resource AI trong tài khoản và thêm key còn thiếu.
 * Mỗi resource tạo 1 key GPT và/hoặc 1 key Claude tuỳ theo model đang triển khai.
 */
export async function importKeysFromAccount(connectionId: number, userId: number, onlyResourceId?: string) {
  // Key thuộc về chủ tài khoản Azure, kể cả khi admin bấm nhập hộ.
  const owner = (getDb().prepare("SELECT owner_id FROM connections WHERE id = ?").get(connectionId) as { owner_id: number | null } | undefined)?.owner_id ?? userId;
  const token = await tokenForConnection(connectionId);
  const accounts = (await listCognitiveAccounts(token)).filter((a) => !onlyResourceId || a.id.toLowerCase() === onlyResourceId.toLowerCase());
  const existing = keysRepo.list();
  const exists = (host: string, provider: Provider) => existing.some((k) => hostOf(k.endpoint) === host && k.provider === provider);
  const added: number[] = [];
  let noPermission = 0;

  for (const acc of accounts) {
    let deps: Awaited<ReturnType<typeof listArmDeployments>> = [];
    try {
      deps = await listArmDeployments(token, acc.id);
    } catch {
      /* bỏ qua resource không đọc được */
    }
    const providers: Provider[] = [];
    if (deps.some((d) => !isClaudeModel(d.model)) || (deps.length === 0 && acc.kind === "OpenAI")) providers.push("gpt");
    if (deps.some((d) => isClaudeModel(d.model))) providers.push("claude");
    const todo = providers.filter((p) => {
      const ep = pickEndpoint(acc, p);
      return ep && !exists(hostOf(ep), p);
    });
    if (!todo.length) continue;
    const apiKey = await listAccountKeys(token, acc.id);
    if (!apiKey) {
      noPermission++;
      continue;
    }
    for (const p of todo) {
      const id = keysRepo.create(
        { provider: p, label: `${acc.name}${providers.length > 1 ? (p === "claude" ? " (Claude)" : " (GPT)") : ""}`, endpoint: pickEndpoint(acc, p)!, apiKey },
        owner,
      );
      added.push(id);
    }
  }
  audit(userId, "connections.import", `${connectionId}: ${added.length} key`);
  return { added, scanned: accounts.length, noPermission };
}
