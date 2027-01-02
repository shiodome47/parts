import { useMemo, useState, type ReactNode } from 'react'
import { dateNumber, iso } from './config.js'
import { extraCapacity, swapChoices, firstWeekday, isWeekStart } from './core.js'
import type { Action, Day, Koma, Plan, Slot, State } from './types.js'
export * from './core.js'

export interface KomaViewProps {
  planner: Koma
  state: State
  today: Day
}
export interface KomaTodayProps extends KomaViewProps {
  onChange: (next: State, action: Action) => void
  /** Unique for each addition, including offline across devices. */
  makeId?: () => string
  renderTask?: (slot: Slot) => ReactNode
  memoPlaceholder?: string
}
export interface KomaBoardProps extends KomaTodayProps {
  title?: string
  className?: string
}

const short = (day: Day) => Number(day.slice(5, 7)) + '/' + Number(day.slice(-2))
const uid = () => globalThis.crypto.randomUUID()
const dot = (color?: string) => <i aria-hidden="true" className="km-dot" style={{ backgroundColor: color }} />
type Send = (action: Action) => void

function Editor({
  slot,
  plan,
  send,
  renderTask,
  memoPlaceholder,
}: {
  slot: Slot
  plan: Plan
  send: Send
} & Pick<KomaTodayProps, 'renderTask' | 'memoPlaceholder'>) {
  const { entry, row, key, task } = slot
  const [open, setOpen] = useState(false)
  const choices = swapChoices(plan, slot)
  const name = row.title === task ? row.title : row.title + ' ' + task
  const action = entry ? 'メモ' : '入替'
  return (
    <li data-done={!!entry}>
      <div className="km-line">
        <button
          type="button"
          className="km-check"
          aria-pressed={!!entry}
          aria-label={name + (entry?.memo ? ' の完了を編集' : entry ? ' の完了を取り消す' : ' を完了')}
          onClick={() => {
            if (entry?.memo) {
              setOpen(true)
              return
            }
            send(entry ? { type: 'undo', id: entry.id } : { type: 'check', key, at: Date.now() })
            setOpen(false)
          }}
        >
          <span aria-hidden="true" style={!entry ? { borderColor: row.color } : undefined}>
            {entry ? '✓' : ''}
          </span>
        </button>
        <div className="km-grow">
          <strong>{row.title}</strong>
          {slot.fixed
            ? ' ・連続'
            : slot.extra
              ? ' ・追加'
              : slot.reserve
                ? ' ・予備'
                : slot.changed
                  ? ' ・入替済'
                  : ''}
          <small>
            {entry?.memo || (renderTask ? renderTask(slot) : task !== row.title ? task : slot.step?.[2])}
          </small>
        </div>
        {(entry || choices.length > 0) && (
          <button
            type="button"
            aria-expanded={open}
            aria-label={name + ' ' + action}
            onClick={() => setOpen(!open)}
          >
            {open ? '閉じる' : action}
          </button>
        )}
      </div>
      {open &&
        (entry ? (
          <form
            className="km-form"
            onSubmit={(event) => {
              event.preventDefault()
              send({
                type: 'memo',
                id: entry.id,
                memo: String(new FormData(event.currentTarget).get('note')).trim(),
              })
              setOpen(false)
            }}
          >
            <label>
              何をどれだけ進めた？
              <textarea name="note" defaultValue={entry.memo} placeholder={memoPlaceholder} />
            </label>
            <div className="km-line">
              <button
                type="button"
                onClick={() => {
                  send({ type: 'undo', id: entry.id })
                  setOpen(false)
                }}
              >
                {entry.memo ? 'メモと完了を取り消す' : '完了を取り消す'}
              </button>
              <button className="km-main" type="submit">
                保存
              </button>
            </div>
          </form>
        ) : (
          <div className="km-form">
            代わりに取り組むもの
            {choices.map((r) => (
              <button
                type="button"
                key={r.id}
                onClick={() => {
                  setOpen(false)
                  send({ type: 'swap', key, to: r.id })
                }}
              >
                {dot(r.color)}
                {r.title}
                {slot.original === r.id ? ' に戻す' : ''}
              </button>
            ))}
          </div>
        ))}
    </li>
  )
}

function Today({ p, send, props }: { p: Plan; send: Send; props: KomaTodayProps }) {
  const [panel, setPanel] = useState<'add' | 'organize' | null>(null)
  const [subject, select] = useState('')
  const choices = p.rows.filter((r) => extraCapacity(p, r) > 0)
  const chosen = choices.find((r) => r.id === subject) ?? choices[0]
  const pending = p.checklist.filter((s) => !s.entry).concat(p.deferred)
  const active = p.today >= props.planner.start && p.today <= props.planner.end
  return (
    <section className="koma km-section">
      <h3>
        今日のコマ{' '}
        <span aria-live="polite">
          {p.count} 完了{p.dailyGoal > 0 ? ' / 予定 ' + p.dailyGoal : ''}
        </span>
      </h3>
      {p.catchUp && <p>遅れを取り戻すために、今日は予備を含めて{p.target}コマが目安です。</p>}
      <ul className="km-list">
        {p.checklist.map((s) => (
          <Editor
            key={s.key}
            slot={s}
            plan={p}
            send={send}
            renderTask={props.renderTask}
            memoPlaceholder={props.memoPlaceholder}
          />
        ))}
      </ul>
      {!p.next && (
        <p>
          {!p.remaining
            ? 'すべて完了しました！'
            : !active
              ? p.day
                ? '計画期間が終了しました。'
                : short(props.planner.start) + ' からスタート。'
              : p.deferred.length
                ? '残りは明日以降に回しました。'
                : p.count
                  ? '今日の予定は完了です！'
                  : '今日は予定がありません。'}
        </p>
      )}
      {active && (
        <div className="km-tools">
          {!!chosen && (
            <button
              type="button"
              aria-expanded={panel === 'add'}
              onClick={() => setPanel(panel === 'add' ? null : 'add')}
            >
              ＋ コマを追加
            </button>
          )}
          {!!pending.length && p.today < props.planner.end && (
            <button
              type="button"
              aria-expanded={panel === 'organize'}
              onClick={() => setPanel(panel === 'organize' ? null : 'organize')}
            >
              予定を整理{p.deferred.length ? ' (' + p.deferred.length + ')' : ''}
            </button>
          )}
        </div>
      )}
      {panel === 'add' && chosen && (
        <form
          className="km-form"
          onSubmit={(event) => {
            event.preventDefault()
            const data = new FormData(event.currentTarget)
            send({
              type: 'add',
              subject: chosen.id,
              count: Number(data.get('count')),
              batchId: (props.makeId ?? uid)(),
              completed: data.has('done'),
              at: Date.now(),
            })
            setPanel(null)
          }}
        >
          <label>
            追加する項目
            <select value={chosen.id} onChange={(e) => select(e.target.value)}>
              {choices.map((r) => (
                <option key={r.id} value={r.id}>
                  {r.title}
                </option>
              ))}
            </select>
          </label>
          <label>
            コマ数
            <input
              key={chosen.id}
              type="number"
              inputMode="numeric"
              name="count"
              required
              min={1}
              max={Math.min(100, extraCapacity(p, chosen))}
              defaultValue={1}
            />
          </label>
          <label>
            <input type="checkbox" name="done" /> 完了として記録する
          </label>
          <small>元の予定はそのまま残ります。</small>
          <button className="km-main" type="submit">
            追加する
          </button>
        </form>
      )}
      {panel === 'organize' && pending.length > 0 && (
        <form
          className="km-form"
          onSubmit={(event) => {
            event.preventDefault()
            const data = new FormData(event.currentTarget)
            send({ type: 'organize', changes: pending.map((s) => ({ key: s.key, defer: data.has(s.key) })) })
            setPanel(null)
          }}
        >
          <strong>明日以降に回すコマを選択</strong>
          {pending.map((s) => (
            <label key={s.key}>
              <input type="checkbox" name={s.key} defaultChecked={p.deferred.includes(s)} /> {s.row.title}
              {s.task !== s.row.title ? ' ・' + s.task : ''}
            </label>
          ))}
          <small>チェックを外すと今日に戻ります。日付が変わると、実績から残りを再配分します。</small>
          <button className="km-main" type="submit">
            決定
          </button>
        </form>
      )}
    </section>
  )
}
export function KomaToday(props: KomaTodayProps) {
  const { planner, state, today, onChange } = props
  const send: Send = (a) => {
    const next = planner.apply(state, today, a)
    if (next !== state) onChange(next, a)
  }
  return <Today key={today} p={planner.plan(state, today)} props={props} send={send} />
}

export function KomaTable({ planner, state, today }: KomaViewProps) {
  const p = planner.plan(state, today)
  return (
    <section className="koma km-section">
      <h3>
        配分表 <span>あと {p.remaining} コマ</span>
      </h3>
      <div className="km-scroll" tabIndex={0} role="region" aria-label="期間別の配分">
        <table>
          <thead>
            <tr>
              <th scope="col">項目</th>
              <th scope="col">完了 / 全体</th>
              {p.periods.map((w, i) => (
                <th scope="col" key={w.start} data-now={p.week === i}>
                  {short(w.start)}〜<br />
                  {short(w.end)}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {p.rows.map((r) => (
              <tr key={r.id}>
                <th scope="row">
                  {dot(r.color)}
                  {r.title}
                </th>
                <td>
                  {r.done} / {r.total}
                  <progress max={r.total} value={r.done} />
                </td>
                {r.weeks.map((n, i) => (
                  <td key={i} data-now={p.week === i}>
                    {n}
                  </td>
                ))}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </section>
  )
}

const clamp = (d: Day, p: Koma) => (d < p.start ? p.start : d > p.end ? p.end : d)
export function KomaCalendar({ planner, state, today }: KomaViewProps) {
  const [date, pick] = useState<Day>()
  const selected = clamp(date ?? today, planner)
  const month = selected.slice(0, 7)
  const first = dateNumber(month + '-01')
  const weekday = firstWeekday(planner.start, state.weekStart ?? planner.weekStart)
  const labels = '日月火水木金土'.repeat(2).slice(weekday, weekday + 7)
  const start = first - ((((first + 4 - weekday) % 7) + 7) % 7)
  const last = Array.from({ length: 31 }, (_, i) => iso(first + i))
    .filter((d) => d.startsWith(month))
    .at(-1)!
  const days = Array.from({ length: Math.ceil((dateNumber(last) - start + 1) / 7) * 7 }, (_, i) =>
    iso(start + i),
  )
  const future = useMemo(() => planner.forecast(state, today), [planner, state, today])
  const past = useMemo(() => {
    const grouped = new Map<Day, typeof state.entries>()
    for (const e of planner.plan(state, today).entries) grouped.set(e.day, [...(grouped.get(e.day) ?? []), e])
    return grouped
  }, [planner, state, today])
  const info = future.days.get(selected)
  const records = past.get(selected) ?? []
  const rows = planner.plan(state, today).rows
  return (
    <section className="koma km-section">
      <div className="km-line">
        <button
          type="button"
          aria-label="前の月"
          disabled={planner.start.slice(0, 7) >= month}
          onClick={() => pick(iso(first - 1))}
        >
          ‹
        </button>
        <h3>
          {month.slice(0, 4)}年{Number(month.slice(5))}月
        </h3>
        <button
          type="button"
          aria-label="次の月"
          disabled={planner.end.slice(0, 7) <= month}
          onClick={() => pick(iso(dateNumber(last) + 1).slice(0, 7) + '-01')}
        >
          ›
        </button>
      </div>
      <div className="km-calendar">
        {Array.from(labels, (v) => (
          <small key={v}>{v}</small>
        ))}
        {days.map((d) => {
          if (!d.startsWith(month) || d < planner.start || d > planner.end) return <span key={d} />
          const items = future.days.get(d)?.items
          const list =
            items?.map((i) => i.row) ?? past.get(d)?.map((e) => rows.find((r) => r.id === e.subject)!) ?? []
          const n = past.get(d)?.length ?? 0
          return (
            <button
              type="button"
              key={d}
              aria-label={short(d) + ' ' + n + 'コマ完了 ' + (list.length - n) + 'コマ予定'}
              aria-pressed={selected === d}
              aria-current={d === today ? 'date' : undefined}
              onClick={() => pick(d)}
            >
              {Number(d.slice(-2))}
              <small>{list.length ? (d >= today ? n + '/' + list.length : '✓' + n) : '–'}</small>
              <span>
                {list.slice(0, 5).map((r, i) => (
                  <i key={i} style={{ backgroundColor: r.color }} />
                ))}
              </span>
            </button>
          )
        })}
      </div>
      <small>完了 / 予定合計　色は配分表の項目です。</small>
      <h3 aria-live="polite">
        {short(selected)} の{selected < today ? '記録' : '内訳'}
        <button type="button" onClick={() => pick(undefined)}>
          今日へ
        </button>
      </h3>
      <ul className="km-list">
        {info
          ? info.items.map((i, j) => (
              <li key={j}>
                {dot(i.row.color)}
                {i.done ? '✓ ' : ''}
                {i.row.title}
                {i.extra ? '（追加）' : i.reserve ? '（予備）' : ''}
                <small>{i.entry?.memo || (i.task !== i.row.title ? i.task : '')}</small>
              </li>
            ))
          : records.map((e) => {
              const r = rows.find((r) => r.id === e.subject)!
              return (
                <li key={e.id}>
                  {dot(r.color)}
                  {r.title}
                  <small>{e.memo}</small>
                </li>
              )
            })}
      </ul>
      {!(info?.items.length || records.length) && <p>この日の{info ? '予定' : '記録'}はありません。</p>}
      {!!info?.changes.length && (
        <p>
          入替による変化　
          {info.changes.map((x) => x.subject.title + ' ' + (x.delta > 0 ? '+' : '') + x.delta).join('、')}
        </p>
      )}
      {future.remaining > 0 && <p>この予定では期限までに {future.remaining} コマ残ります。</p>}
    </section>
  )
}

export function KomaWeekSettings({ planner, state, today, onChange }: KomaTodayProps) {
  const value = state.weekStart ?? planner.weekStart
  return (
    <label className="koma km-week">
      週の始まり
      <select
        value={value}
        onChange={(e) => {
          const value = e.target.value
          if (!isWeekStart(value)) return
          const action = { type: 'weekStart', value } as const
          const next = planner.apply(state, today, action)
          if (next !== state) onChange(next, action)
        }}
      >
        <option value="monday">月曜日</option>
        <option value="sunday">日曜日</option>
        <option value="plan">開始日から7日ごと</option>
      </select>
    </label>
  )
}
export function KomaBoard({ title = 'コマの計画', className = '', ...props }: KomaBoardProps) {
  const { planner, state, today } = props
  const p = planner.plan(state, today)
  const [view, setView] = useState(0)
  return (
    <div className={'koma km-board ' + className}>
      <header>
        <small>
          {short(planner.start)} 〜 {short(planner.end)}
          {planner.minutes ? '　1コマ ' + planner.minutes + '分' : ''}
        </small>
        <h2>{title}</h2>
        <div className="km-line">
          <strong>
            {p.done} / {planner.goal} コマ
          </strong>
          <span>{p.buffer < 0 ? '不足 ' + -p.buffer : '予備 ' + p.buffer}コマ</span>
        </div>
        <progress aria-label="全体の進み具合" max={planner.goal} value={p.done} />
        <small>
          第{p.week + 1}週（{short(p.periods[p.week].start)}〜{short(p.periods[p.week].end)}）まで　あと{' '}
          {p.left} コマ
        </small>
      </header>
      <div className="km-nav">
        {['今日', '配分表', 'カレンダー'].map((name, i) => (
          <button type="button" key={name} aria-pressed={i === view} onClick={() => setView(i)}>
            {name}
          </button>
        ))}
      </div>
      {view === 0 ? (
        <KomaToday {...props} />
      ) : view === 1 ? (
        <>
          <KomaWeekSettings {...props} />
          <KomaTable {...props} />
        </>
      ) : (
        <KomaCalendar {...props} />
      )}
    </div>
  )
}

export * from './OutlineEditor.js'
export * from './KomaSheet.js'
