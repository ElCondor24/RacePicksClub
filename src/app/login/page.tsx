import Link from "next/link";
import { LoginForm } from "@/components/login-form";

export const dynamic = "force-dynamic";

export default async function LoginPage({ searchParams }: { searchParams: Promise<{ group?: string; reset?: string }> }) {
  const { group, reset } = await searchParams;
  const target = typeof group === "string" && /^[a-zA-Z0-9_-]{1,64}$/.test(group) ? group : "";
  return (
    <main className="mx-auto max-w-lg px-4 py-16">
      <Link href="/" className="text-sm text-[#9a948a]">← トップ</Link>
      <h1 className="mt-5 text-3xl font-semibold">ログイン</h1>
      <p className="mt-3 text-sm text-[#c8c2b8]">グループの管理者から受け取ったIDと、自分で設定したパスワードでログインしてください。発行済みのパスワードも引き続き使えます。</p>
      {reset === "1" ? <p role="status" className="mt-3 text-sm">新しいパスワードでログインしてください。</p> : null}
      <LoginForm group={target} />
      <details className="mt-6 border-t border-[#444] pt-3 text-sm"><summary>ログインID・パスワードを忘れた方</summary>
        <p className="mt-2">IDを忘れた場合も、パスワードの再設定が必要な場合も、まずはグループ管理者にご連絡ください。パスワードは表示できません。</p>
      </details>
    </main>
  );
}
