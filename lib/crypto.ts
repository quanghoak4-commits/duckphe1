import crypto from "node:crypto";

function secret(): string {
  const s = process.env.APP_SECRET;
  if (!s || s.length < 16) throw new Error("APP_SECRET chưa được đặt (tối thiểu 16 ký tự).");
  return s;
}

/** Khoá con, tách riêng cho từng mục đích (mã hoá key, ký phiên). */
export function deriveKey(purpose: string): Buffer {
  return crypto.createHash("sha256").update(`${purpose}:${secret()}`).digest();
}

/** AES-256-GCM. Kết quả: v1.<iv>.<tag>.<ciphertext> (base64url). */
export function encrypt(plain: string): string {
  const iv = crypto.randomBytes(12);
  const cipher = crypto.createCipheriv("aes-256-gcm", deriveKey("enc"), iv);
  const ct = Buffer.concat([cipher.update(plain, "utf8"), cipher.final()]);
  const tag = cipher.getAuthTag();
  return ["v1", iv, tag, ct].map((p) => (typeof p === "string" ? p : p.toString("base64url"))).join(".");
}

export function decrypt(payload: string): string {
  const [v, iv, tag, ct] = payload.split(".");
  if (v !== "v1") throw new Error("Định dạng dữ liệu mã hoá không hợp lệ");
  const decipher = crypto.createDecipheriv("aes-256-gcm", deriveKey("enc"), Buffer.from(iv, "base64url"));
  decipher.setAuthTag(Buffer.from(tag, "base64url"));
  return Buffer.concat([decipher.update(Buffer.from(ct, "base64url")), decipher.final()]).toString("utf8");
}
