import type { Metadata } from "next";
import { ActivationForm } from "@/components/activation-form";

export const metadata: Metadata = { title:"初回パスワード設定", referrer:"no-referrer", robots:{index:false,follow:false} };
export default function ActivatePage() {
  return <main className="mx-auto max-w-lg px-4 py-12">
    <h1 className="text-2xl font-semibold">初回パスワード設定</h1>
    <p className="mt-2 text-sm">管理者から受け取ったログインIDに使うパスワードを、15文字以上で設定してください。</p>
    <ActivationForm />
  </main>;
}
