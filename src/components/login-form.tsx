"use client";

import { useActionState } from "react";
import { loginAction, type LoginState } from "@/lib/login-actions";

const initialState: LoginState = {};
const inputStyle = "mt-2 w-full border border-[#555] bg-[#171717] px-3 py-2";

export function LoginForm({ group }: { group: string }) {
  const [state, action, pending] = useActionState(loginAction.bind(null, group), initialState);
  return (
    <form action={action} className="mt-6">
      {state.error ? <p role="alert" className="mb-3 text-sm text-[#e28d97]">{state.error}</p> : null}
      <label className="block">ログインID
        <input className={inputStyle} name="loginId" maxLength={48} autoComplete="username"
          autoCapitalize="none" spellCheck={false} required />
      </label>
      <label className="mt-4 block">パスワード
        <input className={inputStyle} type="password" name="password" maxLength={256}
          autoComplete="current-password" required />
      </label>
      <label className="mt-4 block text-sm">
        <input type="checkbox" name="remember" className="mr-2" />このブラウザでログインを保持する（最大30日）
      </label>
      <button type="submit" disabled={pending} className="mt-4 block bg-[#9b1c2c] px-4 py-2 text-[#f2eee6] disabled:opacity-50">
        ログイン
      </button>
    </form>
  );
}
