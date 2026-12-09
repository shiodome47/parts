import { describe, expect, it } from 'vitest'
import { everyName, repeatName } from '../labels'
import {
  applyChanges,
  buildColumns,
  checkHabitFor,
  habitOccurrence,
  moveHabitToPeriod,
  newHabit,
  setHabitCheckDay,
  setHabitEvery,
  setHabitLastDone,
  toggleHabit,
} from '../logic'
import { dayKey } from '../period'
import { habitRecord } from '../review'
import type { Habit, PlannerData, Period } from '../types'
import { habitChecked, isRolling, rollingDue, rollingLast, whenLabel } from '../when'

/** 2026-12-09（水）。今週は 12/7〜12/13、来週は 12/14〜12/20 */
const NOW = new Date(2026, 11, 9, 9, 0)
const at = (y: number, m: number, d: number) => new Date(y, m - 1, d, 9, 0)
const START = at(2026, 6, 1)
const of = (...habits: Habit[]): PlannerData => ({ tasks: [], habits, projects: [] })
const rolling = (title: string, period: Period, every: number) => newHabit(of(), { title, period, every }, START)

/** どの欄に出ているか（欄の名前と、済みか。（並び）は、その列の習慣として並んでいる行） */
function where(h: Habit, now: Date): string[] {
  const out: string[] = []
  for (const c of buildColumns(of(h), now)) {
    for (const v of c.habits) if (v.habit.id === h.id) out.push(`${c.horizon}${v.auto ? '' : '（並び）'}:${v.checked ? '済' : 'まだ'}`)
    for (const v of c.tomorrowHabits) if (v.habit.id === h.id) out.push(`tomorrow:${v.checked ? '済' : 'まだ'}`)
    for (const v of c.nextWeekHabits) if (v.habit.id === h.id) out.push(`nextweek:${v.checked ? '済' : 'まだ'}`)
  }
  return out
}

describe('間隔のある習慣（◯日ごと・◯週間ごと・◯か月ごと）', () => {
  it('毎日・毎週・毎月の習慣に、2 以上の間隔を付けたもの。名前は「5日ごと」「3週間ごと」「3か月ごと」「半年ごと」', () => {
    expect(repeatName(rolling('a', 'day', 5))).toBe('5日ごと')
    expect(repeatName(rolling('a', 'week', 3))).toBe('3週間ごと')
    expect(repeatName(rolling('a', 'month', 3))).toBe('3か月ごと')
    expect(repeatName(rolling('a', 'month', 6))).toBe('半年ごと')
    expect([everyName(2, 'day'), everyName(2, 'week'), everyName(2), everyName(4, 'month')]).toEqual(['2日ごと', '2週間ごと', '2か月ごと', '4か月ごと'])
    for (const p of ['day', 'week', 'month'] as const) expect(isRolling(rolling('a', p, 2))).toBe(true)
    // 毎年には付かない。1 は、ふつうのくり返し
    expect(isRolling(newHabit(of(), { title: 'a', period: 'year', every: 3 }, START))).toBe(false)
    expect(isRolling(newHabit(of(), { title: 'a', period: 'week', every: 1 }, START))).toBe(false)
  })

  it('まだ 1 回もやっていなければ、くり返しの列に「まだ」で並ぶ（期日は無い）', () => {
    expect(where(rolling('ゴミ箱の掃除', 'day', 5), NOW)).toEqual(['today（並び）:まだ'])
    expect(where(rolling('シーツの洗濯', 'week', 2), NOW)).toEqual(['week（並び）:まだ'])
    expect(where(rolling('更新手続き', 'month', 3), NOW)).toEqual(['month（並び）:まだ'])
    expect(rollingDue(rolling('更新手続き', 'month', 3))).toBeUndefined()
    expect(habitOccurrence(rolling('更新手続き', 'month', 3), NOW)).toBeUndefined()
  })

  it('5日ごと: やった日は済み。次の日からは、次の回が、期日（5 日後）の近さに合う欄に 1 行で出る', () => {
    const h = toggleHabit(rolling('ゴミ箱の掃除', 'day', 5), NOW) // 12/9（水）にやった → 期日 12/14（月）
    expect(dayKey(rollingDue(h)!)).toBe('2026-12-14')
    expect(whenLabel(h)).toBe('12/14')
    expect(where(h, NOW)).toEqual(['today（並び）:済'])
    expect(where(h, at(2026, 12, 10))).toEqual(['nextweek:まだ']) // 12/14 は来週
    expect(where(h, at(2026, 12, 13))).toEqual(['tomorrow:まだ']) // 前の日は、明日の欄
    expect(where(h, at(2026, 12, 14))).toEqual(['today（並び）:まだ']) // 当日は、今日
    expect(where(h, at(2026, 12, 16))).toEqual(['today（並び）:まだ']) // 過ぎても、済ませるまで今日
  })

  it('3週間ごと: 期日の週は今週、その前の週は来週の欄、それより前は数か月', () => {
    const h = toggleHabit(rolling('シーツの洗濯', 'week', 3), NOW) // 期日 12/30（水）
    expect(dayKey(rollingDue(h)!)).toBe('2026-12-30')
    expect(where(h, at(2026, 12, 10))).toEqual(['month:まだ'])
    expect(where(h, at(2026, 12, 22))).toEqual(['nextweek:まだ'])
    expect(where(h, at(2026, 12, 28))).toEqual(['week（並び）:まだ'])
    expect(where(h, at(2026, 12, 30))).toEqual(['today:まだ'])
  })

  it('3か月ごと・半年ごと: 期日が 3 か月より先のうちは、1年の列。3 か月以内は、数か月の列', () => {
    const three = toggleHabit(rolling('更新手続き', 'month', 3), NOW) // 期日 3/9
    expect(dayKey(rollingDue(three)!)).toBe('2027-03-09')
    expect(where(three, at(2026, 12, 10))).toEqual(['month（並び）:まだ'])
    expect(where(three, at(2027, 3, 1))).toEqual(['nextweek:まだ'])
    expect(where(three, at(2027, 3, 9))).toEqual(['today:まだ'])
    const half = toggleHabit(rolling('点検', 'month', 6), NOW) // 期日 6/9
    expect(where(half, at(2026, 12, 10))).toEqual(['year:まだ'])
    expect(where(half, at(2027, 4, 1))).toEqual(['month（並び）:まだ'])
  })

  it('遅れてやったら、やった日から数え直す。やった日は、出ていた欄に済みで残る', () => {
    let h = toggleHabit(rolling('ゴミ箱の掃除', 'day', 5), NOW)
    const late = at(2026, 12, 16)
    h = toggleHabit(h, late)
    expect(habitChecked(h, late)).toBe(true)
    expect(where(h, late)).toEqual(['today（並び）:済'])
    expect(dayKey(rollingDue(h)!)).toBe('2026-12-21')
    expect(h.history).toEqual(['2026-12-09', '2026-12-16'])
  })

  it('早めにやっても同じ（今日は、出ていた欄に済み。次の日からは、今日から数えた次の回）', () => {
    let h = toggleHabit(rolling('シーツの洗濯', 'week', 3), NOW) // 期日 12/30
    const early = at(2026, 12, 22) // 来週の欄に出ているときに、済ませた
    h = toggleHabit(h, early)
    expect(where(h, early)).toEqual(['nextweek:済'])
    expect(dayKey(rollingDue(h)!)).toBe('2027-01-12')
    expect(where(h, at(2026, 12, 23))).toEqual(['month:まだ'])
  })

  it('チェックを外すと、今日のチェックが消え、その前のチェックから数え直す', () => {
    let h = toggleHabit(rolling('ゴミ箱の掃除', 'day', 5), NOW)
    const late = at(2026, 12, 16)
    h = toggleHabit(toggleHabit(h, late), late)
    expect(h.history).toEqual(['2026-12-09'])
    expect(dayKey(rollingDue(h)!)).toBe('2026-12-14')
    expect(where(h, late)).toEqual(['today（並び）:まだ'])
    // 1 回だけのチェックを外せば、まだ 1 回もやっていない、に戻る
    const once = toggleHabit(toggleHabit(rolling('a', 'day', 5), NOW), NOW)
    expect(rollingLast(once)).toBeUndefined()
    expect(once.checkedAt).toBeUndefined()
  })

  it('同じ日が無い月は、月末に寄せる（11/30 の 3 か月後は 2/28）', () => {
    const h = setHabitLastDone(rolling('更新手続き', 'month', 3), at(2026, 11, 30), NOW)
    expect(dayKey(rollingDue(h)!)).toBe('2027-02-28')
  })

  it('どの欄の行をチェックしても、「今日やった」で付く', () => {
    const h = toggleHabit(rolling('更新手続き', 'month', 3), NOW)
    const late = at(2027, 3, 12)
    const c = checkHabitFor(of(h), h, rollingDue(h), late)
    expect(dayKey(rollingLast(c.habits![0])!)).toBe('2027-03-12')
  })
})

describe('間隔・前にやった日を決める', () => {
  it('setHabitEvery: 間隔を付ける・外す。単位を決めると、くり返しも、その単位になる', () => {
    const daily = newHabit(of(), { title: '支払い', period: 'day' }, START)
    expect(repeatName(setHabitEvery(daily, 5, NOW))).toBe('5日ごと')
    const weeks = setHabitEvery(daily, 3, NOW, 'week')
    expect(weeks.period).toBe('week')
    expect(repeatName(weeks)).toBe('3週間ごと')
    const back = setHabitEvery(weeks, undefined, NOW)
    expect(back.every).toBeUndefined()
    expect(repeatName(back)).toBe('毎週')
    // 毎年のものに付けると、か月の間隔になる
    expect(setHabitEvery(newHabit(of(), { title: 'a', period: 'year' }, START), 3, NOW).period).toBe('month')
  })

  it('setHabitLastDone: 前にやった日を入れると、そこから数える。直す・消すこともできる。先の日は、何もしない', () => {
    let h = setHabitLastDone(rolling('更新手続き', 'month', 3), at(2026, 10, 15), NOW)
    expect(dayKey(rollingDue(h)!)).toBe('2027-01-15')
    expect(where(h, NOW)).toEqual(['month（並び）:まだ'])
    h = setHabitLastDone(h, at(2026, 9, 1), NOW)
    expect(h.history).toEqual(['2026-09-01'])
    expect(where(h, NOW)).toEqual(['today:まだ']) // 期日 12/1 は、もう過ぎている
    expect(setHabitLastDone(h, at(2026, 12, 10), NOW)).toBe(h)
    expect(rollingLast(setHabitLastDone(h, undefined, NOW))).toBeUndefined()
  })

  it('前の日にできたことにする: その日から数えた次の回になる', () => {
    const h = setHabitLastDone(rolling('ゴミ箱の掃除', 'day', 5), at(2026, 12, 1), NOW) // 期日 12/6。過ぎている
    const done = applyChanges(of(h), setHabitCheckDay(of(h), h, at(2026, 12, 7), NOW)).habits[0]
    expect(done.history).toEqual(['2026-12-01', '2026-12-07'])
    expect(dayKey(rollingDue(done)!)).toBe('2026-12-12')
    expect(where(done, NOW)).toEqual(['week:まだ'])
  })
})

describe('ほかの決まりごととの組み合わせ', () => {
  it('ほかの期間の列へドラッグで移すと、間隔は外れて、ふつうのくり返しになる（3か月ごと → 毎週。3週間ごとにはしない）', () => {
    const h = rolling('更新手続き', 'month', 3)
    const moved = applyChanges(of(h), moveHabitToPeriod(of(h), h, 'week', [], {}, NOW)).habits[0]
    expect(moved.period).toBe('week')
    expect(moved.every).toBeUndefined()
    expect(repeatName(moved)).toBe('毎週')
  })

  it('ふつうの毎日・毎週・毎月は、今までどおり（暦で区切る）', () => {
    const monthly = toggleHabit(newHabit(of(), { title: '家賃', period: 'month' }, START), NOW)
    expect(habitChecked(monthly, at(2026, 12, 31))).toBe(true)
    expect(habitChecked(monthly, at(2027, 1, 1))).toBe(false)
    const daily = toggleHabit(newHabit(of(), { title: '瞑想', period: 'day' }, START), NOW)
    expect(where(daily, NOW)).toEqual(['today（並び）:済'])
    expect(where(daily, at(2026, 12, 10))).toEqual(['today（並び）:まだ'])
  })

  it('できた割合: 間隔に 1 回できていれば、全部できた、に数える', () => {
    // 6/10 に始めて、6/10・9/10・12/9 にやった（7 か月で 3 回）
    const start = at(2026, 6, 10)
    let h = newHabit(of(), { title: '更新手続き', period: 'month', every: 3 }, start)
    for (const day of [start, at(2026, 9, 10), NOW]) h = toggleHabit(h, day)
    const r = habitRecord(h, NOW)
    expect(r.done).toBe(3)
    expect(r.total).toBe(3)
  })
})
