import { describe, expect, it } from 'vitest'
import { applyChanges, buildColumns, checkHabitFor, newHabit, setHabitCheckDay, yearlyOccurrence } from '../logic'
import { dayKey } from '../period'
import type { Habit, PlannerData } from '../types'
import { withWhen } from '../when'

const at = (y: number, m: number, d: number) => new Date(y, m - 1, d, 9, 0)
/** 2026-12-09（水）。今週は 12/7〜12/13、来週は 12/14〜12/20 */
const NOW = at(2026, 12, 9)
const START = at(2026, 1, 5)
const of = (...habits: Habit[]): PlannerData => ({ tasks: [], habits, projects: [] })
const yearly = (title: string, yearDay?: string) => {
  const h = newHabit(of(), { title, period: 'year' }, START)
  return yearDay ? withWhen(h, yearDay) : h
}

/** どの欄に出ているか（欄の名前と、済みか） */
function where(h: Habit, now: Date, data = of(h)): string[] {
  const out: string[] = []
  for (const c of buildColumns(data, now)) {
    for (const v of c.habits) if (v.habit.id === h.id) out.push(`${c.horizon}${v.auto ? '' : '（並び）'}:${v.checked ? '済' : 'まだ'}`)
    for (const v of c.tomorrowHabits) if (v.habit.id === h.id) out.push(`tomorrow:${v.checked ? '済' : 'まだ'}`)
    for (const v of c.nextWeekHabits) if (v.habit.id === h.id) out.push(`nextweek:${v.checked ? '済' : 'まだ'}`)
  }
  return out
}
/** その日の行を、チェックする（画面と同じく、行に出ている回の日を渡す） */
function check(h: Habit, now: Date): Habit {
  const turn = yearlyOccurrence(h, now)
  return applyChanges(of(h), checkHabitFor(of(h), h, turn?.due, now)).habits[0]
}

describe('毎年の日付を決めたルーチンは、次の 1 回だけを、近さに合う欄に 1 行で出す', () => {
  it('近さで、1年 → 数か月 → 来週 → 今週 → 明日 → 今日 と移る（いつも 1 行だけ）', () => {
    const h = yearly('母誕生日', '12-25')
    expect(where(h, at(2026, 6, 1))).toEqual(['year（並び）:まだ']) // 半年先: 1年の列（並べ替え・まとめができる）
    expect(where(h, at(2026, 10, 1))).toEqual(['month:まだ']) // 3 か月以内: 数か月
    expect(where(h, NOW)).toEqual(['month:まだ']) // 16 日後: 数か月（1年には出さない）
    expect(where(h, at(2026, 12, 14))).toEqual(['nextweek:まだ']) // 来週の欄
    expect(where(h, at(2026, 12, 21))).toEqual(['week:まだ']) // 今週
    expect(where(h, at(2026, 12, 24))).toEqual(['tomorrow:まだ']) // 明日の欄
    expect(where(h, at(2026, 12, 25))).toEqual(['today:まだ']) // 当日: 今日だけ
    expect(where(h, at(2026, 12, 28))).toEqual(['today:まだ']) // 過ぎても、済ませるまで今日
  })

  it('12/9 に、12/10 は明日の欄、12/15 は来週の欄、12/12 は今週の列に出る', () => {
    expect(where(yearly('a', '12-10'), NOW)).toEqual(['tomorrow:まだ'])
    expect(where(yearly('b', '12-15'), NOW)).toEqual(['nextweek:まだ'])
    expect(where(yearly('c', '12-12'), NOW)).toEqual(['week:まだ'])
  })

  it('チェックした日は、その欄に済みで残る。次の日からは、来年の回が、1年の列に出る', () => {
    const day = at(2026, 12, 25)
    const done = check(yearly('母誕生日', '12-25'), day)
    expect(done.history).toEqual(['2026-12-25'])
    expect(where(done, day)).toEqual(['today:済'])
    expect(where(done, at(2026, 12, 26))).toEqual(['year（並び）:まだ'])
    expect(dayKey(yearlyOccurrence(done, at(2026, 12, 26))!.due)).toBe('2027-12-25')
    // 年が変わっても、そのまま来年（今年）の回
    expect(where(done, at(2027, 1, 5))).toEqual(['year（並び）:まだ'])
  })

  it('早めに済ませても同じ（今日は、その欄に済み。次の日からは来年の回）', () => {
    const done = check(yearly('母誕生日', '12-25'), NOW)
    expect(done.history).toEqual(['2026-12-09'])
    expect(where(done, NOW)).toEqual(['month:済'])
    expect(where(done, at(2026, 12, 10))).toEqual(['year（並び）:まだ'])
  })

  it('チェックを外すと、また「まだ」で、同じ欄に出る', () => {
    const h = yearly('母誕生日', '12-25')
    const undone = check(check(h, NOW), NOW)
    expect(undone.history).toEqual([])
    expect(where(undone, NOW)).toEqual(['month:まだ'])
  })

  it('1 月の誕生日は、12 月には数か月の列に出る（今年の分が済みでも、来年の回が近いので）', () => {
    const done = check(yearly('京ちゃん誕生日', '01-15'), at(2026, 1, 15))
    expect(where(done, at(2026, 6, 1))).toEqual(['year（並び）:まだ'])
    expect(where(done, NOW)).toEqual(['month:まだ'])
    expect(dayKey(yearlyOccurrence(done, NOW)!.due)).toBe('2027-01-15')
    // 12 月のうちに済ませたら、その回（来年の日）の記録になり、済みで残る
    const early = check(done, NOW)
    expect(early.history).toEqual(['2026-01-15', '2027-01-15'])
    expect(where(early, NOW)).toEqual(['month:済'])
  })

  it('今年の分を逃したまま、来年の回が 3 か月以内に近づいたら、来年の回に切り替える', () => {
    const h = yearly('年賀状', '01-01') // 2026 年の分は、チェックしていない
    expect(where(h, at(2026, 6, 1))).toEqual(['today:まだ']) // 過ぎたまま
    expect(where(h, at(2026, 10, 5))).toEqual(['month:まだ']) // 来年の 1/1 まで 88 日
    expect(where(h, at(2026, 12, 28))).toEqual(['week:まだ']) // 12/28 の週（1/3 まで）
    expect(dayKey(yearlyOccurrence(h, at(2026, 12, 28))!.due)).toBe('2027-01-01')
  })

  it('前の日にできたことにする（その日にできた）と、次の回へ進む', () => {
    const h = yearly('京ちゃん誕生日', '12-06')
    expect(where(h, NOW)).toEqual(['today:まだ'])
    const done = applyChanges(of(h), setHabitCheckDay(of(h), h, at(2026, 12, 6), NOW)).habits[0]
    expect(done.history).toEqual(['2026-12-06'])
    expect(where(done, NOW)).toEqual(['year（並び）:まだ'])
  })

  it('月だけ（11 月）: 3 か月以内に近づいたら数か月の列。その月が過ぎても、まだなら数か月の列に残る', () => {
    const h = yearly('車検', '11')
    expect(where(h, at(2026, 6, 1))).toEqual(['year（並び）:まだ'])
    expect(where(h, at(2026, 9, 1))).toEqual(['month:まだ'])
    expect(where(h, at(2026, 11, 20))).toEqual(['month:まだ'])
    expect(where(h, NOW)).toEqual(['month:まだ'])
    const done = check(h, at(2026, 11, 20))
    expect(where(done, at(2026, 11, 20))).toEqual(['month:済'])
    expect(where(done, at(2026, 11, 21))).toEqual(['year（並び）:まだ'])
  })

  it('日付を決めていない毎年のものは、今までどおり、1年の列（今年のうちに 1 回）', () => {
    const h = yearly('健康診断')
    expect(yearlyOccurrence(h, NOW)).toBeUndefined()
    expect(where(h, NOW)).toEqual(['year（並び）:まだ'])
    const done = applyChanges(of(h), checkHabitFor(of(h), h, undefined, NOW)).habits[0]
    expect(where(done, at(2026, 12, 20))).toEqual(['year（並び）:済'])
    expect(where(done, at(2027, 1, 5))).toEqual(['year（並び）:まだ'])
  })
})
