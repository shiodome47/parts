# @shiodome47/koma

「この日までに何コマ進めたいか」を決めて、今日の分をチェックします。正答率やタイマーは不要です。予定と実績は別々に扱い、未完了分は翌日以降の計画に反映します。

- **画面をそのまま使う**　React 18 / 19。今日・配分表・カレンダーをまとめて、または個別に設置できます。
- **既存の画面に組み込む**　`@shiodome47/koma/core` は React 不要の ESM です。日付と記録を引数で渡すと同じ入力から同じ計画が得られます。
- **保存はアプリ側で**　通信、ブラウザへの保存、日付変更のタイマーはありません。同期方式を変えずに利用できます。

## サンプルを動かす

parts のルートで npm 11 と Node.js 22.12 以降を使います。

```sh
npm ci
npm exec -w @shiodome47/koma -- vite --open /demo.html
```

[サンプル](demo.tsx) は固定日で、再読み込みすると初期状態に戻ります。npm 配布物にはサンプルを含めません。

## React で使う

公開後は `npm install @shiodome47/koma`。画面を使う場合は CSS を一度読み込みます。

```tsx
import { useState } from 'react'
import { createKoma, KomaBoard, type State } from '@shiodome47/koma'
import '@shiodome47/koma/style.css'

const planner = createKoma({
  start: '2028-04-01', end: '2028-04-15', reserveDays: 1,
  minutes: 25, daily: 3, capacity: 4,
  subjects: [
    { id: 'read', title: '読書', total: 28, color: '#1f766b',
      steps: [[20, '次の章を読む'], [8, '付箋の箇所を読み直す']] },
    { id: 'write', title: '要約', total: 14, color: '#af6232' },
  ],
})

export function Reading({ today }: { today: string }) {
  const [state, setState] = useState<State>({ entries: [] })
  return <KomaBoard title="春の読書" planner={planner} today={today}
    state={state} onChange={setState} memoPlaceholder="ページや気づき" />
}
```

本番では保存済みの State を読み込み、`onChange(next, action)` で新しい状態を保存してください。表示を更新するには新しいオブジェクトを渡します。日付は利用者の現地日付を `YYYY-MM-DD` で指定し、日付変更・復帰時にも更新してください。UTC の日付をそのまま使うと地域によっては日付がずれます。

| 画面 | 渡すもの |
| --- | --- |
| KomaBoard | planner, state, today, onChange。任意で title, className と KomaToday のオプション |
| KomaToday | planner, state, today, onChange。任意で renderTask(slot), memoPlaceholder, makeId() |
| KomaCalendar / KomaTable | planner, state, today。閲覧専用 |

追加コマの ID は標準で `crypto.randomUUID()` を使います。非対応環境では端末間で重複しない値を返す makeId を渡してください。入れ子のフォームを避けるため、編集画面は form の外に置きます。色は親要素の CSS 変数 `--koma-accent`、`--koma-tint`、`--koma-ink`、`--koma-paper`、`--koma-line`、`--koma-muted` で変更できます。

## 週の始まり（0.2.0 から）

標準は月曜日です。KomaBoard の配分表から変更できます。設定だけを別の場所に出すには `KomaWeekSettings` に planner, state, today, onChange を渡してください。選択は State と一緒に保存します。

| weekStart | 集計 | 1 月 1 日が金曜日で、22 日まで毎日 5 コマの例 |
| --- | --- | --- |
| `monday` | 月〜日 | 15・35・35・25 |
| `sunday` | 日〜土 | 10・35・35・30 |
| `plan` | 開始日から 7 日ごと（従来） | 35・35・35・5 |

```ts
const next = planner.apply(state, today, { type: 'weekStart', value: 'sunday' })
const result = planner.plan(next, today)
const currentPeriod = result.periods[result.week]
```

- `createKoma({ ..., weekStart })` の指定は初期値です。保存した `state.weekStart` が優先されます。既存の記録は変換不要です。
- `planner.periods` は初期値の期間です。画面では `result.periods` と `result.rows[i].weeks` を組み合わせます。`firstWeekday(planner.start, result.weekStart)` は日曜日を 0 とする曜日を返します。
- **入力の weeks は従来どおり開始日から 7 日ごとの個数です。** 予定を日付に割り振ってから、選択した曜日で集計します。表示用に分けた列を入力データに上書きしないでください。設定の変更で教材ごとの総数、日ごとの順番、完了 ID、メモ、入替、保留は変わりません。期間の最初と最後だけ 7 日未満の週ができます。

## 配分の決まり

- 期間は start と end を含む 1〜366 日。末尾の reserveDays 日は予備日で、配分の入力は開始日から 7 日ずつ区切ります。予備日は最終週の後に別枠で確保します。
- daily は通常の予定、capacity は予備を含む 1 日の枠数（省略時は daily）。1〜100 コマ。前日までの遅れがあると通常分の完了後に予備を提案します。予備日は残りを capacity まで提案します。任意の追加実績は capacity を超えても記録できます。minutes は表示用です。
- 休日は `overrides: { '2028-04-02': { daily: 0 } }`。日別指定の capacity は省略時にその日の daily になります。予備日の上限変更には daily を 0 として capacity を指定します。
- 項目は 1〜100 件、合計 10 万コマまで。全項目を total で渡すと各週の予定枠に応じて整数で配分します。週ごとに決めたいときは、全項目で total を省いて `weeks: [14, 14]` のように各週の個数を並べます。週の累計目標と実績の差が大きい項目を、その週の配分に対する割合で優先します。余裕がある日は週の目標で止めます。
- steps は任意の `[コマ数, 指示, 補足?]` の配列です。合計をその項目の総コマ数に合わせます。項目 ID は一意で空白だけの値とコロンを使えません。
- 特定日に連続させる練習は計画に 1 組まで。たとえば `fixed: { subject: 'read', day: '2028-04-10', after: 16, tasks: ['前半', '後半'] }` は前日までの上限を 16 にして当日の先頭に 2 コマを確保します。連続分は総数に含まれ、入れ替え対象から外れます。準備不足でも当日の枠を優先します。予定日に取り組めなかった分は項目の残数として残ります。
- 無理な日程でも実績やノルマを切り捨てません。buffer は空き枠から残りを引いた値です。週・日別の偏りも含めた見通しは forecast の remaining で確認します。自動配分は最適解を保証するものではありません。

## 計算だけ使う

```ts
import { createKoma, swapChoices, extraCapacity, type State } from '@shiodome47/koma/core'
const today = '2028-04-01'
const k = createKoma({
  start: today, end: '2028-04-07', daily: 2,
  subjects: [{ id: 'a', title: '線', total: 7 }, { id: 'b', title: '色', total: 7 }],
})
let state: State = { entries: [] }
const plan = k.plan(state, today)
const first = plan.checklist[0]
if (first) {
  console.log(swapChoices(plan, first), extraCapacity(plan, first.row))
  state = k.apply(state, today, { type: 'check', key: first.key })
}
const forecast = k.forecast(state, today)
console.log(forecast.days.get(today), forecast.remaining)
```

- `plan` は rows（項目別）、checklist（完了と未完了）、deferred（今日から外した枠）、count（今日の実績）、dailyGoal（元の予定数）、done（総達成）、remaining、buffer を返します。week は 0 始まり。期間外には今日の枠を作りません。項目の総数を超えた実績は actual に残り、他の項目に振り替えません。
- `forecast` は今日以降の予定を仮に完了して計算した days（Map）を返します。items に実績と予定、changes に今日の入れ替えによる日別の増減が入ります。過去は plan の entries を参照します。表示しただけで完了扱いにはなりません。
- `apply` は新しい State を返します。完了済みの再チェックや無効な操作は元のオブジェクトを返します。時刻 at は並べ替え用の任意のミリ秒です。

| action.type | 一緒に渡す値 | 動作 |
| --- | --- | --- |
| weekStart | value | monday・sunday・plan のうち 1 つを保存 |
| check | key, at? | 1 コマ完了 |
| memo / undo | id, memo（memo のみ） | 実績 ID を指定してメモ変更、またはメモごと完了を取り消す |
| swap | key, to | 未完了の通常枠を別の項目 ID に交換。完了前なら original に戻せる |
| add | subject, batchId, count, completed?, at? | 元の予定を残して 1〜100 コマ追加。completed が true ならそのまま実績化。batchId は操作ごとに一意にして再送時には同じものを使う |
| organize | changes の配列（各要素は key, defer） | true で今日は保留、false で今日に戻す。未完了のみ |

## 保存と移行

State は JSON 化できる weekStart（省略可）、entries（実績）、swaps（入替）、edits（追加と保留）です。項目 ID と計画を固定して、計画ごとに State を分けます。実績は `{ id, day, subject, at?, memo? }`。同一 ID は先頭の 1 件で計算します。既存の実績 ID は保持してください。通常の枠は日付・項目・何番目かで識別し、入替後は別 ID です。生成 ID の接頭辞 daily-、reserve-、extra-、later- は予約済みです。

過去の未完了の編集は今日の予定に持ち越しません。実績から残りを組み直すので、夜に整理し忘れても翌朝に書き込みは不要です。複数端末で競合したメモや削除の解決、バックアップ、永続化は利用側が担当します。閲覧用に返したオブジェクトを直接編集しないでください。

MIT

## 教材・練習別の内訳（0.3.0 から）

日付をまたいで、1番から目標までの内容を10行ずつ並べます。完了済みの行も含めて編集できます。予定や実際にやった内容を直しても、実績の数とメモは変わりません。

```tsx
import { KomaOutline, makeOutline } from '@shiodome47/koma'
import '@shiodome47/koma/style.css'

const outline = makeOutline({
  total: 30,
  entries: state.entries.filter(e => e.subject === 'read'),
  suggestions: ['第1章を読む', '第2章を読む'],
  values: { 2: '第1章を音読', 4: '' }
})
// outline.next?.text はホームにも表示できます。
<KomaOutline title="読書" outline={outline} onSave={saveChanges} />
```

- 計算だけなら `@shiodome47/koma/core` の `makeOutline` を使えます。対象の教材と期間で絞った実績を入力します。実施日、時刻、ID 順で重複 ID を除き、先頭から完了印を付けます。通し模試のような日付固定の枠は `fixed: { day, after, count }` と `today` で指定できます。
- 内容は教材と通し番号（1始まり）に対して保存します。予定日の移動や実績の削除・後日登録では完了印が移り、文面は同じ番号に残ります。日ごとのメモは実績 ID 側に残してください。初期案は suggestions 配列の先頭から使います。values の空文字は明示した空欄です。
- Enter で次の行へ、Shift + Enter でセル内改行。縦一列の改行区切り貼り付け、未保存時の破棄確認、保存エラー時の入力保持に対応。90行を超える表は続きも開けます。
- onSave は変更行だけの配列 `{ number, previous, text }[]` を受け取ります。同期時は行ごとにマージし、一括保存してください。保存に失敗した場合は false を返すか例外を投げます。実績の追加・取消、親アプリへの送信、端末への永続化は部品の外で行います。

### 内訳の行にボタンを付ける（0.4.0 から）

`renderRowAction` は任意です。指定すると、各行の本文の右にアプリ側の操作を置けます。完了したコマに練習メモを付ける例です。

```tsx
<KomaOutline
  title="読書"
  outline={outline}
  onSave={saveChanges}
  renderRowAction={({ number, entry }) => entry && (
    <button type="button" aria-label={number + 'コマ目のメモ'} onClick={() => openMemo(entry.id)}>
      メモ
    </button>
  )}
/>
```

メモは実績の ID で読み書きします。内訳の `onSave` には本文の変更だけが渡ります。メモを開くときも内訳をマウントしたままにすると、編集途中の本文やスクロール位置が残ります。

## 全コマの一覧と達成予測（0.5.0）

KomaSheet は plan に outlines（練習IDごとの makeOutline の戻り値）を加え、forecast と onSave(row, { number, previous, text }) を渡して使います。style.css を読み込んでください。行から離れるか Enter で保存し、失敗時は onSave で例外を返してください。空欄、過去の実績と日付未定の行を残します。固定日のある教材は予測の各項目に outlineRow を指定します。500行を超える一覧は分割します。weekly に独自の週表、renderMemo にコマごとのメモ操作を渡せます。KomaMemoButton と KomaMemoForm は履歴の保存方法をアプリに任せます。

core の sheetRows は一覧の組み立て、completionPace は実績日の配列と目標から直近最大7日間のペース・達成日を計算します。アプリ側で完了条件と重複を確認してください。予定数は実績に含めません。
