import { sum, type Schedule } from './config.js'
import type { Day, Entry, State, Material, Swap, Row, Plan, Slot, Step } from './types.js'

export function history(c: Schedule, state: State, today: Day) {
  const ids = new Set(c.materials.map((m) => m.id)),
    seen = new Set<string>()
  return state.entries
    .filter((e) => {
      if (!e.id || seen.has(e.id) || !ids.has(e.subject) || e.day > today || !c.calendar.has(e.day))
        return false
      seen.add(e.id)
      return true
    })
    .sort((a, b) => b.day.localeCompare(a.day) || (b.at ?? 0) - (a.at ?? 0))
}

function counts(entries: Entry[]) {
  const n = new Map<string, number>()
  for (const e of entries) n.set(e.subject, (n.get(e.subject) ?? 0) + 1)
  return n
}

// A completed exchange can borrow from a later week. Trade the debt back
// into that week, preserving both the column totals and the subject totals.
export function balance(
  c: Pick<Schedule, 'periods' | 'materials'>,
  entries: Entry[],
  swaps: readonly Swap[],
  regrouped = false,
): Material[] {
  if (!swaps.length) return c.materials
  // In a regrouped view an earlier exchange can shift the order across a later boundary.
  const rows = c.materials.map((m) => ({ ...m, weeks: m.weeks.slice() }))
  const log = new Map(entries.map((e) => [e.id, e]))
  for (const [w, period] of c.periods.slice(0, -1).entries()) {
    const moved = swaps.filter((s) => {
      const e = log.get(s.id + ':' + s.to)
      return (
        (regrouped || s.day >= period.start) && s.day <= period.end && e?.day === s.day && e.subject === s.to
      )
    })
    if (!moved.length) continue
    const n = counts(entries.filter((e) => e.day <= period.end))
    const debt = (m: Material) => (n.get(m.id) ?? 0) - sum(m.weeks.slice(0, w + 1))
    const spare = (m: Material) => m.weeks[w] > 0 && debt(m) < 0
    for (const to of rows) {
      while (debt(to) > 0) {
        const i = to.weeks.findIndex((v, j) => j > w && v > 0)
        if (i < 0) break
        const from =
          rows.find((r) => spare(r) && moved.some((s) => s.from === r.id && s.to === to.id)) ??
          rows.find((r) => spare(r) && moved.some((s) => s.from === r.id)) ??
          rows.find(spare)
        if (!from) break
        from.weeks[w]--
        from.weeks[i]++
        to.weeks[w]++
        to.weeks[i]--
      }
    }
  }
  return rows
}

function instruction(row: Material, done: number, c: Schedule, session: number): Step | undefined {
  const f = c.fixed
  // When preparation was missed but the session ran, resume preparation first.
  if (f && row.id === f.subject && session) {
    const finished = Math.min(session, f.tasks.length)
    if (done - finished < f.after) done -= finished
  }
  for (const step of row.steps) if ((done -= step[0]) < 0) return step
}

export function calculate(c: Schedule, state: State, today: Day, entries: Entry[]): Plan {
  const { fixed: f, goal } = c,
    info = c.calendar.get(today)
  const day = info ? info.index + 1 : today < c.start ? 0 : c.days.length + 1
  const week = info?.week ?? (day ? c.periods.length - 1 : 0)
  const completed = entries.filter((e) => e.day === today).reverse(),
    count = completed.length
  const previous = entries.filter((e) => e.day < today)
  const swaps = state.swaps ?? []
  const before = counts(previous),
    all = counts(entries)
  const session = f ? entries.filter((e) => e.day === f.day && e.subject === f.subject).length : 0
  const summarize = (materials: Material[]): Row[] =>
    materials.map((m) => {
      const prior = sum(m.weeks.slice(0, week)),
        assigned = m.weeks[week],
        due = prior + assigned
      const actual = all.get(m.id) ?? 0,
        done = Math.min(m.total, actual)
      let limit = m.total
      if (f && m.id === f.subject) {
        if (today < f.day) limit = f.after
        else if (today === f.day) limit = Math.min(m.total, (before.get(m.id) ?? 0) + f.tasks.length)
      }
      return {
        ...m,
        weeks: m.weeks.slice(),
        done,
        actual,
        prior,
        assigned,
        due,
        limit,
        left: Math.max(0, due - done),
        behind: Math.max(0, prior - done),
        step: instruction(m, done, c, session),
      }
    })
  let rows = summarize(balance(c, previous, swaps))
  const done = sum(rows.map((r) => r.done)),
    remaining = goal - done
  const capacity = info ? info.available - Math.min(count, info.cap) : day ? 0 : c.days[0].available
  const priorDone = sum(rows.map((r) => Math.min(before.get(r.id) ?? 0, r.total)))
  const deficit = info ? Math.max(0, info.prior - priorDone) : 0
  const catchUp =
    !!info &&
    !info.reserve &&
    deficit > 0 &&
    info.cap > info.target &&
    remaining > 0 &&
    sum(rows.map((r) => r.left)) > 0
  const target = info
    ? Math.min(goal - priorDone, info.reserve ? info.cap : Math.min(info.cap, info.target + deficit))
    : 0
  const fixedRow = f && today === f.day ? rows.find((r) => r.id === f.subject) : undefined
  const fixedLeft = fixedRow ? Math.max(0, fixedRow.limit - fixedRow.done) : 0
  const projected = new Map(before)
  function suggest(totals: Map<string, number>) {
    if (fixedRow && (totals.get(fixedRow.id) ?? 0) < fixedRow.limit) return fixedRow
    let best: Row | undefined,
      score = 0
    for (const row of rows) {
      const gap = Math.min(row.limit, row.due) - (totals.get(row.id) ?? 0)
      const weight = gap / Math.max(1, row.assigned)
      if (weight > score) {
        score = weight
        best = row
      }
    }
    return best
  }
  // Stable identities depend only on earlier days, never the order of today's checks.
  const slots: Slot[] = []
  const limit = info ? (info.reserve ? info.cap : info.target) : 0
  for (let i = 0; i < limit; i++) {
    const row = suggest(projected)
    if (!row) break
    const n = (projected.get(row.id) ?? 0) + 1,
      occurrence = n - (before.get(row.id) ?? 0)
    const key = 'daily-' + today + '-' + row.id + '-' + occurrence
    const fixed = row === fixedRow
    slots.push({
      key,
      baseKey: key,
      original: row.id,
      row,
      fixed,
      task: fixed ? f!.tasks[occurrence - 1] : row.title,
    })
    projected.set(row.id, n)
  }
  const dailyGoal = slots.length
  const bySubject = new Map(rows.map((r) => [r.id, r]))
  for (const s of slots) {
    if (s.fixed || completed.some((e) => e.id === s.key)) continue
    const logged = completed.find((e) => e.id === s.key + ':' + e.subject)
    const choice = swaps.find((x) => x.day === today && x.id === s.key && x.from === s.original)
    const row = bySubject.get(logged?.subject ?? choice?.to ?? '')
    if (row && row.id !== s.original && (logged || row.done < row.limit)) {
      s.row = row
      s.key += ':' + row.id
      s.changed = true
    }
  }
  const edits = state.edits?.filter((e) => e.day === today) ?? []
  const later = new Set<string>()
  for (const e of edits) {
    if (e.slot) later.add(e.slot)
    const row = bySubject.get(e.subject ?? '')
    if (row && e.id.startsWith('extra-') && !slots.some((s) => s.key === e.id))
      slots.push({ key: e.id, row, extra: true, task: row.title })
  }
  // Match by identity before assigning older, unslotted records by subject.
  const unmatched = completed.filter((e) => {
    const slot = slots.find((s) => s.key === e.id && s.row.id === e.subject)
    if (slot) slot.entry = e
    return !slot
  })
  const recorded: Slot[] = []
  for (const entry of unmatched) {
    const reserve = entry.id.startsWith('reserve-')
    const open =
      !entry.id.startsWith('extra-') && !reserve && slots.find((s) => !s.entry && s.row.id === entry.subject)
    if (open) open.entry = entry
    else {
      const row = bySubject.get(entry.subject)!
      recorded.push({ key: entry.id, entry, row, reserve, extra: !reserve, task: row.title })
    }
  }
  // Reconcile stale edits after backfill. Actual practice always wins.
  const space = (r: Row) => r.limit - r.done - slots.filter((s) => !s.entry && s.row === r).length
  for (let i = slots.length - 1; i >= 0; i--) {
    const s = slots[i]
    if (s.entry || space(s.row) >= 0 || (!s.changed && !s.extra)) continue
    const alt =
      !s.extra && (rows.find((r) => r.id === s.original && space(r) > 0) ?? rows.find((r) => space(r) > 0))
    if (alt) {
      s.row = alt
      s.changed = alt.id !== s.original
      s.key = s.baseKey! + (s.changed ? ':' + alt.id : '')
    } else slots.splice(i, 1)
  }
  for (let i = slots.length - 1; i >= 0; i--)
    if (!slots[i].entry && space(slots[i].row) < 0) slots.splice(i, 1)
  slots.push(...recorded)
  if (catchUp && count >= dailyGoal && count < target && slots.every((s) => s.entry)) {
    const row = suggest(all)
    if (row) {
      const suffix = count === dailyGoal ? '' : '-' + (count - dailyGoal + 1)
      slots.push({ key: 'reserve-' + today + '-' + row.id + suffix, row, reserve: true, task: row.title })
    }
  }
  const deferred = slots.filter((s) => !s.entry && later.has(s.key))
  const checklist = slots.filter((s) => !deferred.includes(s))
  if (checklist.some((s) => s.changed)) {
    const pending = checklist
      .filter((s) => !s.entry && !s.reserve)
      .map((s) => ({ day: today, id: s.key, subject: s.row.id }))
    rows = summarize(balance(c, entries.concat(pending), swaps))
    for (const slot of slots) slot.row = rows.find((r) => r.id === slot.row.id)!
  }
  for (const s of checklist.concat(deferred)) {
    const n = before.get(s.row.id) ?? 0
    s.step = instruction(
      s.row,
      s.fixed && f ? f.after + n - (all.get(s.row.id) ?? 0) + session : n,
      c,
      today === f?.day ? 0 : session,
    )
    if (!s.fixed) s.task = s.step?.[1] ?? s.row.title
    before.set(s.row.id, n + 1)
  }
  return {
    today,
    weekStart: 'plan',
    periods: c.periods,
    day,
    week,
    rows,
    entries,
    done,
    remaining,
    count,
    left: sum(rows.map((r) => r.left)),
    behind: sum(rows.map((r) => r.behind)),
    capacity,
    buffer: capacity - remaining,
    target,
    dailyGoal,
    catchUp,
    fixedLeft,
    next: checklist.find((s) => !s.entry)?.row ?? null,
    checklist,
    deferred,
  }
}
