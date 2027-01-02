import { describe, expect, it } from 'vitest'
import {
  applyChanges,
  buildColumns,
  cancelTask,
  newHabit,
  placeHabitAt,
  skipHabit,
  toggleDone,
  toggleHabit,
  unskipHabit,
} from '../logic'
import { addDays, dayKey } from '../period'
import { habitActiveOn, habitRecord, habitSkippedOn, streak } from '../review'
import type { Habit, PlannerData } from '../types'
import { habitChecked, rollingDue } from '../when'

/** 2026-12-09（水）。今週は 12/7〜12/13 */
const NOW = new Date(2026, 11, 9, 9, 0)
const at = (y: number, m: number, d: number) => new Date(y, m - 1, d, 9, 0)
const START = at(2026, 10, 1)
const of = (...habits: Habit[]): PlannerData => ({ tasks: [], habits, projects: [] })

/** 毎週・水曜の習慣（定例会） */
function weekly(title = '定例会'): Habit {
  return { ...newHabit(of(), { title, period: 'week' }, START), weekday: 3 }
}

/** どの欄に出ているか（済み・中止・まだ） */
function where(d: PlannerData, id: string, now: Date): string[] {
  const out: string[] = []
  const mark = (v: { checked: boolean; skipped: boolean }) => (v.checked ? '済' : v.skipped ? '中止' : 'まだ')
  for (const c of buildColumns(d, now)) {
    for (const v of c.habits) if (v.habit.id === id) out.push(`${c.horizon}${v.auto ? '' : '（並び）'}:${mark(v)}`)
    for (const v of c.tomorrowHabits) if (v.habit.id === id) out.push(`tomorrow:${mark(v)}`)
    for (const v of c.nextWeekHabits) if (v.habit.id === id) out.push(`nextweek:${mark(v)}`)
  }
  return out
}

describe('今回は中止（臨時の開催中止など）', () => {
  it('毎週の「その日」: 中止にすると、今日の欄から外れ、今週の並びでは「中止」。チェックは付かない', () => {
    const h = weekly()
    let d = of(h)
    expect(where(d, h.id, NOW)).toEqual(['today:まだ', 'week（並び）:まだ'])
    d = applyChanges(d, skipHabit(d, h, undefined, NOW))
    const after = d.habits[0]
    expect(after.skips).toEqual(['2026-12-09'])
    expect(habitChecked(after, NOW)).toBe(false)
    expect(where(d, h.id, NOW)).toEqual(['week（並び）:中止'])
    // 次の週は、また「まだ」で出る
    expect(where(d, h.id, at(2026, 12, 16))).toEqual(['today:まだ', 'week（並び）:まだ'])
  })

  it('取り消すと、また「まだ」に戻る。もう済んだ回・もう中止の回には付けない', () => {
    const h = weekly()
    let d = of(h)
    d = applyChanges(d, skipHabit(d, h, undefined, NOW))
    expect(skipHabit(d, d.habits[0], undefined, NOW)).toEqual({})
    d = applyChanges(d, unskipHabit(d.habits[0], undefined, NOW))
    expect(d.habits[0].skips).toBeUndefined()
    expect(where(d, h.id, NOW)).toEqual(['today:まだ', 'week（並び）:まだ'])
    const checked = toggleHabit(d.habits[0], NOW)
    expect(skipHabit(of(checked), checked, undefined, NOW)).toEqual({})
  })

  it('同じ週の別の日に中止にしても、その週の回の中止（週の途中で取り消しても戻る）', () => {
    const h = weekly()
    let d = of(h)
    d = applyChanges(d, skipHabit(d, h, at(2026, 12, 7), at(2026, 12, 7)))
    expect(where(d, h.id, NOW)).toEqual(['week（並び）:中止'])
    d = applyChanges(d, unskipHabit(d.habits[0], NOW, NOW))
    expect(d.habits[0].skips).toBeUndefined()
  })

  it('毎月の「その日」: 前の月の分を出しているときは、その月の回を中止にする', () => {
    // 毎月 30 日。12/1 には、11/30 の分がまだなら今日の欄に出る…のではなく、その日の期間（11 月）が過ぎたので出ない。
    // 今月の「その日」が過ぎてまだのものを中止にする
    const h: Habit = { ...newHabit(of(), { title: '月初処理', period: 'month' }, START), day: 1 }
    let d = of(h)
    expect(where(d, h.id, NOW)).toContain('today:まだ')
    d = applyChanges(d, skipHabit(d, h, at(2026, 12, 1), NOW))
    expect(d.habits[0].skips).toEqual(['2026-12-01'])
    expect(where(d, h.id, NOW)).toEqual(['month（並び）:中止'])
    expect(where(d, h.id, at(2027, 1, 1))).toContain('today:まだ')
  })

  it('◯週間ごと: 中止にした日から、次の回を数える（前にやった日は変わらない）', () => {
    const h = toggleHabit(newHabit(of(), { title: 'シーツの洗濯', period: 'week', every: 2 }, START), at(2026, 11, 25)) // 次は 12/9
    expect(dayKey(rollingDue(h)!)).toBe('2026-12-09')
    let d = of(h)
    expect(where(d, h.id, NOW)).toEqual(['today:まだ'])
    d = applyChanges(d, skipHabit(d, h, undefined, NOW))
    expect(dayKey(rollingDue(d.habits[0])!)).toBe('2026-12-23')
    expect(where(d, h.id, NOW)).toEqual(['month:まだ'])
    d = applyChanges(d, unskipHabit(d.habits[0], undefined, NOW))
    expect(dayKey(rollingDue(d.habits[0])!)).toBe('2026-12-09')
  })

  it('毎年の日付つき: いまの回（来年の回のこともある）を中止にし、次の回へ進む', () => {
    const h: Habit = { ...newHabit(of(), { title: '年末の集まり', period: 'year' }, START), yearDay: '12-12' }
    let d = of(h)
    expect(where(d, h.id, NOW)).toEqual(['week:まだ'])
    d = applyChanges(d, skipHabit(d, h, undefined, NOW))
    expect(d.habits[0].skips).toEqual(['2026-12-12'])
    expect(where(d, h.id, NOW)).toEqual(['year（並び）:まだ'])
    d = applyChanges(d, unskipHabit(d.habits[0], at(2026, 12, 12), NOW))
    expect(where(d, h.id, NOW)).toEqual(['week:まだ'])
  })

  it('今回だけやることにしていた（下ろした）なら、そのやることも、やめたことにする', () => {
    const h = weekly()
    let d = of(h)
    d = applyChanges(d, placeHabitAt(d, h, 'today', { priority: 'A' }, NOW))
    const copy = d.tasks[0]
    expect(copy.habitId).toBe(h.id)
    d = applyChanges(d, skipHabit(d, d.habits[0], undefined, NOW))
    expect(d.tasks[0].canceled).toBe(true)
    expect(d.habits[0].skips).toEqual(['2026-12-09'])
  })

  it('下ろしたやることを「やめる」と、習慣のその回も中止になる（習慣の行が、また出てこない）。✕ を押して戻すと、中止も戻る', () => {
    const h = weekly()
    let d = of(h)
    d = applyChanges(d, placeHabitAt(d, h, 'today', { priority: 'A' }, NOW))
    d = applyChanges(d, cancelTask(d, d.tasks[0], NOW))
    expect(d.habits[0].skips).toEqual(['2026-12-09'])
    expect(where(d, h.id, NOW)).toEqual(['week（並び）:中止'])
    d = applyChanges(d, toggleDone(d, d.tasks[0], NOW))
    expect(d.tasks[0].canceled).toBeUndefined()
    expect(d.habits[0].skips).toBeUndefined()
  })
})

describe('中止と振り返り', () => {
  it('中止にした期間は、できた数にも、続けていた数にも入れない', () => {
    let h = { ...weekly(), createdAt: at(2026, 11, 2).toISOString() }
    h = toggleHabit(h, at(2026, 11, 4))
    h = toggleHabit(h, at(2026, 11, 11))
    h = { ...h, skips: ['2026-11-18'] }
    const rec = habitRecord(h, at(2026, 11, 26))
    // 11/2〜の週: 11/2 週 済・11/9 週 済・11/16 週 中止・11/23 週（途中・まだ）→ 2/2
    expect(rec).toMatchObject({ done: 2, total: 2 })
    expect(habitRecord({ ...h, skips: [] }, at(2026, 11, 26))).toMatchObject({ done: 2, total: 3 })
    expect(habitSkippedOn(h, at(2026, 11, 20))).toBe(true)
    expect(habitActiveOn(h, at(2026, 11, 20))).toBe(false)
    expect(habitActiveOn(h, at(2026, 11, 12))).toBe(true)
  })

  it('毎日: 中止にした日は、続いている日数を途切れさせない（数にも入れない）', () => {
    let h = newHabit(of(), { title: '朝の散歩', period: 'day' }, START)
    for (const day of [5, 6, 8]) h = toggleHabit(h, at(2026, 12, day))
    h = { ...h, skips: ['2026-12-07'] }
    expect(streak(h, at(2026, 12, 8))).toBe(3)
    expect(streak({ ...h, skips: [] }, at(2026, 12, 8))).toBe(1)
    // 今日を中止にしたときも、昨日までの分が続く
    expect(streak({ ...h, skips: ['2026-12-07', '2026-12-09'] }, at(2026, 12, 9))).toBe(3)
    expect(habitSkippedOn(h, addDays(at(2026, 12, 7), 0))).toBe(true)
  })
})
