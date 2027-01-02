import { cleanup, fireEvent, render, screen, within } from '@testing-library/react'
import { useState } from 'react'
import { afterEach, describe, expect, it } from 'vitest'
import { applyChanges, newHabit, withWhen, type Habit, type PlannerData } from '../../core'
import { Projects } from '../../projects'
import { Timeline } from '../index'

afterEach(cleanup)

/** 2026-12-11（金） */
const NOW = new Date(2026, 11, 11, 9, 0)
const START = new Date(2026, 0, 5, 9, 0)
const data = (...habits: Habit[]): PlannerData => ({ tasks: [], habits, projects: [] })
const habit = (title: string, period: Habit['period']) => newHabit(data(), { title, period }, START)
const column = (name: string) => screen.getByRole('listitem', { name })
const inZone = (list: string) => [...document.querySelectorAll(`[data-drop-list="${list}"] li.pl-habit .pl-title-text`)].map((e) => e.textContent)

function App({ initial, onData, projects = false }: { initial: PlannerData; onData: (d: PlannerData) => void; projects?: boolean }) {
  const [d, setD] = useState(initial)
  const onChange = (c: Parameters<typeof applyChanges>[1]) =>
    setD((x) => {
      const next = applyChanges(x, c)
      onData(next)
      return next
    })
  return projects ? <Projects data={d} now={NOW} onChange={onChange} /> : <Timeline data={d} now={NOW} onChange={onChange} />
}

describe('今回は中止（臨時のお休み・開催中止）', () => {
  const weekly = withWhen(habit('金曜の定例会', 'week'), 5)

  it('… の「今回は中止」で、今日のやることの欄から外れ、今週の並びでは ✕ と取り消し線。知らせから取り消せる', () => {
    let latest = data(weekly)
    render(<App initial={latest} onData={(x) => (latest = x)} />)
    expect(inZone('tasks:today')).toEqual(['金曜の定例会'])
    fireEvent.click(within(column('今日')).getByRole('button', { name: '「金曜の定例会」の操作' }))
    fireEvent.click(screen.getByRole('menuitem', { name: '今回は中止（お休み・開催中止）' }))
    expect(latest.habits[0].skips).toEqual(['2026-12-11'])
    expect(latest.habits[0].history ?? []).toEqual([])
    expect(inZone('tasks:today')).toEqual([])
    const row = within(column('今週')).getByRole('checkbox', { name: '「金曜の定例会」の中止を取り消す' }).closest('li')!
    expect(row.className).toContain('pl-habit-skipped')
    expect(row.className).not.toContain('pl-done')
    // 今週の習慣の数には入れない
    expect(screen.getByTestId('habits-week').textContent).toBe('0/0')
    // 知らせの「取り消す」で戻る
    fireEvent.click(screen.getByRole('button', { name: '取り消す' }))
    expect(latest.habits[0].skips).toBeUndefined()
    expect(inZone('tasks:today')).toEqual(['金曜の定例会'])
  })

  it('✕ を押すと、中止を取り消して「まだ」に戻る。中止の間は、… に「中止を取り消す」', () => {
    let latest: PlannerData = data({ ...weekly, skips: ['2026-12-11'] })
    render(<App initial={latest} onData={(x) => (latest = x)} />)
    fireEvent.click(within(column('今週')).getByRole('button', { name: '「金曜の定例会」の操作' }))
    expect(screen.getByRole('menuitem', { name: '中止を取り消す' })).toBeTruthy()
    fireEvent.keyDown(document.activeElement ?? document.body, { key: 'Escape' })
    fireEvent.click(within(column('今週')).getByRole('checkbox', { name: '「金曜の定例会」の中止を取り消す' }))
    expect(latest.habits[0].skips).toBeUndefined()
    expect(within(column('今週')).getByRole('checkbox', { name: '「金曜の定例会」をチェック' })).toBeTruthy()
  })

  it('プロジェクトの画面のルーチン目標でも、中止にできて ✕ で出る', () => {
    const project = { id: 'p1', name: '自治会', color: '#4a8', order: 0, createdAt: START.toISOString(), updatedAt: START.toISOString() }
    let latest: PlannerData = { tasks: [], habits: [{ ...weekly, projectId: 'p1' }], projects: [project] }
    render(<App initial={latest} onData={(x) => (latest = x)} projects />)
    fireEvent.click(screen.getByRole('button', { name: '「金曜の定例会」の操作' }))
    fireEvent.click(screen.getByRole('menuitem', { name: '今回は中止（お休み・開催中止）' }))
    expect(latest.habits[0].skips).toEqual(['2026-12-11'])
    fireEvent.click(screen.getByRole('checkbox', { name: '「金曜の定例会」の中止を取り消す' }))
    expect(latest.habits[0].skips).toBeUndefined()
  })
})
