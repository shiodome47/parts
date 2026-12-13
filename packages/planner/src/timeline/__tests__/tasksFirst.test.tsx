import { cleanup, fireEvent, render, screen, within } from '@testing-library/react'
import { afterEach, describe, expect, it } from 'vitest'
import { applyChanges, newHabit, newProject, newTask, type PlannerData } from '../../core'
import { Projects } from '../../projects'
import { Timeline } from '../index'

afterEach(() => {
  cleanup()
  localStorage.clear()
})

const NOW = new Date(2026, 11, 13, 9, 0)

/** 今日の列に習慣「瞑想」とやること「資料を作る」。今週の列に習慣「部屋の掃除」とやること「本を返す」。プロジェクト「英語」にルーチン目標と期日目標 */
function sample(): PlannerData {
  let d: PlannerData = { tasks: [], habits: [], projects: [] }
  const en = newProject(d, { name: '英語', color: 'blue' }, NOW)
  d = applyChanges(d, { projects: [en] })
  d = applyChanges(d, { habits: [newHabit(d, { title: '瞑想', period: 'day' }, NOW)] })
  d = applyChanges(d, { habits: [newHabit(d, { title: '部屋の掃除', period: 'week' }, NOW)] })
  d = applyChanges(d, { habits: [newHabit(d, { title: '単語 20 個', period: 'day', projectId: en.id }, NOW)] })
  d = applyChanges(d, { tasks: [newTask(d, { title: '資料を作る', horizon: 'today', priority: 'A' }, NOW)] })
  d = applyChanges(d, { tasks: [newTask(d, { title: '本を返す', horizon: 'week', priority: 'B' }, NOW)] })
  d = applyChanges(d, { tasks: [newTask(d, { title: '検定を受ける', horizon: 'pool', priority: 'C', projectId: en.id }, NOW)] })
  return d
}

const column = (name: string) => screen.getByRole('listitem', { name })
/** 列の欄の見出しの順（明日・来週の欄は除く） */
const blocks = (name: string) =>
  within(column(name))
    .getAllByRole('heading', { level: 3 })
    .map((h) => h.textContent?.replace(/[\d/]+$/, ''))
    .filter((t) => t !== '明日' && t !== '来週')
/** プロジェクト「英語」のカードの、欄の順 */
const cardBlocks = () => {
  const card = document.querySelector('[data-project]') as HTMLElement
  return within(card)
    .getAllByRole('heading', { level: 3 })
    .map((h) => (h.textContent?.includes('ルーチン目標') ? 'ルーチン目標' : h.textContent))
}
const timelineToggle = () => screen.getByRole('button', { name: '習慣とやることの上下を入れ替える' })
const projectsToggle = () => screen.getByRole('button', { name: '上下を入れ替える' })

describe('時間軸: 習慣とやることの上下を入れ替える（すべての列が一度に）', () => {
  it('はじめは習慣が上。押すと、すべての列でやることが上になり、もう一度押すと戻る', () => {
    render(<Timeline data={sample()} now={NOW} onChange={() => {}} />)
    expect(blocks('今日')).toEqual(['習慣', 'やること'])
    expect(blocks('今週')).toEqual(['習慣', 'やること'])
    expect(timelineToggle().getAttribute('aria-pressed')).toBe('false')
    fireEvent.click(timelineToggle())
    expect(blocks('今日')).toEqual(['やること', '習慣'])
    expect(blocks('今週')).toEqual(['やること', '習慣'])
    expect(timelineToggle().getAttribute('aria-pressed')).toBe('true')
    fireEvent.click(timelineToggle())
    expect(blocks('今日')).toEqual(['習慣', 'やること'])
    expect(blocks('今週')).toEqual(['習慣', 'やること'])
  })

  it('切り替えは、いちばん左の列（今日）に 1 つだけ', () => {
    render(<Timeline data={sample()} now={NOW} onChange={() => {}} />)
    expect(screen.getAllByRole('button', { name: '習慣とやることの上下を入れ替える' })).toHaveLength(1)
    expect(within(column('今日')).getByRole('button', { name: '習慣とやることの上下を入れ替える' })).toBeTruthy()
  })

  it('見せ方だけで、データは変えない', () => {
    const changes: unknown[] = []
    render(<Timeline data={sample()} now={NOW} onChange={(c) => changes.push(c)} />)
    fireEvent.click(timelineToggle())
    expect(changes).toEqual([])
  })

  it('この端末に覚えておく（開き直しても、やることが上のまま）', () => {
    const first = render(<Timeline data={sample()} now={NOW} onChange={() => {}} />)
    fireEvent.click(timelineToggle())
    expect(localStorage.getItem('planner:tasksFirst')).toBe('1')
    first.unmount()
    render(<Timeline data={sample()} now={NOW} onChange={() => {}} />)
    expect(blocks('今週')).toEqual(['やること', '習慣'])
  })

  it('入れ替えても、やることを足せる・習慣のチェックができる', () => {
    const changes: { habits?: { id: string }[]; tasks?: { title: string }[] }[] = []
    render(<Timeline data={sample()} now={NOW} onChange={(c) => changes.push(c as never)} />)
    fireEvent.click(timelineToggle())
    fireEvent.click(within(column('今日')).getByRole('checkbox', { name: /瞑想/ }))
    expect(changes.at(-1)?.habits?.length).toBe(1)
    const input = within(column('今日')).getByRole('textbox', { name: '今日のやることを足す' })
    fireEvent.change(input, { target: { value: '電話する' } })
    fireEvent.submit(input.closest('form')!)
    expect(changes.at(-1)?.tasks?.[0].title).toBe('電話する')
  })
})

describe('プロジェクトの画面も、同じ切り替えで入れ替わる', () => {
  it('プロジェクトの画面の「上下を入れ替える」で、カードの中が期日目標が上になる', () => {
    render(<Projects data={sample()} now={NOW} onChange={() => {}} />)
    expect(cardBlocks()).toEqual(['ルーチン目標', '期日目標'])
    fireEvent.click(projectsToggle())
    expect(cardBlocks()).toEqual(['期日目標', 'ルーチン目標'])
    expect(projectsToggle().getAttribute('aria-pressed')).toBe('true')
  })

  it('時間軸で入れ替えると、プロジェクトの画面も入れ替わる（同じ画面に両方あっても、すぐに）', () => {
    render(
      <>
        <Timeline data={sample()} now={NOW} onChange={() => {}} />
        <Projects data={sample()} now={NOW} onChange={() => {}} />
      </>,
    )
    fireEvent.click(timelineToggle())
    expect(cardBlocks()).toEqual(['期日目標', 'ルーチン目標'])
    // プロジェクトの画面で戻すと、時間軸も戻る
    fireEvent.click(projectsToggle())
    expect(blocks('今日')).toEqual(['習慣', 'やること'])
  })
})
