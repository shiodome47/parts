import { cleanup, render, screen, within } from '@testing-library/react'
import { afterEach, describe, expect, it } from 'vitest'
import { applyChanges, newHabit, newProject, setHabitTiers, withWhen, type PlannerData } from '../../core'
import { Projects } from '../index'

afterEach(cleanup)

const NOW = new Date(2026, 11, 7, 9, 0)

/** 「毎年」のプロジェクトに、毎年 12/25 の「京ちゃん誕生日」と、毎日の「瞑想」（3 段階） */
function sample(): PlannerData {
  let d: PlannerData = { tasks: [], habits: [], projects: [] }
  const p = newProject(d, { name: '毎年', color: 'red' }, NOW)
  d = applyChanges(d, { projects: [p] })
  d = applyChanges(d, { habits: [withWhen(newHabit(d, { title: '京ちゃん誕生日', period: 'year', projectId: p.id }, NOW), '12-25')] })
  d = applyChanges(d, { habits: [setHabitTiers(newHabit(d, { title: '瞑想', period: 'day', projectId: p.id }, NOW), { low: '3分' }, NOW)] })
  return d
}

const rowOf = (title: string) => screen.getByRole('checkbox', { name: `「${title}」をチェック` }).closest('li')!

describe('プロジェクトのルーチン目標の行（名前と、くり返し・その日）', () => {
  it('くり返し・月・日は、ひとまとまり（pl-routine-when）にして、名前と同じ入れ物（pl-routine-main）に入れる（せまいカードでは、名前の下の行へ回る）', () => {
    render(<Projects data={sample()} now={NOW} onChange={() => {}} />)
    const row = rowOf('京ちゃん誕生日')
    const main = row.querySelector('.pl-routine-main')!
    // 名前が先。くり返し・その日は、そのあと
    expect(main.firstElementChild!.textContent).toBe('京ちゃん誕生日')
    const when = main.querySelector(':scope > .pl-routine-when')!
    expect(when).toBe(main.lastElementChild)
    const selects = within(when as HTMLElement).getAllByRole('combobox') as HTMLSelectElement[]
    expect(selects.map((s) => s.selectedOptions[0].textContent)).toEqual(['毎年', '12月', '25日'])
    // … は、入れ物の外（いつも 1 行目の右端）
    expect(row.querySelector(':scope > .pl-menu')).toBeTruthy()
  })

  it('3 段階のものは、名前と中身（pl-goal-main）が先、くり返しがあと', () => {
    render(<Projects data={sample()} now={NOW} onChange={() => {}} />)
    const main = rowOf('瞑想').querySelector('.pl-routine-main')!
    expect(main.firstElementChild!.classList.contains('pl-goal-main')).toBe(true)
    expect(within(main.querySelector('.pl-routine-when') as HTMLElement).getAllByRole('combobox')).toHaveLength(1)
  })
})
