import { cleanup, fireEvent, render, screen, within } from '@testing-library/react'
import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest'
import { applyChanges, cancelTask, dayKey, newProject, newTask, toggleDone, type Changes, type PlannerData } from '../../core'
import { Timeline } from '../index'
import { Projects } from '../../projects'

afterEach(cleanup)

/** 2026-12-07（月） */
const NOW = new Date(2026, 11, 7, 9, 0)

beforeAll(() => {
  // jsdom には小窓を開く showModal が無いので、開いた印（open）を付けるだけのものを用意する
  const proto = HTMLDialogElement.prototype
  if (!proto.showModal) proto.showModal = function (this: HTMLDialogElement) { this.setAttribute('open', '') }
  if (!proto.close) proto.close = function (this: HTMLDialogElement) { this.removeAttribute('open') }
})

/** 12/5 が期日の「忘年会」（過ぎているので今日の列）と、日付の無い「棚の整理」 */
function sample(): PlannerData {
  let d: PlannerData = { tasks: [], habits: [], projects: [] }
  d = applyChanges(d, { tasks: [newTask(d, { title: '忘年会', horizon: 'today', priority: 'B', due: '2026-12-05' }, NOW)] })
  d = applyChanges(d, { tasks: [newTask(d, { title: '棚の整理', horizon: 'today', priority: 'B' }, NOW)] })
  return d
}

const openMenu = (title: string) => fireEvent.click(screen.getByRole('button', { name: `「${title}」の操作` }))
const doneDayOf = (c: Changes, title: string) => {
  const t = c.tasks!.find((x) => x.title === title)!
  return t.doneAt ? dayKey(new Date(t.doneAt)) : undefined
}

describe('前の日に終えたことにする（時間軸）', () => {
  it('期日が過ぎているものは、… から 1 回で「期日の日に終えた」にできる', () => {
    const onChange = vi.fn<(c: Changes) => void>()
    render(<Timeline data={sample()} now={NOW} onChange={onChange} />)
    openMenu('忘年会')
    fireEvent.click(screen.getByRole('menuitem', { name: '12/5（土）に終えた（期日の日）' }))
    expect(doneDayOf(onChange.mock.calls[0][0], '忘年会')).toBe('2026-12-05')
  })

  it('下に知らせが出て、「取り消す」で、まだ、に戻せる', () => {
    const onChange = vi.fn<(c: Changes) => void>()
    render(<Timeline data={sample()} now={NOW} onChange={onChange} />)
    openMenu('忘年会')
    fireEvent.click(screen.getByRole('menuitem', { name: '12/5（土）に終えた（期日の日）' }))
    // 知らせ（ドラッグの読み上げ用にも role="status" があるので、クラスで探す）
    const notice = document.querySelector<HTMLElement>('.pl-board-notice')!
    expect(notice.textContent).toContain('「忘年会」を、12/5（土）に終えたことにしました')
    fireEvent.click(within(notice).getByRole('button', { name: '取り消す' }))
    expect(doneDayOf(onChange.mock.calls[1][0], '忘年会')).toBeUndefined()
    expect(document.querySelector('.pl-board-notice')).toBeNull()
  })

  it('日付の無いものは、期日の日の項目は出ない。「前の日に終えたことにする…」で、昨日・おとといを選ぶ', () => {
    const onChange = vi.fn<(c: Changes) => void>()
    render(<Timeline data={sample()} now={NOW} onChange={onChange} />)
    openMenu('棚の整理')
    expect(screen.queryByRole('menuitem', { name: /期日の日/ })).toBeNull()
    fireEvent.click(screen.getByRole('menuitem', { name: '前の日に終えたことにする…' }))
    const dialog = screen.getByRole('dialog')
    expect(within(dialog).getByRole('button', { name: /昨日.*12\/6（日）/ })).toBeTruthy()
    fireEvent.click(within(dialog).getByRole('button', { name: /おととい.*12\/5（土）/ }))
    expect(doneDayOf(onChange.mock.calls[0][0], '棚の整理')).toBe('2026-12-05')
    expect(screen.queryByRole('dialog')).toBeNull()
  })

  it('ほかの日は、カレンダーから選ぶ（今日より先は選べない）', () => {
    const onChange = vi.fn<(c: Changes) => void>()
    render(<Timeline data={sample()} now={NOW} onChange={onChange} />)
    openMenu('棚の整理')
    fireEvent.click(screen.getByRole('menuitem', { name: '前の日に終えたことにする…' }))
    const dialog = screen.getByRole('dialog')
    const input = within(dialog).getByLabelText('ほかの日') as HTMLInputElement
    expect(input.max).toBe('2026-12-07')
    fireEvent.change(input, { target: { value: '2026-12-08' } })
    expect((within(dialog).getByRole('button', { name: 'この日に終えた' }) as HTMLButtonElement).disabled).toBe(true)
    fireEvent.change(input, { target: { value: '2026-11-30' } })
    fireEvent.click(within(dialog).getByRole('button', { name: 'この日に終えた' }))
    expect(doneDayOf(onChange.mock.calls[0][0], '棚の整理')).toBe('2026-11-30')
  })

  it('期日が過ぎているものの小窓は、期日の日も選べる（昨日・おとといと同じ日なら、1 つにまとめる）', () => {
    render(<Timeline data={sample()} now={NOW} onChange={() => {}} />)
    openMenu('忘年会')
    fireEvent.click(screen.getByRole('menuitem', { name: '前の日に終えたことにする…' }))
    const dialog = screen.getByRole('dialog')
    expect(within(dialog).getByRole('button', { name: /おととい・期日の日.*12\/5（土）/ })).toBeTruthy()
    expect(within(dialog).getAllByRole('button', { name: /12\/5（土）/ })).toHaveLength(1)
  })

  it('もう終えたものは「終えた日を変える…」。やめたものには出ない', () => {
    let d = sample()
    d = applyChanges(d, toggleDone(d, d.tasks.find((t) => t.title === '棚の整理')!, NOW))
    d = applyChanges(d, cancelTask(d, d.tasks.find((t) => t.title === '忘年会')!, NOW))
    const onChange = vi.fn<(c: Changes) => void>()
    render(<Timeline data={d} now={NOW} onChange={onChange} />)
    openMenu('棚の整理')
    fireEvent.click(screen.getByRole('menuitem', { name: '終えた日を変える…' }))
    fireEvent.click(within(screen.getByRole('dialog')).getByRole('button', { name: /昨日/ }))
    expect(doneDayOf(onChange.mock.calls[0][0], '棚の整理')).toBe('2026-12-06')
    openMenu('忘年会')
    expect(screen.queryByRole('menuitem', { name: /終えた日|前の日に終えた/ })).toBeNull()
  })
})

describe('前の日に終えたことにする（プロジェクトの期日目標）', () => {
  it('期日目標の … にも出る', () => {
    let d: PlannerData = { tasks: [], habits: [], projects: [] }
    const p = newProject(d, { name: '自治会', color: 'teal' }, NOW)
    d = applyChanges(d, { projects: [p] })
    d = applyChanges(d, { tasks: [newTask(d, { title: '回覧板', horizon: 'pool', priority: 'B', projectId: p.id, due: '2026-12-04' }, NOW)] })
    const onChange = vi.fn<(c: Changes) => void>()
    render(<Projects data={d} now={NOW} onChange={onChange} />)
    openMenu('回覧板')
    fireEvent.click(screen.getByRole('menuitem', { name: '12/4（金）に終えた（期日の日）' }))
    expect(doneDayOf(onChange.mock.calls[0][0], '回覧板')).toBe('2026-12-04')
  })
})
