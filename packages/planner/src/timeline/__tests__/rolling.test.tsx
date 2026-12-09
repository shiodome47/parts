import { cleanup, fireEvent, render, screen, within } from '@testing-library/react'
import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest'
import { applyChanges, newHabit, newProject, toggleHabit, type Changes, type Habit, type PlannerData } from '../../core'
import { Timeline } from '../index'
import { Projects } from '../../projects'

afterEach(cleanup)

/** 2026-12-09（水）。今週は 12/7〜12/13、来週は 12/14〜12/20 */
const NOW = new Date(2026, 11, 9, 9, 0)
const at = (y: number, m: number, d: number) => new Date(y, m - 1, d, 9, 0)

beforeAll(() => {
  // jsdom には小窓を開く showModal が無いので、開いた印（open）を付けるだけのものを用意する
  const proto = HTMLDialogElement.prototype
  if (!proto.showModal) proto.showModal = function (this: HTMLDialogElement) { this.setAttribute('open', '') }
  if (!proto.close) proto.close = function (this: HTMLDialogElement) { this.removeAttribute('open') }
})

const data = (...habits: Habit[]): PlannerData => ({ tasks: [], habits, projects: [] })
const empty = data()
/** 12/9 にやった、3 か月ごとの「更新手続き」（期日 3/9） */
const three = () => toggleHabit(newHabit(empty, { title: '更新手続き', period: 'month', every: 3 }, NOW), NOW)
/** 12/9 にやった、5 日ごとの「ゴミ箱の掃除」（期日 12/14） */
const five = () => toggleHabit(newHabit(empty, { title: 'ゴミ箱の掃除', period: 'day', every: 5 }, NOW), NOW)
const column = (name: string) => screen.getByRole('listitem', { name })
/** 欄（習慣・明日・来週 …）ごとの、習慣の名前 */
const inZone = (list: string) => [...document.querySelectorAll(`[data-drop-list="${list}"] li.pl-habit .pl-title-text`)].map((e) => e.textContent)
const box = (name: string, title: string) => within(column(name)).queryByRole('checkbox', { name: new RegExp(`「${title}」`) })

describe('間隔のある習慣（時間軸）', () => {
  it('やった日は、済みで「次 12/14」。次の日からは、次の回が、期日の近さに合う欄に 1 行で出る（5日ごと）', () => {
    const { unmount } = render(<Timeline data={data(five())} now={NOW} onChange={() => {}} />)
    expect(box('今日', 'ゴミ箱の掃除')!.getAttribute('aria-checked')).toBe('true')
    expect(within(column('今日')).getByRole('button', { name: '次 12/14' })).toBeTruthy()
    unmount()
    // 12/10: 期日 12/14 は来週 → 来週の欄に「〜12/14」。今日の列には出ない
    const next = render(<Timeline data={data(five())} now={at(2026, 12, 10)} onChange={() => {}} />)
    expect(inZone('tasks:nextweek')).toEqual(['ゴミ箱の掃除'])
    expect(inZone('habits:day')).toEqual([])
    expect(within(column('今週')).getByRole('button', { name: '〜12/14' })).toBeTruthy()
    next.unmount()
    // 12/13: 明日の欄。12/16: 過ぎたら、今日の列で色が変わる
    const eve = render(<Timeline data={data(five())} now={at(2026, 12, 13)} onChange={() => {}} />)
    expect(inZone('tasks:tomorrow')).toEqual(['ゴミ箱の掃除'])
    eve.unmount()
    render(<Timeline data={data(five())} now={at(2026, 12, 16)} onChange={() => {}} />)
    expect(inZone('habits:day')).toEqual(['ゴミ箱の掃除'])
    expect(within(column('今日')).getByRole('button', { name: '〜12/14' }).classList.contains('pl-day-over')).toBe(true)
  })

  it('3か月ごと: 次の日からは、数か月の列に「〜3/9」で出る（まだ）', () => {
    render(<Timeline data={data(three())} now={at(2027, 1, 20)} onChange={() => {}} />)
    expect(box('数か月', '更新手続き')!.getAttribute('aria-checked')).toBe('false')
    expect(within(column('数か月')).getByRole('button', { name: '〜3/9' })).toBeTruthy()
    expect(box('今日', '更新手続き')).toBeNull()
  })

  it('どの欄の行をチェックしても、今日やった、で付く（次の期日は、今日から数える）', () => {
    const onChange = vi.fn<(c: Changes) => void>()
    render(<Timeline data={data(five())} now={at(2026, 12, 10)} onChange={onChange} />)
    fireEvent.click(within(column('今週')).getByRole('checkbox', { name: '「ゴミ箱の掃除」をチェック' }))
    expect(onChange.mock.calls[0][0].habits![0].history).toEqual(['2026-12-09', '2026-12-10'])
  })

  it('… →「間隔を決める…」の小窓で、数と単位（日・週間・か月）と、前にやった日を決める', () => {
    const onChange = vi.fn<(c: Changes) => void>()
    const weekly = newHabit(empty, { title: 'シーツの洗濯', period: 'week' }, NOW)
    render(<Timeline data={data(weekly)} now={NOW} onChange={onChange} />)
    fireEvent.click(screen.getByRole('button', { name: '「シーツの洗濯」の操作' }))
    fireEvent.click(screen.getByRole('menuitem', { name: /間隔を決める/ }))
    const dialog = screen.getByRole('dialog')
    // はじめは、今のくり返しの単位（週間）で、2 が入っている
    expect((within(dialog).getByLabelText('間隔の単位') as HTMLSelectElement).value).toBe('week')
    expect((within(dialog).getByLabelText('間隔の数') as HTMLInputElement).value).toBe('2')
    fireEvent.change(within(dialog).getByLabelText('間隔の数'), { target: { value: '3' } })
    fireEvent.change(within(dialog).getByLabelText(/前にやった日/), { target: { value: '2026-12-02' } })
    expect(within(dialog).getByText('3週間ごと。次の期日は 12/23（水）。')).toBeTruthy()
    fireEvent.click(within(dialog).getByRole('button', { name: '決める' }))
    const saved = onChange.mock.calls[0][0].habits![0]
    expect(saved.period).toBe('week')
    expect(saved.every).toBe(3)
    expect(saved.history).toEqual(['2026-12-02'])
  })

  it('単位を変えると、くり返しも変わる（毎週のものを、10日ごとに）。数が 2 より小さい・先の日は、決められない', () => {
    const onChange = vi.fn<(c: Changes) => void>()
    const weekly = newHabit(empty, { title: 'シーツの洗濯', period: 'week' }, NOW)
    render(<Timeline data={data(weekly)} now={NOW} onChange={onChange} />)
    fireEvent.click(screen.getByRole('button', { name: '「シーツの洗濯」の操作' }))
    fireEvent.click(screen.getByRole('menuitem', { name: /間隔を決める/ }))
    const dialog = screen.getByRole('dialog')
    const submit = within(dialog).getByRole('button', { name: '決める' }) as HTMLButtonElement
    fireEvent.change(within(dialog).getByLabelText('間隔の数'), { target: { value: '1' } })
    expect(submit.disabled).toBe(true)
    fireEvent.change(within(dialog).getByLabelText('間隔の数'), { target: { value: '10' } })
    fireEvent.change(within(dialog).getByLabelText('間隔の単位'), { target: { value: 'day' } })
    fireEvent.change(within(dialog).getByLabelText(/前にやった日/), { target: { value: '2026-12-10' } })
    expect(submit.disabled).toBe(true)
    fireEvent.change(within(dialog).getByLabelText(/前にやった日/), { target: { value: '' } })
    fireEvent.click(submit)
    const saved = onChange.mock.calls[0][0].habits![0]
    expect(saved.period).toBe('day')
    expect(saved.every).toBe(10)
  })

  it('印を押すと小窓が開き、「決めない」を選ぶと、ふつうのくり返しに戻る', () => {
    const onChange = vi.fn<(c: Changes) => void>()
    render(<Timeline data={data(three())} now={NOW} onChange={onChange} />)
    fireEvent.click(within(column('数か月')).getByRole('button', { name: '次 3/9' }))
    const dialog = screen.getByRole('dialog')
    expect((within(dialog).getByLabelText(/前にやった日/) as HTMLInputElement).value).toBe('2026-12-09')
    fireEvent.click(within(dialog).getByRole('radio', { name: '決めない（毎月）' }))
    fireEvent.click(within(dialog).getByRole('button', { name: '決める' }))
    const saved = onChange.mock.calls[0][0].habits![0]
    expect(saved.every).toBeUndefined()
    expect(saved.period).toBe('month')
  })

  it('まだ 1 回もやっていなければ、印は「3か月ごと」。毎月の日を決める、は出さない', () => {
    const never = newHabit(empty, { title: '保険の見直し', period: 'month', every: 3 }, NOW)
    render(<Timeline data={data(never)} now={NOW} onChange={() => {}} />)
    expect(within(column('数か月')).getByRole('button', { name: '3か月ごと' })).toBeTruthy()
    fireEvent.click(screen.getByRole('button', { name: '「保険の見直し」の操作' }))
    expect(screen.queryByRole('menuitem', { name: /毎月の日/ })).toBeNull()
    expect(screen.getByRole('menuitem', { name: '間隔・前にやった日を変える…（3か月ごと）' })).toBeTruthy()
  })
})

describe('間隔のある習慣（プロジェクトのルーチン目標）', () => {
  function sample(): PlannerData {
    let d: PlannerData = { tasks: [], habits: [], projects: [] }
    const p = newProject(d, { name: '定型業務', color: 'blue' }, NOW)
    d = applyChanges(d, { projects: [p] })
    return applyChanges(d, { habits: [newHabit(d, { title: '支払い', period: 'month', projectId: p.id }, NOW)] })
  }
  const NAMES = ['毎日', '2日ごと', '3日ごと', '5日ごと', '毎週', '2週間ごと', '3週間ごと', '毎月', '2か月ごと', '3か月ごと', '4か月ごと', '半年ごと', '毎年']

  it('くり返しの欄で「5日ごと」「3か月ごと」を選べる。ふつうのくり返しを選ぶと、間隔は外れる', () => {
    const onChange = vi.fn<(c: Changes) => void>()
    render(<Projects data={sample()} now={NOW} onChange={onChange} />)
    const select = screen.getByLabelText('「支払い」のくり返し') as HTMLSelectElement
    expect([...select.options].map((o) => o.textContent)).toEqual([...NAMES, 'ほかの間隔…'])
    fireEvent.change(select, { target: { value: 'day:5' } })
    expect(onChange.mock.calls[0][0].habits![0]).toMatchObject({ period: 'day', every: 5 })
    fireEvent.change(select, { target: { value: 'month:3' } })
    expect(onChange.mock.calls[1][0].habits![0]).toMatchObject({ period: 'month', every: 3 })
    cleanup()
    const d = sample()
    render(<Projects data={{ ...d, habits: [{ ...d.habits[0], every: 3 }] }} now={NOW} onChange={onChange} />)
    fireEvent.change(screen.getByLabelText('「支払い」のくり返し'), { target: { value: 'year' } })
    const back = onChange.mock.calls[2][0].habits![0]
    expect(back.period).toBe('year')
    expect(back.every).toBeUndefined()
  })

  it('「ほかの間隔…」を選ぶと、数と単位を決める小窓が開く。よく使うもの以外の間隔（7日ごと）も、欄に出る', () => {
    const onChange = vi.fn<(c: Changes) => void>()
    render(<Projects data={sample()} now={NOW} onChange={onChange} />)
    fireEvent.change(screen.getByLabelText('「支払い」のくり返し'), { target: { value: 'custom' } })
    expect(screen.getByRole('dialog')).toBeTruthy()
    expect(onChange).not.toHaveBeenCalled()
    cleanup()
    const d = sample()
    render(<Projects data={{ ...d, habits: [{ ...d.habits[0], period: 'day', every: 7 }] }} now={NOW} onChange={onChange} />)
    const select = screen.getByLabelText('「支払い」のくり返し') as HTMLSelectElement
    expect(select.value).toBe('day:7')
    expect([...select.options].map((o) => o.textContent).slice(0, 5)).toEqual(['毎日', '2日ごと', '3日ごと', '5日ごと', '7日ごと'])
  })

  it('間隔のある行は、曜日・日の欄の代わりに、次の期日（押すと小窓）', () => {
    const d = sample()
    const h = toggleHabit({ ...d.habits[0], every: 3 }, NOW)
    render(<Projects data={{ ...d, habits: [h] }} now={at(2026, 12, 10)} onChange={() => {}} />)
    expect(screen.queryByLabelText('「支払い」の毎月の日')).toBeNull()
    fireEvent.click(screen.getByRole('button', { name: '〜3/9' }))
    expect(screen.getByRole('dialog')).toBeTruthy()
  })

  it('足す欄でも「2週間ごと」を選べる', () => {
    const onChange = vi.fn<(c: Changes) => void>()
    render(<Projects data={sample()} now={NOW} onChange={onChange} />)
    const add = screen.getByLabelText('足すルーチン目標のくり返し') as HTMLSelectElement
    expect([...add.options].map((o) => o.textContent)).toEqual(NAMES)
    fireEvent.change(add, { target: { value: 'week:2' } })
    const input = screen.getByRole('textbox', { name: '定型業務のルーチン目標を足す' })
    fireEvent.change(input, { target: { value: '資料を送る' } })
    fireEvent.submit(input.closest('form')!)
    expect(onChange.mock.calls[0][0].habits![0]).toMatchObject({ title: '資料を送る', period: 'week', every: 2 })
  })
})
