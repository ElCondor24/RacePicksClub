"use client";

import { useActionState } from "react";
import { issueInvitationAction } from "@/lib/invitation-actions";

export function InvitationForm({groupId, memberId, pendingId}: {groupId:string; memberId:string; pendingId:string|null}) {
  const [state, submit, pending] = useActionState(issueInvitationAction.bind(null,groupId,memberId),{});
  const link = state.token && typeof window !== "undefined" ? window.location.origin + "/activate#" + state.token : "";
  return <section className="mt-6 border border-[#444] p-4">
    <h2 className="font-semibold">ログイン用の招待を発行</h2>
    <p className="mt-2 text-sm">IDとリンクを本人にだけ渡してください。24時間・1回限りで、再発行すると以前のリンクは使えなくなります。</p>
    <form action={submit} className="mt-3 flex flex-wrap items-end gap-3">
      <label>ログインID <input className="border border-[#555] bg-[#171717] p-2" name="loginId" defaultValue={pendingId ?? ""} pattern={"[a-zA-Z0-9][a-zA-Z0-9_\\-]{2,47}"} autoCapitalize="none" spellCheck={false} maxLength={48} required /></label>
      <button disabled={pending} className="border border-[#555] px-3 py-2">{pendingId ? "招待リンクを再発行" : "招待リンクを発行"}</button>
    </form>
    {state.error ? <p role="alert" className="mt-3 text-[#e28d97]">{state.error}</p> : null}
    {link && !pending ? <div className="mt-3">
      <p>渡すログインID：{state.loginId}</p>
      <label className="block">本人に渡すリンク<input className="mt-1 w-full border border-[#555] bg-[#171717] p-2" value={link} readOnly onFocus={e=>e.currentTarget.select()} /></label>
    </div> : null}
  </section>;
}
