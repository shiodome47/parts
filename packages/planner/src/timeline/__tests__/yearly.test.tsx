import { cleanup, fireEvent, render, screen, within } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { applyChanges, newHabit, newProject, withWhen, type Changes, type Habit, type PlannerData } from '../../core'
import { Timeline } from '../index'
import { Projects } from '../../projects'

afterEach(cleanup)

/** 2026-12-09（水）。今週は 12/7〜12/13、来週は 12/14〜12/20 */
const NOW = new Date(2026, 11, 9, 9, 0)
const START = new Date(2026, 0, 5, 9, 0)
const data = (...habits: Habit[]): PlannerData => ({ tasks: [], habits, projects: [] })
const yearly = (title: string, yearDay?: string) => {
  const h = newHabit(data(), { title, period: 'year' }, START)
  return yearDay ? withWhen(h, yearDay) : h
}
const column = (name: string) => screen.getByRole('listitem', { name })
/** その列の、欄（やること・明日・来週 …）ごとの習慣の名前 */
const inZone = (list: string) => [...document.querySelectorAll(`[data-drop-list="${list}"] li.pl-habit .pl-title-text`)].map((e) => e.textContent)
const habitsOf = (name: string) => within(column(name)).queryAllByRole('checkbox', { name: /をチェック|のチェックを外す/ }).map((e) => e.getAttribute('aria-label'))

describe('毎年の日付を決めたルーチン（時間軸）', () => {
  it('次の 1 回だけが、近さに合う欄に 1 行で出る（12/10 は明日、12/15 は来週、12/25 は数か月。1年の列には出さない）', () => {
    render(<Timeline data={data(yearly('前日のもの', '12-10'), yearly('来週のもの', '12-15'), yearly('母誕生日', '12-25'), yearly('健康診断'))} now={NOW} onChange={() => {}} />)
    expect(inZone('tasks:tomorrow')).toEqual(['前日のもの'])
    expect(inZone('tasks:nextweek')).toEqual(['来週のもの'])
    // 数か月の列では、毎月のルーチンにまぎれないよう、やることの欄の上に出す
    expect(inZone('tasks:month')).toEqual(['母誕生日'])
    expect(inZone('habits:month')).toEqual([])
    // 1年の列は、日付を決めていないものだけ
    expect(inZone('habits:year')).toEqual(['健康診断'])
    for (const title of ['前日のもの', '来週のもの', '母誕生日']) expect(screen.getAllByText(title)).toHaveLength(1)
  })

  it('来週の欄の行をチェックすると、今日やった、で付く（今年の分が済み）', () => {
    const onChange = vi.fn<(c: Changes) => void>()
    render(<Timeline data={data(yearly('来週のもの', '12-15'))} now={NOW} onChange={onChange} />)
    fireEvent.click(within(column('今週')).getByRole('checkbox', { name: '「来週のもの」をチェック' }))
    expect(onChange.mock.calls[0][0].habits![0].history).toEqual(['2026-12-09'])
  })

  it('今年の分を済ませたあとは、来年の回が、1年の列に「まだ」で出る', () => {
    const done = { ...yearly('京ちゃん誕生日', '12-06'), checkedAt: new Date(2026, 11, 6, 12).toISOString(), history: ['2026-12-06'] }
    render(<Timeline data={data(done)} now={NOW} onChange={() => {}} />)
    expect(habitsOf('1年')).toEqual(['「京ちゃん誕生日」をチェック'])
    expect(habitsOf('今日')).toEqual([])
    expect(habitsOf('数か月')).toEqual([])
  })
})

describe('毎年の日付を決めたルーチン（プロジェクト）', () => {
  it('時間軸と同じく「いまの回」で見る（今年の分が済みでも、来年の回は、まだ）', () => {
    let d: PlannerData = { tasks: [], habits: [], projects: [] }
    const p = newProject(d, { name: '毎年', color: 'red' }, START)
    d = applyChanges(d, { projects: [p] })
    const h = { ...withWhen(newHabit(d, { title: '京ちゃん誕生日', period: 'year', projectId: p.id }, START), '12-06'), checkedAt: new Date(2026, 11, 6, 12).toISOString(), history: ['2026-12-06'] }
    const onChange = vi.fn<(c: Changes) => void>()
    render(<Projects data={applyChanges(d, { habits: [h] })} now={NOW} onChange={onChange} />)
    const box = screen.getByRole('checkbox', { name: '「京ちゃん誕生日」をチェック' })
    expect(box.getAttribute('aria-checked')).toBe('false')
    // チェックすると、来年の回の分として付く（今年の 12/6 の記録は消さない）
    fireEvent.click(box)
    expect(onChange.mock.calls[0][0].habits![0].history).toEqual(['2026-12-06', '2027-12-06'])
  })
})
