import Link from "next/link";
import { BrowserRaceDemo } from "@/components/browser-race-demo";

export default function RaceCreationDemoPage() {
  return (
    <main className="mx-auto max-w-5xl px-4 py-10">
      <Link href="/g/qiita-demo" className="text-sm text-[#9a948a]">← 共有デモに戻る</Link>
      <h1 className="mt-4 text-3xl font-semibold">レース作成を体験する</h1>
      <p className="mt-2 text-sm text-[#c8c2b8]">
        CSV・参加メンバー・予想ルールを選んで、レースを作れます。入力はこのブラウザーだけに保存され、共有デモやサーバーのDBには送られません。個人情報は入力しないでください。
      </p>
      <p className="mt-2 text-sm text-[#c8c2b8]">1日3件まで。毎朝03:00（日本時間）以降は前日のレースは表示されません。作ったレースで印・コメントと仮想買い目を試せます。結果確定や実際の馬券購入はできません。</p>
      <BrowserRaceDemo />
    </main>
  );
}
