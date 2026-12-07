import { cleanup, fireEvent, render, screen, within } from '@testing-library/react'
import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest'
import { applyChanges, newHabit, newProject, toggleHabit, type Changes, type Habit, type PlannerData } from '../../core'
import { Timeline } from '../index'
import { Projects } from '../../projects'

afterEach(cleanup)

/** 2026-12-07（月） */
const NOW = new Date(2026, 11, 7, 9, 0)
const at = (y: number, m: number, d: number) => new Date(y, m - 1, d, 9, 0)

beforeAll(() => {
  // jsdom には小窓を開く showModal が無いので、開いた印（open）を付けるだけのものを用意する
  const proto = HTMLDialogElement.prototype
  if (!proto.showModal) proto.showModal = function (this: HTMLDialogElement) { this.setAttribute('open', '') }
  if (!proto.close) proto.close = function (this: HTMLDialogElement) { this.removeAttribute('open') }
})

const data = (...habits: Habit[]): PlannerData => ({ tasks: [], habits, projects: [] })
const empty = data()
/** 12/7 にやった、3 か月ごとの「更新手続き」（期日 3/7。2/7 から「まだ」） */
const rolling = () => toggleHabit(newHabit(empty, { title: '更新手続き', period: 'month', every: 3 }, NOW), NOW)
const column = (name: string) => screen.getByRole('listitem', { name })
const box = (name: string, title: string) => within(column(name)).queryByRole('checkbox', { name: new RegExp(`「${title}」`) })

describe('◯か月ごと（時間軸）', () => {
  it('済みの間は、数か月の列に「次 3/7」と出る（月が変わっても済みのまま）', () => {
    render(<Timeline data={data(rolling())} now={at(2027, 1, 20)} onChange={() => {}} />)
    expect(box('数か月', '更新手続き')!.getAttribute('aria-checked')).toBe('true')
    expect(within(column('数か月')).getByRole('button', { name: '次 3/7' })).toBeTruthy()
    expect(box('今日', '更新手続き')).toBeNull()
  })

  it('期日の 1 か月前から「まだ」に戻り、「〜3/7」と出る。期日の日からは今日の列にも出る', () => {
    const { unmount } = render(<Timeline data={data(rolling())} now={at(2027, 2, 10)} onChange={() => {}} />)
    expect(box('数か月', '更新手続き')!.getAttribute('aria-checked')).toBe('false')
    expect(within(column('数か月')).getByRole('button', { name: '〜3/7' })).toBeTruthy()
    expect(box('今日', '更新手続き')).toBeNull()
    unmount()
    render(<Timeline data={data(rolling())} now={at(2027, 3, 9)} onChange={() => {}} />)
    expect(box('今日', '更新手続き')).toBeTruthy()
    // 過ぎたら、印の色が変わる
    expect(within(column('今日')).getByRole('button', { name: '〜3/7' }).classList.contains('pl-day-over')).toBe(true)
  })

  it('今日の列からチェックすると、今日やった、で付く（次の期日は、今日から数える）', () => {
    const onChange = vi.fn<(c: Changes) => void>()
    const late = at(2027, 3, 9)
    render(<Timeline data={data(rolling())} now={late} onChange={onChange} />)
    fireEvent.click(box('今日', '更新手続き')!)
    expect(onChange.mock.calls[0][0].habits![0].history).toEqual(['2026-12-07', '2027-03-09'])
  })

  it('ふつうの毎月の習慣は、… →「◯か月ごとにする…」の小窓で、間隔と、前にやった日を決める', () => {
    const onChange = vi.fn<(c: Changes) => void>()
    const monthly = newHabit(empty, { title: '支払い', period: 'month' }, NOW)
    render(<Timeline data={data(monthly)} now={NOW} onChange={onChange} />)
    fireEvent.click(screen.getByRole('button', { name: '「支払い」の操作' }))
    fireEvent.click(screen.getByRole('menuitem', { name: /◯か月ごとにする/ }))
    const dialog = screen.getByRole('dialog')
    // はじめは、3か月ごとを選んである
    expect(within(dialog).getByRole('radio', { name: '3か月ごと' }).getAttribute('aria-checked')).toBe('true')
    fireEvent.click(within(dialog).getByRole('radio', { name: '2か月ごと' }))
    fireEvent.change(within(dialog).getByLabelText(/前にやった日/), { target: { value: '2026-11-20' } })
    expect(within(dialog).getByText(/次の期日は 27\/1\/20（水）。12\/20（日）から、また「まだ」に戻ります。/)).toBeTruthy()
    fireEvent.click(within(dialog).getByRole('button', { name: '決める' }))
    const saved = onChange.mock.calls[0][0].habits![0]
    expect(saved.every).toBe(2)
    expect(saved.history).toEqual(['2026-11-20'])
  })

  it('印を押すと小窓が開き、「毎月」を選ぶと、ふつうの毎月に戻る。今日より先の日は選べない', () => {
    const onChange = vi.fn<(c: Changes) => void>()
    render(<Timeline data={data(rolling())} now={NOW} onChange={onChange} />)
    fireEvent.click(within(column('数か月')).getByRole('button', { name: '次 3/7' }))
    const dialog = screen.getByRole('dialog')
    const input = within(dialog).getByLabelText(/前にやった日/) as HTMLInputElement
    expect(input.value).toBe('2026-12-07')
    fireEvent.change(input, { target: { value: '2026-12-08' } })
    expect((within(dialog).getByRole('button', { name: '決める' }) as HTMLButtonElement).disabled).toBe(true)
    fireEvent.click(within(dialog).getByRole('radio', { name: /毎月/ }))
    fireEvent.click(within(dialog).getByRole('button', { name: '決める' }))
    expect(onChange.mock.calls[0][0].habits![0].every).toBeUndefined()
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

describe('◯か月ごと（プロジェクトのルーチン目標）', () => {
  function sample(): PlannerData {
    let d: PlannerData = { tasks: [], habits: [], projects: [] }
    const p = newProject(d, { name: '定型業務', color: 'blue' }, NOW)
    d = applyChanges(d, { projects: [p] })
    return applyChanges(d, { habits: [newHabit(d, { title: '支払い', period: 'month', projectId: p.id }, NOW)] })
  }

  it('くり返しの欄で「3か月ごと」を選ぶと、every が付く。「毎年」を選ぶと外れる', () => {
    const onChange = vi.fn<(c: Changes) => void>()
    render(<Projects data={sample()} now={NOW} onChange={onChange} />)
    const select = screen.getByLabelText('「支払い」のくり返し') as HTMLSelectElement
    expect([...select.options].map((o) => o.textContent)).toEqual(['毎日', '毎週', '毎月', '2か月ごと', '3か月ごと', '4か月ごと', '半年ごと', '毎年'])
    fireEvent.change(select, { target: { value: 'month:3' } })
    const saved = onChange.mock.calls[0][0].habits![0]
    expect(saved.period).toBe('month')
    expect(saved.every).toBe(3)
    cleanup()
    const d = sample()
    render(<Projects data={{ ...d, habits: [{ ...d.habits[0], every: 3 }] }} now={NOW} onChange={onChange} />)
    fireEvent.change(screen.getByLabelText('「支払い」のくり返し'), { target: { value: 'year' } })
    const back = onChange.mock.calls[1][0].habits![0]
    expect(back.period).toBe('year')
    expect(back.every).toBeUndefined()
  })

  it('◯か月ごとの行は、毎月の日の欄の代わりに、次の期日（押すと小窓）', () => {
    const d = sample()
    const h = toggleHabit({ ...d.habits[0], every: 3 }, NOW)
    render(<Projects data={{ ...d, habits: [h] }} now={NOW} onChange={() => {}} />)
    expect(screen.queryByLabelText('「支払い」の毎月の日')).toBeNull()
    fireEvent.click(screen.getByRole('button', { name: '次 3/7' }))
    expect(screen.getByRole('dialog')).toBeTruthy()
  })

  it('足す欄でも「2か月ごと」を選べる', () => {
    const onChange = vi.fn<(c: Changes) => void>()
    render(<Projects data={sample()} now={NOW} onChange={onChange} />)
    fireEvent.change(screen.getByLabelText('足すルーチン目標のくり返し'), { target: { value: 'month:2' } })
    const input = screen.getByRole('textbox', { name: '定型業務のルーチン目標を足す' })
    fireEvent.change(input, { target: { value: '資料を送る' } })
    fireEvent.submit(input.closest('form')!)
    const added = onChange.mock.calls[0][0].habits![0]
    expect(added.title).toBe('資料を送る')
    expect(added.period).toBe('month')
    expect(added.every).toBe(2)
  })
})
