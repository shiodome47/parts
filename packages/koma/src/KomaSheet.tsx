import { useState, useRef, useLayoutEffect, type CSSProperties, type ReactNode } from 'react'
import { sheetRows, completionPace, type SheetPlan, type SheetCell, type SheetOrder } from './sheet.js'
import { dateNumber } from './config.js'
import type { Forecast, Row } from './types.js'
import type { OutlineChange } from './outline.js'
export interface SheetProps {
  plan: SheetPlan
  forecast: Forecast | null
  subjectLabel?: string
  label?: string
  initialOrder?: SheetOrder
  onSave: (row: Row, change: OutlineChange) => void | Promise<void>
  onOpen?: (row: Row) => void
  renderMemo?: (cell: SheetCell) => ReactNode
  weekly?: ReactNode
  footer?: ReactNode
}
const short = (day: string) => Number(day.slice(5, 7)) + '/' + Number(day.slice(8))
export function PaceSummary({ plan }: { plan: SheetPlan }) {
  const target = plan.rows.reduce((s, r) => s + r.total, 0)
  if (!target || !plan.periods.length) return null
  const pace = completionPace({
    start: plan.periods[0].start,
    today: plan.today,
    target,
    planned: plan.periods.at(-1)!.end,
    days: plan.rows.flatMap((r) => plan.outlines[r.id].rows.flatMap((c) => (c.entry ? [c.entry.day] : []))),
  })
  const { planned, expected, achieved, span, recent } = pace
  const delta = expected ? dateNumber(planned) - dateNumber(expected) : 0
  const date = (d: string) =>
    d.slice(0, 4) === plan.today.slice(0, 4) ? short(d) : d.slice(0, 4) + '年' + short(d)
  return (
    <details className="km-pace">
      <summary>
        目標 {date(planned)}　
        {achieved
          ? '達成 ' + date(achieved)
          : expected
            ? '今のペースなら ' + date(expected)
            : '達成予測は記録待ち'}
        {expected && <b>　{delta ? Math.abs(delta) + '日' + (delta > 0 ? '早い' : '遅い') : '予定どおり'}</b>}
      </summary>
      <small>
        直近{span}日で{recent}コマ。今日と休んだ日を含む最大7日間の平均で、明日からの残り日数を計算します。
      </small>
    </details>
  )
}

export function KomaMemoButton({
  title,
  number,
  hasMemo,
  onClick,
  children,
}: {
  title: string
  number: number
  hasMemo: boolean
  onClick: () => void
  children: ReactNode
}) {
  const label = title + ' ' + number + 'コマ目のメモを' + (hasMemo ? '編集' : '追加')
  return (
    <button
      type="button"
      className="outlineMemo"
      data-has-memo={hasMemo}
      title={label}
      aria-label={label}
      aria-haspopup="dialog"
      onClick={onClick}
    >
      {children}
    </button>
  )
}
export function KomaMemoForm({
  value,
  caption,
  placeholder,
  onSave,
  onBusy,
}: {
  value: string
  caption: ReactNode
  placeholder?: string
  onSave: (previous: string, text: string) => Promise<void>
  onBusy?: (busy: boolean) => void
}) {
  const [original] = useState(value)
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  return (
    <form
      className="stack"
      onSubmit={async (e) => {
        e.preventDefault()
        if (busy) return
        const text = String(new FormData(e.currentTarget).get('memo') ?? '')
        setBusy(true)
        onBusy?.(true)
        try {
          await onSave(original, text.trim() ? text : '')
        } catch (err) {
          setError(err instanceof Error ? err.message : 'メモを保存できませんでした。')
        } finally {
          setBusy(false)
          onBusy?.(false)
        }
      }}
    >
      <small>{caption}</small>
      <label>
        練習メモ
        <textarea name="memo" rows={4} readOnly={busy} defaultValue={original} placeholder={placeholder} />
      </label>
      <small>メモを消しても、内訳やコマ数は変わりません。</small>
      {error && <p role="alert">{error}</p>}
      <button type="submit" className="primary" disabled={busy}>
        {busy ? '保存中…' : 'メモを保存'}
      </button>
    </form>
  )
}
type Draft = { text: string; previous: string; failed?: boolean }
export function KomaSheet({
  plan,
  forecast,
  subjectLabel = '練習',
  label = 'コマの内訳',
  initialOrder = 'date',
  onSave,
  onOpen,
  renderMemo,
  weekly,
  footer,
}: SheetProps) {
  const [order, setOrder] = useState<SheetOrder>(initialOrder)
  const [subject, choose] = useState('')
  const [message, status] = useState('')
  const [drafts, setDrafts] = useState<Record<string, Draft>>({})
  const active = useRef<{ id: string; text: string } | null>(null)
  const box = useRef<HTMLDivElement>(null)
  const total = plan.rows.reduce((sum, r) => sum + r.total, 0)
  const rows = sheetRows(plan, forecast, order).filter((c) => !subject || c.row.id === subject)
  const [page, setPage] = useState<number | null>(null)
  const size = 500
  const todayPage =
    order === 'date' ? Math.max(0, Math.floor(rows.findIndex((c) => c.day === plan.today) / size)) : 0
  const offset = Math.min(page ?? todayPage, Math.max(0, Math.ceil(rows.length / size) - 1)) * size
  const visible = rows.slice(offset, offset + size)
  useLayoutEffect(() => {
    const b = box.current
    if (!b) return
    const first = order === 'date' && b.querySelector<HTMLTableRowElement>('tr[data-today]')
    b.scrollTop = first ? first.offsetTop - (b.querySelector('thead')?.offsetHeight ?? 0) : 0
  }, [order, subject, offset, plan.today])
  async function save(cell: SheetCell, draft: Draft) {
    const { id, number, row } = cell
    status('保存中…')
    try {
      if (draft.previous !== draft.text)
        await onSave(row, { number, previous: draft.previous, text: draft.text })
      setDrafts((old) => {
        if (!old[id]) return old
        const next = { ...old }
        if (old[id] === draft) delete next[id]
        else next[id] = { ...old[id], previous: draft.text }
        return next
      })
      status('保存済み')
    } catch {
      setDrafts((old) => (old[id] === draft ? { ...old, [id]: { ...draft, failed: true } } : old))
      status('未保存')
    }
  }
  const errors = Object.keys(drafts).filter((id) => drafts[id].failed)
  return (
    <section className="card studySheet km-sheet" aria-label={label}>
      <div className="between gridTitle">
        <h2>{total}コマの内訳</h2>
        <b>
          {plan.done} <span>/ {total} 完了</span>
        </b>
      </div>
      <div className="studyMeter">
        <div style={{ width: (total ? (100 * plan.done) / total : 0) + '%' }} />
      </div>
      <PaceSummary plan={plan} />
      <div className="between gridTools">
        <div role="group" aria-label="一覧の表示" className="studySort">
          {(['date', 'material', 'weekly'] as const).map((key, i) => (
            <button
              type="button"
              key={key}
              aria-pressed={order === key}
              onClick={() => {
                setPage(null)
                setOrder(key)
              }}
            >
              {['日付順', subjectLabel + '順', '週の配分'][i]}
            </button>
          ))}
        </div>
        {order !== 'weekly' && (
          <select
            aria-label={subjectLabel + 'で絞り込む'}
            value={subject}
            onChange={(e) => {
              setPage(null)
              choose(e.target.value)
            }}
          >
            <option value="">全{subjectLabel}</option>
            {plan.rows.map((r) => (
              <option key={r.id} value={r.id}>
                {r.title}　{r.done}/{r.total}
              </option>
            ))}
          </select>
        )}
      </div>
      {errors.length > 0 && (
        <div role="alert" className="km-error">
          保存できない行があります。内容を控えてから最新の記録を確認してください。
          <button
            type="button"
            onClick={() =>
              setDrafts((old) => Object.fromEntries(Object.entries(old).filter(([, v]) => !v.failed)))
            }
          >
            未保存の変更を破棄
          </button>
        </div>
      )}
      {order === 'weekly' ? (
        (weekly ?? (
          <div className="km-weeks">
            <table>
              <thead>
                <tr>
                  <th>期間</th>
                  {plan.rows.map((r) => (
                    <th key={r.id}>{r.title}</th>
                  ))}
                  <th>計</th>
                </tr>
              </thead>
              <tbody>
                {plan.periods.map((w, i) => (
                  <tr key={w.start}>
                    <td>
                      {short(w.start)}〜{short(w.end)}
                    </td>
                    {plan.rows.map((r) => (
                      <td key={r.id}>{r.weeks[i]}</td>
                    ))}
                    <td>{plan.rows.reduce((s, r) => s + (r.weeks[i] ?? 0), 0)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        ))
      ) : (
        <>
          <div className="studyScroll" ref={box} tabIndex={0} role="region" aria-label="コマの一覧">
            <table className="studyGrid">
              <thead>
                <tr>
                  <th>日付</th>
                  <th>{subjectLabel}</th>
                  <th>コマ</th>
                  <th>予定・やったこと</th>
                  <th>メモ</th>
                </tr>
              </thead>
              <tbody>
                {visible.map((cell, i) => {
                  const { row, number, entry, id, text, day } = cell
                  const today = day === plan.today
                  const separate =
                    i > 0 &&
                    (order === 'date' ? visible[i - 1].day !== day : visible[i - 1].row.id !== row.id)
                  return (
                    <tr
                      key={id}
                      data-today={today || undefined}
                      data-done={!!entry}
                      data-split={separate}
                      style={{ '--tint': row.color } as CSSProperties}
                    >
                      <td>
                        <span className="cellDay">
                          {entry && (
                            <svg width="14" height="14" viewBox="0 0 16 16" aria-label="完了">
                              <path d="M2 8l4 4 8-9" fill="none" stroke="currentColor" strokeWidth="2.5" />
                            </svg>
                          )}
                          {today ? '今日' : day ? short(day) : '未定'}
                        </span>
                      </td>
                      <td>
                        {onOpen ? (
                          <button type="button" className="cellBook" onClick={() => onOpen(row)}>
                            {row.title}
                          </button>
                        ) : (
                          <span className="cellBook">{row.title}</span>
                        )}
                      </td>
                      <td>
                        {number}
                        <span> / {row.total}</span>
                      </td>
                      <td>
                        <textarea
                          rows={1}
                          aria-label={row.title + ' ' + number + 'コマ目の内容'}
                          aria-invalid={drafts[id]?.failed}
                          value={drafts[id]?.text ?? text}
                          placeholder="未定"
                          onFocus={() => {
                            active.current = { id, text }
                          }}
                          onChange={(e) => {
                            const value = e.target.value
                            setDrafts((old) => ({
                              ...old,
                              [id]: {
                                previous:
                                  old[id]?.previous ??
                                  (active.current?.id === id ? active.current.text : text),
                                text: value,
                              },
                            }))
                            status('編集中')
                          }}
                          onBlur={() => {
                            if (drafts[id]) void save(cell, drafts[id])
                          }}
                          onKeyDown={(e) => {
                            if (e.nativeEvent.isComposing || e.keyCode === 229) return
                            if (e.key === 'Enter' && !e.shiftKey) {
                              e.preventDefault()
                              const next = e.currentTarget
                                .closest('tr')
                                ?.nextElementSibling?.querySelector('textarea')
                              if (next) {
                                next.focus()
                                next.select()
                              } else e.currentTarget.blur()
                            }
                          }}
                        />
                      </td>
                      <td>{entry && renderMemo?.(cell)}</td>
                    </tr>
                  )
                })}
              </tbody>
            </table>
          </div>
          <div className="between gridFooter">
            <small role="status">{message || '内容をタップして編集'}</small>
            {rows.length > size && (
              <div>
                <button type="button" disabled={!offset} onClick={() => setPage(offset / size - 1)}>
                  前へ
                </button>
                {offset + 1}〜{offset + visible.length}
                <button
                  type="button"
                  disabled={offset + size >= rows.length}
                  onClick={() => setPage(offset / size + 1)}
                >
                  次へ
                </button>
              </div>
            )}
            {footer}
          </div>
        </>
      )}
    </section>
  )
}
