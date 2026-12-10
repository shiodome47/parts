import { cleanup, fireEvent, render, screen, within } from '@testing-library/react'
import { useState } from 'react'
import { afterEach, describe, expect, it } from 'vitest'
import { applyChanges, newHabit, setHabitLastDone, setHabitTiers, withWhen, type PlannerData } from '../../core'
import { Timeline } from '../index'

afterEach(cleanup)

const NOW = new Date(2026, 11, 10, 9, 0) // 木曜

function App({ initial }: { initial: PlannerData }) {
  const [data, setData] = useState(initial)
  return <Timeline data={data} now={NOW} onChange={(c) => setData((d) => applyChanges(d, c))} />
}

const row = (title: string) => screen.getByRole('checkbox', { name: new RegExp(`「${title}」`) }).closest('li')!

describe('3 段階の習慣を、次の 1 回の欄（明日・来週…）でチェックする', () => {
  it('3日ごと（明日が期日）: チェックすると「低」が付き、中・上へ上げられる', () => {
    let d: PlannerData = { tasks: [], habits: [], projects: [] }
    let h = newHabit(d, { title: '筋トレ', period: 'day', every: 3 }, NOW)
    h = setHabitTiers(h, { low: '5回', mid: '10回', top: '20回' }, NOW)
    h = setHabitLastDone(h, new Date(2026, 11, 8), NOW)
    d = applyChanges(d, { habits: [h] })
    render(<App initial={d} />)
    fireEvent.click(within(row('筋トレ')).getByRole('checkbox'))
    expect(row('筋トレ').className).toContain('pl-lv-1')
    const radios = within(row('筋トレ')).getAllByRole('radio')
    expect(radios.map((r) => r.getAttribute('aria-checked'))).toEqual(['true', 'false', 'false'])
    fireEvent.click(radios[1])
    expect(row('筋トレ').className).toContain('pl-lv-2')
  })

  it('毎年の日付つき（来年の 1/5 が次の回）: チェックすると「低」が付き、上げられる', () => {
    let d: PlannerData = { tasks: [], habits: [], projects: [] }
    let h = newHabit(d, { title: '年始のあいさつ', period: 'year' }, NOW)
    h = withWhen(h, '01-05')
    h = setHabitTiers(h, { low: 'はがき', mid: '電話', top: '会う' }, NOW)
    d = applyChanges(d, { habits: [h] })
    render(<App initial={d} />)
    fireEvent.click(within(row('年始のあいさつ')).getByRole('checkbox'))
    expect(row('年始のあいさつ').className).toContain('pl-lv-1')
    const radios = within(row('年始のあいさつ')).getAllByRole('radio')
    fireEvent.click(radios[2])
    expect(row('年始のあいさつ').className).toContain('pl-lv-3')
  })

  it('毎年の日付つき（今年の 12/20 が次の回）: チェックすると「低」が付き、上げられる', () => {
    let d: PlannerData = { tasks: [], habits: [], projects: [] }
    let h = newHabit(d, { title: '大掃除', period: 'year' }, NOW)
    h = withWhen(h, '12-20')
    h = setHabitTiers(h, { low: '窓', mid: '床', top: '全部' }, NOW)
    d = applyChanges(d, { habits: [h] })
    render(<App initial={d} />)
    fireEvent.click(within(row('大掃除')).getByRole('checkbox'))
    expect(row('大掃除').className).toContain('pl-lv-1')
    fireEvent.click(within(row('大掃除')).getAllByRole('radio')[1])
    expect(row('大掃除').className).toContain('pl-lv-2')
  })

  it('2週間ごと（来週が期日）: チェックすると「低」が付き、上げられる', () => {
    let d: PlannerData = { tasks: [], habits: [], projects: [] }
    let h = newHabit(d, { title: '爪切り', period: 'week', every: 2 }, NOW)
    h = setHabitTiers(h, { low: '手', mid: '足', top: '両方' }, NOW)
    h = setHabitLastDone(h, new Date(2026, 11, 2), NOW)
    d = applyChanges(d, { habits: [h] })
    render(<App initial={d} />)
    fireEvent.click(within(row('爪切り')).getByRole('checkbox'))
    expect(row('爪切り').className).toContain('pl-lv-1')
    fireEvent.click(within(row('爪切り')).getAllByRole('radio')[2])
    expect(row('爪切り').className).toContain('pl-lv-3')
  })
})
