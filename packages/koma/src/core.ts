import { dateNumber, prepare, type Schedule } from './config.js'
import { history, calculate } from './plan.js'
import type { Action, Config, Day, Entry, Forecast, Koma, Plan, Row, Slot, State } from './types.js'
import { isWeekStart, weekReports } from './weeks.js'
export { firstWeekday, isWeekStart } from './weeks.js'
export type * from './types.js'

export function extraCapacity(plan: Plan, row: Row) {
  const pending = plan.checklist.concat(plan.deferred).filter((s) => !s.entry && s.row.id === row.id)
  return Math.max(0, row.limit - row.done - pending.length)
}
export function swapChoices(plan: Plan, slot?: Slot) {
  if (!slot || slot.entry || slot.fixed || slot.reserve || slot.extra) return []
  return plan.rows.filter((r) => r.id !== slot.row.id && extraCapacity(plan, r) > 0)
}

function apply(c: Schedule, p: Plan, state: State, a: Action): State {
  if (a.type === 'weekStart') {
    return isWeekStart(a.value) && p.weekStart !== a.value ? { ...state, weekStart: a.value } : state
  }
  const day = p.today
  if (!c.calendar.has(day)) return state
  const edits = state.edits ?? []
  switch (a.type) {
    case 'check': {
      const s = p.checklist.find((x) => x.key === a.key)
      if (!s || s.entry || state.entries.some((e) => e.id === s.key)) return state
      return { ...state, entries: [{ id: s.key, day, subject: s.row.id, at: a.at }, ...state.entries] }
    }
    case 'undo':
    case 'memo': {
      if (!p.entries.some((e) => e.id === a.id)) return state
      const entries =
        a.type === 'undo'
          ? state.entries.filter((e) => e.id !== a.id)
          : state.entries.map((e) => (e.id === a.id ? { ...e, memo: a.memo } : e))
      return { ...state, entries }
    }
    case 'swap': {
      const s = p.checklist.find((x) => x.key === a.key)
      if (!s?.baseKey || !s.original || !swapChoices(p, s).some((r) => r.id === a.to)) return state
      const swaps = (state.swaps ?? []).filter((x) => x.id !== s.baseKey)
      if (a.to !== s.original) swaps.push({ id: s.baseKey, day, from: s.original, to: a.to })
      return { ...state, swaps }
    }
    case 'add': {
      const row = p.rows.find((r) => r.id === a.subject)
      if (
        !row ||
        !a.batchId.trim() ||
        !Number.isInteger(a.count) ||
        a.count < 1 ||
        a.count > 100 ||
        a.count > extraCapacity(p, row)
      )
        return state
      const items = Array.from({ length: a.count }, (_, i) => ({
        id: 'extra-' + a.batchId + '-' + i,
        day,
        subject: a.subject,
      }))
      if (items.some((x) => edits.some((e) => e.id === x.id) || state.entries.some((e) => e.id === x.id)))
        return state
      return a.completed
        ? { ...state, entries: [...items.map((e) => ({ ...e, at: a.at })), ...state.entries] }
        : { ...state, edits: [...edits, ...items] }
    }
    case 'organize': {
      const pending = p.checklist.concat(p.deferred).filter((s) => !s.entry)
      const keys = new Set(a.changes.map((x) => x.key))
      if (
        !keys.size ||
        keys.size !== a.changes.length ||
        a.changes.some((x) => !pending.some((s) => s.key === x.key))
      )
        return state
      const next = edits.filter((e) => e.day !== day || !e.slot || !keys.has(e.slot))
      for (const x of a.changes) if (x.defer) next.push({ id: 'later-' + x.key, day, slot: x.key })
      return { ...state, edits: next }
    }
  }
}

// A forecast owns its synthetic entries. Never expose them to a persistence callback.
function project(
  c: Schedule,
  state: State,
  today: Day,
  entries: Entry[],
  report: ReturnType<typeof weekReports>['report'],
): Forecast {
  const days: Forecast['days'] = new Map()
  const { done, remaining } = calculate(c, state, today, entries)
  let left = remaining
  for (const info of c.days) {
    const day = info.day
    if (day < today) continue
    const p = report(calculate(c, state, day, entries), state)
    const items = []
    const itemsOfDay = p.checklist.slice()
    let count = p.count
    for (const s of itemsOfDay) {
      items.push({
        entry: s.entry,
        row: s.row,
        task: s.task,
        done: !!s.entry,
        reserve: !!s.reserve || info.reserve,
        fixed: !!s.fixed,
        extra: !!s.extra,
      })
      if (!s.entry) {
        entries.push({ id: s.key, subject: s.row.id, day })
        left--
        count++
      }
      // On the last item, check whether completing it unlocks a catch-up slot.
      if (s === itemsOfDay.at(-1) && p.catchUp && !p.deferred.length && count < p.target) {
        const extra = report(calculate(c, state, day, entries), state).checklist.find(
          (x) => x.reserve && !x.entry,
        )
        if (extra) itemsOfDay.push(extra)
      }
    }
    days.set(day, { items, changes: [], dailyGoal: p.dailyGoal, deferred: p.deferred.length })
  }
  return { days, done, remaining: left }
}

export function createKoma(config: Config): Koma {
  const c = prepare(config)
  const weekStart = config.weekStart ?? 'monday'
  const { report, periods } = weekReports(c, weekStart)
  function plan(state: State, today: Day) {
    dateNumber(today)
    return report(calculate(c, state, today, history(c, state, today)), state)
  }
  function forecast(state: State, today: Day) {
    dateNumber(today)
    const entries = history(c, state, today)
    const result = project(c, state, today, entries.slice(), report)
    const swaps = state.swaps ?? [],
      changed = swaps.filter((s) => s.day === today)
    if (!changed.length) return result
    const original = entries.map((e) => {
      const s = changed.find((x) => e.id === x.id + ':' + x.to)
      return s ? { ...e, id: s.id, subject: s.from } : e
    })
    const baseline = project(
      c,
      { ...state, swaps: swaps.filter((s) => s.day !== today) },
      today,
      original,
      report,
    )
    for (const [day, d] of result.days) {
      const before = baseline.days.get(day)!
      for (const subject of c.materials) {
        const delta =
          d.items.filter((i) => i.row.id === subject.id).length -
          before.items.filter((i) => i.row.id === subject.id).length
        if (delta) d.changes.push({ subject, delta })
      }
    }
    return result
  }
  return {
    start: c.start,
    end: c.end,
    goal: c.goal,
    minutes: c.minutes,
    weekStart,
    periods: periods.map((w) => ({ ...w })),
    plan,
    forecast,
    apply: (state, today, action) => apply(c, plan(state, today), state, action),
  }
}

export * from './outline.js'
export * from './sheet.js'
