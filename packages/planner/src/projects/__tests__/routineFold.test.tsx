import { cleanup, fireEvent, render, screen, within } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { applyChanges, newHabit, newProject, newTask, type Changes, type PlannerData } from '../../core'
import { Projects } from '../index'

afterEach(cleanup)
beforeEach(() => localStorage.clear())

const NOW = new Date(2026, 11, 9, 9, 0)
const KEY = 'planner:routineFold'

/** 「家のこと」（ルーチン目標 2・期日目標 1）と、「旅行」（期日目標だけ） */
function sample(): { data: PlannerData; home: string; trip: string } {
  let d: PlannerData = { tasks: [], habits: [], projects: [] }
  const home = newProject(d, { name: '家のこと', color: 'green' }, NOW)
  d = applyChanges(d, { projects: [home] })
  const trip = newProject(d, { name: '旅行', color: 'blue' }, NOW)
  d = applyChanges(d, { projects: [trip] })
  d = applyChanges(d, { habits: [newHabit(d, { title: '水やり', period: 'day', projectId: home.id }, NOW)] })
  d = applyChanges(d, { habits: [newHabit(d, { title: '家計簿', period: 'month', projectId: home.id }, NOW)] })
  d = applyChanges(d, { tasks: [newTask(d, { title: '大そうじ', horizon: 'pool', priority: 'C', projectId: home.id }, NOW)] })
  d = applyChanges(d, { tasks: [newTask(d, { title: '宿を取る', horizon: 'pool', priority: 'C', projectId: trip.id }, NOW)] })
  return { data: d, home: home.id, trip: trip.id }
}

const card = (name: string) => within(screen.getByRole('region', { name }))
const fold = (name: string) => card(name).getByRole('button', { name: new RegExp(`^${name}のルーチン目標`) })
/** ルーチン目標の無いプロジェクトの「＋ ルーチン目標を足す」 */
const addEntry = (name: string) => card(name).getByRole('button', { name: `${name}にルーチン目標を足す（足す欄を開く）` })

describe('プロジェクトのカード: ルーチン目標が上・期日目標が下（時間軸の列と同じ並び）', () => {
  it('見出しは「ルーチン目標」「期日目標」の順。ルーチン目標の行は、期日目標の行より上', () => {
    render(<Projects data={sample().data} now={NOW} onChange={() => {}} />)
    const titles = [...screen.getByRole('region', { name: '家のこと' }).querySelectorAll('.pl-block-title')].map((h) => h.textContent)
    expect(titles).toEqual(['ルーチン目標', '期日目標'])
    const routine = card('家のこと').getByRole('checkbox', { name: '「水やり」をチェック' })
    const goal = card('家のこと').getByText('大そうじ')
    expect(routine.compareDocumentPosition(goal) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy()
  })
})

describe('ルーチン目標を、たたむ・開く', () => {
  it('ルーチン目標のあるプロジェクトは、はじめは開いている。見出しを押すと、たたんで数だけ（期日目標は、そのまま）', () => {
    render(<Projects data={sample().data} now={NOW} onChange={() => {}} />)
    expect(fold('家のこと').getAttribute('aria-expanded')).toBe('true')
    fireEvent.click(fold('家のこと'))
    expect(fold('家のこと').getAttribute('aria-expanded')).toBe('false')
    expect(fold('家のこと').textContent).toBe('ルーチン目標（2）')
    expect(card('家のこと').queryByRole('checkbox', { name: '「水やり」をチェック' })).toBeNull()
    expect(card('家のこと').queryByLabelText('家のことのルーチン目標を足す')).toBeNull()
    expect(card('家のこと').getByText('大そうじ')).toBeTruthy()
    // もう一度押すと、開く
    fireEvent.click(fold('家のこと'))
    expect(card('家のこと').getByRole('checkbox', { name: '「水やり」をチェック' })).toBeTruthy()
  })

  it('ルーチン目標の無いプロジェクトは、はじめは「＋ ルーチン目標を足す」の 1 行だけ。押すと、足す欄が開いて、そこにカーソルが入る', () => {
    render(<Projects data={sample().data} now={NOW} onChange={() => {}} />)
    expect(addEntry('旅行').getAttribute('aria-expanded')).toBe('false')
    expect(addEntry('旅行').textContent).toBe('ルーチン目標を足す')
    expect(card('旅行').queryByLabelText('旅行のルーチン目標を足す')).toBeNull()
    expect(card('旅行').getByText('宿を取る')).toBeTruthy()
    fireEvent.click(addEntry('旅行'))
    const input = card('旅行').getByLabelText('旅行のルーチン目標を足す')
    expect(document.activeElement).toBe(input)
    // 開いたあとは、ふつうの見出し（押すと、たたんで、また「＋ ルーチン目標を足す」）
    expect(fold('旅行').getAttribute('aria-expanded')).toBe('true')
    fireEvent.click(fold('旅行'))
    expect(addEntry('旅行')).toBeTruthy()
  })

  it('すっきり表示でも、ルーチン目標の見出し（たたむ・開く・足す）は出す（消す決まりから外す印 pl-block-title-fold）', () => {
    render(<Projects data={sample().data} now={NOW} simple onChange={() => {}} />)
    expect(fold('家のこと').closest('h3')!.classList.contains('pl-block-title-fold')).toBe(true)
    expect(addEntry('旅行').closest('h3')!.classList.contains('pl-block-title-fold')).toBe(true)
    // 「期日目標」の見出しは、説明の文字なので、消す側のまま
    const goalsTitle = [...screen.getByRole('region', { name: '家のこと' }).querySelectorAll('.pl-block-title')].find((h) => h.textContent === '期日目標')!
    expect(goalsTitle.classList.contains('pl-block-title-fold')).toBe(false)
  })

  it('たたんだ・開いたは、プロジェクトごとに、この端末に覚えておく（開き直しても同じ）', () => {
    const { data, home, trip } = sample()
    const first = render(<Projects data={data} now={NOW} onChange={() => {}} />)
    fireEvent.click(fold('家のこと'))
    fireEvent.click(addEntry('旅行'))
    expect(JSON.parse(localStorage.getItem(KEY)!)).toEqual({ [home]: 'folded', [trip]: 'open' })
    first.unmount()
    render(<Projects data={data} now={NOW} onChange={() => {}} />)
    expect(fold('家のこと').getAttribute('aria-expanded')).toBe('false')
    expect(fold('旅行').getAttribute('aria-expanded')).toBe('true')
  })

  it('覚えている値がこわれていても、止まらない。消したプロジェクトの分は、次に書くときに捨てる', () => {
    const { data, home } = sample()
    localStorage.setItem(KEY, '{こわれた')
    const first = render(<Projects data={data} now={NOW} onChange={() => {}} />)
    expect(fold('家のこと').getAttribute('aria-expanded')).toBe('true')
    first.unmount()
    localStorage.setItem(KEY, JSON.stringify({ gone: 'folded', [home]: 'へん' }))
    render(<Projects data={data} now={NOW} onChange={() => {}} />)
    expect(fold('家のこと').getAttribute('aria-expanded')).toBe('true')
    fireEvent.click(fold('家のこと'))
    expect(JSON.parse(localStorage.getItem(KEY)!)).toEqual({ [home]: 'folded' })
  })
})

describe('画面の上の「ルーチンをたたむ」「ルーチンを開く」（まとめて）', () => {
  it('どれかが開いていれば「ルーチンをたたむ」: どのプロジェクトも、たたむ。次は「ルーチンを開く」: ルーチン目標のあるものを開く', () => {
    const { data, home, trip } = sample()
    render(<Projects data={data} now={NOW} onChange={() => {}} />)
    fireEvent.click(addEntry('旅行')) // 無いものを、開いておく
    fireEvent.click(screen.getByRole('button', { name: 'ルーチンをたたむ' }))
    expect(fold('家のこと').getAttribute('aria-expanded')).toBe('false')
    expect(addEntry('旅行')).toBeTruthy()
    expect(JSON.parse(localStorage.getItem(KEY)!)).toEqual({ [home]: 'folded', [trip]: 'folded' })
    fireEvent.click(screen.getByRole('button', { name: 'ルーチンを開く' }))
    expect(fold('家のこと').getAttribute('aria-expanded')).toBe('true')
    // ルーチン目標の無いものは、たたんだまま（決めていない形に戻す）
    expect(addEntry('旅行')).toBeTruthy()
    expect(JSON.parse(localStorage.getItem(KEY)!)).toEqual({ [home]: 'open' })
    expect(screen.getByRole('button', { name: 'ルーチンをたたむ' })).toBeTruthy()
  })

  it('ルーチン目標のあるプロジェクトが 1 つも無ければ、出さない', () => {
    let d: PlannerData = { tasks: [], habits: [], projects: [] }
    d = applyChanges(d, { projects: [newProject(d, { name: '旅行', color: 'blue' }, NOW)] })
    render(<Projects data={d} now={NOW} onChange={() => {}} />)
    expect(screen.queryByRole('button', { name: /ルーチンを(たたむ|開く)/ })).toBeNull()
  })
})

describe('「今日」を目立たせているとき', () => {
  it('たたんだ中に、今日のものがあれば、見出しの横に「今日 あと 1」', () => {
    localStorage.setItem('planner:projectsToday', '1')
    render(<Projects data={sample().data} now={NOW} onChange={() => {}} />)
    fireEvent.click(fold('家のこと'))
    const title = fold('家のこと').closest('.pl-block-title')!
    expect(title.querySelector('.pl-today-badge')?.textContent).toBe('今日 あと 1')
  })
})

describe('期日目標を足す行の、左の ＋', () => {
  const mark = (name: string) => screen.getByRole('region', { name }).querySelector('.pl-goal-add-mark') as HTMLButtonElement

  it('名前がまだなら、押すと、名前の欄にカーソルが入る', () => {
    render(<Projects data={sample().data} now={NOW} onChange={() => {}} />)
    fireEvent.click(mark('旅行'))
    expect(document.activeElement).toBe(card('旅行').getByLabelText('旅行の期日目標を足す'))
  })

  it('名前を書いてあれば、押すと、足す', () => {
    let latest: Changes | undefined
    render(<Projects data={sample().data} now={NOW} onChange={(c) => (latest = c)} />)
    fireEvent.change(card('旅行').getByLabelText('旅行の期日目標を足す'), { target: { value: '切符を買う' } })
    fireEvent.click(mark('旅行'))
    expect(latest?.tasks?.some((x) => x.title === '切符を買う')).toBe(true)
  })
})
