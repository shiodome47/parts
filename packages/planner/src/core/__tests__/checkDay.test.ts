import { describe, expect, it } from 'vitest'
import {
  applyChanges,
  buildColumns,
  endHabit,
  newHabit,
  placeHabitDown,
  setHabitCheckDay,
  setHabitLevel,
  setHabitTiers,
  toggleHabit,
  undoChanges,
  withDay,
} from '../logic'
import { dayKey } from '../period'
import { habitDoneOn } from '../review'
import type { Habit, PlannerData } from '../types'
import { habitChecked, rollingDue } from '../when'

/** 2026-12-07（月） */
const NOW = new Date(2026, 11, 7, 9, 0)
const at = (y: number, m: number, d: number) => new Date(y, m - 1, d, 9, 0)
const START = at(2026, 10, 1)
const empty = (): PlannerData => ({ tasks: [], habits: [], projects: [] })
const of = (h: Habit): PlannerData => ({ tasks: [], habits: [h], projects: [] })
/** 毎月 1 日の「月初処理」（10 月から） */
const monthly = () => withDay(newHabit(empty(), { title: '月初処理', period: 'month' }, START), 1)
const set = (h: Habit, day: Date, now = NOW) => applyChanges(of(h), setHabitCheckDay(of(h), h, day, now)).habits[0]
const todayRows = (h: Habit) => buildColumns(of(h), NOW).find((c) => c.horizon === 'today')!.habits

describe('習慣を、その日にできたことにする（setHabitCheckDay）', () => {
  it('毎月 1 日のものを、12/7 に「12/3 にできた」にする: 記録は 12/3。今月は済みになり、今日の列から消える', () => {
    const h = monthly()
    expect(todayRows(h)).toHaveLength(1)
    const next = set(h, at(2026, 12, 3))
    expect(next.history).toEqual(['2026-12-03'])
    expect(dayKey(new Date(next.checkedAt!))).toBe('2026-12-03')
    expect(new Date(next.checkedAt!).getHours()).toBe(12)
    expect(habitChecked(next, NOW)).toBe(true)
    expect(todayRows(next)).toEqual([])
    expect(habitDoneOn(next, at(2026, 12, 3))).toBe(true)
  })

  it('今日を選べば、ふつうにチェックするのと同じ（今の時刻）', () => {
    const next = set(monthly(), NOW)
    expect(next.checkedAt).toBe(NOW.toISOString())
    expect(next.history).toEqual(['2026-12-07'])
  })

  it('前の月の日を選ぶと、その月の記録になるだけ（今月は、まだのまま）', () => {
    const next = set(monthly(), at(2026, 11, 2))
    expect(next.history).toEqual(['2026-11-02'])
    expect(habitChecked(next, NOW)).toBe(false)
    expect(todayRows(next)).toHaveLength(1)
  })

  it('済みのものは、チェックした日を移す（前の日の記録は消える）', () => {
    const checked = toggleHabit(monthly(), NOW)
    const next = set(checked, at(2026, 12, 1))
    expect(next.history).toEqual(['2026-12-01'])
    expect(dayKey(new Date(next.checkedAt!))).toBe('2026-12-01')
    expect(habitChecked(next, NOW)).toBe(true)
    // 同じ日を選んだら、何も変えない
    expect(setHabitCheckDay(of(next), next, at(2026, 12, 1), NOW)).toEqual({})
  })

  it('済みのものを、前の月の日へ移すと、今月は、まだに戻る', () => {
    const checked = toggleHabit(monthly(), NOW)
    const next = set(checked, at(2026, 11, 30))
    expect(next.history).toEqual(['2026-11-30'])
    expect(habitChecked(next, NOW)).toBe(false)
  })

  it('3 段階の段階は、移した日に引き継ぐ', () => {
    let h = setHabitTiers(monthly(), { low: '半分', top: '全部' }, START)
    h = setHabitLevel(toggleHabit(h, NOW), NOW, 3, NOW)
    expect(h.levels).toEqual({ '2026-12-07': 3 })
    const next = set(h, at(2026, 12, 2))
    expect(next.levels).toEqual({ '2026-12-02': 3 })
  })

  it('毎日の習慣: 昨日できたことにしても、今日のチェックは変わらない', () => {
    const daily = newHabit(empty(), { title: '瞑想', period: 'day' }, START)
    const next = set(daily, at(2026, 12, 6))
    expect(next.history).toEqual(['2026-12-06'])
    expect(habitChecked(next, NOW)).toBe(false)
  })

  it('間隔のあるもの（3か月ごと）: その日にやったことにする（次の期日は、その日から）。今日チェックしたものは、やった日を変える', () => {
    let h = newHabit(empty(), { title: '更新手続き', period: 'month', every: 3 }, START)
    h = toggleHabit(h, at(2026, 8, 30)) // 期日 11/30。もう過ぎている
    expect(habitChecked(h, NOW)).toBe(false)
    const done = set(h, at(2026, 12, 2))
    expect(done.history).toEqual(['2026-08-30', '2026-12-02'])
    expect(dayKey(rollingDue(done)!)).toBe('2027-03-02')
    // 今日ふつうにチェックしたものを、12/5 に直す（今日の記録は、12/5 に入れ替わる）
    const today = toggleHabit(h, NOW)
    expect(habitChecked(today, NOW)).toBe(true)
    const moved = set(today, at(2026, 12, 5))
    expect(moved.history).toEqual(['2026-08-30', '2026-12-05'])
    expect(dayKey(rollingDue(moved)!)).toBe('2027-03-05')
  })

  it('下ろしてあるやることがあれば、その日に終えたことにする', () => {
    let d = of(monthly())
    d = applyChanges(d, placeHabitDown(d, d.habits[0], 'today', NOW))
    const c = setHabitCheckDay(d, d.habits[0], at(2026, 12, 3), NOW)
    expect(dayKey(new Date(c.tasks![0].doneAt!))).toBe('2026-12-03')
    const after = applyChanges(d, c)
    // 取り消すと、習慣も、やることも、まだ、に戻る
    const back = applyChanges(after, undoChanges(d, c, NOW))
    expect(back.habits[0].history).toBeUndefined()
    expect(back.tasks[0].doneAt).toBeUndefined()
  })

  it('今日より先の日・終えた習慣は、何もしない', () => {
    const h = monthly()
    expect(setHabitCheckDay(of(h), h, at(2026, 12, 8), NOW)).toEqual({})
    const ended = applyChanges(of(h), endHabit(of(h), h, 'paused', '', NOW)).habits[0]
    expect(setHabitCheckDay(of(ended), ended, at(2026, 12, 3), NOW)).toEqual({})
  })
})
