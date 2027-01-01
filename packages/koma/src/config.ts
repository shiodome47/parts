import type { Config, Day, Material, Period } from './types.js'

export function ensure(value: unknown, message: string): asserts value {
  if (!value) throw new RangeError('koma: ' + message)
}
export function dateNumber(day: Day) {
  const n = Date.parse(day + 'T00:00:00Z')
  ensure(
    /^\d{4}-\d{2}-\d{2}$/.test(day) && Number.isFinite(n) && iso(n / 86400000) === day,
    'invalid date ' + day,
  )
  return n / 86400000
}
export const iso = (n: number) => new Date(n * 86400000).toISOString().slice(0, 10)
export const sum = (ns: readonly number[]) => ns.reduce((a, b) => a + b, 0)
const count = (n: number, max = 100000) => Number.isSafeInteger(n) && n >= 0 && n <= max

/** Weighted fair allocation. Round cumulative period totals, never each cell separately. */
function distribute(materials: Material[], weights: number[], goal: number) {
  const total = sum(weights)
  ensure(total > 0, 'no scheduled work days')
  let cumulative = 0,
    assigned = 0
  const used = materials.map(() => 0)
  weights.forEach((weight) => {
    cumulative += weight
    const stop = Math.round((cumulative * goal) / total)
    const cells = used.map(() => 0)
    while (assigned < stop) {
      let best = -1,
        score = -Infinity
      materials.forEach((m, i) => {
        const debt = (assigned + 1) * m.total - used[i] * goal
        if (used[i] < m.total && debt > score) {
          best = i
          score = debt
        }
      })
      used[best]++
      cells[best]++
      assigned++
    }
    materials.forEach((m, i) => {
      m.weeks = [...m.weeks, cells[i]]
    })
  })
}

export function prepare(config: Config) {
  const { start, end, daily, capacity = daily, reserveDays = 0, subjects, minutes, overrides = {} } = config
  const first = dateNumber(start),
    length = dateNumber(end) - first + 1
  ensure(length > 0 && length <= 366, 'plan must span 1–366 days')
  ensure(count(reserveDays, length - 1), 'invalid reserveDays')
  ensure(
    count(daily, 100) && daily > 0 && count(capacity, 100) && capacity >= daily,
    'invalid daily or capacity',
  )
  ensure(minutes === undefined || (count(minutes, 1440) && minutes > 0), 'invalid minutes')
  const regular = length - reserveDays
  for (const day of Object.keys(overrides)) {
    dateNumber(day)
    ensure(day >= start && day <= end, 'override outside plan')
  }
  const periods: Period[] = Array.from({ length: Math.ceil(regular / 7) }, (_, i) => ({
    start: iso(first + 7 * i),
    end: iso(first + Math.min(7 * i + 6, regular - 1)),
  }))
  const weights = periods.map(() => 0)

  const days = Array.from({ length }, (_, i) => {
    const day = iso(first + i),
      override = overrides[day]
    const reserve = i >= regular
    const target = override?.daily ?? (reserve ? 0 : daily)
    const cap = override ? (override.capacity ?? target) : capacity
    ensure(
      count(target, 100) && count(cap, 100) && cap >= target && (!reserve || target === 0),
      'invalid override ' + day,
    )
    const week = Math.min(Math.floor(i / 7), periods.length - 1)
    const prior = 0
    weights[week] += target

    return { index: i, day, week, prior, target, cap, reserve, available: 0 }
  })
  let available = 0
  for (let i = length - 1; i >= 0; i--) days[i].available = available += days[i].cap
  ensure(subjects.length > 0 && subjects.length <= 100, 'expected 1–100 subjects')
  const ids = new Set<string>(),
    manual = subjects[0].weeks !== undefined
  const materials: Material[] = subjects.map((s) => {
    ensure(
      typeof s.id === 'string' && s.id.trim() && !s.id.includes(':') && !ids.has(s.id),
      'invalid or duplicate subject id',
    )
    ids.add(s.id)
    ensure(typeof s.title === 'string' && s.title.trim(), 'missing title')
    ensure(manual === (s.weeks !== undefined), 'choose either weeks or total for all subjects')
    const weeks = s.weeks ? [...s.weeks] : []
    ensure(!manual || (weeks.length === periods.length && weeks.every((n) => count(n))), 'invalid weeks')
    const total = s.total ?? sum(weeks)
    ensure(count(total) && total > 0 && (!manual || total === sum(weeks)), 'invalid total')
    const steps = s.steps?.map((step) => [...step] as const) ?? [[total, s.title] as const]
    ensure(
      steps.every(([n, t]) => count(n) && n > 0 && t.trim()) && sum(steps.map(([n]) => n)) === total,
      'invalid steps ' + s.id,
    )
    return { id: s.id, title: s.title, color: s.color, total, weeks, steps }
  })
  const goal = sum(materials.map((s) => s.total))
  ensure(count(goal), 'goal exceeds 100000')
  if (!manual) distribute(materials, weights, goal)
  // Unused slots in a lighter week are not arrears for the next week.
  let due = 0,
    planned = 0
  for (const d of days) {
    if (d.index % 7 === 0 && !d.reserve) due += sum(materials.map((m) => m.weeks[d.week]))
    d.prior = planned
    planned = Math.min(due, planned + d.target)
  }
  for (const m of materials) {
    m.steps.forEach((step) => Object.freeze(step))
    Object.freeze(m.steps)
    Object.freeze(m.weeks)
    Object.freeze(m)
  }
  const fixed = config.fixed && { ...config.fixed, tasks: [...config.fixed.tasks] }
  if (fixed) {
    const session = days.find((d) => d.day === fixed.day)
    const row = materials.find((m) => m.id === fixed.subject)
    ensure(
      session &&
        row &&
        count(fixed.after) &&
        fixed.tasks.length > 0 &&
        fixed.tasks.length <= session.target &&
        fixed.tasks.every((t) => t.trim()) &&
        fixed.after + fixed.tasks.length <= row.total,
      'invalid fixed session',
    )
  }
  return {
    calendar: new Map(days.map((d) => [d.day, d])),
    days,
    goal,
    materials,
    periods,
    fixed,
    minutes,
    start,
    end,
  }
}
export type Schedule = ReturnType<typeof prepare>
