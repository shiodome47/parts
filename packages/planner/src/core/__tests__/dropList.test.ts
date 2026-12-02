import { describe, expect, it } from 'vitest'
import {
  applyChanges,
  buildColumns,
  dropTask,
  moveHabitToPeriod,
  newHabit,
  newProject,
  newTask,
  placeDown,
  placeHabitDown,
  taskDropBlock,
  taskDropTargets,
  taskList,
  toggleDone,
  type DropPlace,
  type PlaceTarget,
} from '../logic'
import { addDays, dayKey } from '../period'
import type { PlannerData, Priority } from '../types'

/** 2026-12-02（水）。今週は 11/30（月）〜12/6（日）、来週は 12/7〜12/13 */
const NOW = new Date(2026, 11, 2, 9, 0)
const empty = (): PlannerData => ({ tasks: [], habits: [], projects: [] })
const find = (d: PlannerData, title: string) => d.tasks.find((t) => t.title === title)!
const all = (d: PlannerData, title: string) => d.tasks.filter((t) => t.title === title)

/** やることを足す（list: どの欄に。due: 日付） */
function add(d: PlannerData, title: string, list: PlaceTarget, priority: Priority = 'B', due?: string): PlannerData {
  const horizon = list === 'tomorrow' ? 'today' : list === 'nextweek' ? 'week' : list
  return applyChanges(d, {
    tasks: [newTask(d, { title, horizon, priority, tomorrow: list === 'tomorrow', nextWeek: list === 'nextweek', ...(due ? { due } : {}) }, NOW)],
  })
}

/** 欄に並んでいる名前（画面の順） */
function titles(d: PlannerData, list: PlaceTarget): string[] {
  const col = buildColumns(d, NOW).find((c) => c.horizon === (list === 'tomorrow' ? 'today' : list === 'nextweek' ? 'week' : list))!
  return (list === 'tomorrow' ? col.tomorrow : list === 'nextweek' ? col.nextWeek : col.tasks).map((v) => `${v.label} ${v.task.title}`)
}

const drop = (d: PlannerData, title: string, target: PlaceTarget, place: DropPlace = {}) =>
  applyChanges(d, dropTask(d, find(d, title), target, place, NOW))

describe('ふつうのやることを、ほかの欄へ', () => {
  it('今日 → 今週・数か月（その欄へ移る。今日からは消える）', () => {
    let d = add(empty(), '棚の整理', 'today')
    d = drop(d, '棚の整理', 'week')
    expect(titles(d, 'today')).toEqual([])
    expect(titles(d, 'week')).toEqual(['B1 棚の整理'])
    d = drop(d, '棚の整理', 'month')
    expect(titles(d, 'week')).toEqual([])
    expect(titles(d, 'month')).toEqual(['B1 棚の整理'])
    expect(find(d, '棚の整理').placedFor).toBeUndefined()
  })

  it('来週 → 今週、今週 → 来週（縦の移動）', () => {
    let d = add(empty(), '資料づくり', 'nextweek')
    expect(titles(d, 'nextweek')).toEqual(['B1 資料づくり'])
    d = drop(d, '資料づくり', 'week')
    expect(titles(d, 'nextweek')).toEqual([])
    expect(titles(d, 'week')).toEqual(['B1 資料づくり'])
    d = drop(d, '資料づくり', 'nextweek')
    expect(titles(d, 'week')).toEqual([])
    expect(titles(d, 'nextweek')).toEqual(['B1 資料づくり'])
  })

  it('今日 → 明日、明日 → 今日', () => {
    let d = add(empty(), '買い物', 'today')
    d = drop(d, '買い物', 'tomorrow')
    expect(titles(d, 'tomorrow')).toEqual(['B1 買い物'])
    expect(find(d, '買い物').placedFor).toBe(dayKey(addDays(NOW, 1)))
    d = drop(d, '買い物', 'today')
    expect(titles(d, 'today')).toEqual(['B1 買い物'])
    expect(find(d, '買い物').placedFor).toBeUndefined()
  })

  it('明日 → 来週（列をまたいで、下の欄どうし）', () => {
    let d = add(empty(), '電話', 'tomorrow')
    d = drop(d, '電話', 'nextweek')
    expect(titles(d, 'tomorrow')).toEqual([])
    expect(titles(d, 'nextweek')).toEqual(['B1 電話'])
  })

  it('落とせる欄は、いまの欄のほか全部', () => {
    const d = add(empty(), '棚の整理', 'today')
    expect(taskDropTargets(d, find(d, '棚の整理'), NOW)).toEqual(['tomorrow', 'week', 'nextweek', 'month', 'year', 'life'])
    expect(taskDropBlock(d, find(d, '棚の整理'), 'today', NOW)).toBe('same')
  })
})

describe('落とした場所', () => {
  const base = () => {
    let d = add(empty(), 'a1', 'week', 'A')
    d = add(d, 'a2', 'week', 'A')
    d = add(d, 'c1', 'week', 'C')
    return add(d, '動かす', 'today', 'B')
  }

  it('どこでもないところ（欄の空いたところ）: 今の優先度の一番下', () => {
    const d = drop(base(), '動かす', 'week')
    expect(titles(d, 'week')).toEqual(['A1 a1', 'A2 a2', 'B1 動かす', 'C1 c1'])
  })

  it('行の上半分: その行の優先度になり、すぐ上へ', () => {
    const b = base()
    const d = drop(b, '動かす', 'week', { overId: find(b, 'a2').id })
    expect(titles(d, 'week')).toEqual(['A1 a1', 'A2 動かす', 'A3 a2', 'C1 c1'])
  })

  it('行の下半分: すぐ下へ', () => {
    const b = base()
    const d = drop(b, '動かす', 'week', { overId: find(b, 'a2').id, after: true })
    expect(titles(d, 'week')).toEqual(['A1 a1', 'A2 a2', 'A3 動かす', 'C1 c1'])
  })

  it('優先度の帯: その優先度の一番下へ', () => {
    const d = drop(base(), '動かす', 'week', { priority: 'D' })
    expect(titles(d, 'week')).toEqual(['A1 a1', 'A2 a2', 'C1 c1', 'D1 動かす'])
  })

  it('変わったものだけを返す（動かさない行は保存しない）', () => {
    const b = base()
    const c = dropTask(b, find(b, '動かす'), 'week', { overId: find(b, 'a2').id, after: true }, NOW)
    expect(c.tasks!.map((t) => t.title)).toEqual(['動かす'])
  })
})

describe('下ろしてあるもの（元）を移す', () => {
  const base = () => {
    const d = add(empty(), '報告書', 'week')
    return applyChanges(d, placeDown(d, find(d, '報告書'), 'today', NOW))
  }

  it('元を、下ろした先と同じ欄へ移したら、下ろした分は消す（2 行にしない）', () => {
    const b = base()
    const original = b.tasks.find((t) => t.title === '報告書' && !t.parentId)!
    const d = applyChanges(b, dropTask(b, original, 'today', {}, NOW))
    expect(all(d, '報告書')).toHaveLength(1)
    expect(titles(d, 'today')).toEqual(['B1 報告書'])
    expect(titles(d, 'week')).toEqual([])
  })

  it('元を先の欄へ移しても、手前に下ろした分は残る', () => {
    const b = base()
    const original = b.tasks.find((t) => t.title === '報告書' && !t.parentId)!
    const d = applyChanges(b, dropTask(b, original, 'month', {}, NOW))
    expect(all(d, '報告書')).toHaveLength(2)
    expect(titles(d, 'today')).toEqual(['B1 報告書'])
    expect(titles(d, 'month')).toEqual(['B1 報告書'])
  })
})

describe('下ろしたもの（←今週 の印のあるもの）を移す', () => {
  const base = () => {
    const d = add(empty(), '報告書', 'week')
    return applyChanges(d, placeDown(d, find(d, '報告書'), 'today', NOW))
  }
  const copyOf = (d: PlannerData) => d.tasks.find((t) => t.title === '報告書' && t.parentId)!
  const dropCopy = (d: PlannerData, target: PlaceTarget, place: DropPlace = {}) => applyChanges(d, dropTask(d, copyOf(d), target, place, NOW))

  it('元より手前の欄へ（今日 → 明日）: そこへ下ろし直す（元は今週に薄く残る）', () => {
    const d = dropCopy(base(), 'tomorrow')
    expect(titles(d, 'today')).toEqual([])
    expect(titles(d, 'tomorrow')).toEqual(['B1 報告書'])
    expect(copyOf(d).placedFor).toBe(dayKey(addDays(NOW, 1)))
    const week = buildColumns(d, NOW).find((c) => c.horizon === 'week')!.tasks[0]
    expect(week.faded).toBe(true)
    expect(week.placedTo).toBe('tomorrow')
  })

  it('元と同じ欄へ（今日 → 今週）: 元に戻す（↩ と同じ）', () => {
    const d = dropCopy(base(), 'week')
    expect(all(d, '報告書')).toHaveLength(1)
    expect(titles(d, 'today')).toEqual([])
    const week = buildColumns(d, NOW).find((c) => c.horizon === 'week')!.tasks[0]
    expect(week.faded).toBe(false)
  })

  it('元と同じ欄の行へ落としたら、元がその位置へ入る', () => {
    let b = base()
    b = add(b, 'a1', 'week', 'A')
    const d = dropCopy(b, 'week', { overId: find(b, 'a1').id })
    expect(titles(d, 'week')).toEqual(['A1 報告書', 'A2 a1'])
  })

  it('元より先の欄へ（今日 → 来週・数か月）: 下ろした分は消して、元のほうを移す', () => {
    const next = dropCopy(base(), 'nextweek')
    expect(all(next, '報告書')).toHaveLength(1)
    expect(titles(next, 'nextweek')).toEqual(['B1 報告書'])
    expect(titles(next, 'week')).toEqual([])
    const month = dropCopy(base(), 'month')
    expect(all(month, '報告書')).toHaveLength(1)
    expect(titles(month, 'month')).toEqual(['B1 報告書'])
  })

  it('下ろした先で終えると、元も終わる（下ろし直したあとも、つながったまま）', () => {
    let d = dropCopy(base(), 'tomorrow')
    d = applyChanges(d, toggleDone(d, copyOf(d), NOW))
    expect(all(d, '報告書').every((t) => t.doneAt)).toBe(true)
  })
})

describe('日付のあるもの（日付で欄が決まる）', () => {
  const day = (n: number) => dayKey(addDays(NOW, n))

  it('今日 ↔ 明日: 日付が変わる（「明日→」のボタンと同じ）', () => {
    let d = add(empty(), '振込', 'today', 'B', day(0))
    d = drop(d, '振込', 'tomorrow')
    expect(find(d, '振込').due).toBe(day(1))
    expect(titles(d, 'tomorrow')).toEqual(['B1 振込'])
    d = drop(d, '振込', 'today')
    expect(find(d, '振込').due).toBe(day(0))
    expect(titles(d, 'today')).toEqual(['B1 振込'])
  })

  it('来週 → 今週: 下ろす（元は来週に薄く残り、今週に「←来週」で出る）', () => {
    let d = add(empty(), '歯医者', 'week', 'B', day(7))
    expect(titles(d, 'nextweek')).toEqual(['B1 歯医者'])
    d = drop(d, '歯医者', 'week')
    expect(all(d, '歯医者')).toHaveLength(2)
    const col = buildColumns(d, NOW).find((c) => c.horizon === 'week')!
    expect(col.nextWeek[0].faded).toBe(true)
    expect(col.nextWeek[0].placedTo).toBe('week')
    expect(col.tasks[0].fromList).toBe('nextweek')
    // 日付は変えない
    expect(all(d, '歯医者').every((t) => t.due === day(7))).toBe(true)
  })

  it('数か月 → 今日: 下ろす', () => {
    let d = add(empty(), '発表', 'month', 'A', day(40))
    expect(taskDropTargets(d, find(d, '発表'), NOW)).toEqual(['today', 'tomorrow', 'week', 'nextweek'])
    d = drop(d, '発表', 'today')
    expect(titles(d, 'today')).toEqual(['A1 発表'])
    expect(buildColumns(d, NOW).find((c) => c.horizon === 'month')!.tasks[0].faded).toBe(true)
  })

  it('日付より先の欄へは動かせない（今日 → 今週、今週 → 来週）', () => {
    const d = add(add(empty(), '振込', 'today', 'B', day(0)), '会議', 'week', 'B', day(2))
    expect(taskDropBlock(d, find(d, '振込'), 'week', NOW)).toBe('dated')
    expect(taskDropBlock(d, find(d, '会議'), 'nextweek', NOW)).toBe('dated')
    expect(dropTask(d, find(d, '振込'), 'week', {}, NOW)).toEqual({})
  })

  it('下ろした分を、日付の欄より先へ落としても動かない（元が動かせないので）', () => {
    let d = add(empty(), '発表', 'month', 'A', day(40))
    d = drop(d, '発表', 'today')
    const copy = d.tasks.find((t) => t.title === '発表' && t.parentId)!
    expect(taskDropBlock(d, copy, 'year', NOW)).toBe('dated')
    // 日付の欄（数か月）へ落とせば、元に戻る
    const back = applyChanges(d, dropTask(d, copy, 'month', {}, NOW))
    expect(all(back, '発表')).toHaveLength(1)
  })
})

describe('習慣から下ろしたもの・終えたもの', () => {
  const base = () => {
    let d = empty()
    d = applyChanges(d, { habits: [newHabit(d, { title: '家計簿', period: 'week' }, NOW)] })
    return applyChanges(d, placeHabitDown(d, d.habits[0], 'today', NOW))
  }

  it('習慣の列より手前なら、下ろし直せる（今日 → 明日）', () => {
    const b = base()
    const d = applyChanges(b, dropTask(b, find(b, '家計簿'), 'tomorrow', {}, NOW))
    expect(titles(d, 'tomorrow')).toEqual(['C1 家計簿'])
  })

  it('習慣の列へ落とすと、習慣に戻る（やることは消える）', () => {
    const b = base()
    const d = applyChanges(b, dropTask(b, find(b, '家計簿'), 'week', {}, NOW))
    expect(d.tasks).toEqual([])
    expect(buildColumns(d, NOW).find((c) => c.horizon === 'week')!.habits[0].faded).toBe(false)
  })

  it('習慣の列より先へは動かせない', () => {
    const b = base()
    expect(taskDropBlock(b, find(b, '家計簿'), 'month', NOW)).toBe('habit')
  })

  it('終えたものは動かせない', () => {
    let d = add(empty(), '棚の整理', 'today')
    d = applyChanges(d, toggleDone(d, find(d, '棚の整理'), NOW))
    expect(taskDropBlock(d, find(d, '棚の整理'), 'week', NOW)).toBe('done')
    expect(taskDropTargets(d, find(d, '棚の整理'), NOW)).toEqual([])
  })
})

describe('taskList（いま出ている欄）', () => {
  it('明日・来週の欄、プロジェクトの中だけのもの', () => {
    let d = add(add(add(empty(), 'x', 'tomorrow'), 'y', 'nextweek'), 'z', 'year')
    const p = newProject(d, { name: '英語', color: 'blue' }, NOW)
    d = applyChanges(d, { projects: [p], tasks: [newTask(d, { title: '目標', horizon: 'pool', priority: 'B', projectId: p.id }, NOW)] })
    expect(taskList(find(d, 'x'), NOW)).toBe('tomorrow')
    expect(taskList(find(d, 'y'), NOW)).toBe('nextweek')
    expect(taskList(find(d, 'z'), NOW)).toBe('year')
    expect(taskList(find(d, '目標'), NOW)).toBeUndefined()
  })
})

describe('習慣を、ほかの期間の列へ（moveHabitToPeriod）', () => {
  const base = () => {
    let d = empty()
    for (const [title, period] of [['瞑想', 'day'], ['筋トレ', 'day'], ['掃除', 'week'], ['洗車', 'week']] as const) {
      d = applyChanges(d, { habits: [newHabit(d, { title, period }, NOW)] })
    }
    return d
  }
  const habit = (d: PlannerData, title: string) => d.habits.find((h) => h.title === title)!
  const weekIds = (d: PlannerData) =>
    buildColumns(d, NOW)
      .find((c) => c.horizon === 'week')!
      .habits.filter((v) => !v.auto)
      .map((v) => v.habit.id)
  const weekTitles = (d: PlannerData) => weekIds(d).map((id) => d.habits.find((h) => h.id === id)!.title)

  it('毎日 → 毎週: 今週の列の一番下へ', () => {
    const b = base()
    const d = applyChanges(b, moveHabitToPeriod(b, habit(b, '瞑想'), 'week', weekIds(b), {}, NOW))
    expect(habit(d, '瞑想').period).toBe('week')
    expect(weekTitles(d)).toEqual(['掃除', '洗車', '瞑想'])
  })

  it('落とした行の位置へ入る（上半分ならすぐ上、下半分ならすぐ下）', () => {
    const b = base()
    const above = applyChanges(b, moveHabitToPeriod(b, habit(b, '瞑想'), 'week', weekIds(b), { overId: habit(b, '洗車').id }, NOW))
    expect(weekTitles(above)).toEqual(['掃除', '瞑想', '洗車'])
    const below = applyChanges(b, moveHabitToPeriod(b, habit(b, '瞑想'), 'week', weekIds(b), { overId: habit(b, '掃除').id, after: true }, NOW))
    expect(weekTitles(below)).toEqual(['掃除', '瞑想', '洗車'])
  })

  it('チェック・記録・「その日」は残す', () => {
    let b = base()
    b = applyChanges(b, { habits: [{ ...habit(b, '掃除'), weekday: 3, history: ['2026-11-25'], checkedAt: NOW.toISOString() }] })
    const d = applyChanges(b, moveHabitToPeriod(b, habit(b, '掃除'), 'day', [], {}, NOW))
    const h = habit(d, '掃除')
    expect(h.period).toBe('day')
    expect(h.weekday).toBe(3)
    expect(h.history).toEqual(['2026-11-25'])
    expect(h.checkedAt).toBe(NOW.toISOString())
  })

  it('プロジェクトを決めて落とせば、そのプロジェクトへ（下ろしてあるやることも、そろえる）', () => {
    let b = base()
    const p = newProject(b, { name: 'ヨガ', color: 'yellow' }, NOW)
    b = applyChanges(b, { projects: [p] })
    b = applyChanges(b, placeHabitDown(b, habit(b, '掃除'), 'today', NOW))
    const d = applyChanges(b, moveHabitToPeriod(b, habit(b, '掃除'), 'month', [], { projectId: p.id }, NOW))
    expect(habit(d, '掃除').projectId).toBe(p.id)
    expect(habit(d, '掃除').period).toBe('month')
    expect(find(d, '掃除').projectId).toBe(p.id)
  })

  it('下ろしてあるまだのやることは、新しい列より手前でなければ消す', () => {
    let b = base()
    b = applyChanges(b, placeHabitDown(b, habit(b, '掃除'), 'today', NOW))
    // 毎週 → 毎日: 今日に下ろしてあった分は、同じ列になるので消す
    const d = applyChanges(b, moveHabitToPeriod(b, habit(b, '掃除'), 'day', [], {}, NOW))
    expect(d.tasks).toEqual([])
    // 毎週 → 毎月: 今日の分は手前なので残る
    const m = applyChanges(b, moveHabitToPeriod(b, habit(b, '掃除'), 'month', [], {}, NOW))
    expect(m.tasks).toHaveLength(1)
  })

  it('同じ期間・終えた習慣は、何もしない', () => {
    const b = base()
    expect(moveHabitToPeriod(b, habit(b, '瞑想'), 'day', [], {}, NOW)).toEqual({})
    const ended = { ...habit(b, '瞑想'), endedAt: NOW.toISOString(), endedAs: 'paused' as const }
    expect(moveHabitToPeriod(b, ended, 'week', [], {}, NOW)).toEqual({})
  })
})
