"use client";

import { useActionState, useEffect, useRef, useState } from "react";
import { activateInvitationAction, resetPasswordAction } from "@/lib/invitation-actions";

export function ActivationForm({reset=false}: {reset?:boolean}) {
  const [state, submit, pending] = useActionState(reset ? resetPasswordAction : activateInvitationAction,{});
  const [token,setToken] = useState<string|null>(null);
  const captured = useRef(false);
  useEffect(()=>{
    // Preserve the captured token if React runs this effect again in development.
    if (captured.current) return;
    captured.current = true;
    const raw=window.location.hash.slice(1);
    if (window.location.hash) window.history.replaceState(null,"",window.location.pathname);
    setToken(/^[0-9a-f]{64}$/.test(raw) ? raw : "");
  },[]);
  if (token===null) return <p>{reset ? "再設定" : "招待"}リンクを確認しています。</p>;
  if (!token) return <p>発行者から届いた{reset ? "再設定" : "招待"}リンクを開いてください。</p>;
  const style="mt-1 block w-full border border-[#555] bg-[#171717] p-2";
  return <form action={submit} className="mt-6 space-y-4">
    <input type="hidden" name="invite" value={token} />
    <label className="block">新しいパスワード<input className={style} type="password" name="password" minLength={15} maxLength={128} autoComplete="new-password" required /></label>
    <label className="block">パスワードの確認<input className={style} type="password" name="confirmation" minLength={15} maxLength={128} autoComplete="new-password" required /></label>
    {state.error ? <p role="alert" className="text-[#e28d97]">{state.error}</p> : null}
    <button disabled={pending} className="bg-[#9b1c2c] px-4 py-2">パスワードを設定</button>
  </form>;
}
