import { cookies } from "next/headers";
import { notFound, redirect } from "next/navigation";
import { getD1 } from "./db";
import { isGeneratedPasswordShape, normalizeLoginId, verifyGeneratedPassword, verifyPersonalPassword } from "./password-credentials.mjs";

const production = process.env.NODE_ENV === "production";
const SESSION = production ? "__Host-rpc_session" : "rpc_session";
const minute = 60_000;
const day = 24 * 60 * minute;
const opaque = /^[a-f0-9]{64}$/;
const FAILURE_LIMIT = 10;
const jarOptions = { httpOnly: true, sameSite: "lax" as const, secure: production, path: "/" };
type Account = { id: string; can_create_groups: number };
type Credential = { account_id: string; salt: string; verifier: string; scheme: string; failed_count: number; failure_window_ms: number };
type Role = "admin" | "member";
export type GroupAccess = { mode: "legacy_link"; memberId: null; isAdmin: true } |
  { mode: "login_required"; memberId: string; accountId: string; isAdmin: boolean };

function hex(bytes: ArrayBuffer | Uint8Array) {
  return Array.from(new Uint8Array(bytes)).map((b) => b.toString(16).padStart(2, "0")).join("");
}

function token() {
  return hex(crypto.getRandomValues(new Uint8Array(32)));
}

async function hash(value: string) {
  return hex(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(value)));
}

export async function getLoginAccount(): Promise<Account | null> {
  const raw = (await cookies()).get(SESSION)?.value ?? "";
  if (!opaque.test(raw)) return null;
  const db = await getD1();
  return db.prepare(
    `SELECT a.id, a.can_create_groups FROM yh_login_sessions s JOIN yh_login_accounts a ON a.id = s.account_id
     JOIN yh_password_credentials p ON p.account_id = a.id
     WHERE s.token_hash = ? AND s.expires_at > ? AND a.active = 1`,
  ).bind(await hash(raw), Date.now()).first<Account>();
}

export async function listMemberGroups(accountId: string) {
  const db = await getD1();
  const result = await db.prepare(
    `SELECT g.id FROM yh_groups g JOIN yh_group_members m ON m.group_id=g.id
     WHERE m.account_id=? AND m.active=1 ORDER BY g.created_at DESC, g.id`,
  ).bind(accountId).all<{id: string}>();
  return result.results;
}

async function inspectGroup(groupId: string) {
  if (!/^[a-zA-Z0-9_-]{1,64}$/.test(groupId)) return { denied: "missing" } as const;
  const db = await getD1();
  const group = await db.prepare("SELECT access_mode FROM groups WHERE id = ?").bind(groupId)
    .first<{ access_mode: string }>();
  if (!group) return { denied: "missing" } as const;
  if (group.access_mode === "legacy_link") return { mode: "legacy_link", memberId: null, isAdmin: true } as const;
  if (group.access_mode !== "login_required") return { denied: "missing" } as const;
  const account = await getLoginAccount();
  if (!account) return { denied: "login" } as const;
  const member = await db.prepare(
    "SELECT id, role FROM group_members WHERE group_id = ? AND account_id = ? AND active = 1",
  ).bind(groupId, account.id).first<{ id: string; role: Role }>();
  if (!member) return { denied: "missing" } as const;
  return { mode: "login_required", memberId: member.id, accountId: account.id, isAdmin: member.role === "admin" } as const;
}

export async function requireGroupPage(groupId: string, admin = false): Promise<GroupAccess> {
  const access = await inspectGroup(groupId);
  if ("denied" in access) {
    if (access.denied === "login") redirect(`/login?group=${encodeURIComponent(groupId)}`);
    notFound();
  }
  if (admin && !access.isAdmin) notFound();
  return access;
}

export async function requireGroupAction(groupId: string, options: { admin?: boolean; memberId?: string; legacyOnly?: boolean } = {}): Promise<GroupAccess> {
  const access = await inspectGroup(groupId);
  if ("denied" in access || (options.admin && !access.isAdmin) ||
      (options.legacyOnly && access.mode !== "legacy_link") ||
      (access.mode === "login_required" && options.memberId !== undefined && access.memberId !== options.memberId)) {
    throw new Error("この操作を行う権限がありません。");
  }
  return access;
}

export function loginDestination(group: string) {
  return /^[a-zA-Z0-9_-]{1,64}$/.test(group) ? "/g/" + group : "/";
}

export async function passwordLogin(id: string, password: string, remember: boolean): Promise<boolean> {
  const loginId = normalizeLoginId(id);
  if (!loginId || password.length > 256 || !password) return false;
  const db = await getD1();
  const key = await db.prepare(
    `SELECT p.account_id, p.salt, p.verifier, p.scheme, p.failed_count, p.failure_window_ms FROM yh_password_credentials p
     JOIN yh_login_accounts a ON a.id = p.account_id
     WHERE p.login_id = ? AND a.active = 1`,
  ).bind(loginId).first<Credential>();

  const now = Date.now();
  const threshold = now - minute;
  if (key && key.failed_count >= FAILURE_LIMIT && key.failure_window_ms > threshold) return false;
  const verified = key?.scheme === "scrypt_v1"
    ? await verifyPersonalPassword(password, key.salt, key.verifier)
    : isGeneratedPasswordShape(password) && verifyGeneratedPassword(password, key?.salt ?? "0".repeat(32), key?.verifier ?? "0".repeat(64));
  if (!key || !verified) {
    // Apply the same update shape for an unknown ID without creating a row.
    // Rejected attempts at the limit do not extend the cooldown.
    await db.prepare(
      `UPDATE yh_password_credentials
       SET failed_count = CASE WHEN failure_window_ms <= ? THEN 1 ELSE failed_count + 1 END,
           failure_window_ms = CASE WHEN failure_window_ms <= ? THEN ? ELSE failure_window_ms END
       WHERE account_id = ? AND verifier = ? AND login_id = ?
         AND (failure_window_ms <= ? OR failed_count < ?)`,
    ).bind(threshold, threshold, now, key?.account_id ?? "", key?.verifier ?? "", loginId, threshold, FAILURE_LIMIT).run();
    return false;
  }

  const jar = await cookies();
  const previous = jar.get(SESSION)?.value ?? "";
  const previousHash = opaque.test(previous) ? await hash(previous) : "";
  const session = token();
  const sessionHash = await hash(session);
  const expires = now + (remember ? 30 * day : 12 * 60 * minute);
  const [created] = await db.batch([
    db.prepare(
      `INSERT INTO yh_login_sessions (token_hash, account_id, expires_at)
       SELECT ?, a.id, ? FROM yh_login_accounts a JOIN yh_password_credentials p ON p.account_id = a.id
       WHERE a.active = 1 AND a.id = ? AND p.login_id = ? AND p.salt = ? AND p.verifier = ? AND p.scheme = ?
         AND (p.failure_window_ms <= ? OR p.failed_count < ?)`,
    ).bind(sessionHash, expires, key.account_id, loginId, key.salt, key.verifier, key.scheme, threshold, FAILURE_LIMIT),
    db.prepare(
      `UPDATE yh_password_credentials SET failed_count = 0, failure_window_ms = 0
       WHERE account_id = ? AND EXISTS (SELECT 1 FROM yh_login_sessions WHERE token_hash = ?)`,
    ).bind(key.account_id, sessionHash),
    db.prepare(
      `DELETE FROM yh_login_sessions WHERE expires_at <= ?
       OR (token_hash = ? AND EXISTS (SELECT 1 FROM yh_login_sessions WHERE token_hash = ?))`,
    ).bind(now, previousHash, sessionHash),
  ]);
  if (created.meta.changes !== 1) return false;
  jar.set(SESSION, session, { ...jarOptions, ...(remember ? { maxAge: 30 * 24 * 60 * 60 } : {}) });
  return true;
}

export async function endLogin() {
  const jar = await cookies();
  const raw = jar.get(SESSION)?.value ?? "";
  if (opaque.test(raw)) {
    const db = await getD1();
    await db.prepare("DELETE FROM yh_login_sessions WHERE token_hash = ?").bind(await hash(raw)).run();
  }
  jar.set(SESSION, "", { ...jarOptions, maxAge: 0 });
}
