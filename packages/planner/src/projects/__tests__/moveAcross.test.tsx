import { act, cleanup, fireEvent, render, renderHook, screen, within } from '@testing-library/react'
import type { Collision, CollisionDetection, DragEndEvent, DragStartEvent, DroppableContainer } from '@dnd-kit/core'
import { afterEach, beforeAll, describe, expect, it } from 'vitest'
import { applyChanges, moveGoalToProject, newHabit, newProject, newTask, placeDown, projectGoals, type Changes, type PlannerData } from '../../core'
import { Projects } from '../index'
import { projectsCollisions, useProjectsDnd } from '../projectsDnd'
import type { Notice } from '../../ui/notice'

afterEach(cleanup)

beforeAll(() => {
  const proto = HTMLDialogElement.prototype
  if (!proto.showModal) proto.showModal = function (this: HTMLDialogElement) { this.setAttribute('open', '') }
  if (!proto.close) proto.close = function (this: HTMLDialogElement) { this.removeAttribute('open') }
})

const NOW = new Date(2026, 11, 12, 9, 0)

/** 「ヨガ」（中に「筋トレ」）・「そろばん」。ルーチン目標とともに、期日目標（日付の無いもの・あるもの） */
function sample() {
  let d: PlannerData = { tasks: [], habits: [], projects: [] }
  const P = (name: string, color: string, parentId?: string) => {
    const p = newProject(d, { name, color, ...(parentId ? { parentId } : {}) }, NOW)
    d = applyChanges(d, { projects: [p] })
    return p.id
  }
  const yoga = P('ヨガ', 'yellow')
  const kin = P('筋トレ', 'yellow', yoga)
  const soro = P('そろばん', 'pink')
  const habit = (title: string, projectId: string) => (d = applyChanges(d, { habits: [newHabit(d, { title, period: 'day', projectId }, NOW)] }))
  const goal = (title: string, projectId: string, due?: string) =>
    (d = applyChanges(d, { tasks: [newTask(d, { title, horizon: 'pool', priority: 'B', projectId, ...(due ? { due } : {}) }, NOW)] }))
  habit('こしまわし', yoga)
  habit('スワイショウ', yoga)
  habit('3桁暗算', soro)
  goal('ヨガの本を読む', yoga)
  goal('ヨガ教室を探す', yoga, '2027-01-20')
  goal('段位をとる', soro)
  goal('検定の申し込み', soro)
  const id = (title: string) => (d.habits.find((x) => x.title === title) ?? d.tasks.find((x) => x.title === title))!.id
  return { d, yoga, kin, soro, id }
}

const goalTitles = (d: PlannerData, projectId: string) => projectGoals(d, projectId).open.map((g) => g.title)

describe('期日目標を、ほかのプロジェクトへ移す（moveGoalToProject）', () => {
  it('位置を決めなければ、移す先のいちばん下', () => {
    const { d, soro, id } = sample()
    const next = applyChanges(d, moveGoalToProject(d, id('ヨガの本を読む'), soro, {}, NOW))
    expect(goalTitles(next, soro)).toEqual(['段位をとる', '検定の申し込み', 'ヨガの本を読む'])
  })

  it('落とした先の期日目標の上（after なら下）に入る', () => {
    const { d, soro, id } = sample()
    const above = applyChanges(d, moveGoalToProject(d, id('ヨガの本を読む'), soro, { overId: id('検定の申し込み') }, NOW))
    expect(goalTitles(above, soro)).toEqual(['段位をとる', 'ヨガの本を読む', '検定の申し込み'])
    const below = applyChanges(d, moveGoalToProject(d, id('ヨガの本を読む'), soro, { overId: id('段位をとる'), after: true }, NOW))
    expect(goalTitles(below, soro)).toEqual(['段位をとる', 'ヨガの本を読む', '検定の申し込み'])
  })

  it('日付のあるものは、移しても日付の順（日付の無いものの下）', () => {
    const { d, soro, id } = sample()
    const next = applyChanges(d, moveGoalToProject(d, id('ヨガ教室を探す'), soro, { overId: id('段位をとる') }, NOW))
    expect(next.tasks.find((x) => x.title === 'ヨガ教室を探す')!.projectId).toBe(soro)
    expect(goalTitles(next, soro)).toContain('ヨガ教室を探す')
  })

  it('下ろしてある、まだのやることも、一緒に移る', () => {
    const { d, soro, id } = sample()
    const goal = d.tasks.find((x) => x.id === id('ヨガの本を読む'))!
    const placed = applyChanges(d, placeDown(d, goal, 'today', NOW))
    const copy = placed.tasks.find((x) => x.parentId === goal.id)!
    const next = applyChanges(placed, moveGoalToProject(placed, goal.id, soro, {}, NOW))
    expect(next.tasks.find((x) => x.id === copy.id)!.projectId).toBe(soro)
  })

  it('同じプロジェクト・無いプロジェクト・終えたものは、何もしない', () => {
    const { d, yoga, id } = sample()
    expect(moveGoalToProject(d, id('ヨガの本を読む'), yoga, {}, NOW)).toEqual({})
    expect(moveGoalToProject(d, id('ヨガの本を読む'), 'nope', {}, NOW)).toEqual({})
    const done = applyChanges(d, { tasks: [{ ...d.tasks.find((x) => x.title === '段位をとる')!, doneAt: NOW.toISOString() }] })
    expect(moveGoalToProject(done, id('段位をとる'), yoga, {}, NOW)).toEqual({})
  })
})

/** 当たり判定に渡すもの（行と、プロジェクトの落とし先）を、四角だけで作る */
function container(id: string, rect: { left: number; top: number; width: number; height: number }, data: Record<string, unknown>): [DroppableContainer, DOMRect] {
  const r = { ...rect, right: rect.left + rect.width, bottom: rect.top + rect.height, x: rect.left, y: rect.top } as DOMRect
  return [{ id, key: id, data: { current: data }, disabled: false, node: { current: null }, rect: { current: r } } as unknown as DroppableContainer, r]
}
const row = (list: string, extra: Record<string, unknown> = {}) => ({ sortable: { containerId: list, index: 0, items: [] }, ...extra })

function collide(activeId: string, activeData: Record<string, unknown>, point: { x: number; y: number }): Collision[] {
  // ヨガのカード（中に筋トレ）・そろばんのカード
  const parts = [
    container('project-drop:yoga', { left: 0, top: 0, width: 300, height: 600 }, { role: 'project', projectId: 'yoga' }),
    container('project-drop:kin', { left: 10, top: 400, width: 280, height: 180 }, { role: 'project', projectId: 'kin' }),
    container('project-drop:soro', { left: 320, top: 0, width: 300, height: 400 }, { role: 'project', projectId: 'soro' }),
    container('h1', { left: 10, top: 40, width: 280, height: 30 }, row('routines:yoga')),
    container('h2', { left: 10, top: 80, width: 280, height: 30 }, row('routines:yoga')),
    container('g1', { left: 330, top: 200, width: 280, height: 30 }, row('goals:soro')),
  ]
  const rects = new Map(parts.map(([c, r]) => [c.id, r]))
  const args = {
    active: { id: activeId, data: { current: activeData }, rect: { current: { initial: null, translated: null } } },
    collisionRect: rects.get(activeId) ?? rects.get('h1')!,
    droppableRects: rects,
    droppableContainers: parts.map(([c]) => c),
    pointerCoordinates: point,
  } as unknown as Parameters<CollisionDetection>[0]
  return projectsCollisions(args)
}

describe('行のドラッグの当たり判定（projectsCollisions）', () => {
  it('つかんだカードの中では、つかんだ並びの近い行', () => {
    expect(collide('h1', row('routines:yoga'), { x: 100, y: 90 }).map((c) => c.id)).toEqual(['h1'])
  })

  it('ほかのカードの上では、そのプロジェクト。テーマの中のプロジェクトの上では、内側のもの', () => {
    expect(collide('h1', row('routines:yoga'), { x: 400, y: 50 }).map((c) => c.id)).toEqual(['project-drop:soro'])
    expect(collide('h1', row('routines:yoga'), { x: 100, y: 450 }).map((c) => c.id)).toEqual(['project-drop:kin'])
  })

  it('期日目標は、ほかのカードの期日目標の行に重ねると、その行（下半分なら下）', () => {
    const [hit] = collide('g0', row('goals:yoga'), { x: 400, y: 222 })
    expect(hit.id).toBe('g1')
    expect(hit.data?.after).toBe(true)
  })

  it('カードの外では、どこにも落とさない。日付のある期日目標は、つかんだカードの中では動かない', () => {
    expect(collide('h1', row('routines:yoga'), { x: 310, y: 50 })).toEqual([])
    expect(collide('g0', row('goals:yoga', { fixed: true }), { x: 100, y: 50 })).toEqual([])
  })
})

describe('落としたときの動き（useProjectsDnd）', () => {
  function setup() {
    const s = sample()
    let data = s.d
    const notices: (Notice | null)[] = []
    const opened: string[] = []
    const hook = renderHook(() =>
      useProjectsDnd({
        data,
        apply: (c: Changes) => (data = applyChanges(data, c)),
        notify: (n) => notices.push(n),
        onRoutineMoved: (id) => opened.push(id),
      }),
    )
    const dragEnd = (activeId: string, list: string, over: { id: string; data: Record<string, unknown> }, after = false) => {
      const active = { id: activeId, data: { current: row(list) } }
      act(() => hook.result.current.dnd.onDragStart?.({ active, activatorEvent: new Event('pointerdown') } as unknown as DragStartEvent))
      act(() =>
        hook.result.current.dnd.onDragEnd?.({
          active,
          over: { id: over.id, data: { current: over.data } },
          collisions: [{ id: over.id, data: { after } }],
        } as unknown as DragEndEvent),
      )
    }
    return { ...s, get data() { return data }, notices, opened, dragEnd }
  }

  it('ルーチン目標をほかのカードへ: そのプロジェクトへ移り、「取り消す」付きの知らせ。取り消すと戻る', () => {
    const t = setup()
    const before = t.data.habits.find((x) => x.title === 'スワイショウ')!
    t.dragEnd(before.id, `routines:${t.yoga}`, { id: `project-drop:${t.soro}`, data: { role: 'project', projectId: t.soro } })
    const moved = t.data.habits.find((x) => x.id === before.id)!
    expect(moved.projectId).toBe(t.soro)
    // 時間軸の並び（作業順）は変えない
    expect(moved.order).toBe(before.order)
    expect(t.opened).toEqual([t.soro])
    const notice = t.notices.at(-1)!
    expect(notice.text).toBe('「スワイショウ」を「そろばん」へ移しました')
    act(() => notice.undo!())
    expect(t.data.habits.find((x) => x.id === before.id)!.projectId).toBe(t.yoga)
  })

  it('期日目標をほかのカードの行へ: その位置に入る', () => {
    const t = setup()
    t.dragEnd(t.id('ヨガの本を読む'), `goals:${t.yoga}`, { id: t.id('段位をとる'), data: row(`goals:${t.soro}`) }, true)
    expect(goalTitles(t.data, t.soro)).toEqual(['段位をとる', 'ヨガの本を読む', '検定の申し込み'])
    expect(t.notices.at(-1)!.text).toBe('「ヨガの本を読む」を「そろばん」へ移しました')
  })

  it('テーマの中のプロジェクトへも移せる（知らせは「ヨガ・筋トレ」）', () => {
    const t = setup()
    t.dragEnd(t.id('こしまわし'), `routines:${t.yoga}`, { id: `project-drop:${t.kin}`, data: { role: 'project', projectId: t.kin } })
    expect(t.data.habits.find((x) => x.title === 'こしまわし')!.projectId).toBe(t.kin)
    expect(t.notices.at(-1)!.text).toBe('「こしまわし」を「ヨガ・筋トレ」へ移しました')
  })

  it('同じカードの中は、今までどおりの並べ替え（知らせは出ない）', () => {
    const t = setup()
    t.dragEnd(t.id('検定の申し込み'), `goals:${t.soro}`, { id: t.id('段位をとる'), data: row(`goals:${t.soro}`) })
    expect(goalTitles(t.data, t.soro)).toEqual(['検定の申し込み', '段位をとる'])
    expect(t.notices.filter(Boolean)).toEqual([])
  })
})

describe('期日目標の … →「プロジェクトを変える…」', () => {
  it('小窓で選ぶと、そのプロジェクトの期日目標になる（「どのプロジェクトにも入れない」は無い）', () => {
    const { d, soro } = sample()
    let latest: Changes | undefined
    render(<Projects data={d} now={NOW} onChange={(c) => (latest = c)} />)
    fireEvent.click(screen.getByRole('button', { name: '「ヨガの本を読む」の操作' }))
    fireEvent.click(screen.getByRole('menuitem', { name: 'プロジェクトを変える…（ヨガ）' }))
    const dialog = within(screen.getByRole('dialog'))
    expect(dialog.queryByRole('radio', { name: 'どのプロジェクトにも入れない' })).toBeNull()
    fireEvent.click(dialog.getByRole('radio', { name: 'そろばん' }))
    const next = applyChanges(d, latest!)
    expect(goalTitles(next, soro)).toEqual(['段位をとる', '検定の申し込み', 'ヨガの本を読む'])
  })
})
