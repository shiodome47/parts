import { describe, expect, it } from 'vitest'
import { applyChanges, buildColumns, isVisible, newHabit, newTask, placeDown, placeHabitDown, setDoneDay, toggleDone, undoChanges } from '../logic'
import { addDays, dayKey } from '../period'
import { doneOn } from '../review'
import type { PlannerData } from '../types'

/** 2026-12-07（月） */
const NOW = new Date(2026, 11, 7, 9, 0)
const day = (n: number) => addDays(NOW, n)
const empty = (): PlannerData => ({ tasks: [], habits: [], projects: [] })
const find = (d: PlannerData, title: string) => d.tasks.find((t) => t.title === title)!

/** 12/5 が期日の「忘年会」（過ぎているので、今日の列に出ている） */
function overdue(): PlannerData {
  const d = empty()
  return applyChanges(d, { tasks: [newTask(d, { title: '忘年会', horizon: 'today', priority: 'B', due: dayKey(day(-2)) }, NOW)] })
}

describe('終えた日を決める（setDoneDay）', () => {
  it('まだのものを、前の日に終えたことにする（その日の正午。振り返りでは、その日に出る）', () => {
    let d = overdue()
    d = applyChanges(d, setDoneDay(d, find(d, '忘年会'), day(-2), NOW))
    const t = find(d, '忘年会')
    expect(dayKey(new Date(t.doneAt!))).toBe('2026-12-05')
    expect(new Date(t.doneAt!).getHours()).toBe(12)
    expect(doneOn(d, day(-2), NOW).map((x) => x.task.title)).toEqual(['忘年会'])
    expect(doneOn(d, NOW, NOW)).toEqual([])
  })

  it('今日の列からは消える（前の日に終えたものなので）', () => {
    let d = overdue()
    expect(buildColumns(d, NOW).find((c) => c.horizon === 'today')!.tasks).toHaveLength(1)
    d = applyChanges(d, setDoneDay(d, find(d, '忘年会'), day(-2), NOW))
    expect(isVisible(find(d, '忘年会'), NOW)).toBe(false)
    expect(buildColumns(d, NOW).find((c) => c.horizon === 'today')!.tasks).toEqual([])
  })

  it('今日を選べば、ふつうに終えるのと同じ（今の時刻。今日の列に残る）', () => {
    let d = overdue()
    d = applyChanges(d, setDoneDay(d, find(d, '忘年会'), NOW, NOW))
    expect(find(d, '忘年会').doneAt).toBe(NOW.toISOString())
    expect(isVisible(find(d, '忘年会'), NOW)).toBe(true)
  })

  it('先の日（明日）・やめたものは、何もしない', () => {
    const d = overdue()
    expect(setDoneDay(d, find(d, '忘年会'), day(1), NOW)).toEqual({})
    const canceled = { ...find(d, '忘年会'), doneAt: NOW.toISOString(), canceled: true as const }
    expect(setDoneDay(d, canceled, day(-1), NOW)).toEqual({})
  })

  it('もう終えたものは、終えた日を変える', () => {
    let d = overdue()
    d = applyChanges(d, toggleDone(d, find(d, '忘年会'), NOW))
    expect(dayKey(new Date(find(d, '忘年会').doneAt!))).toBe('2026-12-07')
    d = applyChanges(d, setDoneDay(d, find(d, '忘年会'), day(-2), NOW))
    expect(dayKey(new Date(find(d, '忘年会').doneAt!))).toBe('2026-12-05')
    // 同じ日を選んだら、何も変えない
    expect(setDoneDay(d, find(d, '忘年会'), day(-2), NOW)).toEqual({})
  })

  it('下ろしたものを前の日に終えると、元も、その日に終わる', () => {
    let d = empty()
    d = applyChanges(d, { tasks: [newTask(d, { title: '報告書', horizon: 'week', priority: 'B' }, NOW)] })
    d = applyChanges(d, placeDown(d, find(d, '報告書'), 'today', NOW))
    const copy = d.tasks.find((t) => t.parentId)!
    d = applyChanges(d, setDoneDay(d, copy, day(-1), NOW))
    expect(d.tasks.map((t) => dayKey(new Date(t.doneAt!)))).toEqual(['2026-12-06', '2026-12-06'])
  })

  it('習慣から下ろしたものは、その日に習慣のチェックも付く（終えた日を変えたら、チェックの日も変わる）', () => {
    let d = empty()
    d = applyChanges(d, { habits: [newHabit(d, { title: '家計簿', period: 'day' }, NOW)] })
    d = applyChanges(d, placeHabitDown(d, d.habits[0], 'today', NOW))
    // 今日、ふつうに終える → 今日のチェック
    d = applyChanges(d, toggleDone(d, find(d, '家計簿'), NOW))
    expect(d.habits[0].history).toEqual(['2026-12-07'])
    // 終えた日を、昨日に変える → 昨日のチェックになり、今日のチェックは外れる
    d = applyChanges(d, setDoneDay(d, find(d, '家計簿'), day(-1), NOW))
    expect(d.habits[0].history).toEqual(['2026-12-06'])
    expect(dayKey(new Date(find(d, '家計簿').doneAt!))).toBe('2026-12-06')
  })
})

describe('取り消す（undoChanges）', () => {
  it('前の日に終えたことにしたのを、元に戻す（まだ、に戻り、今日の列に出る）', () => {
    const before = overdue()
    const changes = setDoneDay(before, find(before, '忘年会'), day(-2), NOW)
    const after = applyChanges(before, changes)
    const later = new Date(NOW.getTime() + 5000)
    const back = applyChanges(after, undoChanges(before, changes, later))
    expect(find(back, '忘年会').doneAt).toBeUndefined()
    expect(find(back, '忘年会').updatedAt).toBe(later.toISOString())
    expect(buildColumns(back, NOW).find((c) => c.horizon === 'today')!.tasks).toHaveLength(1)
  })

  it('足したものは消し、消したものは戻す', () => {
    const before = overdue()
    const added = newTask(before, { title: '足した', horizon: 'today', priority: 'C' }, NOW)
    const changes = { tasks: [added], deleteTaskIds: [find(before, '忘年会').id] }
    const after = applyChanges(before, changes)
    expect(after.tasks.map((t) => t.title)).toEqual(['足した'])
    const back = applyChanges(after, undoChanges(before, changes, NOW))
    expect(back.tasks.map((t) => t.title)).toEqual(['忘年会'])
  })
})
