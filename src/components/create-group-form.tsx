"use client";

import { useActionState } from "react";
import { createGroupAction } from "@/lib/actions";

/** 新規グループ作成を再開するときは true にする */
const ENABLE_CREATE_GROUP = true;

export function CreateGroupForm() {
  const [state, action, pending] = useActionState(createGroupAction, undefined);

  if (!ENABLE_CREATE_GROUP) {
    return null;
  }

  return (
    <form action={action} className="mt-10 space-y-3">
      <fieldset disabled={pending} className="space-y-2">
        <legend className="mb-2 text-sm font-semibold">グループのログイン設定</legend>
        <label className="flex cursor-pointer items-start gap-3 border border-[#444] px-3 py-2">
          <input type="radio" name="accessMode" value="login_required" defaultChecked required className="mt-1" />
          <span className="text-sm">
            <span className="block font-medium">ログイン必須</span>
            <span className="block text-[#b1aaa0]">登録されたメンバーだけが、自分のIDとパスワードで利用できます。</span>
          </span>
        </label>
        <label className="flex cursor-pointer items-start gap-3 border border-[#444] px-3 py-2">
          <input type="radio" name="accessMode" value="legacy_link" className="mt-1" />
          <span className="text-sm">
            <span className="block font-medium">ログイン不要</span>
            <span className="block text-[#b1aaa0]">従来方式です。共有URLを知っている人は、閲覧や編集ができます。</span>
          </span>
        </label>
      </fieldset>
      {state?.error ? <p role="alert" className="text-sm text-[#e28d97]">{state.error}</p> : null}
      <button
        type="submit"
        disabled={pending}
        className="w-full bg-[#9b1c2c] px-4 py-3 text-sm text-[#f2eee6] disabled:opacity-50"
      >
        {pending ? "作成中…" : "グループを作る"}
      </button>
    </form>
  );
}
