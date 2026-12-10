import { cleanup, fireEvent, render, screen, within } from '@testing-library/react'
import { useState } from 'react'
import { afterEach, beforeAll, beforeEach, describe, expect, it } from 'vitest'
import { applyChanges, newHabit, newProject, toggleHabit, withWhen, type PlannerData } from '../../core'
import { Timeline } from '../index'
import { Projects } from '../../projects'

/** 見直し（2026-12）で見つかった、画面の不具合 */

afterEach(cleanup)
beforeEach(() => sessionStorage.clear())

const NOW = new Date(2026, 11, 10, 9, 0)

beforeAll(() => {
  // jsdom には小窓を開く showModal が無いので、開いた印（open）を付けるだけのものを用意する
  const proto = HTMLDialogElement.prototype
  if (!proto.showModal) proto.showModal = function (this: HTMLDialogElement) { this.setAttribute('open', '') }
  if (!proto.close) proto.close = function (this: HTMLDialogElement) { this.removeAttribute('open') }
})

function App({ initial, page = 'timeline', onData }: { initial: PlannerData; page?: 'timeline' | 'projects'; onData?: (d: PlannerData) => void }) {
  const [data, setData] = useState(initial)
  const change = (c: Parameters<typeof applyChanges>[1]) =>
    setData((d) => {
      const next = applyChanges(d, c)
      onData?.(next)
      return next
    })
  return page === 'timeline' ? <Timeline data={data} now={NOW} onChange={change} /> : <Projects data={data} now={NOW} onChange={change} />
}

const empty = (): PlannerData => ({ tasks: [], habits: [], projects: [] })
const openMenu = (title: string) => fireEvent.click(screen.getByRole('button', { name: `「${title}」の操作` }))

describe('やることに移す', () => {
  it('習慣（と、チェックの記録）が消えるので、下の知らせから取り消せる', () => {
    let d = empty()
    let h = newHabit(d, { title: '読書', period: 'day' }, NOW)
    h = toggleHabit(h, new Date(2026, 11, 8, 9, 0))
    d = applyChanges(d, { habits: [h] })
    let latest = d
    render(<App initial={d} onData={(x) => (latest = x)} />)
    openMenu('読書')
    fireEvent.click(screen.getByRole('menuitem', { name: 'やることに移す（1 回で終わるもの）' }))
    expect(latest.habits).toEqual([])
    expect(latest.tasks.map((t) => t.title)).toEqual(['読書'])
    const notice = screen.getAllByRole('status').find((el) => el.textContent?.includes('「読書」を、やることに移しました'))!
    expect(notice).toBeTruthy()
    fireEvent.click(within(notice).getByRole('button', { name: '取り消す' }))
    expect(latest.tasks).toEqual([])
    expect(latest.habits.map((x) => [x.title, x.history])).toEqual([['読書', ['2026-12-08']]])
  })
})

describe('小窓のフォーカス', () => {
  it('はじめからカーソルを持つ欄がある小窓（3 段階）は、その欄にフォーカス。閉じると、… のボタンへ戻る', () => {
    let d = empty()
    d = applyChanges(d, { habits: [newHabit(d, { title: '瞑想', period: 'day' }, NOW)] })
    render(<App initial={d} />)
    openMenu('瞑想')
    fireEvent.click(screen.getByRole('menuitem', { name: '3 段階にする…' }))
    const dialog = screen.getByRole('dialog')
    expect(document.activeElement).toBe(within(dialog).getAllByRole('textbox')[0])
    fireEvent.click(within(dialog).getByRole('button', { name: '閉じる' }))
    expect(screen.queryByRole('dialog')).toBeNull()
    expect(document.activeElement).toBe(screen.getByRole('button', { name: '「瞑想」の操作' }))
  })

  it('そういう欄の無い小窓（間隔を決める）は、小窓そのものにフォーカス（「閉じる」には置かない。Enter で、すぐ閉じないように）', () => {
    let d = empty()
    d = applyChanges(d, { habits: [newHabit(d, { title: '水やり', period: 'day' }, NOW)] })
    render(<App initial={d} />)
    openMenu('水やり')
    fireEvent.click(screen.getByRole('menuitem', { name: /^間隔を決める…/ }))
    const dialog = screen.getByRole('dialog')
    expect(document.activeElement === dialog || dialog.contains(document.activeElement)).toBe(true)
    expect(document.activeElement).not.toBe(within(dialog).getByRole('button', { name: '閉じる' }))
    fireEvent.click(within(dialog).getByRole('button', { name: '閉じる' }))
    expect(document.activeElement).toBe(screen.getByRole('button', { name: '「水やり」の操作' }))
  })
})

describe('毎年の日付を決める', () => {
  it('選んでいる間の「決定」は、いつも見える印（pl-place-button-on）を持つ', () => {
    let d = empty()
    d = applyChanges(d, { habits: [withWhen(newHabit(d, { title: '母の誕生日', period: 'year' }, NOW), '03-10')] })
    render(<App initial={d} />)
    openMenu('母の誕生日')
    fireEvent.click(screen.getByRole('menuitem', { name: /を変える（3\/10）$/ }))
    expect(screen.getByRole('button', { name: '決定' }).className).toContain('pl-place-button-on')
  })
})

describe('プロジェクトの画面', () => {
  function project(): { d: PlannerData; id: string } {
    let d = empty()
    const p = newProject(d, { name: '家のこと', color: 'green' }, NOW)
    d = applyChanges(d, { projects: [p] })
    d = applyChanges(d, { habits: [withWhen(newHabit(d, { title: '結婚記念日', period: 'year', projectId: p.id }, NOW), '06-01')] })
    return { d, id: p.id }
  }

  it('毎年のルーチン目標の「ほかの間隔…」: 決めないほうの名前は「毎年」', () => {
    const { d } = project()
    render(<App initial={d} page="projects" />)
    const row = screen.getByRole('checkbox', { name: /「結婚記念日」/ }).closest('li')!
    const select = within(row).getAllByRole('combobox')[0]
    fireEvent.change(select, { target: { value: [...(select as HTMLSelectElement).options].find((o) => o.textContent?.includes('ほかの間隔'))!.value } })
    expect(within(screen.getByRole('dialog')).getByRole('radio', { name: '決めない（毎年）' })).toBeTruthy()
  })

  it('足す欄の日付の控えが壊れていたら、使わない（おかしな期日で足さない）', () => {
    const { d, id } = project()
    sessionStorage.setItem(`planner:draftDue:${id}`, 'abc')
    let latest = d
    render(<App initial={d} page="projects" onData={(x) => (latest = x)} />)
    const input = screen.getByRole('textbox', { name: '家のことの期日目標を足す' })
    fireEvent.change(input, { target: { value: '窓ふき' } })
    fireEvent.submit(input.closest('form')!)
    expect(latest.tasks.map((t) => [t.title, t.due])).toEqual([['窓ふき', undefined]])
  })
})

describe('名前を変える（日本語の変換の途中）', () => {
  it('変換の取り消しの Esc では、書き換えをやめない', () => {
    let d = empty()
    d = applyChanges(d, { habits: [newHabit(d, { title: '読書', period: 'day' }, NOW)] })
    render(<App initial={d} />)
    openMenu('読書')
    fireEvent.click(screen.getByRole('menuitem', { name: '名前を変える' }))
    const input = screen.getByRole('textbox', { name: '習慣の名前' })
    fireEvent.change(input, { target: { value: 'どくしょ' } })
    fireEvent.keyDown(input, { key: 'Escape', isComposing: true })
    expect(screen.getByRole('textbox', { name: '習慣の名前' })).toBeTruthy()
    fireEvent.keyDown(input, { key: 'Enter', keyCode: 229 })
    expect(screen.getByRole('textbox', { name: '習慣の名前' })).toBeTruthy()
    fireEvent.keyDown(input, { key: 'Escape' })
    expect(screen.queryByRole('textbox', { name: '習慣の名前' })).toBeNull()
  })
})
