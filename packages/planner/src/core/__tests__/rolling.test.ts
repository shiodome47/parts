import { describe, expect, it } from 'vitest'
import { everyName, repeatName } from '../labels'
import {
  applyChanges,
  buildColumns,
  checkHabitFor,
  moveHabitToPeriod,
  newHabit,
  setHabitEvery,
  setHabitLastDone,
  toggleHabit,
} from '../logic'
import { dayKey } from '../period'
import { habitRecord } from '../review'
import type { Habit, PlannerData } from '../types'
import { habitChecked, isRolling, rollingDue, rollingLast, rollingOpenFrom, whenLabel } from '../when'

/** 2026-12-07（月） */
const NOW = new Date(2026, 11, 7, 9, 0)
const at = (y: number, m: number, d: number) => new Date(y, m - 1, d, 9, 0)
const empty = (): PlannerData => ({ tasks: [], habits: [], projects: [] })

/** 3 か月ごとの「更新手続き」 */
function sample(every = 3): { d: PlannerData; h: Habit } {
  const d0 = empty()
  const h = newHabit(d0, { title: '更新手続き', period: 'month', every }, NOW)
  return { d: applyChanges(d0, { habits: [h] }), h }
}

/** その日の、列ごとの習慣（名前と、済みか・自動で出しているか） */
function rows(h: Habit, day: Date) {
  const cols = buildColumns({ tasks: [], habits: [h], projects: [] }, day)
  const pick = (name: string) => cols.find((c) => c.horizon === name)!.habits.map((v) => `${v.checked ? '済' : 'まだ'}${v.auto ? '（自動）' : ''}`)
  return { today: pick('today'), week: pick('week'), month: pick('month') }
}

describe('◯か月ごと（前にやってから数える）', () => {
  it('毎月の習慣に every を付けたもの。まだ 1 回もやっていなければ「まだ」で、数か月の列にだけ出る', () => {
    const { h } = sample()
    expect(isRolling(h)).toBe(true)
    expect(repeatName(h)).toBe('3か月ごと')
    expect(habitChecked(h, NOW)).toBe(false)
    expect(rollingDue(h)).toBeUndefined()
    expect(rows(h, NOW)).toEqual({ today: [], week: [], month: ['まだ'] })
  })

  it('チェックすると済み。期日は 3 か月後、その 1 か月前から「まだ」に戻る', () => {
    const h = toggleHabit(sample().h, NOW)
    expect(dayKey(rollingLast(h)!)).toBe('2026-12-07')
    expect(dayKey(rollingDue(h)!)).toBe('2027-03-07')
    expect(dayKey(rollingOpenFrom(h)!)).toBe('2027-02-07')
    expect(whenLabel(h)).toBe('3/7')
    // 月が変わっても、済みのまま（暦の月では区切らない）
    expect(habitChecked(h, at(2027, 1, 15))).toBe(true)
    expect(habitChecked(h, at(2027, 2, 6))).toBe(true)
    expect(habitChecked(h, at(2027, 2, 7))).toBe(false)
  })

  it('「まだ」に戻ったら数か月の列に。期日の週は今週の列、期日の日から（過ぎても）は今日の列にも出る', () => {
    const h = toggleHabit(sample().h, NOW)
    // 済みの間は、数か月の列に済みで出るだけ
    expect(rows(h, at(2027, 1, 20))).toEqual({ today: [], week: [], month: ['済'] })
    // 期日の 1 か月前から「まだ」
    expect(rows(h, at(2027, 2, 10))).toEqual({ today: [], week: [], month: ['まだ'] })
    // 期日（3/7 日曜）の週（3/1〜3/7）
    expect(rows(h, at(2027, 3, 2))).toEqual({ today: [], week: ['まだ（自動）'], month: ['まだ'] })
    // 期日の日
    expect(rows(h, at(2027, 3, 7))).toEqual({ today: ['まだ（自動）'], week: ['まだ（自動）'], month: ['まだ'] })
    // 過ぎても、今日の列に残る
    expect(rows(h, at(2027, 3, 10))).toEqual({ today: ['まだ（自動）'], week: [], month: ['まだ'] })
  })

  it('遅れてやったら、やった日から数え直す（期日からではない）', () => {
    let h = toggleHabit(sample().h, NOW)
    h = toggleHabit(h, at(2027, 3, 10))
    expect(habitChecked(h, at(2027, 3, 10))).toBe(true)
    expect(dayKey(rollingDue(h)!)).toBe('2027-06-10')
    expect(h.history).toEqual(['2026-12-07', '2027-03-10'])
  })

  it('チェックを外すと、いちばん新しいチェックが消え、その前のチェックから数え直す', () => {
    let h = toggleHabit(sample().h, NOW)
    h = toggleHabit(h, at(2027, 3, 10))
    h = toggleHabit(h, at(2027, 3, 10))
    expect(h.history).toEqual(['2026-12-07'])
    expect(dayKey(rollingDue(h)!)).toBe('2027-03-07')
    expect(habitChecked(h, at(2027, 3, 10))).toBe(false)
    // 1 回だけのチェックを外せば、まだ 1 回もやっていない、に戻る
    const once = toggleHabit(toggleHabit(sample().h, NOW), NOW)
    expect(rollingLast(once)).toBeUndefined()
    expect(once.checkedAt).toBeUndefined()
  })

  it('同じ日が無い月は、月末に寄せる（11/30 の 3 か月後は 2/28）', () => {
    const h = setHabitLastDone(sample().h, at(2026, 11, 30), NOW)
    expect(dayKey(rollingDue(h)!)).toBe('2027-02-28')
    expect(dayKey(rollingOpenFrom(h)!)).toBe('2027-01-30')
  })

  it('今日・今週の列に出ている行をチェックしても、「今日やった」で付く', () => {
    const { d, h } = sample()
    const checked = toggleHabit(h, NOW)
    const data = applyChanges(d, { habits: [checked] })
    const late = at(2027, 3, 10)
    const c = checkHabitFor(data, checked, rollingDue(checked), late)
    expect(dayKey(rollingLast(c.habits![0])!)).toBe('2027-03-10')
  })
})

describe('間隔・前にやった日を決める', () => {
  it('setHabitEvery: ふつうの毎月を ◯か月ごとに。undefined で毎月に戻す', () => {
    const d0 = empty()
    const monthly = newHabit(d0, { title: '支払い', period: 'month' }, NOW)
    expect(isRolling(monthly)).toBe(false)
    const two = setHabitEvery(monthly, 2, NOW)
    expect(two.every).toBe(2)
    expect(repeatName(two)).toBe('2か月ごと')
    const back = setHabitEvery(two, undefined, NOW)
    expect(back.every).toBeUndefined()
    expect(repeatName(back)).toBe('毎月')
    // 毎週のものに付けると、毎月（◯か月ごと）になる
    const weekly = newHabit(d0, { title: '支払い', period: 'week' }, NOW)
    expect(setHabitEvery(weekly, 3, NOW).period).toBe('month')
  })

  it('setHabitLastDone: 前にやった日を入れると、そこから数える', () => {
    const h = setHabitLastDone(sample().h, at(2026, 10, 15), NOW)
    expect(dayKey(rollingDue(h)!)).toBe('2027-01-15')
    // 12/15 から「まだ」に戻る。今日（12/7）は、まだ済み
    expect(habitChecked(h, NOW)).toBe(true)
    expect(habitChecked(h, at(2026, 12, 15))).toBe(false)
  })

  it('setHabitLastDone: 直すと、前の日と入れ替わる。消すこともできる。先の日は、何もしない', () => {
    let h = setHabitLastDone(sample().h, at(2026, 10, 15), NOW)
    h = setHabitLastDone(h, at(2026, 9, 1), NOW)
    expect(h.history).toEqual(['2026-09-01'])
    expect(dayKey(rollingDue(h)!)).toBe('2026-12-01')
    expect(habitChecked(h, NOW)).toBe(false)
    expect(setHabitLastDone(h, at(2026, 12, 8), NOW)).toBe(h)
    const cleared = setHabitLastDone(h, undefined, NOW)
    expect(rollingLast(cleared)).toBeUndefined()
  })

  it('名前: 2か月ごと・3か月ごと・4か月ごと・半年ごと', () => {
    expect([2, 3, 4, 6].map(everyName)).toEqual(['2か月ごと', '3か月ごと', '4か月ごと', '半年ごと'])
  })
})

describe('ほかの決まりごととの組み合わせ', () => {
  it('ほかの期間の列へ移すと、ふつうの毎週などになる（every は残り、数か月へ戻せば、また効く）', () => {
    const { d, h } = sample()
    const moved = applyChanges(d, moveHabitToPeriod(d, h, 'week', [], {}, NOW)).habits[0]
    expect(moved.period).toBe('week')
    expect(isRolling(moved)).toBe(false)
    expect(repeatName(moved)).toBe('毎週')
    const data = { ...d, habits: [moved] }
    const back = applyChanges(data, moveHabitToPeriod(data, moved, 'month', [], {}, NOW)).habits[0]
    expect(isRolling(back)).toBe(true)
  })

  it('ふつうの毎月は、今までどおり（暦の月で区切る）', () => {
    const d0 = empty()
    const monthly = toggleHabit(newHabit(d0, { title: '家賃', period: 'month' }, NOW), NOW)
    expect(habitChecked(monthly, at(2026, 12, 31))).toBe(true)
    expect(habitChecked(monthly, at(2027, 1, 1))).toBe(false)
  })

  it('できた割合: 3 か月に 1 回できていれば、全部できた、に数える', () => {
    // 6/10 に始めて、6/10・9/10・12/7 にやった（7 か月で 3 回）
    const start = at(2026, 6, 10)
    let h = newHabit(empty(), { title: '更新手続き', period: 'month', every: 3 }, start)
    for (const day of [start, at(2026, 9, 10), NOW]) h = toggleHabit(h, day)
    const r = habitRecord(h, NOW)
    expect(r.done).toBe(3)
    expect(r.total).toBe(3)
  })
})
