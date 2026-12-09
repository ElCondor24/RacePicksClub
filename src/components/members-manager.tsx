"use client";

import Link from "next/link";
import { useActionState, useState, useTransition } from "react";
import { addMemberAction, renameMemberAction, setMemberActiveAction } from "@/lib/actions";
import { formatPt } from "@/lib/tickets";
import type { MemberTotal } from "@/lib/types";

function MemberRow({ groupId, total, canManageLogin }: { groupId: string; total: MemberTotal; canManageLogin:boolean }) {
  const { member } = total;
  const [name, setName] = useState(member.name);
  const [error, setError] = useState<string | undefined>();
  const [pending, start] = useTransition();

  const dirty = name.trim() !== member.name;

  return (
    <tr className={`border-t border-[#2a2a2a] ${member.active ? "" : "opacity-55"}`}>
      <td className="py-2 pr-2">
        <div className="flex flex-wrap items-center gap-2">
          <input
            value={name}
            onChange={(e) => {
              setName(e.target.value);
              setError(undefined);
            }}
            className="w-32 border border-[#333] bg-[#111] px-2 py-1 text-sm outline-none focus:border-[#888]"
          />
          {dirty ? (
            <button
              type="button"
              disabled={pending}
              onClick={() =>
                start(async () => {
                  const result = await renameMemberAction(groupId, member.id, name);
                  setError(result.error);
                })
              }
              className="border border-[#444] px-2 py-1 text-xs"
            >
              保存
            </button>
          ) : null}
        </div>
        {error ? <p className="mt-1 text-xs text-[#e0616e]">{error}</p> : null}
      </td>
      <td className="py-2 pr-2 text-right tabular-nums">{total.races}</td>
      <td className="py-2 pr-2 text-right tabular-nums text-[#c9a227]">
        {formatPt(total.balancePt)}
      </td>
      <td className="py-2 pr-2 text-[#9a948a]">{member.active ? "現役" : "引退"}</td>
      <td className="py-2 text-right">
        <button
          type="button"
          disabled={pending}
          onClick={() => start(() => setMemberActiveAction(groupId, member.id, !member.active).then(() => {}))}
          className="text-xs text-[#9a948a] underline-offset-2 hover:underline"
        >
          {member.active ? "引退にする" : "戻す"}
        </button>
        <Link
          href={`/g/${groupId}/m/${member.id}`}
          className="ml-3 text-xs text-[#9a948a] underline-offset-2 hover:underline"
        >
          スコア詳細
        </Link>
        {canManageLogin ? <Link href={`/g/${groupId}/members/${member.id}`} className="ml-3 text-xs underline-offset-2 hover:underline" aria-label={`${member.name}のメンバー管理`}>メンバー管理</Link> : null}
      </td>
    </tr>
  );
}

export function MembersManager({
  groupId,
  totals,
  canManageLogin,
}: {
  groupId: string;
  totals: MemberTotal[];
  canManageLogin: boolean;
}) {
  const [state, formAction, pending] = useActionState(
    addMemberAction.bind(null, groupId),
    {} as { error?: string },
  );

  const ordered = [...totals].sort(
    (a, b) =>
      Number(b.member.active) - Number(a.member.active) ||
      a.member.sortOrder - b.member.sortOrder,
  );

  return (
    <section className="border border-[#333] bg-[#1c1c1c] p-4">
      <div className="overflow-x-auto">
        <table className="w-full min-w-[520px] border-collapse text-sm">
          <thead>
            <tr className="text-left text-xs text-[#6d675e]">
              <th className="py-1 pr-2 font-normal">名前</th>
              <th className="py-1 pr-2 text-right font-normal">参加R</th>
              <th className="py-1 pr-2 text-right font-normal">所持PT</th>
              <th className="py-1 pr-2 font-normal">状態</th>
              <th />
            </tr>
          </thead>
          <tbody>
            {ordered.map((total) => (
              <MemberRow key={total.member.id} groupId={groupId} total={total} canManageLogin={canManageLogin} />
            ))}
          </tbody>
        </table>
      </div>

      {ordered.length === 0 ? (
        <p className="py-4 text-sm text-[#9a948a]">まだメンバーがいません。下から追加してください。</p>
      ) : null}

      <form action={formAction} className="mt-4 flex flex-wrap gap-2">
        <input
          name="name"
          placeholder="名前を追加"
          className="max-w-[14rem] flex-1 border border-[#333] bg-[#111] px-3 py-2 text-sm outline-none focus:border-[#888]"
        />
        <button type="submit" disabled={pending} className="border border-[#444] px-3 py-2 text-sm">
          追加
        </button>
      </form>
      {state?.error ? <p className="mt-2 text-sm text-[#e0616e]">{state.error}</p> : null}

      <p className="mt-3 text-xs text-[#6d675e]">
        引退にしても過去のスコアは残ります。新しいレースの参加者候補に出てこなくなるだけです。
        名前を変えても所持PTはつながったままです。
      </p>
    </section>
  );
}
