import { requireGroupPage } from "@/lib/group-access";
import Link from "next/link";
import { notFound, redirect } from "next/navigation";
import { ResultForm } from "@/components/result-form";
import { getRace } from "@/lib/db";
import { canRegisterResult } from "@/lib/deadline";
import { raceHeadline } from "@/lib/format";

export const dynamic = "force-dynamic";

export default async function ResultPage({
  params,
}: {
  params: Promise<{ groupId: string; raceId: string }>;
}) {
  const { groupId, raceId } = await params;
  await requireGroupPage(groupId, true);
  const bundle = await getRace(groupId, raceId);
  if (!bundle) notFound();
  const { race, members, tickets } = bundle;

  if (race.settledAt !== null || race.archived) redirect(`/g/${groupId}/r/${raceId}`);

  return (
    <main className="mx-auto max-w-5xl px-4 py-10">
      <Link href={`/g/${groupId}/r/${raceId}`} className="text-sm text-[#9a948a]">
        ← レースに戻る
      </Link>
      <h1 className="mt-4 text-2xl font-semibold">結果を登録</h1>
      <p className="mt-2 text-sm text-[#9a948a]">{raceHeadline(race)}</p>

      <div className="mt-8">
        {!canRegisterResult(race.startAtMs) ? (
          <p className="border border-dashed border-[#333] p-4 text-sm text-[#9a948a]">
            {race.startAtMs === null ? "発走時刻が未設定のレースは確定できません。" : "発走予定時刻以降に結果を登録できます。"}
          </p>
        ) : (
          <ResultForm groupId={groupId} race={race} members={members} tickets={tickets} />
        )}
      </div>
    </main>
  );
}
