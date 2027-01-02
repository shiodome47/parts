# @shiodome47/koma-results

専門アプリで完了したコマを親アプリに反映するための、画面を持たない部品です。1 件が 1 コマです。計画と配分は `@shiodome47/koma` が担当します。ブラウザの Web Crypto と IndexedDB を利用します。外部パッケージへの依存はありません。

## 最小の例

```js
import { createResults, resultsOf } from '@shiodome47/koma-results'

const yoga = createResults({ project: 'yoga', source: 'yoga-demo' })
const seed = crypto.getRandomValues(new Uint8Array(32)) // この例の一時データ
const value = await resultsOf(yoga.scope, [{ id: 'example-1', day: '2027-01-03' }], seed)
const book = yoga.replace({ entries: [] }, { revision: 1, value })
console.log(book.entries.length) // 1
```

実際には送信先ごとに一度だけ独立した同期鍵と ID 変換用の 32 バイトの乱数を作り、送信端末で保持します。上の例のように毎回生成すると ID が変わります。複数の送信端末では両方を同じ端末間同期グループ内で共有します。親には ID 変換用の乱数も専門アプリ本体の鍵も渡しません。

## 送信側

- `project` は親のプロジェクト ID、`source` は送信元の固定 ID です。小文字の英数字とハイフンで、先頭は英数字。最大長は順に 19、32 文字です。1 プロジェクトにつき 1 つの送信元を登録します。区画名は `results.app`（例は `koma-results-yoga`）。許可する配信元と通信先は事前に決めます。
- `createSender(options)` に `results`、親の HTTPS URL `parent`、タブ間で共通の `lockName`、保存先の `load/save/clear` を渡します。`prepare(code)` は初回に鍵の作成または送信端末の追加を行い、`key, seed, group` を返します。`decodeSeed` は保存した乱数を Uint8Array に戻します。
- `source(link)` は確定済みの全コマを `{records: [{id, day}], revision, verify?}` で返します。手元と通常同期の不一致、記録の読み込み失敗、グループの変更時は例外で中止します。`verify` は書き込み直前に通常同期の版が動いていないことを再確認します。全件取り消しのときだけ意図的に空の一覧を送ります。
- `client(key, app)` は暗号化する通信クライアントです。初回のみ `push(doc, null)` で作成します。以降は `pull()` の直後に送信元を読み直し、版を指定した `push(doc, revision)` を使います。`isConflict` が競合と判定したときは最大 3 回まで読み直して試します。
- 初回は本人の操作で `connect()`、成功後に `invite()` で親へ渡す URL を作ります。送信端末の追加は専用のコードで `connect(code)` を呼びます。`watch()` は起動、オンライン復帰、再表示、表示中の 60 秒ごと、保存イベント `events` で自動送信し、停止関数を返します。手動は `retry()`、端末からの解除は `detach()`。状態表示は `subscribe` と `getState` を使います。

## 受信側

- `results.invitation(hash, isValidKey)` は登録済みプロジェクトの形式を検証します。アプリは先に URL のフラグメントを取り除き、自分の招待であると確認してから取得します。鍵はログ、例外、バックアップ、画面キャプチャに入れません。受信アプリでは読み取りだけを使います。リンクを持つ人の権限は通信サービスの設定によります。
- `createReceiver({results, database, channelName, active, getBook, saveBook, update, pull, retired})` を使います。専用の IndexedDB（版 1、ストア名 links）でプロジェクト別に接続情報を保存します。`active` は本人の記録のときだけ true。`pull(key, app, signal)` は読み取りと復号を行います。`retired(value)` は失効の判定です。
- 画面の初期化後に `resume()`、手動更新に `refresh()`、破棄時に `dispose()`。接続時は `cancel(true)` で自動取得を止め、本人確認後に `preview(key)` を呼びます。`results.overlap(book, preview.rows)` で手入力との重複候補を日別に確認し、確定時だけ `preview.confirm(new Set(selectedIds))`。選択なしでは全手入力を残します。キャンセル時は `resume()` で再開します。解除は `detach(false)` で受信分を残し、`detach(true)` で対象の受信分だけを削除します。
- `getBook` と `saveBook` は同期関数です。保存できなければ例外を投げ、保存済みなら必要に応じてロールバック関数を返します。非同期の IndexedDB トランザクション内で最新版を読み、手入力・他プロジェクトを残して受信分を置換します。`update` には件数、受信時刻、状態を渡します。
- 通信失敗、古い版、壊れた応答と、正しい空配列は別に扱います。親の履歴には `koma:v1:<project>:<source>:<id>` の ID を保存します。`manual` で手入力だけを判定できます。`at` に補う日本時間の正午は実施時刻として表示しません。

## 開発

リポジトリのルートで npm 11 を使用します。型定義も同梱します。

```sh
npm ci
npm run typecheck -w @shiodome47/koma-results
npm test -w @shiodome47/koma-results
npm pack -w @shiodome47/koma-results
```

## 今日の予定と設定画面（0.2.0）

実績 v1 はそのまま使えます。予定を連携する場合は `@shiodome47/koma-results/plan` から dayPlan、jstDay、withDayPlan、planApp、readPlan を読み込みます。送信は `withDayPlan(createSender(options), options)`。options に planSource(link) を追加し、確定済みの { plan, verifyPlan } を返します。verifyPlan は送信直前に同期先・元データを再確認します。client は AbortSignal を第3引数で受け取ります。親は連携確定後に専用区画を読み、readPlan(remote, project) で検査して当日だけ採用します。

共有するのは版・プロジェクト・日本の日付・目標・予定だけです。0 は休み、両方 null は期間外です。予定は完了数に加算しません。連携先の追加時は同期サーバー側の許可と planApp の両方を変更してください。

React 18/19 の専門アプリでは `@shiodome47/koma-results/react` の ResultsPanel に subject、appName、synced、disabled、ask、notify、api（ResultsPanel 用の送信操作と購読関数）を渡せます。親や計算だけの利用に React は不要です。連携 URL や端末追加コードは公開しないでください。
