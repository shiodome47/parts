import { cleanup, fireEvent, render, screen, within } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { newHabit, withDay, withWhen, type Changes, type Habit, type PlannerData } from '../../core'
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
