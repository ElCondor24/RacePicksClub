
import fs from "node:fs/promises";
import path from "node:path";
import { build } from "esbuild";
import postcss from "postcss";
import tailwindcss from "@tailwindcss/postcss";

const root = process.cwd();
const base = "/demo/race-creation";
const cssPath = path.join(root, "src/app/globals.css");
const css = await postcss([tailwindcss({ base: root, optimize: true })]).process(await fs.readFile(cssPath, "utf8"), { from: cssPath });
const app = await build({
  stdin: {contents: `import { createRoot } from "react-dom/client";
import { BrowserRaceDemo } from "./src/components/browser-race-demo";
import React from "react";
createRoot(document.getElementById("practice")).render(<BrowserRaceDemo />);`,
    loader:"tsx", resolveDir:root, sourcefile:"demo-client.tsx"},
  jsx:"automatic", bundle:true, platform:"browser", minify:true, write:false, format:"esm",
  define:{"process.env.NODE_ENV":'"production"'},
});
const html = `<!doctype html><html lang="ja"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><meta name="robots" content="noindex,nofollow"><title>レース作成を体験する | Race Picks Club</title><link rel="stylesheet" href="${base}/assets/style.css"></head><body><main class="mx-auto max-w-5xl px-4 py-10"><a href="/g/qiita-demo" class="text-sm text-[#9a948a]">← 共有デモに戻る</a><h1 class="mt-4 text-3xl font-semibold">レース作成を体験する</h1><p class="mt-2 text-sm text-[#c8c2b8]">CSV・参加メンバー・予想ルールを選んで、レースを作れます。入力はこのブラウザーだけに保存され、共有デモやサーバーのDBには送られません。個人情報は入力しないでください。</p><p class="mt-2 text-sm text-[#c8c2b8]">1日3件まで。毎朝03:00（日本時間）以降は前日のレースは表示されません。作ったレースで印・コメントと仮想買い目を試せます。結果確定や実際の馬券購入はできません。</p><div id="practice"><p>体験スペースを読み込み中…</p></div><noscript>レース作成を体験するにはJavaScriptを有効にしてください。</noscript></main><script type="module" src="${base}/assets/app.js"></script></body></html>`;
const routes = {
  [base]: ["text/html; charset=utf-8", html],
  [base + "/"]: ["text/html; charset=utf-8", html],
  [base + "/assets/app.js"]: ["text/javascript; charset=utf-8", app.outputFiles[0].text],
  [base + "/assets/style.css"]: ["text/css; charset=utf-8", css.css],
};
const source = `const site = new Map(Object.entries(${JSON.stringify(routes)}));
const h = {"Cache-Control":"no-store","X-Content-Type-Options":"nosniff","X-Frame-Options":"DENY","Referrer-Policy":"no-referrer","X-Robots-Tag":"noindex, nofollow","Content-Security-Policy":"default-src 'none';script-src 'self';style-src 'self';img-src 'self' data:;connect-src 'none';form-action 'none';frame-ancestors 'none';base-uri 'none'"};
export default { fetch(req) {
  if (req.method !== "GET" && req.method !== "HEAD") return new Response(null,{status:405,headers:{...h,Allow:"GET, HEAD"}});
  const entry = site.get(new URL(req.url).pathname);
  if (!entry) return new Response(null,{status:404,headers:h});
  return new Response(req.method==="HEAD"?null:entry[1],{headers:{...h,"Content-Type":entry[0]}});
} };`;
await fs.mkdir(".demo-practice", {recursive:true});
await fs.writeFile(".demo-practice/worker.mjs", source, "utf8");
