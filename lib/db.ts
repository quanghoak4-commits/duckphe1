import Database from "better-sqlite3";
import fs from "node:fs";
import path from "node:path";
import bcrypt from "bcryptjs";

const g = globalThis as unknown as { __db?: Database.Database };

// Mỗi migration chạy đúng 1 lần, theo thứ tự. Thêm tính năng mới = thêm phần tử mới vào cuối.
const migrations: string[] = [
  `
  CREATE TABLE users (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    email TEXT NOT NULL UNIQUE,
    name TEXT NOT NULL DEFAULT '',
    password_hash TEXT NOT NULL,
    role TEXT NOT NULL DEFAULT 'member' CHECK (role IN ('admin','member')),
    disabled INTEGER NOT NULL DEFAULT 0,
    created_at TEXT NOT NULL DEFAULT (datetime('now'))
  );
  CREATE TABLE connections (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    name TEXT NOT NULL,
    tenant_id TEXT NOT NULL,
    client_id TEXT NOT NULL,
    client_secret_enc TEXT NOT NULL,
    status TEXT NOT NULL DEFAULT 'unknown',
    last_error TEXT,
    last_checked_at TEXT,
    created_at TEXT NOT NULL DEFAULT (datetime('now'))
  );
  CREATE TABLE api_keys (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    label TEXT NOT NULL DEFAULT '',
    endpoint TEXT NOT NULL,
    api_key_enc TEXT NOT NULL,
    key_last4 TEXT NOT NULL,
    notes TEXT NOT NULL DEFAULT '',
    connection_id INTEGER REFERENCES connections(id) ON DELETE SET NULL,
    subscription_id TEXT,
    resource_id TEXT,
    resource_name TEXT,
    kind TEXT,
    region TEXT,
    status TEXT NOT NULL DEFAULT 'unknown',
    last_error TEXT,
    last_checked_at TEXT,
    tokens_in_30d INTEGER,
    tokens_out_30d INTEGER,
    cost_mtd REAL,
    cost_currency TEXT,
    cost_updated_at TEXT,
    created_by INTEGER REFERENCES users(id) ON DELETE SET NULL,
    created_at TEXT NOT NULL DEFAULT (datetime('now'))
  );
  CREATE TABLE deployments (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    key_id INTEGER NOT NULL REFERENCES api_keys(id) ON DELETE CASCADE,
    name TEXT NOT NULL,
    model TEXT,
    model_version TEXT,
    sku TEXT,
    tpm INTEGER,
    rpm INTEGER,
    source TEXT NOT NULL
  );
  CREATE INDEX idx_deployments_key ON deployments(key_id);
  CREATE TABLE audit_log (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    user_id INTEGER REFERENCES users(id) ON DELETE SET NULL,
    action TEXT NOT NULL,
    detail TEXT NOT NULL DEFAULT '',
    created_at TEXT NOT NULL DEFAULT (datetime('now'))
  );
  `,
  // 1: loại mô hình của key (gpt = Azure OpenAI, claude = Claude trên Azure Foundry)
  `ALTER TABLE api_keys ADD COLUMN provider TEXT NOT NULL DEFAULT 'gpt';`,
  // 2: website ("bàn") đang dùng key
  `
  CREATE TABLE sites (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    name TEXT NOT NULL,
    domain TEXT NOT NULL DEFAULT '',
    notes TEXT NOT NULL DEFAULT '',
    created_at TEXT NOT NULL DEFAULT (datetime('now'))
  );
  CREATE TABLE site_keys (
    site_id INTEGER NOT NULL REFERENCES sites(id) ON DELETE CASCADE,
    key_id INTEGER NOT NULL REFERENCES api_keys(id) ON DELETE CASCADE,
    PRIMARY KEY (site_id, key_id)
  );
  `,
  // 3: kết nối Azure bằng đăng nhập tài khoản Microsoft (device code), không cần service principal
  `
  ALTER TABLE connections ADD COLUMN auth_type TEXT NOT NULL DEFAULT 'sp';
  ALTER TABLE connections ADD COLUMN refresh_token_enc TEXT;
  ALTER TABLE connections ADD COLUMN account_email TEXT;
  `,
  // 4: chi phí theo ngày, giá bán của từng website, cài đặt chung (tỉ giá)
  `
  CREATE TABLE cost_daily (
    key_id INTEGER NOT NULL REFERENCES api_keys(id) ON DELETE CASCADE,
    day TEXT NOT NULL,
    cost REAL NOT NULL,
    currency TEXT NOT NULL DEFAULT 'USD',
    PRIMARY KEY (key_id, day)
  );
  ALTER TABLE sites ADD COLUMN price_cny REAL;
  CREATE TABLE app_settings (key TEXT PRIMARY KEY, value TEXT NOT NULL);
  INSERT INTO app_settings (key, value) VALUES ('cny_per_usd', '6.7');
  `,
  // 5: giá bàn tách riêng GPT và Claude (price_cny cũ = giá GPT)
  `ALTER TABLE sites ADD COLUMN price_claude_cny REAL;`,
  // 6: proxy riêng cho từng tài khoản Azure (mã hoá)
  `ALTER TABLE connections ADD COLUMN proxy_enc TEXT;`,
  // 8 ở dưới
  // 7: mỗi user có sổ riêng (key dùng created_by sẵn có)
  `
  ALTER TABLE connections ADD COLUMN owner_id INTEGER;
  ALTER TABLE sites ADD COLUMN owner_id INTEGER;
  UPDATE connections SET owner_id = (SELECT MIN(id) FROM users WHERE role = 'admin') WHERE owner_id IS NULL;
  UPDATE sites SET owner_id = (SELECT MIN(id) FROM users WHERE role = 'admin') WHERE owner_id IS NULL;
  UPDATE api_keys SET created_by = (SELECT MIN(id) FROM users WHERE role = 'admin') WHERE created_by IS NULL;
  `,
  // 8: tier quota của tài khoản (đọc từ Azure, cập nhật hằng ngày)
  `
  ALTER TABLE connections ADD COLUMN tier TEXT;
  ALTER TABLE connections ADD COLUMN tier_checked_at TEXT;
  `,
  // 9: ngày + giờ tạo của từng model (deployment), lấy từ Azure
  `ALTER TABLE deployments ADD COLUMN created_at TEXT;`,
  // 10: lưu sẵn mức TPM tối đa của từng model để trang không phải gọi Azure lúc tải
  `ALTER TABLE deployments ADD COLUMN max_tpm INTEGER;`,
  // 11: thời điểm tài khoản được nâng tier (để hiện thông báo nhỏ)
  `ALTER TABLE connections ADD COLUMN tier_upgraded_at TEXT;`,
];

function migrate(db: Database.Database) {
  db.exec("CREATE TABLE IF NOT EXISTS _migrations (id INTEGER PRIMARY KEY)");
  const done = new Set(
    (db.prepare("SELECT id FROM _migrations").all() as { id: number }[]).map((r) => r.id),
  );
  migrations.forEach((sql, i) => {
    if (done.has(i)) return;
    db.transaction(() => {
      db.exec(sql);
      db.prepare("INSERT INTO _migrations (id) VALUES (?)").run(i);
    })();
  });
}

function seedAdmin(db: Database.Database) {
  const count = (db.prepare("SELECT COUNT(*) AS c FROM users").get() as { c: number }).c;
  if (count > 0) return;
  const email = process.env.ADMIN_EMAIL;
  const password = process.env.ADMIN_PASSWORD;
  if (!email || !password) {
    console.warn("[db] Chưa có user nào. Đặt ADMIN_EMAIL và ADMIN_PASSWORD để tạo admin đầu tiên.");
    return;
  }
  db.prepare("INSERT INTO users (email, name, password_hash, role) VALUES (?, ?, ?, 'admin')").run(
    email.toLowerCase().trim(),
    "Admin",
    bcrypt.hashSync(password, 10),
  );
  console.log(`[db] Đã tạo admin ${email}`);
}

export function getDb(): Database.Database {
  if (g.__db) return g.__db;
  const file = process.env.DATABASE_PATH || "./data/app.db";
  fs.mkdirSync(path.dirname(file), { recursive: true });
  const db = new Database(file);
  db.pragma("journal_mode = WAL");
  db.pragma("foreign_keys = ON");
  migrate(db);
  seedAdmin(db);
  g.__db = db;
  return db;
}

export function audit(userId: number | null, action: string, detail = "") {
  getDb().prepare("INSERT INTO audit_log (user_id, action, detail) VALUES (?, ?, ?)").run(userId, action, detail);
}
