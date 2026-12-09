import Link from "next/link";
import { TICKET_SPECS, formatCombo, formatPt, gainForTicket, ticketLabel } from "@/lib/tickets";
import type { Member, RaceDetail, RaceScore, Ticket } from "@/lib/types";

const TYPE_ORDER = new Map(TICKET_SPECS.map((spec, index) => [spec.type, index]));

function MemberTickets({
  groupId,
  race,
  member,
  tickets,
  score,
  highlight,
}: {
  groupId: string;
  race: RaceDetail;
  member: Member;
  tickets: Ticket[];
  score: RaceScore | undefined;
  highlight: boolean;
}) {
  const settled = race.settledAt !== null && race.gains !== null;
  const betPt = tickets.reduce((sum, t) => sum + t.betPt, 0);

  if (tickets.length === 0) {
    return (
      <div className="border border-dashed border-[#333] p-3 text-sm text-[#6d675e]">
        <div className="flex items-center justify-between">
          <span className="font-medium">{member.name}</span>
          <span className="text-xs">未登録</span>
        </div>
      </div>
    );
  }

  const sorted = [...tickets].sort((a, b) => {
    const order = (TYPE_ORDER.get(a.ticketType) ?? 99) - (TYPE_ORDER.get(b.ticketType) ?? 99);
    return order !== 0 ? order : a.combo.localeCompare(b.combo, "en", { numeric: true });
  });

  const rows = sorted.map((ticket) => ({
    ticket,
    gain: settled && race.gains ? gainForTicket(race.gains, ticket.ticketType, ticket.combo, ticket.betPt) : 0,
  }));
  const body = (
    <table className="mt-2 w-full border-collapse text-xs">
      <thead>
        <tr className="text-left text-[#6d675e]">
          <th className="py-1 pr-2 font-normal">券種</th>
          <th className="py-1 pr-2 font-normal">組み合わせ</th>
          <th className="py-1 pr-2 text-right font-normal">予想PT</th>
          {settled ? <th className="py-1 text-right font-normal">取得PT</th> : null}
        </tr>
      </thead>
      <tbody>
        {rows.map(({ ticket, gain }) => (
          <tr
            key={ticket.id}
            className={`border-t border-[#2a2a2a] ${gain > 0 ? "bg-[rgba(201,162,39,0.16)]" : ""}`}
          >
            <td className="py-1 pr-2 text-[#c8c2b8]">{ticketLabel(ticket.ticketType)}</td>
            <td className="py-1 pr-2 tabular-nums">{formatCombo(ticket.ticketType, ticket.combo)}</td>
            <td className="py-1 pr-2 text-right tabular-nums text-[#9a948a]">{formatPt(ticket.betPt)}</td>
            {settled ? (
              <td className="py-1 text-right tabular-nums">
                {gain > 0 ? <span className="text-[#c9a227]">{formatPt(gain)}</span> : "—"}
              </td>
            ) : null}
          </tr>
        ))}
      </tbody>
    </table>
  );

  return (
    <div className={`border p-3 ${highlight ? "border-[#9b1c2c] bg-[#221c1c]" : "border-[#333]"}`}>
      <div className="flex flex-wrap items-baseline justify-between gap-2">
        <Link href={`/g/${groupId}/m/${member.id}`} className="text-sm font-medium underline-offset-2 hover:underline">
          {member.name}
        </Link>
        <span className="text-xs tabular-nums text-[#9a948a]">
          {tickets.length}点 / {formatPt(betPt)}PT
        </span>
      </div>
      {score ? (
        <div className="mt-1 text-xs tabular-nums text-[#9a948a]">
          的中 {score.hitCount}点　持ち越し {formatPt(score.carryPt)} + 付与 {formatPt(score.grantPt)} − 予想{" "}
          {formatPt(score.betPt)} + 取得 {formatPt(score.gainPt)} = 合計{" "}
          <strong className="text-[#c9a227]">{formatPt(score.totalPt)}PT</strong>
        </div>
      ) : null}
      {rows.length > 12 ? (
        <details className="mt-1">
          <summary className="cursor-pointer text-xs text-[#9a948a]">
            {rows.length}点の内訳を見る
          </summary>
          {body}
        </details>
      ) : (
        body
      )}
    </div>
  );
}

export function TicketList({
  groupId,
  race,
  members,
  tickets,
  scores,
  selectedMemberId,
}: {
  groupId: string;
  race: RaceDetail;
  members: Member[];
  tickets: Ticket[];
  scores: RaceScore[];
  selectedMemberId: string | null;
}) {
  const byMember = new Map<string, Ticket[]>();
  for (const member of members) byMember.set(member.id, []);
  for (const ticket of tickets) {
    const list = byMember.get(ticket.memberId);
    if (list) list.push(ticket);
  }
  const scoreByMember = new Map(scores.map((score) => [score.memberId, score]));

  return (
    <section className="border border-[#333] bg-[#1c1c1c] p-4">
      <div className="mb-3 flex flex-wrap items-baseline justify-between gap-2">
        <h2 className="text-sm tracking-wide text-[#9a948a]">全員の予想</h2>
        <span className="text-xs text-[#6d675e]">予想した時点で全員に見えます</span>
      </div>
      <div className="grid gap-3 md:grid-cols-2">
        {members.map((member) => (
          <MemberTickets
            key={member.id}
            groupId={groupId}
            race={race}
            member={member}
            tickets={byMember.get(member.id) ?? []}
            score={scoreByMember.get(member.id)}
            highlight={member.id === selectedMemberId}
          />
        ))}
      </div>
    </section>
  );
}
