import { describe, expect, it } from 'vitest'
import { addHabitRep, applyChanges, habitChecked, habitRepsOn, newHabit, repsOn, setHabitReps, toggleHabitAll, withDay, type Habit, type PlannerData } from '..'

/** 2026-12-12（土） */
const NOW = new Date(2026, 11, 12, 9, 0)
const at = (y: number, m: number, d: number, h = 9) => new Date(y, m - 1, d, h, 0)

function sample(period: 'day' | 'week' = 'day') {
  let d: PlannerData = { tasks: [], habits: [], projects: [] }
  const h = setHabitReps(newHabit(d, { title: 'ヴァジュラサットバ21回', period }, NOW), { target: 3 }, NOW)
  d = applyChanges(d, { habits: [h] })
  return d
}
const habitOf = (d: PlannerData): Habit => d.habits[0]
const check = (d: PlannerData, h: Habit) => toggleHabitAll(d, h, NOW)

describe('回数を数えるルーチン', () => {
  it('＋1 で数え、めざす回数に届くとチェックが付く', () => {
    let d = sample()
    for (let i = 0; i < 2; i++) d = applyChanges(d, addHabitRep(d, habitOf(d), 1, NOW, NOW, check))
    expect(habitRepsOn(habitOf(d), NOW)).toBe(2)
    expect(habitChecked(habitOf(d), NOW)).toBe(false)
    d = applyChanges(d, addHabitRep(d, habitOf(d), 1, NOW, NOW, check))
    expect(habitRepsOn(habitOf(d), NOW)).toBe(3)
    expect(habitChecked(habitOf(d), NOW)).toBe(true)
  })

  it('毎日のものは、次の日は 0 から。数えた日は記録に残る（repsOn）', () => {
    let d = sample()
    d = applyChanges(d, addHabitRep(d, habitOf(d), 1, NOW, NOW, check))
    const next = at(2026, 12, 13)
    expect(habitRepsOn(habitOf(d), next)).toBe(0)
    expect(repsOn(d, NOW).map((x) => [x.habit.title, x.added])).toEqual([['ヴァジュラサットバ21回', 1]])
    expect(repsOn(d, next)).toEqual([])
  })

  it('毎週のものは、同じ週の中なら日をまたいでも合わせて数える', () => {
    let d = sample('week')
    const mon = at(2026, 12, 7)
    const wed = at(2026, 12, 9)
    d = applyChanges(d, addHabitRep(d, habitOf(d), 1, mon, mon))
    d = applyChanges(d, addHabitRep(d, habitOf(d), 1, wed, wed))
    expect(habitRepsOn(habitOf(d), wed)).toBe(2)
    expect(habitRepsOn(habitOf(d), at(2026, 12, 14))).toBe(0)
  })

  it('へらしても、チェックは変えない。0 より下にはならない', () => {
    let d = sample()
    for (let i = 0; i < 3; i++) d = applyChanges(d, addHabitRep(d, habitOf(d), 1, NOW, NOW, check))
    d = applyChanges(d, addHabitRep(d, habitOf(d), -1, NOW, NOW, check))
    expect(habitRepsOn(habitOf(d), NOW)).toBe(2)
    expect(habitChecked(habitOf(d), NOW)).toBe(true)
    d = applyChanges(d, addHabitRep(d, habitOf(d), -1, NOW, NOW))
    d = applyChanges(d, addHabitRep(d, habitOf(d), -1, NOW, NOW))
    expect(addHabitRep(d, habitOf(d), -1, NOW, NOW)).toEqual({})
    expect(habitRepsOn(habitOf(d), NOW)).toBe(0)
  })

  it('もう済みなら（check を渡さなければ）、届いてもチェックはそのまま', () => {
    let d = sample()
    d = applyChanges(d, toggleHabitAll(d, habitOf(d), NOW))
    for (let i = 0; i < 3; i++) d = applyChanges(d, addHabitRep(d, habitOf(d), 1, NOW, NOW))
    expect(habitChecked(habitOf(d), NOW)).toBe(true)
  })

  it('めざす回数・今の回数を直す。やめると、記録も消える', () => {
    let d = sample()
    d = applyChanges(d, { habits: [setHabitReps(habitOf(d), { target: 21, done: 5 }, NOW)] })
    expect(habitOf(d).reps!.target).toBe(21)
    expect(habitRepsOn(habitOf(d), NOW)).toBe(5)
    d = applyChanges(d, { habits: [setHabitReps(habitOf(d), { target: 21, done: 2 }, NOW)] })
    expect(habitRepsOn(habitOf(d), NOW)).toBe(2)
    d = applyChanges(d, { habits: [setHabitReps(habitOf(d), undefined, NOW)] })
    expect(habitOf(d).reps).toBeUndefined()
    expect(addHabitRep(d, habitOf(d), 1, NOW, NOW)).toEqual({})
  })

  it('「その日」で出している前の期間の分は、その期間に数える（毎月の 11/30 を 12/1 に数える など）', () => {
    let d: PlannerData = { tasks: [], habits: [], projects: [] }
    const h = setHabitReps(withDay(newHabit(d, { title: '月末の掃除', period: 'month' }, NOW), 'end'), { target: 2 }, NOW)
    d = applyChanges(d, { habits: [h] })
    const nov30 = at(2026, 11, 30)
    const dec1 = at(2026, 12, 1)
    d = applyChanges(d, addHabitRep(d, habitOf(d), 1, nov30, dec1))
    expect(habitRepsOn(habitOf(d), nov30)).toBe(1)
    expect(habitRepsOn(habitOf(d), dec1)).toBe(0)
  })
})
