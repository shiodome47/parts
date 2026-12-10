import { cleanup, fireEvent, render, screen, within } from '@testing-library/react'
import { afterEach, beforeAll, describe, expect, it } from 'vitest'
import { applyChanges, newHabit, newProject, placeHabitDown, type Changes, type PlannerData } from '../../core'
import { Timeline } from '../index'
import { Projects } from '../../projects'

afterEach(cleanup)

const NOW = new Date(2026, 11, 9, 9, 0)

beforeAll(() => {
  // jsdom には小窓を開く showModal が無いので、開いた印（open）を付けるだけのものを用意する
  const proto = HTMLDialogElement.prototype
  if (!proto.showModal) proto.showModal = function (this: HTMLDialogElement) { this.setAttribute('open', '') }
  if (!proto.close) proto.close = function (this: HTMLDialogElement) { this.removeAttribute('open') }
})

/** テーマ「自治会」（中に「防災イベント」）と「家のこと」。習慣「支払い」（3か月ごと・プロジェクトなし）、「水やり」（家のこと） */
function sample(): { data: PlannerData; home: string; town: string; bosai: string } {
  let d: PlannerData = { tasks: [], habits: [], projects: [] }
  const town = newProject(d, { name: '自治会', color: 'purple' }, NOW)
  d = applyChanges(d, { projects: [town] })
  const bosai = newProject(d, { name: '防災イベント', color: 'purple', parentId: town.id }, NOW)
  d = applyChanges(d, { projects: [bosai] })
  const home = newProject(d, { name: '家のこと', color: 'green' }, NOW)
  d = applyChanges(d, { projects: [home] })
  d = applyChanges(d, { habits: [newHabit(d, { title: '支払い', period: 'month', every: 3 }, NOW)] })
  d = applyChanges(d, { habits: [newHabit(d, { title: '水やり', period: 'day', projectId: home.id }, NOW)] })
  return { data: d, home: home.id, town: town.id, bosai: bosai.id }
}

const openMenu = (title: string) => fireEvent.click(screen.getByRole('button', { name: `「${title}」の操作` }))
const dialog = () => within(screen.getByRole('dialog'))

describe('習慣の … →「プロジェクトを決める…」（時間軸）', () => {
  it('プロジェクトに入っていない習慣は「プロジェクトを決める…」。小窓で選ぶと、そのプロジェクトの習慣になる', () => {
    const { data, home } = sample()
    let latest: Changes | undefined
    render(<Timeline data={data} now={NOW} onChange={(c) => (latest = c)} />)
    openMenu('支払い')
    fireEvent.click(screen.getByRole('menuitem', { name: 'プロジェクトを決める…' }))
    expect(dialog().getByRole('heading').textContent).toBe('「支払い」のプロジェクト')
    // 並びは、「どのプロジェクトにも入れない」→ プロジェクトの順（テーマの中のプロジェクトは、テーマのすぐ下）
    expect(dialog().getAllByRole('radio').map((r) => r.textContent)).toEqual(['どのプロジェクトにも入れない', '自治会', '防災イベント', '家のこと'])
    // 今の選び（入れていない）に印
    expect(dialog().getByRole('radio', { name: 'どのプロジェクトにも入れない' }).getAttribute('aria-checked')).toBe('true')
    fireEvent.click(dialog().getByRole('radio', { name: '家のこと' }))
    expect(screen.queryByRole('dialog')).toBeNull()
    expect(latest?.habits?.map((h) => [h.title, h.projectId])).toEqual([['支払い', home]])
  })

  it('入っている習慣は「プロジェクトを変える…（家のこと）」。ほかへ移す・外す。同じものを選ぶと、何もしない', () => {
    const { data, bosai } = sample()
    const changes: Changes[] = []
    render(<Timeline data={data} now={NOW} onChange={(c) => changes.push(c)} />)
    openMenu('水やり')
    fireEvent.click(screen.getByRole('menuitem', { name: 'プロジェクトを変える…（家のこと）' }))
    expect(dialog().getByRole('radio', { name: '家のこと' }).getAttribute('aria-checked')).toBe('true')
    fireEvent.click(dialog().getByRole('radio', { name: '家のこと' }))
    expect(changes).toEqual([])
    openMenu('水やり')
    fireEvent.click(screen.getByRole('menuitem', { name: 'プロジェクトを変える…（家のこと）' }))
    fireEvent.click(dialog().getByRole('radio', { name: '防災イベント' }))
    expect(changes[0].habits?.[0].projectId).toBe(bosai)
    openMenu('水やり')
    fireEvent.click(screen.getByRole('menuitem', { name: 'プロジェクトを変える…（家のこと）' }))
    fireEvent.click(dialog().getByRole('radio', { name: 'どのプロジェクトにも入れない' }))
    expect(changes[1].habits?.[0]).not.toHaveProperty('projectId')
  })

  it('下ろしてある、まだのやることも、同じプロジェクトにそろえる', () => {
    const { data, home } = sample()
    const weekly = newHabit(data, { title: '回覧板', period: 'week' }, NOW)
    let d = applyChanges(data, { habits: [weekly] })
    d = applyChanges(d, placeHabitDown(d, weekly, 'today', NOW))
    let latest: Changes | undefined
    render(<Timeline data={d} now={NOW} onChange={(c) => (latest = c)} />)
    fireEvent.click(within(screen.getByRole('listitem', { name: '今週' })).getByRole('button', { name: '「回覧板」の操作' }))
    fireEvent.click(screen.getByRole('menuitem', { name: 'プロジェクトを決める…' }))
    fireEvent.click(dialog().getByRole('radio', { name: '家のこと' }))
    expect(latest?.habits?.[0].projectId).toBe(home)
    expect(latest?.tasks?.map((x) => [x.title, x.projectId])).toEqual([['回覧板', home]])
  })

  it('プロジェクトが 1 つも無ければ、メニューに出さない', () => {
    let d: PlannerData = { tasks: [], habits: [], projects: [] }
    d = applyChanges(d, { habits: [newHabit(d, { title: '支払い', period: 'month' }, NOW)] })
    render(<Timeline data={d} now={NOW} onChange={() => {}} />)
    openMenu('支払い')
    expect(screen.queryByRole('menuitem', { name: /プロジェクトを/ })).toBeNull()
  })

  it('やめる・Esc では、何も変えない', () => {
    const changes: Changes[] = []
    render(<Timeline data={sample().data} now={NOW} onChange={(c) => changes.push(c)} />)
    openMenu('支払い')
    fireEvent.click(screen.getByRole('menuitem', { name: 'プロジェクトを決める…' }))
    fireEvent.click(dialog().getByRole('button', { name: 'やめる' }))
    expect(screen.queryByRole('dialog')).toBeNull()
    expect(changes).toEqual([])
  })
})

describe('ルーチン目標の … →「プロジェクトを変える…」（プロジェクトの画面）', () => {
  it('ほかのプロジェクトへ移せる', () => {
    const { data, town } = sample()
    let latest: Changes | undefined
    render(<Projects data={data} now={NOW} onChange={(c) => (latest = c)} />)
    openMenu('水やり')
    fireEvent.click(screen.getByRole('menuitem', { name: 'プロジェクトを変える…（家のこと）' }))
    fireEvent.click(dialog().getByRole('radio', { name: '自治会' }))
    expect(latest?.habits?.map((h) => [h.title, h.projectId])).toEqual([['水やり', town]])
  })
})
