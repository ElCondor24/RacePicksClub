import {readFileSync, writeFileSync} from 'node:fs';
import {fileURLToPath} from 'node:url';
import {resolve} from 'node:path';

export function configure(source, databaseId) {
  const id = (databaseId || '').trim();
  if (!/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(id)
      || id === '00000000-0000-0000-0000-000000000000') {
    throw new Error('Cloudflareのビルド変数 CLOUDFLARE_D1_DATABASE_ID に、D1画面のデータベースIDを設定してください。');
  }
  const config = structuredClone(source);
  config.d1_databases[0].database_id = id;
  return config;
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  try {
    const root = new URL('../', import.meta.url);
    const source = JSON.parse(readFileSync(new URL('wrangler.jsonc', root), 'utf8'));
    const config = configure(source, process.env.CLOUDFLARE_D1_DATABASE_ID);
    writeFileSync(new URL('.cloudflare-build.json', root), JSON.stringify(config, null, 2) + '\n');
    console.log('Cloudflare UIのD1設定からデプロイ用構成を生成しました。');
  } catch (error) {
    console.error(error.message);
    process.exitCode = 1;
  }
}
