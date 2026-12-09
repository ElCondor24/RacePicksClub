# DBとログインの設計

## 役割を分ける

| データ | 役割 |
| --- | --- |
| `yh_groups` | `access_mode` は `legacy_link`（ログイン不要）または `login_required`（ログイン必須）。新規作成時に選択でき、初期選択はログイン必須。既存グループの設定はそのまま。 |
| `yh_login_accounts` | 本人を識別する不変のアカウントID、表示名、有効状態。旧メール列は移行互換のため残すが、現在はログインに使わない。 |
| `yh_password_credentials` | アカウントごとに一意のログインID、ソルト、検証用ハッシュと失敗回数。運営者がランダムな認証情報を発行・再発行する。 |
| `yh_group_members` | グループに所属する人。既存の名簿IDを維持し、必要時だけ `account_id` と権限 `role`（`admin` / `member`）をひも付ける。アカウントはグループ内で一意。 |
| `yh_race_members` | レースごとの参加記録。参加時点の表示名・順番・持ち越しを保存する。 |
| `yh_picks` / `yh_tickets` / `yh_race_scores` | 予想・仮想の買い目・確定成績。既存のレースと名簿のIDを保持する。 |
| `yh_login_sessions` | アカウントごとに複数ブラウザのセッションを保持する。Cookieの値そのものはDBに保存しない。 |

メール認証の試用で追加した `yh_login_challenges` は旧スキーマとの互換性のため残しています。新しいアプリはコードを発行・照合しません。既存の認証アカウントへパスワードを付与しても、所属・履歴のIDは変わりません。

## グループ単位のアクセス方式

- **ログイン必須**：IDとパスワードでログインした有効な所属メンバーだけが利用できます。本人はサーバーがセッションから決め、従来の名前選択は使用しません。予想変更は締切前の本人のみ、レース作成や結果確定などは管理者のみです。表示・操作の両方で所属と権限を確認します。
- **ログイン不要（従来方式）**：URLを開いて名前を選ぶ今までの方式です。URLを持つ人を本人確認できないため、信頼できる身内だけで共有します。一般公開用のデモでは従来方式の運用中グループを使用しません。
- 作成者はどちらの方式でも自分のIDとパスワードでログインし、作成時にグループの方式を選びます。パスワードはアカウント単位で、複数のログイン必須グループで同じ認証情報を使います。所属と権限はグループごとに管理します。作成後の方式変更とアカウントの発行は運営者が行います。設定変更時は書き込み操作を止め、変更後の閲覧・更新を検証してください。

## アカウント発行とブラウザの記憶

発行・再発行・失効の手順は [IDとパスワードの運用](auth-operations.md) を参照してください。ログインを保持する場合は最長30日で、別ブラウザ、Cookieの削除、ログアウト、アカウントの無効化、パスワードの再発行では再ログインが必要です。

## 既存グループの切り替え

1. 検証用D1で [マイグレーション](../README.md#デプロイ前のd1マイグレーション) を適用し、予想・買い目・確定成績・残高が変わらないことを確認します。既存グループは移行だけでは切り替わりません。
2. [発行手順](auth-operations.md) で作成したアカウントと、本人の既存の名簿行をひも付けます。表示名だけで同一人物と判断しません。一般メンバーは `role = 'member'`、管理者は `role = 'admin'` にします。例のIDは架空です。

   ```sql
   UPDATE yh_group_members
   SET account_id = 'sample-account-admin', role = 'admin'
   WHERE id = 'sample-member' AND group_id = 'sample-group' AND account_id IS NULL;

   UPDATE yh_groups SET access_mode = 'login_required'
   WHERE id = 'sample-group' AND EXISTS (
     SELECT 1 FROM yh_group_members gm
     JOIN yh_login_accounts a ON a.id = gm.account_id
     JOIN yh_password_credentials p ON p.account_id = a.id
     WHERE gm.group_id = yh_groups.id AND gm.role = 'admin' AND gm.active = 1 AND a.active = 1
   );
   ```

3. ログインできる管理者が最低1人いることを確認してから、未ログイン時にグループが見えないこと、本人が予想できること、別グループ・他人の予想にアクセスできないことを確認します。

`legacy_link` へ戻すと、URLを知る人が再び閲覧・編集できます。運営者が共有範囲を確認したうえで設定を戻します。
