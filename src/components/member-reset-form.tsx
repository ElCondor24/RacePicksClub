"use client";

import { useActionState } from "react";
import { issueMemberResetAction } from "@/lib/invitation-actions";

export function MemberResetForm({groupId, memberId}: {groupId:string; memberId:string}) {
  const [state, submit, pending] = useActionState(issueMemberResetAction.bind(null, groupId, memberId), {});
  const link = state.token && typeof window !== "undefined" ? window.location.origin + "/reset-password#" + state.token : "";
  return <section className="mt-6 border border-[#444] p-4">
    <h2 className="font-semibold">パスワードを忘れた場合</h2>
    <p className="mt-2 text-sm">本人確認後、リンクを本人だけに渡してください。30分・1回限りです。再発行すると前のリンクは無効になります。</p>
    <form action={submit} className="mt-3">
      <button disabled={pending} className="border border-[#555] px-3 py-2">再設定リンクを発行</button>
    </form>
    {state.error ? <p role="alert" className="mt-3 text-[#e28d97]">{state.error}</p> : null}
    {link && !pending ? <label className="mt-3 block">本人に渡す再設定リンク
      <input className="mt-1 w-full border border-[#555] bg-[#171717] p-2" value={link} readOnly onFocus={e=>e.currentTarget.select()} />
    </label> : null}
  </section>;
}
