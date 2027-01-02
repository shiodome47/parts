/** 1-based material positions. No edits to the completion log or to the planner. */
export interface OutlineEntry {
  id: string
  day: string
  at?: number
}
export interface OutlineInput {
  total: number
  entries: readonly OutlineEntry[]
  suggestions?: readonly string[]
  /** Omitted = suggestion. An explicit empty string leaves the cell blank. */
  values?: Readonly<Record<number, string>>
  /** Fixed-day practice may be completed before all preparation is done. */
  fixed?: { day: string; after: number; count: number }
  today?: string
}
export interface OutlineRow {
  number: number
  text: string
  entry?: OutlineEntry
  fixed: boolean
}
export interface OutlineChange {
  number: number
  previous: string
  text: string
}
export interface Outline {
  rows: OutlineRow[]
  done: number
  next?: OutlineRow
}
export function makeOutline({ total, entries, values, suggestions, fixed, today }: OutlineInput): Outline {
  if (!Number.isSafeInteger(total) || total < 0) throw new RangeError('Invalid outline total')
  const rows: OutlineRow[] = Array.from({ length: total }, (_, i) => ({
    number: i + 1,
    text: values?.[i + 1] ?? suggestions?.[i] ?? '',
    fixed: !!fixed && i >= fixed.after && i < fixed.after + fixed.count,
  }))
  const ordered = [...entries].sort(
    (a, b) => a.day.localeCompare(b.day) || (a.at ?? 0) - (b.at ?? 0) || a.id.localeCompare(b.id),
  )
  const used = new Set<string>()
  if (fixed) {
    let position = fixed.after
    for (const entry of ordered)
      if (entry.day === fixed.day && rows[position]?.fixed && !used.has(entry.id)) {
        rows[position++].entry = entry
        used.add(entry.id)
      }
  }
  let index = 0
  for (const entry of ordered) {
    if (used.has(entry.id)) continue
    while (rows[index]?.entry) index++
    if (!rows[index]) break
    rows[index++].entry = entry
    used.add(entry.id)
  }
  const next =
    fixed && today === fixed.day
      ? rows.find((r) => r.fixed && !r.entry)
      : rows.find((r) => !r.entry && (!fixed || !today || today > fixed.day || r.number <= fixed.after))
  return { rows, done: used.size, next }
}
