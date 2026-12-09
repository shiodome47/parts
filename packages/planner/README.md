# @shiodome47/planner

時間軸（今日・今週・数か月・1年・一生）とプロジェクトの部品です。[まほうのランプ](https://lamp.shiodome47.com) の仕組みを、ほかのアプリでも使えるように取り出しました。

| 入り口 | 中身 | 状態 |
|---|---|---|
| `@shiodome47/planner/core` | **土台**。データの形と決まりごと（画面なし。計算だけ） | ✅ 使えます |
| `@shiodome47/planner/timeline` | **時間軸の画面** `<Timeline>`（React） | ✅ 使えます |
| `@shiodome47/planner/projects` | **プロジェクトの画面** `<Projects>`（React。並べ替えは [linkshelf](https://www.npmjs.com/package/linkshelf) の `<CardBoard>`） | ✅ 使えます |
| `@shiodome47/planner/style.css` | 画面の見た目（`.planner` の中だけに効く） | ✅ |

時間軸とプロジェクトは、同じ「やること」の一覧を見ています。期日を入れたやることは、プロジェクトのカードにも、時間軸の列にも出ます。つなぐのは画面ではなく、この土台（`core`）です。

```bash
npm install @shiodome47/planner
```

## 画面（timeline・projects）

データ（`PlannerData`）と「今」を渡し、変更を `onChange` で受け取って保存するだけで、時間軸とプロジェクトの画面になります。2 つの画面は同じデータを見るので、プロジェクトに期日つきの目標を足すと、時間軸の列にも出ます。

```tsx
import { Timeline } from '@shiodome47/planner/timeline'
import { Projects } from '@shiodome47/planner/projects'
import { applyChanges, type Changes, type PlannerData } from '@shiodome47/planner/core'
import '@shiodome47/planner/style.css'

function App() {
  const [data, setData] = useState<PlannerData>(load())
  const onChange = useCallback((c: Changes) => {
    setData((d) => applyChanges(d, c))
    save(c) // 保存先は自由（IndexedDB・サーバー・同期）
  }, [])
  const now = useNow() // 1 分ごとなどに新しくする

  return tab === 'timeline' ? <Timeline data={data} now={now} onChange={onChange} /> : <Projects data={data} now={now} onChange={onChange} />
}
```

| 設定 | 中身 |
|---|---|
| `data` / `now` / `onChange` | データ・今・変更を受け取る関数（必須） |
| `simple` | すっきり表示（慣れたら要らない説明の文字を消す） |
| `theme` | `light` / `dark` / `system`（既定。端末の設定に合わせる） |
| `className` | 外枠に足すクラス |

- 画面の中で使う React の部品・ドラッグ（@dnd-kit）・アイコン（lucide-react）・linkshelf は、`npm install` で一緒に入ります。React（18・19）は使う側のもの
- 列を広げた状態や、書きかけの文字は、見る人のブラウザに覚えます（名前は `planner:…`）
- 列の名前は、今日・今週・数か月・**1年**・一生です（0.12.0 から。前は「今年」）。「1年」は、向こう 1 年くらいまで（期日が 3 か月より先〜1 年以内）のものを置く列で、暦の今年ではありません（来年の 11 月の予定も、ここに出る）。下ろすメニューは「1年以内にやる」、印は「→1年」「←1年」。データの中の名前（`year`）は変わりません
- 時間軸のやることは、ドラッグで並べ替えられます。別の優先度のまとまりへ落とすと、その優先度になります。項目が 1 つも無い優先度（C しか無いときの D・P など）は、**ドラッグしている間だけ、その場所に細い帯**（「D 低へ」）が出て、そこへ落とすと移せます。帯は行の上に重ねて出すので、行は動きません
- プロジェクトのルーチン目標も、行をつかんでドラッグで並べ替えられます（同じくり返しのものどうし。並びは時間軸の習慣と共有）
- プロジェクトのルーチン目標の行は、名前の右に、くり返し（毎日・毎週…）と「その日」（曜日・日・毎年は月と日）の欄が並びます。**カードがせまくて並ばないときは、欄が名前の下の行へ回ります**（名前が 1 文字ずつに押しつぶされない。0.11.1 から）。欄は、選んでいる中身の幅に合わせて細くなります（`field-sizing` を知るブラウザで）
- **時間軸の行は、ドラッグでほかの欄へも移せます**（0.10.0 から。ほかの列へ・今日 ↔ 明日・今週 ↔ 来週。やることは、やることの欄へ。習慣は、習慣の欄へ）。くわしくは下の「ドラッグで、ほかの欄へ移す」
- キーボード: 行を持ち上げる（スペース・Enter → 矢印 → スペース）のは、行そのものにフォーカスがあるときだけ。キーボードで動かせるのは、つかんだ欄の中だけ（並べ替え・優先度の帯。ほかの欄へは、マウス・指で）。行の中のボタン・名前を書き換える欄でのスペース・Enter は、そのボタン・欄に効きます。… のメニューは、開くと最初の選択肢にフォーカスし、矢印・Home・End で移り、Esc・Tab で閉じて … に戻ります
- 小窓（メモ・回数・3 段階など）は、Esc か、外側を押すと閉じます。外側で閉じるのは、**外側で押し始めて外側で離したときだけ**です（中の文字をドラッグで選んでいて、マウスが小窓の外に出ても閉じない）。メモは、**書きかけがある間は、外側・Esc では閉じません**（「書きかけがあります」と出る。「保存」「やめる」「×」で閉じる）
- プロジェクトの終えた期日目標は、一番下の **「終えた目標（n）」** にたたみます（はじめは閉じている。新しく終えた順。開けば見られ、チェックを外せば上へ戻る）。細かいステップを足していっても、カードが終えたもので埋まりません
- **やめる（やらないことにする）**: やること・期日目標の … →「やめる（やらないことにする）」。✓ ではなく灰色の ✕ と取り消し線になり、終えたものと同じく、その期間が過ぎたら列から消える（プロジェクトでは「終えた・やめた目標」にたたむ）。✕ を押すと取り消せる。下ろした先でやめると、元もやめたことになる（終えるときと同じ）。習慣から下ろしたものをやめても、習慣のチェックは付かず、習慣の行は薄くならない（もう一度下ろせる）。振り返りでは「やったこと」に入れず、目標の中身の進み具合（2/5）にも数えない
- **前の日に終えたことにする**（0.11.0 から。チェックし忘れていたものを、やった日で終える）: やること・期日目標の … から。期日が過ぎているものは「12/5（土）に終えた（期日の日）」で 1 回。「前の日に終えたことにする…」は、昨日・おととい・期日の日・ほかの日（カレンダー。今日より先は選べない）を選ぶ小窓。もう終えたものは「終えた日を変える…」。前の日にすると、今日の列からは消え、振り返りではその日に出る（時間軸は、その列の今の期間に終えたものだけを見せるので）。下に知らせが出て、**「取り消す」で戻せる**。下ろしたものなら元も、習慣から下ろしたものなら習慣のチェックも、その日に付く
- **習慣・ルーチン目標も、前の日にできたことにできる**（0.13.0 から）: 習慣の … から。毎月 1 日などの「その日」が過ぎていて、まだのものは「12/1（火）にできた（その日）」で 1 回。「前の日にできたことにする…」は、昨日・おととい・その日・ほかの日（カレンダー）を選ぶ小窓。もう済みのものは「チェックした日を変える…」（今の期間のチェックを、その日へ移す。3 段階の段階は引き継ぐ）。ふつうにチェックを押すと、**押した日**の記録になる（「その日」が 1 日でも、7 日に押せば 7 日）ので、やった日が違うときに使う。前の週・前の月などの日にすると、その期間の記録になるだけで、今の期間は、まだのまま。間隔のある習慣（◯日ごと・◯週間ごと・◯か月ごと）は、次の期日を、その日から数える。下ろしてあるやることがあれば、一緒に終える。下に知らせが出て、「取り消す」で戻せる
- 時間軸は、スマホの幅では列を横にすべらせ、上の帯から列を選べます。プロジェクトは、画面の幅に合わせて段組みになり、カードをドラッグで並べ替えられます（キーボードでも）

### ドラッグで、ほかの欄へ移す（列をまたぐ・明日・来週）

時間軸の行をつかんで、ほかの欄へ落とせます。欄は、やること: 今日・明日・今週・来週・数か月・1年・一生／習慣: 毎日（今日の列）・毎週・毎月（数か月の列）・毎年。

- **つかんでいる間**: 落とせる欄に点線の枠、重ねている欄に実線の枠が出る。行の写し（番号と名前）が指に付いて動き、元の行は薄くなってその場に残る
- **落とす場所**: 行に重ねると、その行が下へよけて場所が空き、そこへ入る（**その行の優先度になる**。並べ替えと同じ）。並びの最後の行は、下半分に重ねると、その下へ入る。行の無いところ（欄の見出し・「＋ 足す」・空の欄・列の見出し）へ落とすと、**今の優先度のまま、一番下**へ入る
- **ふつうのやること**: その欄へ移る（今日 → 今週、来週 → 今週、今日 → 明日 など）
- **下ろしたもの**（「←今週」などの印のあるもの）: 元より手前の欄なら、そこへ下ろし直す（今日 → 明日）。元と同じ欄へ落とすと、元に戻る（↩ と同じ）。元より先の欄へ落とすと、下ろした分は消して、**元のほうを移す**（今日の「←今週」を来週へ落とすと、今週の元が来週へ移る）
- **元のほうを移す**とき: 手前へ下ろしてあった分が、移した先より手前でなくなるなら、その分は消す（今週のものを今日へ移したら、今日に下ろしてあった分は消える。2 行にならない）
- **日付のあるもの**（日付で欄が決まる）: 今日 ↔ 明日は、日付が変わる（「明日→」「今日↑」のボタンと同じ）。日付の欄より手前へ落とすと、**下ろす**（元は日付の欄に薄く残り、落とした欄に「←来週」などの印で出る。「今週やる」と同じ）。日付の欄より先へは動かせない（下に、わけが出る。日付を変えると移る）
- **習慣**: ほかの期間の列へ落とすと、その期間の習慣になる（毎日 → 毎週 など）。チェック・記録・「その日」（曜日・日にち）は残す。落とした先の、まとまりの見出し・まとまりの中の行へ落とすと、そのプロジェクトへも移る（閉じていれば開く）。手前の列に下ろしてあった、まだのやることは、新しい列より手前でなければ消す
- **動かせないもの**: 終えたもの／習慣から下ろしたものを、習慣の列より先へ／「その日」で自動で出している習慣の行
- **スマホ**: 長押しでつかみ、画面の端へ寄せると、となりの列へ送られる（つかんでいる間は、横にめくる位置合わせを止める）
- 空の優先度の帯（「D 低へ」）が出るのは、つかんだ欄だけ（ほかの欄へ落とすときは、行に重ねて優先度を選ぶ）

### 今日の見え方（プロジェクトの習慣をまとめる・「今日」を目立たせる）

- **時間軸**: 同じ列に、同じプロジェクトの習慣が 2 つ以上あると、1 行にまとめてたたむ（「▸ ● ヨガ　あと 7」「▸ ● ヨガ・筋トレ　あと 4」）。数はチェックの残りで、全部済むと「✓ 済み」。押すとその場で開き、チェックもできる（開いた・閉じたは端末ごとに覚える。名前は `planner:openHabitGroups`）。1 つだけのプロジェクトの習慣や、毎月の「その日」で出ているものは、今までどおり 1 行ずつ。まとまりは、プロジェクトの画面の並び順（テーマの中のものはテーマのすぐ後ろ）
- **時間軸で、習慣をプロジェクトへ移す**: 習慣の行を、まとまりの見出し（▸ ● 習慣）へドラッグして落とすと、そのプロジェクトの習慣になる（閉じていても入れられ、落とすと開く。重ねている間、見出しが光る）。開いたまとまりの中の行へ落とすと、その位置に入る。まとまりの中から外の行へ落とすと、プロジェクトから外れる。まとまりの外どうし・同じまとまりの中どうしは、今までどおり並べ替えだけ。今日などに下ろしたまだのやることのプロジェクトも、そろう
- **プロジェクト**: 画面の上の「**今日**」を押すと、時間軸の今日の列に出ているもの（ルーチン目標・期日目標。今日に下ろしたものは元に数える）に色の帯が付き、ほかは薄くなる。カードの見出しに「今日 あと 4」（テーマは中のプロジェクトの分も足す）、ボタンに全部の残り。今日のものが無いカードは薄く。カードの並びは変えない。オン・オフは端末ごとに覚える（`planner:projectsToday`）

### 回数の目標（30/100 回 ＋1）

「リーディング 10 回・20 回・30 回…」のように回数で刻むステップは、1 つの「回数の目標」にまとめられます。

| 操作 | どうなるか |
|---|---|
| やること・期日目標の … →「回数の目標にする…」 | めざす回数と今の回数を決める。行の名前の下に「20/100 回 ＋1」（うしろの色の帯が進み具合） |
| ＋1 | 1 回足す。足した日の記録が残る（振り返りで、その日に足した回数を出せる。`countsOn`） |
| … →「1 回へらす」「回数を変える…」 | 押しまちがいを直す・めざす数を変える。「回数を変える…」の小窓から、回数の目標をやめることもできる |
| めざす回数に届く | 終えたことになる（下ろした先・元も一緒に）。チェックを外せば、回数はそのままで、また足せる |

時間軸で下ろした先（今日の列など）では、元の回数を出し、足すのも元に足します。

### 目標を細かく分ける（中身のプロジェクト）

大きな目標（「ALL IN ONE 完了」）の細かいステップは、別のプロジェクト（「ALL IN ONE 完遂」）に並べ、目標とつなげます。メインの目標は 1 行のまま、細かいステップは中身のほうに分かれます。

| 操作 | どうなるか |
|---|---|
| 期日目標の … →「細かく分ける…」→ **作る** | その目標の中身になるプロジェクトを作る（名前ははじめ目標と同じ）。置き場所は、入れ子が 1 段のままになるように、目標のプロジェクトと同じテーマの中（目標のプロジェクトのすぐ後ろ）。目標のプロジェクトがいちばん上のカードなら、その中 |
| 期日目標の … →「細かく分ける…」→ **つなぐ** | もう作ってあるプロジェクトを中身にする（同じテーマの中のものが先に並ぶ） |
| 目標の行の「中身 2/5 ›」 | 中身の期日目標のうち、終えた数／全部。押すと中身のプロジェクトへ移る（枠が少し光る）。全部できると緑 |
| 中身のプロジェクトの「↰「TOEICお受験」の目標「ALL IN ONE 完了」の中身」 | 押すと、目標のプロジェクトへ戻る |
| … →「中身とのつなぎを外す」（目標）／「目標の中身をやめる」（プロジェクト） | つなぎだけ外す。プロジェクトも目標も残る |

中身を全部終えても、目標は自動では終えません（自分でチェックする）。目標や、目標のプロジェクトを消したときは、中身のプロジェクトはつなぎだけ外れて残ります（ただし、中身のプロジェクトが、消すテーマ・プロジェクトの中にあるときは一緒に消えます。消す前の確かめに名前が出ます）。

### 習慣を終える（卒業・お休み）・完全に消す

習慣（ルーチン目標）の … から選びます。

| 操作 | どうなるか |
|---|---|
| **卒業・お休みにする…** | 「卒業（身についた）」か「お休み（続かなかった・今はやめる）」を選び、ひとこと（理由など。なくてもよい）を添える。チェックの一覧からは外れ、習慣の一番下の **「これまでの習慣（n）」**（はじめは閉じている）に残る。チェックの記録は消えない。下ろした先の、まだ終えていないやることは消える |
| これまでの習慣の … →「また始める」 | チェックの一覧の一番下へ戻す。終えた日と別の日なら、休んでいた間を覚えておき、振り返りの数に入れない |
| これまでの習慣の … →「卒業・お休みを変える…」 | 終え方とひとことを直す（終えた日はそのまま） |
| **完全に消す** | 記録ごと消す（元に戻せない）。チェックの記録があるときは、確かめてから消す |

「これまでの習慣」の 1 行には、卒業（🎓）かお休み（🌙）の印・名前・期間（9/1〜11/22）・できた割合（毎日なら「できた日 82%」。毎週なら週で数える）・ひとことが出ます。時間軸では各列の習慣の一番下、プロジェクトではルーチン目標の一番下（「これまでのルーチン目標」）です。

### 習慣の 3 段階（低・中・上）

「瞑想 30 分」のように高い目標だと、できない日は 0 になってやめてしまいがちです。気になる習慣にだけ、低・中・上の 3 段階を付けられます（例: 瞑想 低 3 分・中 10 分・上 30 分）。低でもやれば「できた」に数え、頑張った日は色で分かります。

| 操作 | どうなるか |
|---|---|
| 習慣・ルーチン目標の … →「3 段階にする…」 | 低・中・上の中身を書く（どれも空でもよい）。まだの日は、名前の下に「低 3分・中 10分・上 30分」 |
| チェック | 「低」で付く（時間軸・プロジェクト・下ろした先のどこで付けても）。名前の下に「低 中 上」が出る |
| 「中」「上」を押す | その日（毎週・毎月はその期間）の段階を上げる。チェックの色が変わる（低は薄い緑・中はいつもの緑・上は濃紫） |
| … →「3 段階を変える…」→「3 段階をやめる」 | 3 段階をやめる。それまでの段階の記録は残る |

段階を付けていない習慣は、見た目も操作も今までどおりです。チェックを外すと、その日の段階も消えます。振り返り（`habitDoneOn`・`streak`・`habitRecord`）は、今までどおり低以上を「できた」と数えます。段階は `habitLevelOn(habit, day)` で読めます（アプリの振り返りで色を分けるのに使う）。

### 毎年の日付を決めたルーチン（次の 1 回だけを、1 行で）

毎年 12/25 のように、日付（か月）を決めた毎年の習慣は、**くり返す期日つきのやること**として扱います（0.14.0 から）。時間軸には、**次の 1 回だけ**を、期日つきのやることと同じ近さの決め方で、1 行だけ出します。

- **出る欄**: 3 か月より先 → 1年の列／3 か月以内 → 数か月の列／来週 → 今週の列の「来週」の欄／今週 → 今週の列／明日 → 今日の列の「明日」の欄／当日から（過ぎても、済ませるまで）→ 今日の列。前は、1年の列にいつも出したうえで、近づくと手前の列にも重ねて出していた
- **済ませたら**: チェックした日は、その欄に済みで残る（外せる）。**次の日からは、来年の回**が出る（ふつうは 1年の列）。早めに済ませても同じ
- **1年の列に並ぶのは**: 日付を決めていない毎年のもの（今年のうちに 1 回。今までどおり）と、次の回が 3 か月より先のもの。ここでは、並べ替え・プロジェクトのまとまり（▸ ● 毎年）が効く。手前の欄に出ている間は、点線のチェックで、並べ替えはしない
- **年をまたぐとき**: 1 月の誕生日は、12 月には（今年の分が済みでも）来年の回が数か月の列に出る。12 月のうちに済ませると、その回（来年の日）の記録になる
- **逃したとき**: 過ぎたものは、済ませるまで今日の列に残る。来年の回が 3 か月以内に近づいたら、来年の回に切り替わる（1 年近く前の分を、いつまでも出さない）
- **月だけ**（11 月 など）: その月が 3 か月以内に近づいたら、数か月の列（今日・今週には出さない）。過ぎても、まだなら数か月の列に残る
- プロジェクトのルーチン目標の行も、同じ「いまの回」で、済み・まだを出す
- 毎週◯曜・毎月◯日は、今までどおり（その期間の列に並び、近づくと手前の列にも出る）。間隔のある習慣（◯日ごと・◯週間ごと・◯か月ごと）は、同じ「次の 1 回だけ」の出し方（次の節）

### 間隔のある習慣（◯日ごと・◯週間ごと・◯か月ごと。前にやってから数える）

5 日に 1 回・数週間に 1 回・2〜3 か月に 1 回の、だいたいの決まりごと（水やり・美容院・免許や契約の更新・3 か月ごとの支払いなど）のための、くり返しです（◯か月ごとは 0.12.0 から、◯日ごと・◯週間ごとは 0.14.0 から）。暦（週・月）では区切らず、**前にやってから数えます**。

- **決め方**: 時間軸は、毎日・毎週・毎月の習慣の … →「間隔を決める…」。小窓で、数（2〜99）と単位（日・週間・か月）と、前にやった日を決める。プロジェクトは、くり返しの欄で「2日ごと・3日ごと・5日ごと・2週間ごと・3週間ごと・2か月ごと・3か月ごと・4か月ごと・半年ごと」（足す欄でも選べる）。ほかの数は「ほかの間隔…」で、同じ小窓が開く
- **時間軸には、次の 1 回だけ**（0.14.0 から。毎年の日付を決めたルーチンと同じ）: やった日から数えた期日の近さで、出る欄が決まる。3 か月より先 → 1年の列／3 か月以内 → 数か月の列／来週 → 今週の列の「来週」の欄／今週 → 今週の列／明日 → 今日の列の「明日」の欄／期日から（過ぎても、済ませるまで）→ 今日の列。出るのは、いつも 1 行だけ
- **済ませたら**: チェックした日は、その欄に済みで残る（外せる）。**次の日からは、次の回**が、その期日の近さに合う欄に出る（5日ごとなら、たいてい今週か来週）。前の版の「期日の 1 か月前まで、済みのまま数か月の列に残る」は、やめた
- **行の印**: まだの間は「〜3/7」（3/7 までに。過ぎると色が変わる）。チェックした日は「次 3/7」。まだ 1 回もやっていなければ「3日ごと」などの名前。印を押すと、間隔と「前にやった日」を直す小窓が開く
- **まだ 1 回もやっていないもの**: 期日が決まらないので、もとの期間の列（◯日ごとは今日・◯週間ごとは今週・◯か月ごとは数か月）に、まだの行で並ぶ。はじめてチェックした日から数える
- **チェックした日から数え直す**: 遅れてやっても、早めにやっても（明日・来週の欄の行をチェックしても）、次の期日は、やった日から数える
- **チェックを外す**: いちばん新しいチェックが消え、その前のチェックがあれば、そこから数え直す
- **前にやった日**: 小窓で、前にやった日を入れられる（今日までの日）。前から続けているものを入れるときに。空なら「まだ 1 回もやっていない」として始まる
- **並べ替え・ドラッグ**: 期日の近さで出ている行（チェックの枠が点線）は、並べ替えない。もとの期間の列に出ている間は、今までどおり動かせる。ほかの期間の列へドラッグすると、間隔は外れて、ふつうの毎日・毎週・毎月になる
- 毎週の曜日・毎月の「その日」（20日・月末）は、間隔のある習慣では使わない。毎年には、間隔を付けない（毎年は、月と日を決める）
- データは、`Habit.every`（2〜99 の数。`period` が `'day'`・`'week'`・`'month'` のときに効き、その単位で数える。3日ごと = `period: 'day', every: 3`）
- **アプリの側で**: 毎日の習慣だけを数える画面（達成の表・連続の日数など）では、`isRolling(habit)` のものを外す（◯日ごとは、毎日やるものではない）

### 色を合わせる

見た目は `.planner` の中だけに効き、色は変数で決まります。使う側の CSS で上書きすると、アプリの色に合わせられます。

```css
.planner {
  --pl-accent: #2563eb;   /* 決定のボタン・今日の列・ドラッグの線 */
  --pl-panel: #fff;       /* 列・カード・チェックの丸と四角の中 */
  --pl-panel-2: #f3f4f6;  /* 入力欄・行にマウスを乗せたとき */
  --pl-border: #e5e7eb;
  --pl-text: #111827;
  --pl-muted: #6b7280;
  --pl-sticky-top: 56px;  /* 上に固定の見出しがあるページでは、その高さ */
}
```

ほかに `--pl-page-bg`・`--pl-accent-text`・`--pl-danger`・`--pl-warning`・`--pl-ok` があります。プロジェクトの色は `PROJECT_COLORS`（`teal`・`blue` など 8 色）。

習慣の 3 段階の色は `--pl-tier-top`（上。濃紫 `#4a2a6e`、暗い画面では `#a07cd0`）・`--pl-tier-top-text`（濃紫の上の ✓ と文字の色）・`--pl-tier-low`（低。`--pl-accent` を薄くした緑）です。中は `--pl-accent` です。

チェックの丸・四角の枠は、`--pl-muted` と `--pl-border` を混ぜた色です（区切り線より濃い）。中は `--pl-panel` で塗るので、中のプロジェクトの灰色（`--pl-panel-2`）や「今日」の色の帯の上でも見えます。

## 土台（core）

### データの形

```ts
import type { PlannerData, Task, Habit, Project } from '@shiodome47/planner/core'

const data: PlannerData = { tasks: [], habits: [], projects: [] }
```

| 形 | 中身 |
|---|---|
| `Task` | やること。`horizon`（列）・`priority`（A〜D・P）・`due`（期日 YYYY-MM-DD）・`projectId` など。回数の目標は `count`（`target` めざす数・`done` 今の数・`log` 日ごとに足した数）。やめたものは `canceled: true`（`doneAt` にやめた日時） |
| `Habit` | 習慣（くり返し）。記録（`history`）が上限で古い日を消したら、残っている一番古い日を `historyFrom` に。`period`（毎日・毎週・毎月・毎年）と「その日」（`weekday`・`day`・`yearDay`）。終えたら `endedAt`・`endedAs`（`'graduated'` 卒業／`'paused'` お休み）・`endNote`（ひとこと）。また始めたら、休んでいた間を `breaks` に残す。3 段階は `tiers`（`low`・`mid`・`top` の中身）と `levels`（チェックした日ごとの段階 1 低・2 中・3 上。無い日は段階を付ける前のチェック）。`every`（2〜99）を付けた毎日・毎週・毎月の習慣は「◯日ごと・◯週間ごと・◯か月ごと」（前にやってから数える） |
| `Project` | プロジェクト・テーマ。テーマの中にプロジェクトを入れられる（1 段だけ）。`goalId` は、そのプロジェクトが「中身」になっている期日目標 |

アプリは、`PlannerData` に自分の項目（日記など）を足した形で持って構いません。土台の関数は、足した項目を変えずに残します。

### 変更は「返す」だけ。保存はアプリが行う

関数はデータを直接は書き換えず、**変更（`Changes`）を返します**。アプリはそれを保存先に書き、`applyChanges` で手元のデータにも当てます。保存先（IndexedDB・サーバー・同期）は自由に選べます。

```ts
import { applyChanges, buildColumns, newTask, newHabit, withDay, toggleDone, HORIZON_NAME } from '@shiodome47/planner/core'

const now = new Date()

// 期日つきのやること → 期日から、出す列が自動で決まる（2 日後なら「今週」）
data = applyChanges(data, { tasks: [newTask(data, { title: '総会の資料をつくる', horizon: 'pool', priority: 'B', due: '2026-11-21' }, now)] })

// くり返し: 毎月 第 2 日曜 → その日がある週は「今週」、その日は「今日」の列にも自動で出る
data = applyChanges(data, { habits: [withDay(newHabit(data, { title: '役員会', period: 'month' }, now), 'w2-0')] })

// 列ごとに並べる（番号 A1・B1 … も付く）
for (const col of buildColumns(data, now)) {
  console.log(HORIZON_NAME[col.horizon], col.tasks.map((v) => `${v.label} ${v.task.title}`))
}

// 終える
data = applyChanges(data, toggleDone(data, data.tasks[0], now))
```

「今」（`now`）は、関数に渡します。テストしやすく、2 台の端末で結果がずれないようにするためです。日付が変わっても保存してあるデータは書き換えず、表示するときに判断します（同期で競合しないように）。

### おもな関数

| 分類 | 関数 |
|---|---|
| 時間軸 | `buildColumns(data, now)` 列ごとの表示（やること・習慣・明日の欄・来週の欄）／`todayMarks(data, now)` 今日のもの（習慣・やることと、済んだか）／`horizonForDue(due, now)` 期日から列／`effectiveHorizon(task, now)`／`emptyPriorityGaps(present)` 空の優先度を、並びのどこに出すか（ドラッグの落とし先）／`taskList(task, now)` やることが、いま出ている欄（today・tomorrow・week・nextweek・month・year・life）／`TASK_LISTS` 欄の並び／`listColumn(list)` 欄のある列 |
| やること | `newTask` `toggleDone` `placeDown`（今日やる、などで下ろす）`returnUp` `moveTo` `moveStep` `setPriority` `setDue` `removeTask` `reorderTasks` `postponeToTomorrow` `bringToToday` `cancelTask`（やめる。取り消しは `toggleDone`）／`setDoneDay(data, task, day, now)` 終えた日を決める（まだのものは、その日に終えたことにする。終えたものは、終えた日を変える。先の日・やめたものは何もしない）／`dropTask(data, task, list, { overId, after, priority }, now)` ドラッグで、ほかの欄へ落とす（移す・下ろし直す・元に戻す・下ろす、を見分ける）／`taskDropBlock(data, task, list, now)` 落とせないわけ（`done`・`dated`・`habit`。落とせるなら undefined）／`taskDropTargets(data, task, now)` 落とせる欄 |
| 習慣 | `newHabit` `toggleHabit` `toggleHabitAll` `checkHabitFor`（時間軸の行のチェック。週・月の変わり目の「その日」は、その日の期間に付ける）`placeHabitDown` `habitToTask` `removeHabit`（下ろした先のまだのものも消す）`reorderHabits` `reorderRoutine`（プロジェクトのルーチン目標の並べ替え）`moveHabitToProject`（ほかのプロジェクトへ移す・外す。下ろした先のまだのやることもそろえる）`moveHabitToPeriod(data, habit, period, ids, { overId, after, projectId }, now)`（ドラッグで、ほかの期間の列へ移す）`habitChecked(habit, now)`（今、済みか。間隔のある習慣は、今日チェックしたか）`setHabitCheckDay(data, habit, day, now)`（その日にできたことにする・チェックした日を変える） |
| 習慣を終える | `endHabit(data, habit, 'graduated' \| 'paused', ひとこと, now)` 卒業・お休み（終えた習慣なら、終え方とひとことだけ変える）／`resumeHabit(data, habit, now)` また始める／`endedHabits(habits)` 終えた習慣を新しい順に。`buildColumns` の列は、終えた習慣を `habits` に入れず `ended` に入れる |
| くり返しの「その日」 | 毎月: `withDay(habit, 20 \| 'end' \| 'w2-3' \| 'wL-5')`／毎週・毎年: `withWhen(habit, 3 \| '12-06' \| '12')`／`whenLabel` `whenDate` `monthDayDate`／`yearlyOccurrence(habit, now)` 毎年の日付を決めた習慣の「いまの回」（その日 `due`・済みか `checked`・出す欄 `list`）／`isYearlyDated(habit)` `yearlyDate(habit, year)`。`buildColumns` の列には、明日・来週の欄に出す習慣（`tomorrowHabits`・`nextWeekHabits`）もある |
| 間隔のある習慣 | `setHabitEvery(habit, 3 \| undefined, now, 'day' \| 'week' \| 'month')` 間隔を決める（単位を省くと、今のくり返しのまま）・外す／`setHabitLastDone(habit, day \| undefined, now)` 前にやった日を決める・直す／`isRolling(habit)`／`rollingLast(habit)` 前にやった日／`rollingDue(habit)` 次の期日／`addEvery(day, 3, 'week')` 間隔のぶん先の日／`rollingOccurrence(habit, now)` 間隔のある習慣の「いまの回」（期日 `due`・済みか `checked`・出す欄 `list`）／`habitOccurrence(habit, now)` 毎年の日付つき・間隔のある習慣を、まとめて見る（どちらでもなければ undefined）／`repeatName(habit)` くり返しの名前（毎月・3日ごと・2週間ごと・半年ごと …）／`everyName(3, 'week')`／`EVERY_UNITS` `EVERY_UNIT_NAME`（日・週間・か月）`EVERY_PRESETS`（よく使う数）`EVERY_MAX`（99）。`newHabit` は `every` を受け取る。前の版の `rollingOpenFrom`（また「まだ」に戻る日）は、なくした |
| プロジェクト | `newProject` `topProjects` `childProjects` `moveProject` `removeProject` `reorderProjects` `projectGoals`（終えていないもの・終えたもの＝新しく終えた順）`reorderGoals` |
| 習慣の 3 段階 | `setHabitTiers(habit, { low, mid, top } \| undefined, now)` 3 段階にする・中身を変える・やめる／`setHabitLevel(habit, day, 1 \| 2 \| 3, now)` その日（その期間）の段階を決める／`habitLevelOn(habit, day)` その日の段階（記録が無ければ undefined）／`tiersLabel(tiers)` 「低 3分・中 10分・上 30分」／`LEVEL_NAME` 低・中・上。チェック（`toggleHabit` など）で「低」が付き、外すと消える |
| 回数の目標 | `setCount(data, task, { target, done } \| undefined, now)` 回数の目標にする・直す・やめる／`addCount(data, task, 1, now)` 足す（-1 でへらす）／`countedTask(data, task)` 数える項目（下ろした先なら元）／`countsOn(data, day)` その日に足した回数 |
| 目標を細かく分ける | `splitGoal(data, goal, name, now)` 中身のプロジェクトを作る／`linkGoal(data, goal, project, now)` 今あるものをつなぐ／`unlinkGoal(project, now)`／`goalBreakdown(data, goal)` 中身と進み具合／`breakdownOf(data, project)` どの目標の中身か／`linkableProjects(data, goal)` つなげるもの |
| 振り返り | `doneOn(data, day, now)` その日に済ませたこと（やめたものは入れない）／`canceledOn(data, day, now)` その日にやめたこと／`streak(habit, now)` 続いた日数／`toggleHabitOnDay` `finishOnDay`（過ぎた日に付け直す）／`habitActiveOn(habit, day)` その日に続けていたか（始める前・終えたあと・休んでいた間は数えない。「毎日 3/4」の分母に使う）／`habitRecord(habit, now)` 始めてから終えるまでの、できた数と期間の数 |
| 日付 | `dayKey` `weekKey` `weekStart` `addDays` `periodLabel` `dueLabel` `shortDueLabel` |
| 当てる・取り消す | `applyChanges(data, changes)` ／ `mergeById(list, puts, deleteIds)` ／ `undoChanges(data, changes, now)` 変更を元に戻す変更（data は、当てる前のデータ。「取り消す」のため） |

画面の言葉（`HORIZON_NAME`・`PRIORITY_NAME`・`PERIOD_NAME` など）は日本語です。

## English

Building blocks for a timeline (today / this week / months / this year / life) and projects, taken from the Magic Lamp app. Screens: `<Timeline data now onChange />` (`@shiodome47/planner/timeline`) and `<Projects data now onChange />` (`@shiodome47/planner/projects`); import `@shiodome47/planner/style.css`. Styles apply only inside `.planner`; override `--pl-*` variables to match your app. `@shiodome47/planner/core` holds the data model (`Task`, `Habit`, `Project`, `PlannerData`) and the rules — which column a dated task belongs to, the next date of a recurring habit ("2nd Sunday of each month", "every December 6"), placing, finishing and reordering, and review helpers. On the timeline, a project's habits (2+ in a column) collapse into one row ("▸ Yoga — 7 left"); the projects screen has a "Today" toggle that highlights what is in today's column (`todayMarks`). Tasks can be counted goals (`count`: target / done / per-day log; `setCount` / `addCount`), shown as "20/100 回 ＋1". A goal can be broken down into its own project (`splitGoal` / `linkGoal`, stored as `Project.goalId`); the goal row shows the inner project's progress. Habits can be ended as "graduated" or "paused" (`endHabit` / `resumeHabit`); their check history is kept, they move to a collapsed "past habits" list, and `habitActiveOn` / `habitRecord` count only the days a habit was active. A habit can have three tiers — low / mid / top (`tiers`, `setHabitTiers`): checking it records "low", and the row shows 低・中・上 to raise that day's level (`setHabitLevel`, read with `habitLevelOn`); the checkbox turns pale green for low and deep purple for top. Functions never mutate data; they return `Changes`, which you save wherever you like and apply locally with `applyChanges`. Pass the current time (`now`) explicitly. UI labels are Japanese.

## License

MIT
