import { useState, type ReactNode } from 'react'
import { download, periods, reviewText, selectReports, type ReviewDay } from './index.js'

export interface JournalEntry {
  star: boolean
  raw: string
  summary: string
  next: string
}
export function JournalFields({
  note,
  change,
  placeholder,
  starIcon,
}: {
  note: JournalEntry
  change: (patch: Partial<JournalEntry>) => void
  placeholder?: string
  starIcon?: ReactNode
}) {
  return (
    <>
      <button
        type="button"
        className={note.star ? 'gold' : 'soft'}
        aria-pressed={note.star}
        onClick={() => change({ star: !note.star })}
      >
        {starIcon}うまくいった日
      </button>
      <label>
        気づき・原文
        <textarea
          rows={6}
          value={note.raw}
          onChange={(e) => change({ raw: e.target.value })}
          placeholder={placeholder}
        />
      </label>
      <label>
        まとめ
        <textarea value={note.summary} onChange={(e) => change({ summary: e.target.value })} />
      </label>
      <label>
        次に繰り返したいこと
        <textarea value={note.next} onChange={(e) => change({ next: e.target.value })} />
      </label>
    </>
  )
}
export function useReviewPeriod(day: string) {
  const presets = periods(day)
  const [start, from] = useState(presets[1][1]),
    [end, to] = useState(presets[1][2]),
    [stars, filter] = useState(false)
  const range = start + ' 〜 ' + end + (stars ? '　★ うまくいった日' : '')
  const valid = !!start && !!end && start <= end
  const controls = (
    <>
      <div className="actions presets">
        {presets.map(([s, a, b]) => (
          <button
            type="button"
            key={s}
            className={a === start && b === end ? 'soft' : ''}
            onClick={() => {
              from(a)
              to(b)
            }}
          >
            {s}
          </button>
        ))}
      </div>
      <div className="fields">
        <label>
          開始日
          <input type="date" value={start} onChange={(e) => from(e.target.value)} />
        </label>
        <label>
          終了日
          <input type="date" value={end} onChange={(e) => to(e.target.value)} />
        </label>
      </div>
      {!valid && <small role="alert">開始日と終了日を確認してください。</small>}
    </>
  )
  const favorite = (
    <button
      type="button"
      className={stars ? 'gold' : 'text'}
      aria-pressed={stars}
      onClick={() => filter(!stars)}
    >
      <span aria-hidden="true">★</span>うまくいった日だけ
    </button>
  )
  return { start, end, stars, range, valid, controls, favorite }
}

export interface ExportOptions {
  title: string
  range: string
  days: readonly ReviewDay[]
  file: string
  summary?: string
  notify: (message: string) => void
}
export function useReviewExport({ title, range, days, file, summary, notify }: ExportOptions) {
  const [size, paper] = useState('A5')
  const [exclude, omit] = useState<string[]>([])
  const [details, includeDetails] = useState(true)
  const [images, includeImages] = useState(false)
  const fields = Array.from(new Set(days.flatMap((d) => d.fields.map(([k]) => k))))
  const data = selectReports(days, { exclude, details, images })
  const text = (md: boolean) => reviewText(title, range, data, md)
  const controls = (
    <fieldset disabled={!data.length} className="stack review-export">
      <small>{data.length}日分をこの端末で出力します。AIへの自動送信はありません。</small>
      <details>
        <summary>出力する項目を選ぶ</summary>
        <div className="actions">
          <label>
            <input type="checkbox" checked={details} onChange={(e) => includeDetails(e.target.checked)} />
            練習の内訳とメモ
          </label>
          {fields.map((key) => (
            <label key={key}>
              <input
                type="checkbox"
                checked={!exclude.includes(key)}
                onChange={() =>
                  omit((old) => (old.includes(key) ? old.filter((k) => k !== key) : old.concat(key)))
                }
              />
              {key}
            </label>
          ))}
          {days.some((d) => d.images?.length) && (
            <label>
              <input type="checkbox" checked={images} onChange={(e) => includeImages(e.target.checked)} />
              印刷に画像を含める
            </label>
          )}
        </div>
      </details>
      <div className="actions">
        <select aria-label="用紙" value={size} onChange={(e) => paper(e.target.value === 'A4' ? 'A4' : 'A5')}>
          <option value="A5">A5 手帳用</option>
          <option value="A4">A4</option>
        </select>
        <button type="button" className="primary" onClick={() => window.print()}>
          印刷・PDF保存
        </button>
      </div>
      <button
        type="button"
        onClick={async () => {
          try {
            await navigator.clipboard.writeText(text(true))
            notify('選んだ項目を Markdown でコピーしました')
          } catch {
            notify('コピーできません。下のボタンで保存できます')
          }
        }}
      >
        AI用にコピー
      </button>
      <div className="actions">
        <button type="button" onClick={() => download(file + '.md', text(true), 'text/markdown')}>
          Markdown
        </button>
        <button type="button" onClick={() => download(file + '.txt', text(false))}>
          テキスト
        </button>
      </div>
    </fieldset>
  )
  const print = (
    <>
      <style>{'@media print{@page { size: ' + size + ' portrait; margin: 14mm 12mm 15mm 16mm; }}'}</style>
      <div className="printOnly">
        <h1>{title}</h1>
        <p>
          {range}　{summary}
        </p>
        {data.map((d) => (
          <section key={d.day}>
            <h2>
              {d.day} {d.star ? '★ うまくいった日' : ''}　{d.total}
            </h2>
            {d.items.map((x, i) => (
              <p key={i}>{x}</p>
            ))}
            {d.fields.map(
              ([k, v]) =>
                v && (
                  <div key={k}>
                    <h3>{k}</h3>
                    <p>{v}</p>
                  </div>
                ),
            )}
            {d.images?.map(({ src, alt }, i) => (
              <img key={i} src={src} alt={alt} style={{ maxWidth: '100%', maxHeight: '60vh' }} />
            ))}
          </section>
        ))}
      </div>
    </>
  )
  return { controls, print }
}
