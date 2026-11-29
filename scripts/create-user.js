// Tạo hoặc cập nhật tài khoản. Chạy trong container:
//   docker compose exec -e NEW_USER=ten -e NEW_PASS='matkhau' -e NEW_ROLE=admin app node scripts/create-user.js
const Database = require("better-sqlite3");
const bcrypt = require("bcryptjs");
const user = (process.env.NEW_USER || "").toLowerCase().trim();
const pass = process.env.NEW_PASS || "";
const role = process.env.NEW_ROLE === "member" ? "member" : "admin";
if (!user || pass.length < 8) { console.error("Cần NEW_USER và NEW_PASS (>= 8 ký tự)"); process.exit(1); }
const db = new Database(process.env.DATABASE_PATH || "/app/data/app.db");
const hash = bcrypt.hashSync(pass, 10);
const existing = db.prepare("SELECT id FROM users WHERE email = ?").get(user);
if (existing) db.prepare("UPDATE users SET password_hash = ?, role = ?, disabled = 0 WHERE id = ?").run(hash, role, existing.id);
else db.prepare("INSERT INTO users (email, name, password_hash, role) VALUES (?, ?, ?, ?)").run(user, user, hash, role);
console.log(`${existing ? "Đã cập nhật" : "Đã tạo"} tài khoản ${user} (${role})`);
