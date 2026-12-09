import {readFileSync} from 'node:fs';
const config=JSON.parse(readFileSync(new URL('../wrangler.jsonc',import.meta.url),'utf8'));
const id=config.d1_databases[0].database_id;
if(id==='00000000-0000-0000-0000-000000000000'||!id){
 console.error('本番D1が未設定です。既存のD1を使う場合は、そのdatabase_idをwrangler.jsoncに設定してください。Cloudflareの自動デプロイでは、ビルド変数 CLOUDFLARE_D1_DATABASE_ID を設定してください。');
 process.exit(1);
}
