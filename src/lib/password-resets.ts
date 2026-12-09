import { createHash, randomBytes } from "node:crypto";
import { getD1 } from "./db";
import { hashPersonalPassword, validPersonalPassword } from "./password-credentials.mjs";

const RESET_TTL_MS = 30 * 60 * 1000;
const digestToken = (token: string) => createHash("sha256").update("rpc:reset:v1:").update(token).digest("hex");

// Credentials are shared across groups. A group admin may only reset an ordinary member
// with no other memberships or service-level permission. Reuse the same checks on redemption.
const eligibleMember = `
  SELECT m.account_id FROM yh_group_members m
  JOIN yh_groups g ON g.id=m.group_id AND g.access_mode='login_required'
  JOIN yh_login_accounts a ON a.id=m.account_id AND a.active=1 AND a.can_create_groups=0
  JOIN yh_password_credentials p ON p.account_id=a.id
  JOIN yh_group_members issuer ON issuer.group_id=g.id AND issuer.active=1 AND issuer.role='admin'
  JOIN yh_login_accounts ia ON ia.id=issuer.account_id AND ia.active=1
  JOIN yh_password_credentials ip ON ip.account_id=ia.id
  WHERE g.id = %GROUP% AND m.id = %TARGET% AND issuer.id = %ISSUER%
    AND ia.id = %ISSUER_ACCOUNT% AND a.id<>ia.id AND m.active=1 AND m.role='member'
    AND NOT EXISTS (SELECT 1 FROM yh_group_members other WHERE other.account_id=a.id AND other.group_id<>g.id)`;
const scope = (group: string, target: string, issuer: string, issuerAccount: string) => eligibleMember
  .replace("%GROUP%", group).replace("%TARGET%", target).replace("%ISSUER%", issuer).replace("%ISSUER_ACCOUNT%", issuerAccount);
const issueFrom = scope("?", "?", "?", "?");

export async function mayIssueMemberReset(groupId: string, memberId: string, issuerId: string, issuerAccount: string) {
  const db = await getD1();
  return !!await db.prepare(issueFrom).bind(groupId, memberId, issuerId, issuerAccount).first();
}

export async function issueMemberReset(groupId: string, memberId: string, issuerId: string, issuerAccount: string) {
  const token = randomBytes(32).toString("hex");
  const now = Date.now();
  const db = await getD1();
  const result = await db.prepare(`INSERT INTO yh_password_resets
    (account_id,token_hash,expires_at,group_id,target_member_id,issuer_member_id,issuer_account_id)
    SELECT eligible.account_id,?,?,?,?,?,? FROM (${issueFrom}) eligible WHERE 1
    ON CONFLICT(account_id) DO UPDATE SET token_hash=excluded.token_hash,expires_at=excluded.expires_at,
      group_id=excluded.group_id,target_member_id=excluded.target_member_id,
      issuer_member_id=excluded.issuer_member_id,issuer_account_id=excluded.issuer_account_id
    RETURNING account_id`)
    .bind(digestToken(token), now+RESET_TTL_MS, groupId, memberId, issuerId, issuerAccount,
      groupId, memberId, issuerId, issuerAccount).first();
  return result ? token : null;
}

const activeReset = `
  SELECT r.account_id FROM yh_password_resets r
  JOIN yh_login_accounts a ON a.id=r.account_id AND a.active=1
  JOIN yh_password_credentials p ON p.account_id=r.account_id
  WHERE r.token_hash=? AND r.expires_at>?
    AND ((r.group_id IS NULL AND r.target_member_id IS NULL AND r.issuer_member_id IS NULL AND r.issuer_account_id IS NULL)
      OR r.account_id IN (${scope("r.group_id","r.target_member_id","r.issuer_member_id","r.issuer_account_id")}))`;

export async function resetPassword(token: string, password: string): Promise<boolean> {
  if (!/^[a-f0-9]{64}$/.test(token) || !validPersonalPassword(password)) return false;
  const digest = digestToken(token);
  const db = await getD1();
  if (!await db.prepare(activeReset).bind(digest, Date.now()).first()) return false;
  const {salt,verifier} = await hashPersonalPassword(password);
  // One statement consumes the token and revokes all sessions via the credential triggers.
  const result = await db.prepare(`UPDATE yh_password_credentials
    SET salt=?,verifier=?,scheme='scrypt_v1',failed_count=0,failure_window_ms=0
    WHERE account_id=(${activeReset}) RETURNING account_id`).bind(salt,verifier,digest,Date.now()).first();
  return result !== null;
}
