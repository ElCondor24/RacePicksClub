import Link from "next/link";
import { getLoginAccount, listMemberGroups } from "@/lib/group-access";
import { logoutAction } from "@/lib/login-actions";
import { CreateGroupForm } from "@/components/create-group-form";
import { APP_NAME } from "@/lib/brand";

export const dynamic = "force-dynamic";

export default async function HomePage() {
  const account = await getLoginAccount();
  const memberships = account ? await listMemberGroups(account.id) : [];
  return (
    <main className="mx-auto max-w-lg px-4 py-16">
      <p className="text-xs tracking-[0.25em] text-[#c45c6a]">競馬予想クラブ</p>
      <h1 className="mt-2 text-4xl font-semibold">{APP_NAME}</h1>
      <p className="mt-3 text-sm text-[#9a948a]">
        特定レースの出馬表に印をつけ、コメントを残して見比べます。印に応じて仮想ポイントで自動購入します。グループのURLを共有して使えます。
      </p>
      {account ? (
        <>
          {account.can_create_groups === 1 ? <CreateGroupForm /> : null}
          <section className="mt-8" aria-label="参加グループ">
            <h2 className="font-semibold">参加グループ</h2>
            {memberships.length > 0 ? (
              <ul className="mt-2 space-y-2">
                {memberships.map(({id}) => <li key={id}><Link className="underline" href={`/g/${id}`}>グループ {id}</Link></li>)}
              </ul>
            ) : <p className="mt-2 text-sm">参加しているグループはありません。管理者にご確認ください。</p>}
          </section>
          <form action={logoutAction}><button className="mt-4 text-sm underline" type="submit">ログアウト</button></form>
        </>
      ) : (
        <Link href="/login" className="mt-8 inline-block bg-[#9b1c2c] px-4 py-3 text-sm">ログイン</Link>
      )}
    </main>
  );
}
