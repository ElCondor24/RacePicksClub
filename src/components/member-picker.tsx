"use client";

import { useEffect, useState, useTransition } from "react";
import { selectMemberAction } from "@/lib/actions";
import type { Member } from "@/lib/types";

/**
 * 誰として入力するかを選ぶ。認証ではなく Cookie に覚えるだけ。
 */
export function MemberPicker({
  groupId,
  members,
  selectedMemberId,
  note,
}: {
  groupId: string;
  members: Member[];
  selectedMemberId: string | null;
  note?: string;
}) {
  const [value, setValue] = useState(selectedMemberId ?? "");
  const [pending, start] = useTransition();

  useEffect(() => {
    setValue(selectedMemberId ?? "");
  }, [selectedMemberId]);

  const selected = members.find((m) => m.id === value) ?? null;

  return (
    <section className="border border-[#333] bg-[#1c1c1c] p-4">
      <label className="block text-sm">
        <span className="mb-1 block text-[#9a948a]">入力する人</span>
        <select
          value={value}
          disabled={pending}
          onChange={(e) => {
            const next = e.target.value;
            setValue(next);
            start(() => selectMemberAction(groupId, next));
          }}
          className="border border-[#333] bg-[#111] px-2 py-2 text-[#f2eee6]"
        >
          <option value="">選択してください</option>
          {members.map((m) => (
            <option key={m.id} value={m.id}>
              {m.name}
            </option>
          ))}
        </select>
      </label>
      <p className="mt-2 text-sm text-[#9a948a]">
        {selected
          ? note ?? `${selected.name} として入力できます。「選択してください」に戻すと入力をやめます。`
          : "名前を選ぶと入力できるようになります。"}
      </p>
    </section>
  );
}
