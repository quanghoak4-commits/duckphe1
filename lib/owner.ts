/**
 * Mỗi user có sổ riêng: key, website, tài khoản Azure của mình.
 * Admin thấy tất cả và xem được tổng tiền của từng user.
 */
import { notFound } from "next/navigation";
import { getDb } from "./db";
import { requireUser, type User } from "./auth";

/** null = xem tất cả (admin), số = chỉ của user đó. */
export const scopeOf = (u: User): number | null => (u.role === "admin" ? null : u.id);

const OWNER_COL = { api_keys: "created_by", sites: "owner_id", connections: "owner_id" } as const;
export type Owned = keyof typeof OWNER_COL;

export function ownerOf(table: Owned, id: number): number | null | undefined {
  const r = getDb().prepare(`SELECT ${OWNER_COL[table]} AS o FROM ${table} WHERE id = ?`).get(id) as { o: number | null } | undefined;
  return r ? r.o : undefined;
}

export function canAccess(u: User, table: Owned, id: number): boolean {
  const o = ownerOf(table, id);
  if (o === undefined) return false;
  return u.role === "admin" || o === u.id;
}

/** Đăng nhập + có quyền với bản ghi (chủ sở hữu hoặc admin). Không có quyền thì trả 404. */
export async function requireOwner(table: Owned, id: number): Promise<User> {
  const u = await requireUser();
  if (!canAccess(u, table, id)) notFound();
  return u;
}
