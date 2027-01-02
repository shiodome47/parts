import { dateNumber, iso, ensure } from './config.js'
import type { Plan, Forecast, Row } from './types.js'
import type { Outline, OutlineRow } from './outline.js'

export interface SheetPlan extends Plan {
  outlines: Record<string, Outline>
}
export interface SheetCell extends OutlineRow {
  id: string
  row: Row
  day?: string
  index?: number
}
export type SheetOrder = 'date' | 'material' | 'weekly'

// Allocate by position, never by task text. Fixed sessions can supply explicit positions.
export function sheetRows(plan: SheetPlan, forecast: Forecast | null, order: SheetOrder): SheetCell[] {
  const dates = new Map<string, { day: string; index: number }>()
  const fixed = new Set(
    plan.rows.filter((r) => plan.outlines[r.id].rows.some((c) => c.fixed)).map((r) => r.id),
  )
  const pending = new Map(
    plan.rows.map((r) => [r.id, plan.outlines[r.id].rows.filter((c) => !c.entry).values()]),
  )
  for (const [day, group] of forecast?.days ?? []) {
    for (const item of group.items) {
      if (item.done) continue
      const subject = item.row.id
      const explicit = (item as { outlineRow?: OutlineRow }).outlineRow
      if (!explicit && fixed.has(subject)) continue
      let cell = explicit ?? pending.get(subject)?.next().value
      while (cell && !explicit && dates.has(subject + ':' + cell.number))
        cell = pending.get(subject)?.next().value
      if (!cell) continue
      const id = subject + ':' + cell.number
      if (!dates.has(id)) dates.set(id, { day, index: dates.size })
    }
  }
  const cells = plan.rows.flatMap((row) =>
    plan.outlines[row.id].rows.map((cell) => {
      const id = row.id + ':' + cell.number
      const slot = dates.get(id)
      return { ...cell, id, row, day: cell.entry?.day ?? slot?.day, index: cell.entry ? -1 : slot?.index }
    }),
  )
  if (order === 'date')
    cells.sort(
      (a, b) =>
        (a.day ?? 'z').localeCompare(b.day ?? 'z') ||
        (a.index ?? 0) - (b.index ?? 0) ||
        (a.entry?.at ?? 0) - (b.entry?.at ?? 0),
    )
  return cells
}

// The caller selects qualifying, unique completions. Include rest days and today.
// Date-only UTC arithmetic keeps calendar boundaries independent of the browser zone.
export function completionPace({
  start,
  today,
  target,
  days,
  planned,
}: {
  start: string
  today: string
  target: number
  days: readonly string[]
  planned: string
}) {
  ensure(Number.isSafeInteger(target) && target > 0, 'invalid target')
  const now = dateNumber(today)
  dateNumber(start)
  dateNumber(planned)
  const valid = days.filter((day) => dateNumber(day) <= now).sort()
  const done = valid.length,
    left = Math.max(0, target - done)
  const first = valid[0] && valid[0] < start ? valid[0] : start
  const span = Math.max(1, Math.min(7, now - dateNumber(first) + 1))
  const since = iso(now + 1 - span),
    recent = valid.filter((day) => day >= since).length
  const achieved = valid[target - 1] ?? null
  const expected = achieved ?? (recent ? iso(now + Math.ceil((left * span) / recent)) : null)
  const milestone = Math.min(target, (Math.floor(done / 100) + 1) * 100)
  return { done, target, left, span, since, recent, planned, achieved, expected, milestone }
}
