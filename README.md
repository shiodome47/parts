# parts

shiodome47 のアプリで使い回す、共通部品の置き場です。部品はそれぞれ npm の **`@shiodome47/…`** として公開します。アプリは、使う部品だけを `npm install` します。

| 部品 | 中身 |
|---|---|
| [`@shiodome47/planner`](packages/planner) | 時間軸とプロジェクト。土台（`/core`：データの形と決まりごと）と、画面（`/timeline`・`/projects`） |
| [`@shiodome47/koma`](packages/koma) | 期限までのコマ配分、入れ替え・追加・繰り越し、予定と実績のカレンダー。計算だけでも、React の画面付きでも利用可能。全コマ一覧、教材・練習別の内訳、メモ、達成予測 |
| [`@shiodome47/koma-results`](packages/koma-results) | 専門アプリと親を連携。実績 v1 と当日の目標・予定を分けて送受信。React の連携設定画面も利用可能 |
| [`@shiodome47/review-export`](packages/review-export) | 振り返りの入力欄、期間・項目選択、印刷、テキスト・Markdown 出力 |
| [`@shiodome47/vision-board`](packages/vision-board) | 宝地図（ビジョンボード）。画像と言葉を貼り、拡大して見たいところを覚える |
| [`@shiodome47/page-title`](packages/page-title) | 貼り付けた URL のページ名（タイトル）を、サーバーで安全に取る（YouTube は oEmbed）。Cloudflare Workers・Vercel（Node）・ブラウザの窓口 |
| [`@shiodome47/image-store`](packages/image-store) | 合言葉つきの非公開の画像の置き場。サーバー（Cloudflare Workers + R2）と、画面（縮める・置く・読む。linkshelf にそのまま渡せる） |

カードを並べる棚と `<CardBoard>` は、別のパッケージ [linkshelf](https://github.com/shiodome47/linkshelf) にあります。

## 直す・確かめる

npm は 11 を使います（`npm -v` で確かめる。10 なら `npm install -g npm@11`）。版がちがうと `package-lock.json` が書き換わったり、入れられない道具があったりするためです（10 のままだと注意が出ます）。

```bash
npm ci
npm run typecheck
npm test
npm run build
```

部品は `packages/` の下に 1 つずつ置きます。上のコマンドは、すべての部品にまとめて効きます。

## 公開する

部品ごとに、その部品の `package.json` の `version` を上げてから、ここ（いちばん上）で公開します。公開の前に、型のチェック・テスト・ビルドが自動で走ります。

```bash
npm publish -w @shiodome47/planner
```

（コマ管理なら `npm publish -w @shiodome47/koma --access public`、宝地図なら `npm publish -w @shiodome47/vision-board`、ページ名なら `npm publish -w @shiodome47/page-title`、画像の置き場なら `npm publish -w @shiodome47/image-store`）

## License

MIT
