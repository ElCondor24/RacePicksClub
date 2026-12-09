# Cloudflare へのデプロイ

Race Picks Club は Next.js を OpenNext でビルドし、Cloudflare Workers で実行します。データは D1 に保存します。**まずは自分専用の空のD1で試す**のが安全です。公開デモや他のアプリのD1は使いません。

- [新しい環境を作る（CLI）](#新しい環境を作るcli)
- [デプロイ前のD1マイグレーション](#デプロイ前のd1マイグレーション)
- [最初のグループ作成者を準備する](#最初のグループ作成者を準備する)
- [既存環境の更新](#既存環境の更新)
- [GitHub連携を使う場合](#github連携を使う場合)
- [公開前の確認](#公開前の確認)

## 新しい環境を作る（CLI）

### 1. 専用のD1を作る

Node.js 22.12以上、Cloudflareアカウント、リポジトリのチェックアウトを用意し、リポジトリ直下で実行します。以下の名前は例です。自分のアカウントで重複しないものを使ってください。

```bash
npm ci
npx wrangler login
npx wrangler whoami
npx wrangler d1 create race-picks-club-db
```

D1の作成結果に表示される**データベース名とID**を控えます。設定ファイルに自動追加するか尋ねられたら追加せず、次の手順で既存の `DB` バインディングを書き換えます。

### 2. デプロイ先を設定する

`wrangler.jsonc` を**同じディレクトリ**の `.cloudflare-build.json` にコピーします。このコピーはGitの追跡対象外です。下表の値をコピー側で変更します。

| 設定 | 値 |
| --- | --- |
| `name` | 新しいWorker名（例：`race-picks-club`）。雛形の名前はそのまま使わない。 |
| `d1_databases[0].database_name` | 手順1で作ったD1名（例：`race-picks-club-db`） |
| `d1_databases[0].database_id` | 手順1で取得した実際のID。すべて0の値は雛形。 |
| `d1_databases[0].binding` | `DB` のまま |
| `d1_databases[0].migrations_dir` | `d1-migrations` のまま |

`main`、`assets`、`compatibility_flags` は維持し、コピーはJSONのまま編集します。共有する環境では、トップレベルに次の認証設定の2項目（`vars` と `ratelimits`）を追加します。例の `namespace_id` は、同じCloudflareアカウント内で他の環境・用途と重複しない数字に置き換えてください。

```json
{
  "vars": {
    "AUTH_REQUIRE_EDGE_LIMIT": "1"
  },
  "ratelimits": [
    {
      "name": "AUTH_VISITOR",
      "namespace_id": "1001",
      "simple": { "limit": 12, "period": 60 }
    },
    {
      "name": "AUTH_TOTAL",
      "namespace_id": "1002",
      "simple": { "limit": 60, "period": 60 }
    }
  ]
}
```

設定項目の詳細は [CloudflareのRate Limiting binding](https://developers.cloudflare.com/workers/runtime-apis/bindings/rate-limit/) を参照してください。必須化してバインディングが不足するとログインやパスワード設定に失敗します。

### 3. D1を準備し、Workerを公開する

例のD1名はコピー側の `database_name` と一致させます。

```bash
npm run db:migrate:remote -- race-picks-club-db --config .cloudflare-build.json
npm test
npx opennextjs-cloudflare build --config .cloudflare-build.json
npx wrangler deploy --config .cloudflare-build.json
```

表示されたWorkerのHTTPS URLを開きます。**空のD1にはログインIDもグループもありません。** 初回だけ、次の手順で自分のアカウントを作ります。

## デプロイ前のD1マイグレーション

- 適用するのは [`d1-migrations/`](../d1-migrations/) のSQLです。旧試作の `migrations/` は使いません。旧 `races` テーブルのデータは自動移行されません。
- D1名と `--config` を明示して、[手順3](#3-d1を準備しworkerを公開する)のマイグレーションを実行します。アプリの初回アクセスではテーブルを作りません。
- `npm run deploy` と `npm run deploy:cloudflare` は未適用のマイグレーションがあると停止します。Wranglerを直接実行する場合も、先に適用してください。既存D1は[既存環境の更新](#既存環境の更新)を先に確認してください。

## 最初のグループ作成者を準備する

最初のアカウントは運営者がCLIで発行します。一般メンバーはそのあと、画面の招待から設定できます。グループ作成権限は管理者権限とは別で、一般メンバーには付与しません。

### Cloudflare上で最初のグループ作成者を準備する

同じD1名・設定ファイルを指定して、自分用のログインを発行します。

```bash
npm run auth:issue -- --remote --database race-picks-club-db --config .cloudflare-build.json --login-id first-admin --display-name "最初の管理者"
```

端末に表示される「アカウントID」を控え、次の例の `REPLACE_WITH_ACCOUNT_ID` だけを置き換えます。発行されたパスワードは一度しか表示されません。共有ログや記事に載せないでください。

```bash
npx wrangler d1 execute race-picks-club-db --remote --config .cloudflare-build.json --command "UPDATE yh_login_accounts SET can_create_groups = 1 WHERE id = 'REPLACE_WITH_ACCOUNT_ID' AND active = 1"
```

Workerのトップから発行したID・パスワードでログインし、「グループを作成」が表示されることを確認します。作成時は **ログイン必須** を推奨します。その後は[メンバー招待の流れ](../README.md#ログイン必須でメンバーを招待する)に進みます。

### ローカルで最初のグループ作成者を準備する

[`npm run db:migrate:local` で準備済み](../README.md#ローカル開発)の状態で、リポジトリ直下の別端末から実行します。以下は雛形の設定を使う例です。

```bash
npm run auth:issue -- --local --login-id first-admin --display-name "最初の管理者"
npx wrangler d1 execute DB --local --config wrangler.jsonc --command "UPDATE yh_login_accounts SET can_create_groups = 1 WHERE id = 'REPLACE_WITH_ACCOUNT_ID' AND active = 1"
```

2行目の `REPLACE_WITH_ACCOUNT_ID` は1行目の出力に置き換えてから実行します。発行したID・パスワードで [http://localhost:8012](http://localhost:8012) のトップからログインします。

## 既存環境の更新

1. **Worker名・バインディング名 `DB`・D1の名前とID**を確認します。同じ公開先とデータを維持するには、既存環境の値を使います。
2. D1をバックアップし、検証用コピーで先に試します。本番の移行中は書き込みを止めます。未補完の旧データが見つかってスクリプトが停止した場合は、検証用コピーで調べ、無理に先へ進めないでください。
3. マイグレーション後に、メンバー・予想・成績・残高を移行前と照合し、Workerをデプロイします。旧ログイン不要グループが自動でログイン必須になることはありません。
4. 認証関連を戻す場合は、旧Workerが新しい方式で設定されたパスワードを扱えるか確認してから判断します。[アカウント運用](auth-operations.md)も確認してください。

## GitHub連携を使う場合

初回は上記CLI手順を推奨します。自動デプロイする場合は、ご自身で管理するリポジトリの対象ブランチをCloudflare Workers Buildsに接続します。**接続するブランチの `wrangler.jsonc`** に対象Worker名、D1名、認証バインディングを設定してください。CLI用の `.cloudflare-build.json` はCIでは使い回しません。

| Workers Builds の項目 | 設定 |
| --- | --- |
| ルートディレクトリ | リポジトリ直下 |
| ビルドコマンド | `npm ci && npm test` |
| デプロイコマンド | `npm run deploy:cloudflare` |
| ビルド変数 `CLOUDFLARE_D1_DATABASE_ID` | 対象のD1 ID |
| プレビュービルド | 最初はOFF。本番D1を使用しない。 |

ビルド変数は **D1 IDだけ**を差し替えます。Worker名やD1名は設定ファイルの値を使います。ビルドに使うトークンには対象環境のWorkers ScriptsとD1に必要な権限を設定し、トークン自体はリポジトリに入れないでください。マイグレーションは事前に適用します。

## 公開前の確認

- **ログイン不要は実運用グループを一般公開するための機能ではありません。** URLと表示名だけでは本人を確認できません。公開記事から案内するなら、本番とデータもWorkerも分けた、架空のデモにリンクします。
- 公開先・HTTPS・D1の組み合わせを確認します。Cloudflare Accessなどで限定する構成では、独自ドメインだけでなく `workers.dev` やプレビューURLも保護または無効化します。
- 実際のWorkerで、作成者のログイン → グループ作成 → 一般メンバーの招待・ログイン → レース作成 → 仮想買い目 → 結果確定の流れを、検証データで一度通します。招待・パスワード再設定と認証のレート制限も確認します。
- 本番のグループURLやパスワード、招待リンク、再設定リンクは、READMEやQiitaに載せないでください。

参考：[Cloudflare D1のWranglerコマンド](https://developers.cloudflare.com/d1/wrangler-commands/)・[OpenNextのCLI](https://opennext.js.org/cloudflare/cli)・[Workers Builds](https://developers.cloudflare.com/workers/ci-cd/builds/)。
