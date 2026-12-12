import { cleanup, fireEvent, render, screen, within } from '@testing-library/react'
import { useState } from 'react'
import { afterEach, beforeAll, describe, expect, it } from 'vitest'
import { applyChanges, newHabit, newProject, type PlannerData } from '../../core'
import { Timeline } from '../index'
import { Projects } from '../../projects'

afterEach(cleanup)

beforeAll(() => {
  const proto = HTMLDialogElement.prototype
  if (!proto.showModal) proto.showModal = function (this: HTMLDialogElement) { this.setAttribute('open', '') }
  if (!proto.close) proto.close = function (this: HTMLDialogElement) { this.removeAttribute('open') }
})

const NOW = new Date(2026, 11, 12, 9, 0)

function sample(): PlannerData {
  let d: PlannerData = { tasks: [], habits: [], projects: [] }
  const yoga = newProject(d, { name: 'ヨガ', color: 'yellow' }, NOW)
  d = applyChanges(d, { projects: [yoga] })
  d = applyChanges(d, { habits: [newHabit(d, { title: 'ヴァジュラサットバ21回', period: 'day', projectId: yoga.id }, NOW)] })
  return d
}

/** 変更を手元に当てながら描く（本物のアプリと同じ） */
function Live({ screen: which }: { screen: 'timeline' | 'projects' }) {
  const [data, setData] = useState(sample)
  const onChange = (c: Parameters<typeof applyChanges>[1]) => setData((d) => applyChanges(d, c))
  return which === 'timeline' ? <Timeline data={data} now={NOW} onChange={onChange} /> : <Projects data={data} now={NOW} onChange={onChange} />
}

const NAME = 'ヴァジュラサットバ21回'

function startCounting(target?: string) {
  fireEvent.click(screen.getAllByRole('button', { name: `「${NAME}」の操作` })[0])
  fireEvent.click(screen.getByRole('menuitem', { name: '回数を数える…' }))
  const dialog = within(screen.getByRole('dialog'))
  const input = dialog.getByRole('spinbutton', { name: 'めざす回数' }) as HTMLInputElement
  // 名前の「21回」から、めざす回数の目安が入っている
  expect(input.value).toBe('21')
  if (target) fireEvent.change(input, { target: { value: target } })
  fireEvent.click(dialog.getByRole('button', { name: '決める' }))
}
const plus = () => screen.getByRole('button', { name: new RegExp(`「${NAME}」を 1 回数える`) })
const box = () => screen.getAllByRole('checkbox', { name: new RegExp(NAME) })[0]

describe('ルーチンの回数を数える', () => {
  for (const which of ['timeline', 'projects'] as const) {
    it(`${which === 'timeline' ? '時間軸' : 'プロジェクトの画面'}: … →「回数を数える…」で、行に「0/21 回 ＋1」。＋1 で数え、届くとチェックが付く`, () => {
      render(<Live screen={which} />)
      startCounting()
      expect(screen.getByText('0/21 回')).toBeTruthy()
      fireEvent.click(plus())
      expect(screen.getByText('1/21 回')).toBeTruthy()
      // めざす回数を 2 に直して、もう 1 回
      fireEvent.click(screen.getAllByRole('button', { name: `「${NAME}」の操作` })[0])
      fireEvent.click(screen.getByRole('menuitem', { name: '回数を変える…' }))
      fireEvent.change(within(screen.getByRole('dialog')).getByRole('spinbutton', { name: 'めざす回数' }), { target: { value: '2' } })
      fireEvent.click(within(screen.getByRole('dialog')).getByRole('button', { name: '決める' }))
      expect(box().getAttribute('aria-checked')).toBe('false')
      fireEvent.click(plus())
      expect(screen.getByText('2/2 回')).toBeTruthy()
      expect(box().getAttribute('aria-checked')).toBe('true')
      // 届いて済みになったら、＋1 は出さない
      expect(screen.queryByRole('button', { name: new RegExp(`「${NAME}」を 1 回数える`) })).toBeNull()
    })
  }

  it('「1 回へらす」と、「回数を数えるのをやめる」', () => {
    render(<Live screen="timeline" />)
    startCounting()
    fireEvent.click(plus())
    fireEvent.click(screen.getAllByRole('button', { name: `「${NAME}」の操作` })[0])
    fireEvent.click(screen.getByRole('menuitem', { name: '1 回へらす' }))
    expect(screen.getByText('0/21 回')).toBeTruthy()
    fireEvent.click(screen.getAllByRole('button', { name: `「${NAME}」の操作` })[0])
    fireEvent.click(screen.getByRole('menuitem', { name: '回数を変える…' }))
    fireEvent.click(within(screen.getByRole('dialog')).getByRole('button', { name: '回数を数えるのをやめる' }))
    expect(screen.queryByText('0/21 回')).toBeNull()
  })
})
