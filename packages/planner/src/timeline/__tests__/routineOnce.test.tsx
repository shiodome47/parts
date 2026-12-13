import type { Active, ClientRect, DroppableContainer } from '@dnd-kit/core'
import { act, cleanup, fireEvent, render, screen, within } from '@testing-library/react'
import { useState } from 'react'
import { afterEach, describe, expect, it } from 'vitest'
import { applyChanges, newHabit, newTask, toggleHabit, type Habit, type PlannerData } from '../../core'
import { boardCollisions } from '../boardDnd'
import { Timeline } from '../index'

afterEach(cleanup)

/** 2026-12-13（日） */
const NOW = new Date(2026, 11, 13, 9, 0)
const START = new Date(2026, 9, 1, 9, 0)
const empty: PlannerData = { tasks: [], habits: [], projects: [] }

/** 2 か月ごと（前にやってから数える）。12/1 にやったので、次は 2/1。数か月の列の習慣の欄に出る */
const twoMonths = (): Habit => toggleHabit(newHabit(empty, { title: 'エアコンのフィルター掃除', period: 'month', every: 2 }, START), new Date(2026, 11, 1, 9))
const daily = (): Habit => newHabit(empty, { title: '瞑想', period: 'day' }, START)

const zone = (list: string) => document.querySelector(`[data-drop-list="${list}"]`)!
const ok = (list: string) => zone(list).classList.contains('pl-drop-ok')
const once = (list: string) => zone(list).classList.contains('pl-drop-once')

function pick(title: string) {
  const row = screen.getByText(title).closest('li')!
  row.focus()
  fireEvent.keyDown(row, { code: 'Space', key: ' ' })
}
async function cancel() {
  await act(() => new Promise((r) => setTimeout(r, 0)))
  fireEvent.keyDown(document, { code: 'Escape', key: 'Escape' })
}

describe('ルーチンを、今回だけ、やることにする（ドラッグ）', () => {
  it('2 か月ごとのルーチンをつかむと、短い期間の列のやることの欄（今日・明日・今週・来週）が「落とせる」になり、「今回だけ」と出る', async () => {
    render(<Timeline data={{ ...empty, habits: [twoMonths(), daily()] }} now={NOW} onChange={() => {}} />)
    pick('エアコンのフィルター掃除')
    for (const list of ['tasks:today', 'tasks:tomorrow', 'tasks:week', 'tasks:nextweek']) {
      expect(ok(list)).toBe(true)
      expect(once(list)).toBe(true)
      expect(zone(list).getAttribute('data-drop-label')).toBe('今回だけ、やることにする')
    }
    // 同じ列・先の列のやることの欄は、落とせない
    for (const list of ['tasks:month', 'tasks:year', 'tasks:life']) expect(ok(list)).toBe(false)
    // ほかの期間の習慣の欄へは、今までどおり（その期間の習慣になる。「今回だけ」ではない）
    expect(ok('habits:week')).toBe(true)
    expect(once('habits:week')).toBe(false)
    await cancel()
  })

  it('毎日のルーチンは、やることの欄へは落とせない（今日より短い列は無い）', async () => {
    render(<Timeline data={{ ...empty, habits: [daily()] }} now={NOW} onChange={() => {}} />)
    pick('瞑想')
    for (const list of ['tasks:today', 'tasks:week']) expect(ok(list)).toBe(false)
    await cancel()
  })

  it('済んだルーチンは、やることの欄へは落とせない', async () => {
    const done = toggleHabit(newHabit(empty, { title: '家計簿のしめ', period: 'month' }, START), NOW)
    render(<Timeline data={{ ...empty, habits: [done] }} now={NOW} onChange={() => {}} />)
    pick('家計簿のしめ')
    expect(ok('tasks:week')).toBe(false)
    expect(ok('habits:week')).toBe(true)
    await cancel()
  })
})

describe('ドラッグの当たり（習慣を、やることの欄へ）', () => {
  const rect = (left: number, top: number, width: number, height: number): ClientRect => ({ left, top, width, height, right: left + width, bottom: top + height })
  // 今週の列（x 0〜300）: 習慣の欄（y 0〜100）・やることの欄（y 100〜300）。数か月の列（x 300〜600）: 習慣の欄
  const zones = [
    { id: 'zone:habits:week', list: 'habits:week', column: 'week', r: rect(0, 0, 300, 100) },
    { id: 'zone:tasks:week', list: 'tasks:week', column: 'week', r: rect(0, 100, 300, 200) },
    { id: 'zone:habits:month', list: 'habits:month', column: 'month', r: rect(300, 0, 300, 100) },
  ]
  const containers = zones.map(
    (z) => ({ id: z.id, key: z.id, data: { current: { role: 'zone', list: z.list, column: z.column, main: true } }, disabled: false, node: { current: null }, rect: { current: z.r } }) as unknown as DroppableContainer,
  )
  const droppableRects = new Map(zones.map((z) => [z.id, z.r]))
  const active = { id: 'h1', data: { current: { sortable: { containerId: 'habits:month' } } }, rect: { current: { initial: null, translated: null } } } as unknown as Active
  const hitAt = (x: number, y: number, targets: string[]) =>
    boardCollisions(() => new Set(targets))({ active, collisionRect: rect(x, y, 10, 10), droppableRects, droppableContainers: containers, pointerCoordinates: { x, y } }).map(
      (c) => c.id,
    )

  it('落とせるやることの欄の上なら、そのやることの欄', () => {
    expect(hitAt(100, 200, ['habits:week', 'tasks:week'])).toEqual(['zone:tasks:week'])
  })

  it('落とせないやることの欄の上なら、今までどおり、その列の習慣の欄', () => {
    expect(hitAt(100, 200, ['habits:week'])).toEqual(['zone:habits:week'])
  })
})

describe('ルーチンの … の「今回だけ、やることにする」', () => {
  function App({ initial, onData }: { initial: PlannerData; onData: (d: PlannerData) => void }) {
    const [d, setD] = useState(initial)
    return (
      <Timeline
        data={d}
        now={NOW}
        onChange={(c) =>
          setD((x) => {
            const next = applyChanges(x, c)
            onData(next)
            return next
          })
        }
      />
    )
  }
  const menu = (title: string) => fireEvent.click(screen.getByRole('button', { name: `「${title}」の操作` }))

  it('「今週やる」の B を押すと、今週の列の B のやることになり、ルーチンはそのまま。メニューは閉じる', () => {
    const r = twoMonths()
    const other = newTask(empty, { title: '年賀状を書く', horizon: 'week', priority: 'B' }, NOW)
    let latest: PlannerData = { ...empty, habits: [r], tasks: [other] }
    render(<App initial={latest} onData={(x) => (latest = x)} />)
    menu('エアコンのフィルター掃除')
    const group = screen.getByRole('group', { name: '今回だけ、やることにする' })
    // 今日やる・明日やる・今週やる・来週やる
    expect(within(group).getAllByRole('menuitem').map((b) => b.textContent)).toEqual(['今日やる', '明日やる', '今週やる', '来週やる'])
    fireEvent.click(within(group).getByRole('button', { name: '今週やる（重要）' }))
    const copy = latest.tasks.find((t) => t.habitId === r.id)!
    expect(copy).toMatchObject({ title: 'エアコンのフィルター掃除', horizon: 'week', priority: 'B' })
    expect(latest.habits.map((h) => h.id)).toEqual([r.id])
    expect(screen.queryByRole('group', { name: '今回だけ、やることにする' })).toBeNull()
    // 今週の列の B に、ほかのやることと並ぶ
    const week = screen.getByRole('listitem', { name: '今週' })
    const labels = [...week.querySelectorAll('[data-drop-list="tasks:week"] li.pl-task')].map((li) => li.textContent ?? '')
    expect(labels.some((t) => t.includes('B2') && t.includes('エアコンのフィルター掃除'))).toBe(true)
  })

  it('名前（今週やる）を押すと、今までどおり C のやることになる', () => {
    const r = twoMonths()
    let latest: PlannerData = { ...empty, habits: [r] }
    render(<App initial={latest} onData={(x) => (latest = x)} />)
    menu('エアコンのフィルター掃除')
    fireEvent.click(screen.getByRole('menuitem', { name: '今週やる' }))
    expect(latest.tasks.find((t) => t.habitId === r.id)).toMatchObject({ horizon: 'week', priority: 'C' })
  })

  it('済んだルーチンには出さない', () => {
    const done = toggleHabit(newHabit(empty, { title: '家計簿のしめ', period: 'month' }, START), NOW)
    render(<Timeline data={{ ...empty, habits: [done] }} now={NOW} onChange={() => {}} />)
    menu('家計簿のしめ')
    expect(screen.queryByRole('group', { name: '今回だけ、やることにする' })).toBeNull()
  })
})
