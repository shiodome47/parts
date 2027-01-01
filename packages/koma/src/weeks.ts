import { dateNumber, ensure, sum, type Schedule } from './config.js'
import { balance, calculate } from './plan.js'
import type { Day, Entry, Period, State, WeekStart, Plan } from './types.js'

export function isWeekStart(value: unknown): value is WeekStart {
  return value === 'monday' || value === 'sunday' || value === 'plan'
}

/** Sunday = 0, matching Date.getDay(). Use the plan date, not the current month. */
export function firstWeekday(start: Day, mode: WeekStart = 'monday') {
  ensure(isWeekStart(mode), 'invalid weekStart')
  return mode === 'plan' ? (((dateNumber(start) + 4) % 7) + 7) % 7 : mode === 'sunday' ? 0 : 1
}

// Never reinterpret saved seven-day quotas or regenerate slot IDs when the
// user changes the reporting week. Split quotas where the baseline days fall.
function calendar(c: Schedule, mode: WeekStart) {
  const weekday = firstWeekday(c.start, mode)
  if (weekday === firstWeekday(c.start, 'plan')) return c
  const periods: Period[] = []
  const columns = new Map<Day, number>()
  const baseline: Entry[] = []
  const materials = c.materials.map((m) => ({ ...m, weeks: [] as number[] }))
  const used = new Map<string, number>()
  for (const day of c.days) {
    if (day.reserve) break
    if (!day.index || firstWeekday(day.day, 'plan') === weekday) {
      periods.push({ start: day.day, end: day.day })
      materials.forEach((m) => m.weeks.push(0))
    }
    const w = periods.length - 1
    periods[w].end = day.day
    columns.set(day.day, w)
    const p = calculate(c, { entries: baseline }, day.day, baseline)
    for (const s of p.checklist) {
      if (s.reserve) continue
      const subject = s.row.id
      baseline.push({ id: s.key, day: day.day, subject })
      used.set(subject, (used.get(subject) ?? 0) + 1)
    }
    // A missed or impossible quota still belongs to its original deadline.
    // Never count it twice if the scheduler later suggests it as catch-up.
    for (const [i, row] of p.rows.entries()) {
      const m = materials[i]
      const n = c.periods[day.week].end === day.day ? row.due : Math.min(row.due, used.get(row.id) ?? 0)
      m.weeks[w] += Math.max(0, n - sum(m.weeks))
    }
  }
  return { periods, materials, columns }
}

export function weekReports(c: Schedule, defaultMode: WeekStart) {
  const cache = new Map<WeekStart, ReturnType<typeof calendar>>()
  function get(mode: WeekStart) {
    if (!cache.has(mode)) cache.set(mode, calendar(c, mode))
    return cache.get(mode)!
  }
  function report(p: Plan, state: State) {
    const mode = state.weekStart ?? defaultMode
    const view = get(mode)
    p.weekStart = mode
    if (!('columns' in view)) return p
    p.periods = view.periods
    const week = view.columns.get(p.today) ?? (p.today < c.start ? 0 : view.periods.length - 1)
    p.week = week
    const slots = p.checklist
    const entries = slots.some((s) => s.changed)
      ? p.entries.concat(
          slots
            .filter((s) => !s.entry && !s.reserve)
            .map((s) => ({ id: s.key, subject: s.row.id, day: p.today })),
        )
      : p.entries
    const materials = balance(view, entries, state.swaps ?? [], true)
    for (const [i, r] of p.rows.entries()) {
      r.weeks = materials[i].weeks.slice()
      r.assigned = r.weeks[week]
      r.prior = sum(r.weeks.slice(0, week))
      r.due = r.prior + r.assigned
      r.left = Math.max(0, r.due - r.done)
      r.behind = Math.max(0, r.prior - r.done)
    }
    p.left = sum(p.rows.map((r) => r.left))
    p.behind = sum(p.rows.map((r) => r.behind))
    return p
  }
  return { report, periods: get(defaultMode).periods }
}
