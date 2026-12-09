import { getD1 } from "./db";
import { normalizeLoginId, hashPersonalPassword, validPersonalPassword } from "./password-credentials.mjs";

const TOKEN = /^[0-9a-f]{64}$/;
const idFormat = /^[a-zA-Z0-9_-]{1,64}$/;
const TTL = 24 * 60 * 60 * 1000;
const hex = (bytes: Uint8Array) => Array.from(bytes, (b) => b.toString(16).padStart(2, "0")).join("");
async function tokenHash(token: string) {
  return hex(new Uint8Array(await crypto.subtle.digest("SHA-256", new TextEncoder().encode("rpc:invite:v1:" + token))));
}
const ELIGIBLE = `
  JOIN yh_groups g ON g.id=i.group_id AND g.access_mode='login_required'
  JOIN yh_group_members m ON m.id=i.member_id AND m.group_id=i.group_id AND m.active=1 AND m.account_id IS NULL
  JOIN yh_group_members owner ON owner.id=i.issuer_member_id AND owner.group_id=i.group_id AND owner.active=1 AND owner.role='admin'
  JOIN yh_login_accounts a ON a.id=owner.account_id AND a.active=1
  JOIN yh_password_credentials ap ON ap.account_id=a.id`;
type Pending = { member_id: string; group_id: string; login_id: string; name: string };

export async function getMemberLoginStatus(groupId: string, memberId: string) {
  const db = await getD1();
  return db.prepare(`SELECT m.name,m.active,(m.account_id IS NOT NULL) AS linked,
    c.login_id AS loginId,i.login_id AS pendingId
    FROM yh_group_members m
    LEFT JOIN yh_password_credentials c ON c.account_id=m.account_id
    LEFT JOIN yh_password_invitations i ON i.member_id=m.id AND i.group_id=m.group_id AND i.expires_at>?
    WHERE m.group_id=? AND m.id=?`).bind(Date.now(),groupId,memberId)
    .first<{name:string;active:number;linked:number;loginId:string|null;pendingId:string|null}>();
}

// Caller checks the session; both issuance and redemption also recheck the issuer's membership in SQL.
export async function issueInvitation(groupId: string, memberId: string, issuerId: string, rawId: string) {
  const loginId = normalizeLoginId(rawId);
  if (!loginId || !idFormat.test(memberId)) return null;
  const plain = hex(crypto.getRandomValues(new Uint8Array(32)));
  const digest = await tokenHash(plain);
  const now = Date.now();
  const db = await getD1();
  const [, result] = await db.batch([
    db.prepare("DELETE FROM yh_password_invitations WHERE expires_at <= ?").bind(now),
    db.prepare(`INSERT INTO yh_password_invitations(member_id,group_id,issuer_member_id,login_id,token_hash,expires_at)
      SELECT m.id,m.group_id,owner.id,?,?,?
      FROM yh_group_members m JOIN yh_groups g ON g.id=m.group_id AND g.access_mode='login_required'
      JOIN yh_group_members owner ON owner.group_id=g.id AND owner.active=1 AND owner.role='admin'
      JOIN yh_login_accounts a ON a.id=owner.account_id AND a.active=1
      JOIN yh_password_credentials ap ON ap.account_id=a.id
      WHERE g.id=? AND m.id=? AND m.active=1 AND m.account_id IS NULL AND owner.id=?
        AND NOT EXISTS (SELECT 1 FROM yh_password_credentials WHERE login_id=?)
        AND NOT EXISTS (SELECT 1 FROM yh_password_invitations WHERE login_id=? AND member_id<>m.id)
      ON CONFLICT(member_id) DO UPDATE SET issuer_member_id=excluded.issuer_member_id,
        login_id=excluded.login_id, token_hash=excluded.token_hash, expires_at=excluded.expires_at`)
      .bind(loginId,digest,now+TTL,groupId,memberId,issuerId,loginId,loginId),
  ]);
  return result.meta.changes === 1 ? plain : null;
}

export async function redeemInvitation(rawToken: string, password: string): Promise<string | null> {
  if (!TOKEN.test(rawToken) || !validPersonalPassword(password)) return null;
  const digest = await tokenHash(rawToken);
  const db = await getD1();
  const get = `SELECT m.id AS member_id, g.id AS group_id, i.login_id,m.name FROM yh_password_invitations i ${ELIGIBLE}
    WHERE i.token_hash=? AND i.expires_at>? AND NOT EXISTS (SELECT 1 FROM yh_password_credentials p WHERE p.login_id=i.login_id)`;
  const pending = await db.prepare(get).bind(digest,Date.now()).first<Pending>();
  if (!pending) return null;
  const {salt,verifier} = await hashPersonalPassword(password);
  const account = crypto.randomUUID();
  const [created,,linked,cleared] = await db.batch([
    db.prepare(`INSERT INTO yh_login_accounts (id,email,display_name)
      SELECT ?,?,valid.name FROM (${get}) valid WHERE valid.member_id=? AND valid.login_id=?`)
      .bind(account,"password-only:"+account,digest,Date.now(),pending.member_id,pending.login_id),
    db.prepare(`INSERT INTO yh_password_credentials (account_id,login_id,salt,verifier,scheme)
      SELECT id,?,?,?,'scrypt_v1' FROM yh_login_accounts WHERE id=?`)
      .bind(pending.login_id,salt,verifier,account),
    db.prepare(`UPDATE yh_group_members SET account_id=? WHERE id=? AND group_id=? AND account_id IS NULL
      AND EXISTS (SELECT 1 FROM yh_password_credentials WHERE account_id=?)`)
      .bind(account,pending.member_id,pending.group_id,account),
    db.prepare(`DELETE FROM yh_password_invitations WHERE token_hash=? AND member_id IN
      (SELECT id FROM yh_group_members WHERE id=? AND account_id=?)`).bind(digest,pending.member_id,account),
  ]);
  return created.meta.changes===1 && linked.meta.changes===1 && cleared.meta.changes===1 ? pending.group_id : null;
}
