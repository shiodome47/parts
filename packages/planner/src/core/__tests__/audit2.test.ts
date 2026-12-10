import { describe, expect, it } from 'vitest'
import {
  applyChanges,
  buildColumns,
  checkHabitFor,
  newHabit,
  newTask,
  placeHabitDown,
  setDoneDay,
  setHabitCheckDay,
  setHabitLastDone,
  setHabitLevel,
  setHabitTiers,
  toggleDone,
  toggleHabit,
  toggleHabitAll,
  withDay,
} from '../logic'
import { habitChecked, isYearlyDated, rollingLast, whenLabel, withWhen } from '../when'
import { dayKey } from '../period'
import { habitDoneOn } from '../review'
import type { Habit, PlannerData } from '../types'
import type { ColumnView, HabitView } from '../logic'

/** 見直し（2026-12）で見つかったもの。どれも、直す前は落ちていた */

const at = (y: number, m: number, d: number, h = 9) => new Date(y, m - 1, d, h, 0)
const START = at(2026, 1, 5)
const of = (...habits: Habit[]): PlannerData => ({ tasks: [], habits, projects: [] })
const yearly = (title: string, yearDay: string, created = START) => withWhen(newHabit(of(), { title, period: 'year' }, created), yearDay)
const rolling = (title: string, period: 'day' | 'week' | 'month', every: number) => newHabit(of(), { title, period, every }, START)

/** その習慣の行（どの欄に・済みか・薄いか・その回の日）。buildColumns の、列・明日の欄・来週の欄を見る */
function rows(d: PlannerData, id: string, now: Date): { list: string; view: HabitView }[] {
  const out: { list: string; view: HabitView }[] = []
  for (const c of buildColumns(d, now) as ColumnView[]) {
    for (const v of c.habits) if (v.habit.id === id) out.push({ list: c.horizon, view: v })
    for (const v of c.tomorrowHabits) if (v.habit.id === id) out.push({ list: 'tomorrow', view: v })
    for (const v of c.nextWeekHabits) if (v.habit.id === id) out.push({ list: 'nextweek', view: v })
  }
  return out
}
const where = (d: PlannerData, id: string, now: Date): string[] =>
  rows(d, id, now).map(({ list, view }) => `${list}:${view.checked ? '済' : 'まだ'}${view.faded ? `:薄い→${view.placedTo}` : ''}${view.dueDay ? `@${dayKey(view.dueDay)}` : ''}`)

/** 行のチェックを押す（画面と同じ渡し方） */
function click(d: PlannerData, id: string, now: Date): PlannerData {
  const { view } = rows(d, id, now)[0]
  return applyChanges(d, checkHabitFor(d, view.habit, view.auto || isYearlyDated(view.habit) ? view.dueDay : undefined, now))
}

describe('毎年の日付を決めた習慣: 年をまたいでも、まだの回が消えない', () => {
  it('12/31 の回を済ませないまま年を越すと、今日の欄に残る。1/1 に済ませると、去年の回が済みになり、今年の 12/31 が次の回', () => {
    const h = yearly('大掃除', '12-31')
    expect(where(of(h), h.id, at(2026, 12, 31))).toEqual(['today:まだ@2026-12-31'])
    expect(where(of(h), h.id, at(2027, 1, 1))).toEqual(['today:まだ@2026-12-31'])
    const d = click(of(h), h.id, at(2027, 1, 1))
    expect(d.habits[0].history).toEqual(['2026-12-31'])
    // 今年（2027 年）の回は、まだ（1 年ぶん飛ばさない）
    expect(where(d, h.id, at(2027, 1, 2))).toEqual(['year:まだ@2027-12-31'])
    expect(where(d, h.id, at(2027, 12, 31))).toEqual(['today:まだ@2027-12-31'])
  })

  it('去年の回は、今年の回が 3 か月以内に近づくまで出す（そこからは、今年の回）', () => {
    const h = yearly('年賀状', '12-25')
    expect(where(of(h), h.id, at(2027, 9, 1))).toEqual(['today:まだ@2026-12-25'])
    expect(where(of(h), h.id, at(2027, 10, 1))).toEqual(['month:まだ@2027-12-25'])
  })

  it('月だけ（12月）のものも、年を越しても数か月の欄に残る', () => {
    const h = yearly('お歳暮', '12')
    expect(where(of(h), h.id, at(2026, 12, 31))).toEqual(['month:まだ@2026-12-01'])
    expect(where(of(h), h.id, at(2027, 1, 1))).toEqual(['month:まだ@2026-12-01'])
  })

  it('習慣を作った年より前の年の回は、出さない（作ったとたんに「去年の分がまだ」とは出さない）', () => {
    // 2027-01-02 に作った「12/31」: 去年の 12/31 は出さない
    const a = yearly('大掃除', '12-31', at(2027, 1, 2))
    expect(where(of(a), a.id, at(2027, 1, 3))).toEqual(['year:まだ@2027-12-31'])
    // 作った年の回は、作る前に過ぎていても、まだなら出す（今までどおり）。年を越しても、消えない
    const b = yearly('車検', '11-30', at(2026, 12, 10))
    expect(where(of(b), b.id, at(2026, 12, 11))).toEqual(['today:まだ@2026-11-30'])
    expect(where(of(b), b.id, at(2027, 1, 1))).toEqual(['today:まだ@2026-11-30'])
  })

  it('来年の回を早めに済ませたあと、その日が来ても、済みのまま今日の欄に戻ってこない', () => {
    const h = { ...yearly('初詣', '01-15'), history: ['2026-01-15'], checkedAt: at(2026, 1, 15).toISOString() }
    // 12/20 に、来年（2027-01-15）の回を済ませる
    const d = click(of(h), h.id, at(2026, 12, 20))
    expect(d.habits[0].history).toEqual(['2026-01-15', '2027-01-15'])
    expect(where(d, h.id, at(2027, 1, 15))).toEqual(['year:まだ@2028-01-15'])
  })
})

/** 2か月ごと・前にやったのは 10/25（次は 12/25。数か月の欄）→ 月曜 12/7 に「今週やる」で下ろす */
function placedThisWeek(): { d: PlannerData; id: string } {
  let h = rolling('支払い', 'month', 2)
  h = setHabitLastDone(h, at(2026, 10, 25), at(2026, 10, 25))
  let d = of(h)
  d = applyChanges(d, placeHabitDown(d, h, 'week', at(2026, 12, 7)))
  return { d, id: h.id }
}
const copyOf = (d: PlannerData, id: string) => d.tasks.find((t) => t.habitId === id)!
const TUE = at(2026, 12, 8)
const WED = at(2026, 12, 9)

describe('次の 1 回だけを出す習慣と、下ろした写し', () => {
  it('写しを終えた次の日、次の回の行は、薄くならない（前の回の写しとは、もうつながらない）', () => {
    const { d: d0, id } = placedThisWeek()
    const d = applyChanges(d0, toggleDone(d0, copyOf(d0, id), TUE))
    expect(dayKey(rollingLast(d.habits[0])!)).toBe('2026-12-08')
    expect(where(d, id, WED)).toEqual(['month:まだ@2027-02-08'])
  })

  it('次の回をチェックして外しても、前の回の写し（終えたもの）は、開かない', () => {
    const { d: d0, id } = placedThisWeek()
    let d = applyChanges(d0, toggleDone(d0, copyOf(d0, id), TUE))
    d = applyChanges(d, toggleHabitAll(d, d.habits[0], WED))
    d = applyChanges(d, toggleHabitAll(d, d.habits[0], WED))
    expect(!!copyOf(d, id).doneAt).toBe(true)
    expect(dayKey(rollingLast(d.habits[0])!)).toBe('2026-12-08')
  })

  it('写しを終えた日に「チェックした日を変える → 昨日」: 写しは終えたまま（終えた日が、昨日になる）', () => {
    const { d: d0, id } = placedThisWeek()
    const d1 = applyChanges(d0, toggleDone(d0, copyOf(d0, id), WED))
    const d2 = applyChanges(d1, setHabitCheckDay(d1, d1.habits[0], TUE, WED))
    expect(d2.habits[0].history).toEqual(['2026-10-25', '2026-12-08'])
    expect(copyOf(d2, id).doneAt && dayKey(new Date(copyOf(d2, id).doneAt!))).toBe('2026-12-08')
  })

  it('「前の日にできたことにする → 昨日」: 下ろしてある写しも、一緒に終える', () => {
    const { d: d0, id } = placedThisWeek()
    const d = applyChanges(d0, setHabitCheckDay(d0, d0.habits[0], TUE, WED))
    expect(dayKey(rollingLast(d.habits[0])!)).toBe('2026-12-08')
    expect(copyOf(d, id).doneAt && dayKey(new Date(copyOf(d, id).doneAt!))).toBe('2026-12-08')
  })

  it('写しを、終えた次の日に取り消すと、習慣のその日のチェックも外れる', () => {
    const { d: d0, id } = placedThisWeek()
    const d1 = applyChanges(d0, toggleDone(d0, copyOf(d0, id), TUE))
    const d2 = applyChanges(d1, toggleDone(d1, copyOf(d1, id), WED))
    expect(copyOf(d2, id).doneAt).toBeUndefined()
    expect(dayKey(rollingLast(d2.habits[0])!)).toBe('2026-10-25')
  })

  it('写しの「終えた日」を変えると、習慣の前にやった日も、その日になる', () => {
    const { d: d0, id } = placedThisWeek()
    const d1 = applyChanges(d0, toggleDone(d0, copyOf(d0, id), at(2026, 12, 7, 10)))
    const d2 = applyChanges(d1, setDoneDay(d1, copyOf(d1, id), WED, at(2026, 12, 10)))
    expect(d2.habits[0].history).toEqual(['2026-10-25', '2026-12-09'])
    const d3 = applyChanges(d1, setDoneDay(d1, copyOf(d1, id), at(2026, 11, 30), at(2026, 12, 10)))
    expect(d3.habits[0].history).toEqual(['2026-10-25', '2026-11-30'])
  })

  it('毎年の日付つき: 来年の回を下ろして終えると、その回が済みになる（今年の分が済みでも）', () => {
    const h = { ...yearly('確定申告', '03-10'), history: ['2026-03-10'], checkedAt: at(2026, 3, 10).toISOString() }
    let d = of(h)
    expect(where(d, h.id, at(2026, 11, 20))).toEqual(['year:まだ@2027-03-10'])
    d = applyChanges(d, placeHabitDown(d, h, 'month', at(2026, 11, 20)))
    d = applyChanges(d, toggleDone(d, copyOf(d, h.id), at(2026, 11, 25)))
    expect(d.habits[0].history).toEqual(['2026-03-10', '2027-03-10'])
    expect(rows(d, h.id, at(2026, 12, 1)).map((r) => r.view.checked)).toEqual([true])
    // 取り消すと、その回のチェックだけが外れる（今年の分は、そのまま）
    const back = applyChanges(d, toggleDone(d, copyOf(d, h.id), at(2026, 11, 26)))
    expect(back.habits[0].history).toEqual(['2026-03-10'])
  })
})

describe('前の日に終えたことにする', () => {
  it('やることの updatedAt は、過去にしない（終えた日時 doneAt だけが、その日になる）', () => {
    let d = of()
    const t = newTask(d, { title: 'x', horizon: 'today', priority: 'B' }, at(2026, 12, 9, 8))
    d = applyChanges(d, { tasks: [t] })
    const c = setDoneDay(d, t, at(2026, 12, 7), at(2026, 12, 9, 10))
    expect(dayKey(new Date(c.tasks![0].doneAt!))).toBe('2026-12-07')
    expect(c.tasks![0].updatedAt).toBe(at(2026, 12, 9, 10).toISOString())
  })
})

describe('毎月の「その日」を、今週の欄から早めにチェックする', () => {
  it('11/30（月）に、12/1 の回をチェックすると、12 月のあいだ、数か月の欄でも済み。もう一度押せば外れる', () => {
    let h = withDay(newHabit(of(), { title: '家賃', period: 'month' }, START), 1)
    h = toggleHabit(h, at(2026, 11, 1))
    let d = of(h)
    const week = buildColumns(d, at(2026, 11, 30)).find((c) => c.horizon === 'week')!
    const auto = week.habits.find((v) => v.habit.id === h.id && v.auto)!
    expect(dayKey(auto.dueDay!)).toBe('2026-12-01')
    d = applyChanges(d, checkHabitFor(d, h, auto.dueDay, at(2026, 11, 30)))
    expect(habitDoneOn(d.habits[0], at(2026, 12, 1))).toBe(true)
    expect(habitChecked(d.habits[0], at(2026, 12, 15))).toBe(true)
    expect(where(d, h.id, at(2026, 12, 15))).toEqual(['month:済@2026-12-01'])
    // 12 月に、数か月の欄の行を押すと、1 回で外れる
    const off = applyChanges(d, toggleHabitAll(d, d.habits[0], at(2026, 12, 15)))
    expect(habitChecked(off.habits[0], at(2026, 12, 15))).toBe(false)
  })
})

describe('間隔のある習慣の、こまかいところ', () => {
  it('チェックした日を変えても、3 段階の段階は引き継ぐ', () => {
    let h = rolling('筋トレ', 'day', 3)
    h = setHabitTiers(h, { low: '5回', mid: '10回', top: '20回' }, START)
    h = toggleHabit(h, WED)
    h = setHabitLevel(h, WED, 3, WED)
    const d = of(h)
    const next = applyChanges(d, setHabitCheckDay(d, h, TUE, WED)).habits[0]
    expect(next.history).toEqual(['2026-12-08'])
    expect(next.levels).toEqual({ '2026-12-08': 3 })
  })

  it('先の日の記録（ほかの端末の時計のずれ など）があっても、今日のチェックを付け外しできる', () => {
    const h = { ...rolling('水やり', 'day', 5), history: ['2026-12-10'] }
    const on = toggleHabit(h, WED)
    expect(habitChecked(on, WED)).toBe(true)
    const off = toggleHabit(on, WED)
    expect(habitChecked(off, WED)).toBe(false)
    expect(off.history).toEqual(['2026-12-10'])
  })

  it('日付として読めない記録（2026-13-45）は、前にやった日に数えない', () => {
    const h = { ...rolling('水やり', 'day', 5), history: ['2026-12-01', '2026-13-45'] }
    expect(dayKey(rollingLast(h)!)).toBe('2026-12-01')
  })

  it('前にやった日を、もっと前の日に直すと、その日が「前にやった日」になる（それより後の記録は消す）', () => {
    const h = { ...rolling('美容院', 'week', 3), history: ['2026-10-01', '2026-11-15'], checkedAt: at(2026, 11, 15).toISOString() }
    const next = setHabitLastDone(h, at(2026, 9, 20), WED)
    expect(next.history).toEqual(['2026-09-20'])
    expect(dayKey(rollingLast(next)!)).toBe('2026-09-20')
  })
})

describe('データの守り', () => {
  it('作った日時（createdAt）の無い項目があっても、並べるときに落ちない', () => {
    const a = { ...newTask(of(), { title: 'a', horizon: 'today', priority: 'B' }, START) } as Record<string, unknown>
    const b = { ...newTask(of(), { title: 'b', horizon: 'today', priority: 'B' }, START) } as Record<string, unknown>
    delete a.createdAt
    delete b.createdAt
    const h1 = { ...newHabit(of(), { title: 'h1', period: 'day' }, START) } as Record<string, unknown>
    const h2 = { ...newHabit(of(), { title: 'h2', period: 'day' }, START) } as Record<string, unknown>
    delete h1.createdAt
    delete h2.createdAt
    const d = { tasks: [a, b], habits: [h1, h2], projects: [] } as unknown as PlannerData
    expect(() => buildColumns(d, WED)).not.toThrow()
  })

  it('毎年の日付の印は、その月に無い日を、月末に寄せて出す（2/30 → 2/29）', () => {
    expect(whenLabel(yearly('x', '02-30'))).toBe('2/29')
    expect(whenLabel(yearly('x', '11-31'))).toBe('11/30')
    expect(whenLabel(yearly('x', '12-31'))).toBe('12/31')
  })
})
