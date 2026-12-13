import { cleanup, fireEvent, render, screen, within } from '@testing-library/react'
import { afterEach, describe, expect, it } from 'vitest'
import { applyChanges, newHabit, newTask, type PlannerData } from '../../core'
import { Timeline } from '../index'

afterEach(() => {
  cleanup()
  localStorage.clear()
})

const NOW = new Date(2026, 12 - 1, 13, 9, 0)

/** 今日の列に、習慣「瞑想」と、やること「資料を作る」 */
function sample(): PlannerData {
  let d: PlannerData = { tasks: [], habits: [], projects: [] }
  d = applyChanges(d, { habits: [newHabit(d, { title: '瞑想', period: 'day' }, NOW)] })
  d = applyChanges(d, { tasks: [newTask(d, { title: '資料を作る', horizon: 'today', priority: 'A' }, NOW)] })
  return d
}

const today = () => screen.getByRole('listitem', { name: '今日' })
/** 今日の列の欄の見出しの順（明日の欄は除く） */
const blocks = () =>
  within(today())
    .getAllByRole('heading', { level: 3 })
    .map((h) => h.textContent?.replace(/[\d/]+$/, ''))
    .filter((t) => t !== '明日')

describe('時間軸: 習慣とやることの上下を入れ替える', () => {
  it('はじめは習慣が上。押すと、やることが上になり、もう一度押すと戻る', () => {
    render(<Timeline data={sample()} now={NOW} onChange={() => {}} />)
    expect(blocks()).toEqual(['習慣', 'やること'])
    const toggle = within(today()).getByRole('button', { name: '今日の、習慣とやることの上下を入れ替える' })
    expect(toggle.getAttribute('aria-pressed')).toBe('false')
    fireEvent.click(toggle)
    expect(blocks()).toEqual(['やること', '習慣'])
    expect(toggle.getAttribute('aria-pressed')).toBe('true')
    fireEvent.click(toggle)
    expect(blocks()).toEqual(['習慣', 'やること'])
  })

  it('見せ方だけで、データは変えない', () => {
    const changes: unknown[] = []
    render(<Timeline data={sample()} now={NOW} onChange={(c) => changes.push(c)} />)
    fireEvent.click(within(today()).getByRole('button', { name: /上下を入れ替える/ }))
    expect(changes).toEqual([])
  })

  it('入れ替えた列を、この端末に覚えておく（開き直しても、やることが上のまま）。ほかの列はそのまま', () => {
    const first = render(<Timeline data={sample()} now={NOW} onChange={() => {}} />)
    fireEvent.click(within(today()).getByRole('button', { name: /上下を入れ替える/ }))
    expect(JSON.parse(localStorage.getItem('planner:tasksFirstColumns')!)).toEqual(['today'])
    first.unmount()
    render(<Timeline data={sample()} now={NOW} onChange={() => {}} />)
    expect(blocks()).toEqual(['やること', '習慣'])
  })

  it('習慣の無い列には、切り替えを出さない', () => {
    render(<Timeline data={sample()} now={NOW} onChange={() => {}} />)
    const week = screen.getByRole('listitem', { name: '今週' })
    expect(within(week).queryByRole('button', { name: /上下を入れ替える/ })).toBeNull()
  })

  it('入れ替えても、やることを足せる・習慣のチェックができる', () => {
    const changes: { habits?: { id: string }[]; tasks?: { title: string }[] }[] = []
    render(<Timeline data={sample()} now={NOW} onChange={(c) => changes.push(c as never)} />)
    fireEvent.click(within(today()).getByRole('button', { name: /上下を入れ替える/ }))
    fireEvent.click(within(today()).getByRole('checkbox', { name: /瞑想/ }))
    expect(changes.at(-1)?.habits?.length).toBe(1)
    const input = within(today()).getByRole('textbox', { name: '今日のやることを足す' })
    fireEvent.change(input, { target: { value: '電話する' } })
    fireEvent.submit(input.closest('form')!)
    expect(changes.at(-1)?.tasks?.[0].title).toBe('電話する')
  })
})
