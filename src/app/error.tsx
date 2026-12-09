"use client";

export default function ErrorPage({
  error,
  reset,
}: {
  error: Error & { digest?: string };
  reset: () => void;
}) {
  const hidden = /server components render/i.test(error.message);
  return (
    <main className="mx-auto max-w-lg px-4 py-16">
      <h1 className="text-3xl font-semibold">うまく保存できませんでした</h1>
      <p className="mt-3 text-[#9a948a]">
        {hidden
          ? "データベースの準備に失敗した可能性があります。少し待ってからもう一度試してください。"
          : error.message || "もう一度試してください。"}
      </p>
      <button type="button" onClick={reset} className="mt-6 bg-[#9b1c2c] px-4 py-2 text-sm">
        戻る
      </button>
    </main>
  );
}
