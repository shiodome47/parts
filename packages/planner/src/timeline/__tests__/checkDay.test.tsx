import { cleanup, fireEvent, render, screen, within } from '@testing-library/react'
import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest'
import { applyChanges, newHabit, newProject, toggleHabit, withDay, type Changes, type Habit, type PlannerData } from '../../core'
import { Timeline } from '../index'
import { Projects } from '../../projects'

afterEach(cleanup)

/** 2026-12-07（月） */
const NOW = new Date(2026, 11, 7, 9, 0)
const START = new Date(2026, 9, 1, 9, 0)

beforeAll(() => {
  // jsdom には小窓を開く showModal が無いので、開いた印（open）を付けるだけのものを用意する
  const proto = HTMLDialogElement.prototype
  if (!proto.showModal) proto.showModal = function (this: HTMLDialogElement) { this.setAttribute('open', '') }
  if (!proto.close) proto.close = function (this: HTMLDialogElement) { this.removeAttribute('open') }
})

const data = (...habits: Habit[]): PlannerData => ({ tasks: [], habits, projects: [] })
/** 毎月 1 日の「月初処理」（過ぎてまだなので、今日の列にも出る） */
const monthly = () => withDay(newHabit(data(), { title: '月初処理', period: 'month' }, START), 1)
const column = (name: string) => screen.getByRole('listitem', { name })
/** その列の行の … を開く */
const openMenu = (col: string, title: string) => fireEvent.click(within(column(col)).getByRole('button', { name: `「${title}」の操作` }))
const saved = (onChange: { mock: { calls: [Changes][] } }, i = 0) => onChange.mock.calls[i][0].habits![0]

describe('ルーチンを、前の日にできたことにする（時間軸）', () => {
  it('「その日」が過ぎているものは、… から 1 回で「その日にできた」にできる', () => {
    const onChange = vi.fn<(c: Changes) => void>()
    render(<Timeline data={data(monthly())} now={NOW} onChange={onChange} />)
    openMenu('今日', '月初処理')
    fireEvent.click(screen.getByRole('menuitem', { name: '12/1（火）にできた（その日）' }))
    expect(saved(onChange).history).toEqual(['2026-12-01'])
    // 下に知らせが出て、取り消せる
    const notice = document.querySelector<HTMLElement>('.pl-board-notice')!
    expect(notice.textContent).toContain('「月初処理」を、12/1（火）にできたことにしました')
    fireEvent.click(within(notice).getByRole('button', { name: '取り消す' }))
    expect(saved(onChange, 1).history).toBeUndefined()
  })

  it('「前の日にできたことにする…」で、できた日を自由に選べる（昨日・おととい・その日・ほかの日）', () => {
    const onChange = vi.fn<(c: Changes) => void>()
    render(<Timeline data={data(monthly())} now={NOW} onChange={onChange} />)
    openMenu('今日', '月初処理')
    fireEvent.click(screen.getByRole('menuitem', { name: '前の日にできたことにする…' }))
    const dialog = screen.getByRole('dialog')
    for (const name of [/昨日.*12\/6（日）/, /おととい.*12\/5（土）/, /その日.*12\/1（火）/]) expect(within(dialog).getByRole('button', { name })).toBeTruthy()
    const input = within(dialog).getByLabelText('ほかの日') as HTMLInputElement
    expect(input.max).toBe('2026-12-07')
    fireEvent.change(input, { target: { value: '2026-12-03' } })
    fireEvent.click(within(dialog).getByRole('button', { name: 'この日にできた' }))
    expect(saved(onChange).history).toEqual(['2026-12-03'])
    expect(screen.queryByRole('dialog')).toBeNull()
  })

  it('もう済みのものは「チェックした日を変える…」（今日チェックしたものを、3 日前に直す）', () => {
    const onChange = vi.fn<(c: Changes) => void>()
    render(<Timeline data={data(toggleHabit(monthly(), NOW))} now={NOW} onChange={onChange} />)
    openMenu('数か月', '月初処理')
    expect(screen.queryByRole('menuitem', { name: /にできた（その日）/ })).toBeNull()
    fireEvent.click(screen.getByRole('menuitem', { name: 'チェックした日を変える…' }))
    const dialog = screen.getByRole('dialog')
    // 今チェックしている日（今日）は、選ぶ先に出さない
    expect(within(dialog).queryByRole('button', { name: /今日/ })).toBeNull()
    fireEvent.click(within(dialog).getByRole('button', { name: /その日.*12\/1（火）/ }))
    expect(saved(onChange).history).toEqual(['2026-12-01'])
  })

  it('毎日の習慣にも出る（昨日できたことにする）', () => {
    const onChange = vi.fn<(c: Changes) => void>()
    const daily = newHabit(data(), { title: '瞑想', period: 'day' }, START)
    render(<Timeline data={data(daily)} now={NOW} onChange={onChange} />)
    openMenu('今日', '瞑想')
    fireEvent.click(screen.getByRole('menuitem', { name: '前の日にできたことにする…' }))
    fireEvent.click(within(screen.getByRole('dialog')).getByRole('button', { name: /昨日/ }))
    expect(saved(onChange).history).toEqual(['2026-12-06'])
  })
})

describe('ルーチンを、前の日にできたことにする（プロジェクト）', () => {
  it('ルーチン目標の … にも出る', () => {
    let d: PlannerData = { tasks: [], habits: [], projects: [] }
    const p = newProject(d, { name: '定型業務', color: 'blue' }, START)
    d = applyChanges(d, { projects: [p] })
    d = applyChanges(d, { habits: [withDay(newHabit(d, { title: '月初処理', period: 'month', projectId: p.id }, START), 1)] })
    const onChange = vi.fn<(c: Changes) => void>()
    render(<Projects data={d} now={NOW} onChange={onChange} />)
    fireEvent.click(screen.getByRole('button', { name: '「月初処理」の操作' }))
    fireEvent.click(screen.getByRole('menuitem', { name: '12/1（火）にできた（その日）' }))
    expect(saved(onChange).history).toEqual(['2026-12-01'])
  })
})
