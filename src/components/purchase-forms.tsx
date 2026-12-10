"use client";

import { useActionState } from "react";
import type { addManualTicketsAction, removeManualTicketAction, saveAutoBudgetAction, switchToManualPurchaseAction, PurchaseActionState } from "@/lib/purchase-actions";
import { formatPt, parseCombo, ticketLabel, ticketSpec } from "@/lib/tickets";
import type { Member, RaceDetail, Ticket } from "@/lib/types";
import { TicketBuilder } from "./ticket-builder";

const inputClass = "w-full border border-[#555] bg-[#1c1c1c] px-3 py-2 text-sm";
const buttonClass = "border border-[#666] px-3 py-2 text-sm disabled:opacity-50";

function Notice({ state }: { state: PurchaseActionState }) {
  if (state.error) return <p role="alert" className="text-sm text-[#f099a2]">{state.error}</p>;
  if (state.saved) return <p role="status" className="text-sm text-[#c8c2b8]">保存しました。</p>;
  return null;
}

export function PurchaseForms({ groupId, race, member, marks, tickets, addAction, removeAction, saveBudgetAction, switchPurchaseAction }: {
  groupId: string;
  race: RaceDetail;
  member: Member;
  marks: Record<string, string>;
  tickets: Ticket[];
  addAction: typeof addManualTicketsAction;
  removeAction: typeof removeManualTicketAction;
  saveBudgetAction: typeof saveAutoBudgetAction;
  switchPurchaseAction: typeof switchToManualPurchaseAction;
}) {
  const raceId = race.id;
  const [switchState, switchAction, switching] = useActionState(switchPurchaseAction.bind(null, groupId, raceId), {});
  const [budgetState, budgetAction, savingBudget] = useActionState(saveBudgetAction.bind(null, groupId, raceId), {});
  const { grantPt, ptStep } = race;
  const autoLimitPt = Math.floor(member.purchaseLimitPt / ptStep) * ptStep;
  const suggestedPt = Math.min(Math.floor(grantPt / ptStep) * ptStep, autoLimitPt);
  const usedPt = tickets.reduce((sum, item) => sum + item.betPt, 0);
  const horseLabel = (num: number) => {
    const horse = race.horses.find((h) => h.num === num);
    const mark = marks[String(num)];
    return `${num}番 ${horse?.name ?? "名前不明"}${mark ? " " + mark : ""}`;
  };

  if (member.purchaseMode === "manual") {
    return (
      <div className="space-y-5">
        <h2 className="font-semibold">買い目の方式：手動</h2>
        <TicketBuilder groupId={groupId} race={race} marks={marks} memberName={member.name}
          carryPt={member.carryPt} usedBetPt={usedPt} remainingPt={member.remainingPt}
          addAction={addAction} ownedKeys={tickets.map((ticket) => `${ticket.ticketType}:${ticket.combo}`)} />
        {tickets.length ? (
          <section className="space-y-2 border border-[#444] p-4">
            <h2 className="font-semibold">登録済みの買い目</h2>
            <ul className="space-y-2">
              {tickets.map((ticket) => (
                <li key={ticket.id} className="flex flex-wrap items-center justify-between gap-2 border-t border-[#444] pt-2 text-sm">
                  <span>{ticketLabel(ticket.ticketType)}：{parseCombo(ticket.combo).map(horseLabel).join(ticketSpec(ticket.ticketType).ordered ? " → " : " ／ ")}・{formatPt(ticket.betPt)} PT</span>
                  <RemoveTicket groupId={groupId} raceId={raceId} ticketId={ticket.id} removeAction={removeAction} />
                </li>
              ))}
            </ul>
          </section>
        ) : null}
      </div>
    );
  }

  return (
    <div className="space-y-5">
      <section className="space-y-3 border border-[#444] p-4">
        <h2 className="font-semibold">買い目の方式：自動</h2>
        <form action={switchAction} className="space-y-2">
          <p className="text-sm text-[#c8c2b8]">手動にすると、このレースでは自動に戻せません。登録済みの買い目は残ります。</p>
          <button disabled={switching} className={buttonClass}>このレースだけ手動にする</button>
          <Notice state={switchState} />
        </form>
      </section>
      <section className="space-y-3 border border-[#444] p-4">
        <h2 className="font-semibold">自動配分の投入PT</h2>
        <p className="text-sm text-[#c8c2b8]">
          今回の付与 {formatPt(grantPt)} PT・持ち越しを含む上限 {formatPt(autoLimitPt)} PT・登録済み {formatPt(usedPt)} PT
        </p>
        <form key={member.autoBudgetPt ?? "grant-default"} action={budgetAction} className="space-y-3">
          <label className="block space-y-1 text-sm">投入PT（このレースだけ）
            <input className={inputClass} type="number" name="autoBudgetPt" min={ptStep}
              max={autoLimitPt} step={ptStep} defaultValue={member.autoBudgetPt ?? ""}
              placeholder={String(suggestedPt)} aria-describedby="auto-budget-help" />
          </label>
          <p id="auto-budget-help" className="text-sm text-[#c8c2b8]">
            空欄なら付与PTを基準にします。保存すると今の印で買い目を更新します。
            相手不足や端数があると、実際の使用PTは指定額を下回ります。
          </p>
          <button disabled={savingBudget} className={buttonClass}>投入PTを保存して自動配分</button>
        </form>
        <Notice state={budgetState} />
      </section>
    </div>
  );
}

function RemoveTicket({ groupId, raceId, ticketId, removeAction }: { groupId: string; raceId: string; ticketId: string; removeAction: typeof removeManualTicketAction }) {
  const [state, action, removing] = useActionState(removeAction.bind(null, groupId, raceId), {});
  return <form action={action}>
    <input type="hidden" name="ticketId" value={ticketId} />
    <button className={buttonClass} disabled={removing}>取り消す</button>
    <Notice state={state} />
  </form>;
}
