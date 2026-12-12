import { cleanup, fireEvent, render, screen, within } from '@testing-library/react'
import { afterEach, describe, expect, it } from 'vitest'
import { applyChanges, buildColumns, newHabit, newProject, type PlannerData } from '../../core'
import { habitDropChanges, habitLayout } from '../habitGroups'
import { Timeline } from '../index'

afterEach(() => {
  cleanup()
  localStorage.clear()
})

const NOW = new Date(2026, 11, 12, 9, 0)

/**
 * 今日の列の習慣（並び順）: 3桁暗算（そろばん）、手帳カレンダーを見る（習慣）、こしまわし（ヨガ）、
 * 階段掃除（習慣）、スワイショウ（ヨガ）、23時までに寝る（プロジェクト無し）
 */
function sample() {
  let d: PlannerData = { tasks: [], habits: [], projects: [] }
  const life = newProject(d, { name: '習慣', color: 'purple' }, NOW)
  d = applyChanges(d, { projects: [life] })
  const yoga = newProject(d, { name: 'ヨガ', color: 'yellow' }, NOW)
  d = applyChanges(d, { projects: [yoga] })
  const soro = newProject(d, { name: 'そろばん', color: 'pink' }, NOW)
  d = applyChanges(d, { projects: [soro] })
  const add = (title: string, projectId?: string) => {
    d = applyChanges(d, { habits: [newHabit(d, { title, period: 'day', projectId }, NOW)] })
  }
  add('3桁暗算', soro.id)
  add('手帳カレンダーを見る', life.id)
  add('こしまわし', yoga.id)
  add('階段掃除', life.id)
  add('スワイショウ', yoga.id)
  add('23時までに寝る')
  const id = (title: string) => d.habits.find((h) => h.title === title)!.id
  return { d, life, yoga, id }
}

const todayViews = (d: PlannerData) => buildColumns(d, NOW).find((c) => c.horizon === 'today')!.habits

describe('習慣を作業順に並べる（計算）', () => {
  it('作業順では、まとまりを作らず、習慣の並びのまま 1 本に並べる', () => {
    const { d } = sample()
    const { single, groups, ids } = habitLayout(todayViews(d), d, true, () => false)
    expect(groups).toEqual([])
    expect(single.map((v) => v.habit.title)).toEqual(['3桁暗算', '手帳カレンダーを見る', 'こしまわし', '階段掃除', 'スワイショウ', '23時までに寝る'])
    expect(ids).toHaveLength(6)
  })

  it('まとめるときは、今までどおり（閉じたまとまりの中の行は、並べ替えの対象に入れない）', () => {
    const { d, life } = sample()
    const { single, groups, ids } = habitLayout(todayViews(d), d, false, (p) => p === life.id)
    expect(single.map((v) => v.habit.title)).toEqual(['3桁暗算', '23時までに寝る'])
    expect(groups.map((g) => g.label)).toEqual(['習慣', 'ヨガ'])
    expect(ids).toHaveLength(4)
  })

  it('作業順でのドラッグは、並べ替えだけ（プロジェクトをまたいでも、プロジェクトは変わらない）', () => {
    const { d, yoga, id } = sample()
    const { groups, ids } = habitLayout(todayViews(d), d, true, () => false)
    // スワイショウ（ヨガ）を、手帳カレンダーを見る（習慣）の位置へ
    const next = applyChanges(d, habitDropChanges(d, ids, groups, id('スワイショウ'), id('手帳カレンダーを見る'), NOW))
    expect(next.habits.find((h) => h.title === 'スワイショウ')!.projectId).toBe(yoga.id)
    expect(habitLayout(todayViews(next), next, true, () => false).single.map((v) => v.habit.title)).toEqual([
      '3桁暗算',
      'スワイショウ',
      '手帳カレンダーを見る',
      'こしまわし',
      '階段掃除',
      '23時までに寝る',
    ])
    // まとめたときの、まとまりの中の順も、同じ並びに従う
    const grouped = habitLayout(todayViews(next), next, false, () => true).groups
    expect(grouped.find((g) => g.label === 'ヨガ')!.views.map((v) => v.habit.title)).toEqual(['スワイショウ', 'こしまわし'])
  })
})

describe('習慣を作業順に並べる（画面）', () => {
  const toggle = () => screen.getByRole('button', { name: '今日の習慣を、作業順に並べる' })
  const habitsOfToday = () => {
    const col = document.querySelector('[data-horizon="today"]') as HTMLElement
    return within(col.querySelector('[data-drop-list="habits:day"]') as HTMLElement)
  }

  it('はじめは、プロジェクトごとにまとめて出す。切り替えると、全部が 1 本に並ぶ', () => {
    const { d } = sample()
    render(<Timeline data={d} now={NOW} onChange={() => {}} simple />)
    expect(toggle().getAttribute('aria-pressed')).toBe('false')
    expect(habitsOfToday().queryByText('こしまわし')).toBeNull()
    expect(habitsOfToday().getByRole('button', { name: /「ヨガ」の習慣/ })).toBeTruthy()

    fireEvent.click(toggle())
    expect(toggle().getAttribute('aria-pressed')).toBe('true')
    expect(habitsOfToday().queryByRole('button', { name: /「ヨガ」の習慣/ })).toBeNull()
    const titles = [...habitsOfToday().getAllByRole('checkbox')].map((x) => x.getAttribute('aria-label'))
    expect(titles).toEqual(
      ['3桁暗算', '手帳カレンダーを見る', 'こしまわし', '階段掃除', 'スワイショウ', '23時までに寝る'].map((t) => `「${t}」をチェック`),
    )

    fireEvent.click(toggle())
    expect(habitsOfToday().getByRole('button', { name: /「ヨガ」の習慣/ })).toBeTruthy()
  })

  it('作業順にしたことは、この端末に覚えておく（ほかの列は、まとめたまま）', () => {
    const { d } = sample()
    const { unmount } = render(<Timeline data={d} now={NOW} onChange={() => {}} />)
    fireEvent.click(toggle())
    unmount()
    render(<Timeline data={d} now={NOW} onChange={() => {}} />)
    expect(toggle().getAttribute('aria-pressed')).toBe('true')
    expect(habitsOfToday().getByText('こしまわし')).toBeTruthy()
    expect(JSON.parse(localStorage.getItem('planner:flatHabitColumns')!)).toEqual(['today'])
  })

  it('まとまりができない列（同じプロジェクトの習慣が 2 つ以上ない）には、切り替えを出さない', () => {
    let d: PlannerData = { tasks: [], habits: [], projects: [] }
    d = applyChanges(d, { habits: [newHabit(d, { title: '瞑想', period: 'day' }, NOW)] })
    render(<Timeline data={d} now={NOW} onChange={() => {}} />)
    expect(screen.queryByRole('button', { name: '今日の習慣を、作業順に並べる' })).toBeNull()
  })
})
