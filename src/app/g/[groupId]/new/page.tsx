import { requireGroupPage } from "@/lib/group-access";
import Link from "next/link";
import { notFound } from "next/navigation";
import { createRaceAction } from "@/lib/actions";
import { NewRaceForm } from "@/components/new-race-form";
import { getGroup, listGroupMembers } from "@/lib/db";

export const dynamic = "force-dynamic";

export default async function NewRacePage({
  params,
}: {
  params: Promise<{ groupId: string }>;
}) {
  const { groupId } = await params;
  await requireGroupPage(groupId, true);
  const group = await getGroup(groupId);
  if (!group) notFound();
  const members = await listGroupMembers(groupId, false);

  return (
    <main className="mx-auto max-w-5xl px-4 py-10">
      <Link href={`/g/${groupId}`} className="text-sm text-[#9a948a]">
        ← トップ
      </Link>
      <h1 className="mt-4 text-3xl font-semibold">新しいレースを作成</h1>
      <p className="mt-2 text-sm text-[#9a948a]">
        CSVでレース情報と出馬表を取り込み、別タブで参加メンバーと予想のルールを決めます。
      </p>
      <NewRaceForm members={members} submitRaceAction={createRaceAction.bind(null, groupId)} />
    </main>
  );
}
