import { getDb } from "./db";
import { encrypt, decrypt } from "./crypto";
import { normalizeEndpoint, type DetectedDeployment, type SpCredentials } from "./azure";

export type Provider = "gpt" | "claude";

export type ApiKeyRow = {
  id: number;
  created_by: number | null;
  provider: Provider;
  label: string;
  endpoint: string;
  key_last4: string;
  notes: string;
  connection_id: number | null;
  subscription_id: string | null;
  resource_id: string | null;
  resource_name: string | null;
  kind: string | null;
  region: string | null;
  status: string;
  last_error: string | null;
  last_checked_at: string | null;
  tokens_in_30d: number | null;
  tokens_out_30d: number | null;
  cost_mtd: number | null;
  cost_currency: string | null;
  cost_updated_at: string | null;
  created_at: string;
};

export type DeploymentRow = {
  id: number;
  key_id: number;
  name: string;
  model: string | null;
  model_version: string | null;
  sku: string | null;
  tpm: number | null;
  rpm: number | null;
  created_at: string | null;
  max_tpm: number | null;
  source: string;
};

export type ConnectionRow = {
  id: number;
  owner_id: number | null;
  tier: string | null;
  tier_checked_at: string | null;
  tier_upgraded_at: string | null;
  auth_type: string;
  account_email: string | null;
  name: string;
  tenant_id: string;
  client_id: string;
  status: string;
  last_error: string | null;
  last_checked_at: string | null;
};

const KEY_COLS =
  "created_by,id,provider,label,endpoint,key_last4,notes,connection_id,subscription_id,resource_id,resource_name,kind,region,status,last_error,last_checked_at,tokens_in_30d,tokens_out_30d,cost_mtd,cost_currency,cost_updated_at,created_at";

export const keysRepo = {
  /** owner = id user để chỉ lấy key của user đó; bỏ trống = tất cả (admin). */
  list(owner?: number | null): ApiKeyRow[] {
    if (owner != null) return getDb().prepare(`SELECT ${KEY_COLS} FROM api_keys WHERE created_by = ? ORDER BY id`).all(owner) as ApiKeyRow[];
    return getDb().prepare(`SELECT ${KEY_COLS} FROM api_keys ORDER BY id`).all() as ApiKeyRow[];
  },
  get(id: number): ApiKeyRow | undefined {
    return getDb().prepare(`SELECT ${KEY_COLS} FROM api_keys WHERE id = ?`).get(id) as ApiKeyRow | undefined;
  },
  secret(id: number): string {
    const r = getDb().prepare("SELECT api_key_enc FROM api_keys WHERE id = ?").get(id) as { api_key_enc: string };
    return decrypt(r.api_key_enc);
  },
  create(input: { provider: Provider; label: string; endpoint: string; apiKey: string; notes?: string }, userId: number): number {
    const key = input.apiKey.trim();
    const info = getDb()
      .prepare("INSERT INTO api_keys (provider, label, endpoint, api_key_enc, key_last4, notes, created_by) VALUES (?, ?, ?, ?, ?, ?, ?)")
      .run(input.provider, input.label.trim(), normalizeEndpoint(input.endpoint), encrypt(key), key.slice(-4), input.notes ?? "", userId);
    return Number(info.lastInsertRowid);
  },
  update(id: number, input: { provider: Provider; label: string; endpoint: string; notes: string; apiKey?: string }) {
    const db = getDb();
    db.prepare("UPDATE api_keys SET provider = ?, label = ?, endpoint = ?, notes = ? WHERE id = ?").run(
      input.provider,
      input.label.trim(),
      normalizeEndpoint(input.endpoint),
      input.notes,
      id,
    );
    if (input.apiKey && input.apiKey.trim()) {
      const k = input.apiKey.trim();
      db.prepare("UPDATE api_keys SET api_key_enc = ?, key_last4 = ?, status = 'unknown' WHERE id = ?").run(encrypt(k), k.slice(-4), id);
    }
  },
  remove(id: number) {
    getDb().prepare("DELETE FROM api_keys WHERE id = ?").run(id);
  },
  /** Thay trực tiếp API key (sau khi reset trên Azure). */
  setSecret(id: number, newKey: string) {
    const k = newKey.trim();
    getDb().prepare("UPDATE api_keys SET api_key_enc = ?, key_last4 = ?, status = 'ok', last_error = NULL WHERE id = ?").run(encrypt(k), k.slice(-4), id);
  },
  saveDetection(
    id: number,
    d: {
      status: string;
      lastError: string | null;
      region: string | null;
      connectionId?: number | null;
      subscriptionId?: string | null;
      resourceId?: string | null;
      resourceName?: string | null;
      kind?: string | null;
      tokensIn?: number | null;
      tokensOut?: number | null;
      deployments?: DetectedDeployment[] | null;
    },
  ) {
    const db = getDb();
    db.transaction(() => {
      db.prepare(
        `UPDATE api_keys SET status = ?, last_error = ?, region = COALESCE(?, region),
          connection_id = ?, subscription_id = ?, resource_id = ?, resource_name = COALESCE(?, resource_name), kind = COALESCE(?, kind),
          tokens_in_30d = ?, tokens_out_30d = ?, last_checked_at = datetime('now') WHERE id = ?`,
      ).run(
        d.status,
        d.lastError,
        d.region,
        d.connectionId ?? null,
        d.subscriptionId ?? null,
        d.resourceId ?? null,
        d.resourceName ?? null,
        d.kind ?? null,
        d.tokensIn ?? null,
        d.tokensOut ?? null,
        id,
      );
      if (d.deployments) {
        db.prepare("DELETE FROM deployments WHERE key_id = ?").run(id);
        const ins = db.prepare(
          "INSERT INTO deployments (key_id, name, model, model_version, sku, tpm, rpm, created_at, max_tpm, source) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)",
        );
        for (const x of d.deployments) ins.run(id, x.name, x.model ?? null, x.modelVersion ?? null, x.sku ?? null, x.tpm ?? null, x.rpm ?? null, x.createdAt ?? null, x.maxTpm ?? null, x.source);
      }
    })();
  },
  setError(id: number, error: string) {
    getDb().prepare("UPDATE api_keys SET status = 'error', last_error = ?, last_checked_at = datetime('now') WHERE id = ?").run(error, id);
  },
  saveCost(id: number, cost: number | null, currency: string | null) {
    getDb()
      .prepare("UPDATE api_keys SET cost_mtd = ?, cost_currency = ?, cost_updated_at = datetime('now') WHERE id = ?")
      .run(cost, currency, id);
  },
  deployments(keyId?: number): DeploymentRow[] {
    const db = getDb();
    return (
      keyId == null
        ? db.prepare("SELECT * FROM deployments ORDER BY key_id, name").all()
        : db.prepare("SELECT * FROM deployments WHERE key_id = ? ORDER BY name").all(keyId)
    ) as DeploymentRow[];
  },
};

export const connectionsRepo = {
  list(owner?: number | null): ConnectionRow[] {
    const cols = "id,owner_id,tier,tier_checked_at,tier_upgraded_at,auth_type,account_email,name,tenant_id,client_id,status,last_error,last_checked_at";
    if (owner != null) return getDb().prepare(`SELECT ${cols} FROM connections WHERE owner_id = ? ORDER BY id`).all(owner) as ConnectionRow[];
    return getDb().prepare(`SELECT ${cols} FROM connections ORDER BY id`).all() as ConnectionRow[];
  },
  credentials(id: number): SpCredentials {
    const r = getDb().prepare("SELECT tenant_id, client_id, client_secret_enc FROM connections WHERE id = ?").get(id) as {
      tenant_id: string;
      client_id: string;
      client_secret_enc: string;
    };
    return { tenantId: r.tenant_id, clientId: r.client_id, clientSecret: decrypt(r.client_secret_enc) };
  },
  create(input: { name: string; tenantId: string; clientId: string; clientSecret: string }, ownerId: number): number {
    const info = getDb()
      .prepare("INSERT INTO connections (name, tenant_id, client_id, client_secret_enc, owner_id) VALUES (?, ?, ?, ?, ?)")
      .run(input.name.trim(), input.tenantId.trim(), input.clientId.trim(), encrypt(input.clientSecret.trim()), ownerId);
    return Number(info.lastInsertRowid);
  },
  remove(id: number) {
    getDb().prepare("DELETE FROM connections WHERE id = ?").run(id);
  },
  setTier(id: number, tier: string | null) {
    const db = getDb();
    const num = (t: string | null | undefined) => { const m = (t || "").match(/(\d+)/); return m ? Number(m[1]) : null; };
    const old = db.prepare("SELECT tier FROM connections WHERE id = ?").get(id) as { tier: string | null } | undefined;
    const oldN = num(old?.tier), newN = num(tier);
    // Chỉ coi là "lên tier" khi số tier tăng (vd T1 -> T3).
    if (oldN != null && newN != null && newN > oldN) {
      db.prepare("UPDATE connections SET tier = ?, tier_checked_at = datetime('now'), tier_upgraded_at = datetime('now') WHERE id = ?").run(tier, id);
    } else {
      db.prepare("UPDATE connections SET tier = ?, tier_checked_at = datetime('now') WHERE id = ?").run(tier, id);
    }
  },
  setStatus(id: number, status: string, error: string | null) {
    getDb()
      .prepare("UPDATE connections SET status = ?, last_error = ?, last_checked_at = datetime('now') WHERE id = ?")
      .run(status, error, id);
  },
};

export type UserRow = { id: number; email: string; name: string; role: string; disabled: number; created_at: string };

export const usersRepo = {
  list(): UserRow[] {
    return getDb().prepare("SELECT id,email,name,role,disabled,created_at FROM users ORDER BY id").all() as UserRow[];
  },
};
