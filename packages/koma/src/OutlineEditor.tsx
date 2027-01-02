import { useEffect, useRef, useState, type ReactNode } from 'react'
import type { Outline, OutlineChange, OutlineRow } from './outline.js'

export interface KomaOutlineProps {
  title: string
  outline: Outline
  /** Apply changes atomically. Rejection or false keeps the editor open. */
  onSave: (changes: OutlineChange[]) => void | boolean | Promise<boolean | void>
  /** Optional control beside the cell. Link log actions to row.entry.id, not row.number. */
  renderRowAction?: (row: OutlineRow) => ReactNode
  children?: ReactNode
}
export function KomaOutline(props: KomaOutlineProps) {
  const [open, setOpen] = useState(false)
  if (!props.outline.rows.length) return null
  return (
    <>
      <button
        className="km-outline-open"
        type="button"
        aria-haspopup="dialog"
        aria-label={props.title + 'の' + props.outline.rows.length + 'コマの内訳'}
        onClick={() => setOpen(true)}
      >
        {props.children ?? props.outline.rows.length + 'コマの内訳'} <span aria-hidden="true">›</span>
      </button>
      {open && <Editor {...props} close={() => setOpen(false)} />}
    </>
  )
}
const batch = 90
function Editor({
  outline,
  title,
  onSave,
  renderRowAction,
  close,
}: KomaOutlineProps & { close: () => void }) {
  const ref = useRef<HTMLDialogElement>(null)
  const fields = useRef(new Map<number, HTMLTextAreaElement>())
  const [original] = useState(() => outline.rows.map((r) => r.text))
  const [values, setValues] = useState(original)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [discard, setDiscard] = useState(false)
  const { next, rows, done } = outline
  const total = rows.length
  const [limit, show] = useState(Math.max(batch, Math.ceil((next?.number ?? 1) / 10) * 10))
  const count = Math.min(total, limit)
  const changes = values.flatMap((text, i) =>
    original[i] === text ? [] : [{ number: i + 1, previous: original[i], text }],
  )
  const changed = changes.length > 0
  function leave() {
    if (busy) return
    if (changed) setDiscard(true)
    else close()
  }
  useEffect(() => {
    const dialog = ref.current!
    dialog.showModal()
    if (next && next.number > 10) fields.current.get(next.number)?.scrollIntoView?.({ block: 'center' })
    return () => dialog.close()
  }, [])
  function write(n: number, texts: string[]) {
    setError('')
    setDiscard(false)
    setValues((prev) => {
      const copy = prev.slice()
      texts.slice(0, copy.length - n + 1).forEach((v, i) => {
        copy[n - 1 + i] = v
      })
      return copy
    })
  }
  async function save() {
    if (busy) return
    if (!changed) {
      close()
      return
    }
    setBusy(true)
    try {
      if (
        total !== original.length ||
        changes.some((c) => rows[c.number - 1].text !== c.previous && rows[c.number - 1].text !== c.text)
      ) {
        setError('別の画面で予定が変わりました。変更内容を控え、開き直してください。')
        return
      }
      if ((await onSave(changes)) === false) throw Error()
      close()
    } catch {
      setError('保存できませんでした。変更内容はこの画面に残っています。')
    } finally {
      setBusy(false)
    }
  }
  function line(row: OutlineRow) {
    const { number: n, entry, fixed } = row
    const active = n === next?.number
    return (
      <tr
        key={n}
        data-mark={entry ? 'done' : active ? 'next' : fixed ? 'fixed' : ''}
        aria-current={active ? 'step' : undefined}
      >
        <th scope="row">
          {entry ? '✓ ' : active ? '次 ' : ''}
          {n}
          {entry && (
            <small>
              {Number(entry.day.slice(5, 7))}/{Number(entry.day.slice(8, 10))}
            </small>
          )}
        </th>
        <td>
          <div className="ko-cell">
            <textarea
              ref={(el) => {
                if (el) fields.current.set(n, el)
                else fields.current.delete(n)
              }}
              aria-label={n + 'コマ目の内容'}
              placeholder="未定"
              rows={1}
              readOnly={busy}
              value={values[n - 1] ?? ''}
              onChange={(e) => write(n, [e.target.value])}
              onKeyDown={(e) => {
                if (e.key !== 'Enter' || e.nativeEvent.isComposing || e.keyCode === 229 || e.shiftKey || busy)
                  return
                e.preventDefault()
                const field = fields.current.get(n + 1)
                if (field) {
                  field.focus()
                  field.select()
                } else e.currentTarget.blur()
              }}
              onPaste={(e) => {
                if (busy) return
                const lines = e.clipboardData.getData('text/plain').split(/\r\n?|\n/)
                if (lines.length < 2) return
                e.preventDefault()
                if (lines.at(-1) === '') lines.pop()
                if (lines.length > total - n + 1) {
                  setError('残りの行に収まるように貼り付けてください。')
                  return
                }
                show((max) => Math.max(max, Math.ceil((n + lines.length - 1) / 10) * 10))
                write(n, lines)
              }}
            />
            {renderRowAction?.(row)}
          </div>
        </td>
      </tr>
    )
  }
  return (
    <dialog
      className="km-outline"
      ref={ref}
      aria-label={title + 'のコマの内訳'}
      onCancel={(e) => {
        e.preventDefault()
        e.stopPropagation()
        leave()
      }}
      onClick={(e) => e.stopPropagation()}
    >
      <div className="ko-head">
        <div className="ko-title">
          <strong>
            {title}　{total}コマの内訳
          </strong>
          <button type="button" disabled={busy} onClick={leave} aria-label="内訳を閉じる">
            ×
          </button>
        </div>
        <div className="ko-total">
          <span>
            {done} / {total} コマ完了
          </span>
          <progress value={done} max={total} />
          <span>残り{total - done}コマ</span>
        </div>
        {next && (
          <div className="ko-next">
            <b>次は{next.number}コマ目</b>
            <span>{values[next.number - 1]?.trim() || '未定'}</span>
          </div>
        )}
      </div>
      <div className="ko-scroll">
        <div className="ko-guide">完了した行も編集できます。空欄でも保存でき、実績の数は変わりません。</div>
        <div className="ko-grid">
          {Array.from({ length: Math.ceil(count / 10) }, (_, g) => (
            <table key={g} aria-label={g * 10 + 1 + '〜' + Math.min(count, g * 10 + 10) + 'コマ'}>
              <thead>
                <tr>
                  <th scope="col">コマ</th>
                  <th scope="col">予定・やったこと</th>
                </tr>
              </thead>
              <tbody>{rows.slice(10 * g, 10 * g + 10).map(line)}</tbody>
            </table>
          ))}
        </div>
        {total > limit && (
          <button type="button" onClick={() => show(limit + batch)}>
            続きを表示（あと{total - limit}コマ）
          </button>
        )}
      </div>
      <div className="ko-bottom">
        {error && <div role="alert">{error}</div>}
        {discard ? (
          <div className="ko-actions">
            <span>変更を破棄しますか？</span>
            <button type="button" onClick={() => setDiscard(false)}>
              編集に戻る
            </button>
            <button type="button" onClick={close}>
              破棄する
            </button>
          </div>
        ) : (
          <div className="ko-actions">
            <span aria-live="polite">
              空欄 {values.filter((v) => !v.trim()).length}コマ
              {changed ? '　変更 ' + changes.length + '件' : ''}
            </span>
            <button className="ko-save" type="button" disabled={busy} onClick={save}>
              {busy ? '保存中…' : changed ? '内訳を保存' : '閉じる'}
            </button>
          </div>
        )}
      </div>
    </dialog>
  )
}
