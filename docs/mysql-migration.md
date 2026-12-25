# ギルドDBのMySQL移行

MySQL 8.0 の独立スキーマ `shibakubot` に、しばき回数・免除・ignore・設定・監査ログを移します。
メダル・VIP・TYPE-Sは廃止済みです。過去のDB・未精算情報は削除せず、旧データとして保全してください。

## 1. 準備

- Botを停止し、SQLiteオンラインバックアップ等でWALの内容を含む独立スナップショットを取得する。実ギルドIDの `<guildId>.db` を格納し、全DBの整合性を確認する。
- 旧DBや未移行テーブルは原本として保管する。
- 管理者がMySQLに専用データベース `shibakubot` を新規作成し、そのデータベースで `scripts/shibakubot-mysql-schema.sql` を実行する。
- 接続元をBotホストに制限した専用アカウント `shibakubot_pc2` を作成、`REQUIRE SSL` および当該DBだけの SELECT / INSERT / UPDATE / DELETE を付与する。3306番をインターネットへ公開しない。
- サーバー証明書のホスト名またはIP SANと一致する接続先を使用し、公開CA証明書をBotホストの絶対パスに配置する。
- `SHIBAKUBOT_MYSQL_URL` と `SHIBAKUBOT_MYSQL_TLS_CA_FILE` を保護された環境変数またはローカル `.env` に設定する。パスワードをコミットしない。
- `SHIBAKUBOT_STORAGE=mysql` は移行検証完了後に有効化する。MySQLモードでの接続失敗は起動を拒否し、SQLiteに自動フォールバックしない。

## 2. ソースチェックアウトから移行する

```sh
bun scripts/migrate-shibakubot-mysql.ts --plan --source "/absolute/path/to/final-snapshot"
bun scripts/migrate-shibakubot-mysql.ts --apply --source "/absolute/path/to/final-snapshot" --expected-archive-hash "<planのsourceArchiveHash>"
bun scripts/migrate-shibakubot-mysql.ts --verify --source "/absolute/path/to/final-snapshot" --expected-archive-hash "<planのsourceArchiveHash>"
```

`--plan` はDBを変更しません。`--apply` は空の専用スキーマへの一回限りの投入・同一トランザクション内での照合を行い、異常時にロールバックします。`--verify` は読み取りのみです。
必要ならそれぞれに `--report <新規の絶対パス>.json` を追加してください。失敗・コミット結果不明の場合は、書き込みを再試行する前に `--verify` を実行してください。レポートは件数とハッシュのみ共有します。

## 3. 起動と運用

移行元とMySQLの完全一致後、`SHIBAKUBOT_STORAGE=mysql` にして `bun run build`・`bun run start`。
既存の6スラッシュコマンドと音楽コマンドを確認してください。MySQLの最新バックアップは別に定期取得し、復元は別DBで試験してください。
Bot稼働後に旧SQLiteへ切り戻す場合は新規MySQL更新を失わないよう、Botを停止して最新スナップショットをエクスポート・照合してから切り替えます。

## 4. UI開発

Discordの画面は `src/discord/ui.ts` と `ui-components.tsx` を用いてTSX/JSXからDiscord builderへ変換します。
ReactやDOMは不要です。しばき処理やDBアクセスは通常のTypeScriptモジュールのままです。
