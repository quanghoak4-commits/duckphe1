import "server-only";
import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import { SignJWT, jwtVerify } from "jose";
import bcrypt from "bcryptjs";
import { getDb } from "./db";
import { deriveKey } from "./crypto";

export type User = { id: number; email: string; name: string; role: "admin" | "member" };

const COOKIE = "akm_session";
const MAX_AGE = 60 * 60 * 24 * 7;

export async function login(email: string, password: string): Promise<boolean> {
  const row = getDb()
    .prepare("SELECT id, password_hash, disabled FROM users WHERE email = ?")
    .get(email.toLowerCase().trim()) as { id: number; password_hash: string; disabled: number } | undefined;
  if (!row || row.disabled || !bcrypt.compareSync(password, row.password_hash)) return false;
  const token = await new SignJWT({ uid: row.id })
    .setProtectedHeader({ alg: "HS256" })
    .setIssuedAt()
    .setExpirationTime(`${MAX_AGE}s`)
    .sign(deriveKey("session"));
  (await cookies()).set(COOKIE, token, {
    httpOnly: true,
    sameSite: "lax",
    secure: process.env.NODE_ENV === "production" && process.env.INSECURE_COOKIES !== "true",
    path: "/",
    maxAge: MAX_AGE,
  });
  return true;
}

export async function logout() {
  (await cookies()).delete(COOKIE);
}

export async function currentUser(): Promise<User | null> {
  const token = (await cookies()).get(COOKIE)?.value;
  if (!token) return null;
  try {
    const { payload } = await jwtVerify(token, deriveKey("session"));
    const user = getDb()
      .prepare("SELECT id, email, name, role FROM users WHERE id = ? AND disabled = 0")
      .get(payload.uid as number) as User | undefined;
    return user ?? null;
  } catch {
    return null;
  }
}

export async function requireUser(): Promise<User> {
  const u = await currentUser();
  if (!u) redirect("/login");
  return u;
}

export async function requireAdmin(): Promise<User> {
  const u = await requireUser();
  if (u.role !== "admin") redirect("/?error=forbidden");
  return u;
}
