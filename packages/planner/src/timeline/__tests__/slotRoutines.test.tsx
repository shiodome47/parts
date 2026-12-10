import { cleanup, fireEvent, render, screen, within } from '@testing-library/react'
import { useState } from 'react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { applyChanges, newHabit, newTask, placeHabitAt, toggleDone, withDay, withWhen, type Changes, type Habit, type PlannerData } from '../../core'
import { Timeline } from '../index'

afterEach(cleanup)

/** 2026-12-11（金） */
const NOW = new Date(2026, 11, 11, 9, 0)
const START = new Date(2026, 0, 5, 9, 0)
const data = (...habits: Habit[]): PlannerData => ({ tasks: [], habits, projects: [] })
const habit = (title: string, period: Habit['period']) => newHabit(data(), { title, period }, START)
const column = (name: string) => screen.getByRole('listitem', { name })
/** その欄の、ルーチンの行の名前 */
const inZone = (list: string) => [...document.querySelectorAll(`[data-drop-list="${list}"] li.pl-habit .pl-title-text`)].map((e) => e.textContent)

describe('ほかの期間のルーチンで「その日」が来たもの', () => {
  const daily = habit('3桁暗算', 'day')
  const weekly = withWhen(habit('金曜の買い出し', 'week'), 5)
  const monthly = withDay(habit('入金', 'month'), 4)

  it('今日の列では、毎日のルーチンにまぎれず、やることの欄の上に出る', () => {
    render(<Timeline data={data(daily, weekly, monthly)} now={NOW} onChange={() => {}} />)
    expect(inZone('habits:day')).toEqual(['3桁暗算'])
    expect(inZone('tasks:today')).toEqual(['金曜の買い出し', '入金'])
    // 同じものを 2 行出さない
    for (const title of ['金曜の買い出し', '入金']) expect(within(column('今日')).getAllByText(title)).toHaveLength(1)
  })

  it('習慣の数は、毎日のルーチンだけで数える。やることの数には、まだのルーチンも入る', () => {
    render(<Timeline data={data(daily, weekly, monthly)} now={NOW} onChange={() => {}} />)
    expect(screen.getByTestId('habits-today').textContent).toBe('0/1')
    const today = column('今日')
    const tasksTitle = within(today).getByRole('heading', { name: /やること/ })
    expect(tasksTitle.textContent).toContain('2')
  })

  it('やることの欄に出したものも、チェックすると、そのルーチンの記録になる', () => {
    const onChange = vi.fn<(c: Changes) => void>()
    render(<Timeline data={data(daily, weekly)} now={NOW} onChange={onChange} />)
    fireEvent.click(within(column('今日')).getByRole('checkbox', { name: '「金曜の買い出し」をチェック' }))
    const changed = onChange.mock.calls[0][0].habits![0]
    expect(changed.id).toBe(weekly.id)
    expect(changed.history).toEqual(['2026-12-11'])
  })
})

describe('ルーチンに優先度を決めて、やることにする', () => {
  const daily = habit('3桁暗算', 'day')
  const weekly = withWhen(habit('金曜の買い出し', 'week'), 5)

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

  it('… のメニューで優先度を選ぶと、今日のやることになり、ほかのやることと優先度で並ぶ', () => {
    const b = newTask(data(), { title: '茶封筒目次作る', horizon: 'today', priority: 'B' }, NOW)
    let latest: PlannerData = { ...data(daily, weekly), tasks: [b] }
    render(<App initial={latest} onData={(x) => (latest = x)} />)
    fireEvent.click(within(column('今日')).getByRole('button', { name: '「金曜の買い出し」の操作' }))
    fireEvent.click(within(screen.getByRole('group', { name: '優先度を決めて、やることにする' })).getByRole('button', { name: 'A' }))
    const copy = latest.tasks.find((t) => t.habitId === weekly.id)!
    expect(copy).toMatchObject({ title: '金曜の買い出し', horizon: 'today', priority: 'A', placedFor: '2026-12-11' })
    // ルーチンの行は消え、やることの A1 として出る（同じものを 2 行出さない）
    expect(inZone('tasks:today')).toEqual([])
    const labels = [...document.querySelectorAll('[data-drop-list="tasks:today"] li.pl-task')].map((li) => li.textContent)
    expect(labels[0]).toContain('A1')
    expect(labels[0]).toContain('金曜の買い出し')
    expect(labels[1]).toContain('茶封筒目次作る')
  })

  it('落とした行の優先度・位置に入る。終えると、ルーチンのチェックが付く', () => {
    const b1 = newTask(data(), { title: 'B のいち', horizon: 'today', priority: 'B' }, NOW)
    const b2 = { ...newTask(data(), { title: 'B のに', horizon: 'today', priority: 'B' }, NOW), order: 1 }
    const d = { ...data(daily, weekly), tasks: [b1, b2] }
    const after = applyChanges(d, placeHabitAt(d, weekly, 'today', { overId: b2.id }, NOW))
    const today = after.tasks.filter((t) => t.horizon === 'today').sort((x, y) => x.priority.localeCompare(y.priority) || x.order - y.order)
    expect(today.map((t) => t.title)).toEqual(['B のいち', '金曜の買い出し', 'B のに'])
    const copy = after.tasks.find((t) => t.habitId === weekly.id)!
    const done = applyChanges(after, toggleDone(after, copy, NOW))
    expect(done.habits.find((h) => h.id === weekly.id)!.history).toEqual(['2026-12-11'])
  })

  it('その日のうちに終えなければ、次の日は、写しは消えて、ルーチンの行に戻る', () => {
    const d = data(daily, weekly)
    const after = applyChanges(d, placeHabitAt(d, weekly, 'today', { priority: 'B' }, NOW))
    render(<Timeline data={after} now={new Date(2026, 11, 12, 9, 0)} onChange={() => {}} />)
    expect(inZone('tasks:today')).toEqual(['金曜の買い出し'])
    expect(document.querySelectorAll('[data-drop-list="tasks:today"] li.pl-task')).toHaveLength(0)
  })
})
