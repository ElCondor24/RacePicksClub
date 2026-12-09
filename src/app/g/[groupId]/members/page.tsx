import { requireGroupPage } from "@/lib/group-access";
import Link from "next/link";
import { notFound } from "next/navigation";
import { MembersManager } from "@/components/members-manager";
import { getGroup } from "@/lib/db";

export const dynamic = "force-dynamic";

export default async function MembersPage({
  params,
}: {
  params: Promise<{ groupId: string }>;
}) {
  const { groupId } = await params;
  const access = await requireGroupPage(groupId, true);
  const group = await getGroup(groupId);
  if (!group) notFound();

  return (
    <main className="mx-auto max-w-3xl px-4 py-10">
      <Link href={`/g/${groupId}`} className="text-sm text-[#9a948a]">
        ← トップ
      </Link>
      <h1 className="mt-4 text-3xl font-semibold">メンバー</h1>
      <p className="mt-2 text-sm text-[#9a948a]">
        グループ共通のメンバーです。レースを作るときに、ここから今回の参加者を選びます。
      </p>
      <div className="mt-8">
        <MembersManager groupId={groupId} totals={group.totals} canManageLogin={access.mode === "login_required"} />
      </div>
    </main>
  );
}
