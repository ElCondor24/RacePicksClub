"use server";

import { redirect } from "next/navigation";
import { allowAuthAttempt } from "./auth-rate-limit";
import { requireGroupAction } from "./group-access";
import { issueInvitation, redeemInvitation } from "./password-invitations";
import { issueMemberReset, resetPassword } from "./password-resets";
import { normalizeLoginId, validPersonalPassword } from "./password-credentials.mjs";

export type InvitationState = { token?: string; loginId?: string; error?: string };
export async function issueInvitationAction(groupId: string, member: string, _state: InvitationState, data: FormData): Promise<InvitationState> {
  try {
    const access = await requireGroupAction(groupId, {admin:true});
    if (access.mode !== "login_required") return {error:"ログイン必須グループでのみ発行できます。"};
    const id = data.get("loginId");
    if (typeof member !== "string" || typeof id !== "string" || id.length > 48) return {error:"メンバーとログインIDを確認してください。"};
    const token = await issueInvitation(groupId,member,access.memberId,id);
    return token ? {token, loginId:normalizeLoginId(id)} : {error:"設定済みのメンバー、使用中のID、または入力形式をご確認ください。"};
  } catch {
    return {error:"招待を発行できませんでした。"};
  }
}

export async function activateInvitationAction(_state: InvitationState, data: FormData): Promise<InvitationState> {
  const token = data.get("invite"), password = data.get("password");
  if (typeof token !== "string" || typeof password !== "string" || !validPersonalPassword(password)) {
    return {error:"パスワードは15〜128文字で入力してください。"};
  }
  if (password !== data.get("confirmation")) return {error:"確認用パスワードが一致しません。"};
  let group: string|null = null;
  try {
    if (!await allowAuthAttempt("activate")) return {error:"操作が集中しています。1分ほど空けてお試しください。"};
    group = await redeemInvitation(token,password);
  } catch { /* Do not log credentials or invitation tokens. */ }
  if (!group) return {error:"招待を利用できません。運営者から新しいリンクを受け取ってください。"};
  redirect("/login?group=" + encodeURIComponent(group) + "&activated=1");
}

export async function issueMemberResetAction(groupId: string, memberId: string): Promise<InvitationState> {
  try {
    const access = await requireGroupAction(groupId, {admin:true});
    if (access.mode !== "login_required") return {error:"このメンバーの再設定リンクは発行できません。"};
    const token = await issueMemberReset(groupId, memberId, access.memberId, access.accountId);
    return token ? {token} : {error:"このメンバーの再設定リンクは発行できません。"};
  } catch {
    return {error:"再設定リンクを発行できませんでした。"};
  }
}

export async function resetPasswordAction(_state: InvitationState,data: FormData): Promise<InvitationState> {
  const token=data.get("invite"), password=data.get("password");
  if(typeof token!=="string"||typeof password!=="string"||!validPersonalPassword(password))
    return {error:"パスワードは15〜128文字で入力してください。"};
  if(password!==data.get("confirmation")) return {error:"確認用パスワードが一致しません。"};
  try {
    if(!await allowAuthAttempt("activate")) return {error:"操作が集中しています。1分ほど空けてお試しください。"};
    if(!await resetPassword(token,password)) return {error:"再設定リンクを利用できません。発行者にご確認ください。"};
  } catch { return {error:"再設定リンクを利用できません。発行者にご確認ください。"}; }
  redirect("/login?reset=1");
}
