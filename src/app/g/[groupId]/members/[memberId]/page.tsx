import Link from "next/link";
import { notFound } from "next/navigation";
import { requireGroupPage } from "@/lib/group-access";
import { InvitationForm } from "@/components/invitation-form";
import { getMemberLoginStatus } from "@/lib/password-invitations";

import { mayIssueMemberReset } from "@/lib/password-resets";
import { MemberResetForm } from "@/components/member-reset-form";

export const dynamic = "force-dynamic";
export default async function MemberManagePage({params}: {params:Promise<{groupId:string;memberId:string}>}) {
  const {groupId,memberId}=await params;
  const access=await requireGroupPage(groupId,true);
  if(access.mode !== "login_required") notFound();
  const member=await getMemberLoginStatus(groupId,memberId);
  if(!member) notFound();
  const canReset = !!member.loginId && !!member.active &&
    await mayIssueMemberReset(groupId, memberId, access.memberId, access.accountId);
  return <main className="mx-auto max-w-3xl px-4 py-10">
    <Link href={`/g/${groupId}/members`} className="text-sm text-[#9a948a]">← メンバー管理</Link>
    <h1 className="mt-4 text-2xl font-semibold">{member.name}のメンバー管理</h1>
    <Link href={`/g/${groupId}/m/${memberId}`} className="mt-3 inline-block text-sm underline">スコア詳細を見る</Link>
    <section className="mt-6 border border-[#444] p-4">
      <h2 className="font-semibold">ログイン情報</h2>
      {!member.active ? <p className="mt-2 text-sm">このメンバーは現在無効です。</p> : null}
      {member.loginId ? <dl className="mt-2 space-y-2 text-sm"><div><dt>ログインID</dt><dd>{member.loginId}</dd></div>
        <div><dt>パスワードを忘れた場合</dt><dd>{canReset ? "下のフォームで再設定リンクを発行できます。" : "この画面から再設定できないアカウントはサービス運営者にご連絡ください。"} 元のパスワードは表示できません。</dd></div></dl> :
        <p className="mt-2 text-sm">{member.linked ? "アカウントにログイン情報がありません。サービス運営者にご連絡ください。" :
          member.pendingId ? `招待中（指定ID：${member.pendingId}）` : "ログイン未設定"}</p>}
    </section>
    {canReset ? <MemberResetForm groupId={groupId} memberId={memberId} /> : null}
    {member.active && !member.linked ? <InvitationForm groupId={groupId} memberId={memberId} pendingId={member.pendingId} /> : null}
  </main>;
}
