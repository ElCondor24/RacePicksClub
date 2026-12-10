import { requireGroupPage } from "@/lib/group-access";
import Link from "next/link";
import { notFound } from "next/navigation";
import { PurchaseForms } from "@/components/purchase-forms";
import { addManualTicketsAction, removeManualTicketAction, saveAutoBudgetAction, switchToManualPurchaseAction } from "@/lib/purchase-actions";
import { DeadlineBadge } from "@/components/deadline-badge";
import { getRace } from "@/lib/db";
import { formatJstTime, isBeforeDeadline } from "@/lib/deadline";
import { raceHeadline } from "@/lib/format";
import { getSelectedMemberId } from "@/lib/session";
import { formatCombo, formatPt, ticketLabel } from "@/lib/tickets";
import type { Ticket } from "@/lib/types";

export const dynamic = "force-dynamic";

export default async function PredictPage({
  params,
}: {
  params: Promise<{ groupId: string; raceId: string }>;
}) {
  const { groupId, raceId } = await params;
  const access = await requireGroupPage(groupId);
  const bundle = await getRace(groupId, raceId);
  if (!bundle) notFound();
  const { race, members, picks, tickets } = bundle;

  const selectedMemberId = access.mode === "login_required" ? access.memberId : await getSelectedMemberId(groupId);
  const me = members.find((m) => m.id === selectedMemberId) ?? null;
  const open = isBeforeDeadline(race.startAtMs) && !race.archived && race.settledAt === null;

  const mine = me ? tickets.filter((t) => t.memberId === me.id) : [];
  const myMarks = picks.find((pick) => pick.memberId === me?.id)?.marks ?? {};

  return (
    <main className="mx-auto max-w-4xl px-4 py-10">
      <Link href={`/g/${groupId}/r/${raceId}`} className="text-sm text-[#9a948a]">
        ← レースに戻る
      </Link>
      <div className="mt-4 flex flex-wrap items-center justify-between gap-3">
        <h1 className="text-2xl font-semibold">買い目を設定する</h1>
        <DeadlineBadge startAtMs={race.startAtMs} withTime />
      </div>
      <p className="mt-2 text-sm text-[#9a948a]">{raceHeadline(race)}</p>

      <div className="mt-8">
        {!me ? (
          <p className="border border-dashed border-[#333] p-4 text-sm text-[#9a948a]">
            レース画面の「入力する人」で自分を選んでから、もう一度開いてください。
          </p>
        ) : !open ? (
          <p className="border border-dashed border-[#333] p-4 text-sm text-[#9a948a]">
            {race.settledAt !== null
              ? "このレースは確定済みです。"
              : race.startAtMs === null
                ? "このレースは発走時刻が未設定のため予想できません。"
                : "締切を過ぎているため予想できません。"}
          </p>
        ) : (
          <PurchaseForms
            groupId={groupId} race={race} member={me} marks={myMarks} tickets={mine}
            addAction={addManualTicketsAction} removeAction={removeManualTicketAction}
            saveBudgetAction={saveAutoBudgetAction} switchPurchaseAction={switchToManualPurchaseAction}
          />
        )}
      </div>

      {me && mine.length > 0 && (!open || me.purchaseMode === "auto") ? <OwnTickets tickets={mine} /> : null}
    </main>
  );
}

function OwnTickets({ tickets }: { tickets: Ticket[] }) {
  const batches = new Map<string, Ticket[]>();
  for (const ticket of tickets) {
    const list = batches.get(ticket.batchId) ?? [];
    list.push(ticket);
    batches.set(ticket.batchId, list);
  }
  const rows = [...batches.values()].sort((a, b) => a[0].createdAt - b[0].createdAt);

  return (
    <section className="mt-6 border border-[#333] bg-[#1c1c1c] p-4">
      <h2 className="mb-3 text-xs tracking-[0.16em] text-[#6d675e]">登録済みの買い目</h2>
      <div className="overflow-x-auto">
        <table className="w-full min-w-[560px] border-collapse text-xs">
          <thead>
            <tr className="text-left text-[#6d675e]">
              <th className="py-1 pr-2 font-normal">確定時刻</th>
              <th className="py-1 pr-2 font-normal">券種</th>
              <th className="py-1 pr-2 font-normal">組み合わせ</th>
              <th className="py-1 pr-2 text-right font-normal">点</th>
              <th className="py-1 pr-2 text-right font-normal">PT/点</th>
              <th className="py-1 text-right font-normal">予想PT</th>
            </tr>
          </thead>
          <tbody>
            {rows.map((batch) => {
              const head = batch[0];
              const combos = batch.map((t) => formatCombo(t.ticketType, t.combo));
              const shown = combos.slice(0, 4).join(" / ");
              return (
                <tr key={head.batchId} className="border-t border-[#2a2a2a]">
                  <td className="py-1.5 pr-2 tabular-nums text-[#9a948a]">
                    {formatJstTime(head.createdAt)}
                  </td>
                  <td className="py-1.5 pr-2 text-[#c8c2b8]">{ticketLabel(head.ticketType)}</td>
                  <td className="py-1.5 pr-2 tabular-nums">
                    {shown}
                    {combos.length > 4 ? ` ほか${combos.length - 4}点` : ""}
                  </td>
                  <td className="py-1.5 pr-2 text-right tabular-nums">{batch.length}</td>
                  <td className="py-1.5 pr-2 text-right tabular-nums text-[#9a948a]">
                    {formatPt(head.betPt)}
                  </td>
                  <td className="py-1.5 text-right tabular-nums">
                    {formatPt(batch.reduce((sum, t) => sum + t.betPt, 0))}
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
    </section>
  );
}
