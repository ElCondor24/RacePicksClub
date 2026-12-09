import type { Metadata } from "next";
import { ActivationForm } from "@/components/activation-form";

export const metadata: Metadata = { title:"パスワード再設定", referrer:"no-referrer", robots:{index:false,follow:false} };

export default function ResetPasswordPage() {
  return <main className="mx-auto max-w-lg px-4 py-12">
    <h1 className="text-2xl font-semibold">パスワード再設定</h1>
    <p className="mt-2 text-sm">新しいパスワードを15文字以上で設定してください。設定すると以前のパスワードとログイン状態は無効になります。</p>
    <ActivationForm reset />
  </main>;
}
