import { useState } from 'react'
import { render, screen, fireEvent, cleanup } from '@testing-library/react'
import { afterEach, expect, it, vi } from 'vitest'
import { KomaBoard, KomaToday, createKoma, type State } from './index.js'

const start = '2027-12-31'
const planner = createKoma({
  start,
  end: '2028-01-07',
  daily: 2,
  capacity: 3,
  reserveDays: 1,
  subjects: [
    { id: 'a', title: '作図', total: 7 },
    { id: 'b', title: '配色', total: 7 },
  ],
})
function Sample({ today = start }) {
  const [state, save] = useState<State>({ entries: [] })
  return (
    <KomaBoard {...{ state, today, planner }} onChange={save} title="デザイン" makeId={() => 'example'} />
  )
}
const click = (name: string) => fireEvent.click(screen.getByRole('button', { name }))
afterEach(cleanup)
it('予定を見ても実績を増やさず、過去のメモと翌日の予定を分けて表示する', () => {
  const { rerender } = render(<Sample />)
  click('作図 を完了')
  click('作図 メモ')
  fireEvent.change(screen.getByLabelText('何をどれだけ進めた？'), { target: { value: '円を8個' } })
  click('保存')
  click('カレンダー')
  expect(screen.getByText('円を8個')).toBeTruthy()
  click('次の月')
  expect(screen.getByText('2028年1月')).toBeTruthy()
  expect(screen.getByText('1 / 14 コマ')).toBeTruthy()
  rerender(<Sample today="2028-01-01" />)
  click('前の月')
  expect(screen.getByText('12/31 の記録')).toBeTruthy()
  expect(screen.getByText('円を8個')).toBeTruthy()
  click('配分表')
  expect(screen.getByText('あと 13 コマ')).toBeTruthy()
})
it('メモのある完了取り消しには明示操作が必要', () => {
  render(<Sample />)
  click('作図 を完了')
  click('作図 メモ')
  fireEvent.change(screen.getByRole('textbox'), { target: { value: '直線' } })
  click('保存')
  click('作図 の完了を編集')
  expect(screen.getByText('1 / 14 コマ')).toBeTruthy()
  click('メモと完了を取り消す')
  expect(screen.getByText('0 / 14 コマ')).toBeTruthy()
})
it('入れ替えて、追加で2件記録し、保留を戻す', () => {
  render(<Sample />)
  click('作図 入替')
  click('配色')
  click('＋ コマを追加')
  fireEvent.change(screen.getByLabelText('コマ数'), { target: { value: '2' } })
  fireEvent.click(screen.getByLabelText('完了として記録する'))
  click('追加する')
  expect(screen.getByText('2 完了 / 予定 2')).toBeTruthy()
  click('予定を整理')
  fireEvent.click(screen.getAllByRole('checkbox')[0])
  click('決定')
  click('予定を整理 (1)')
  fireEvent.click(screen.getAllByRole('checkbox')[1])
  click('決定')
  expect(screen.getByText('予定を整理')).toBeTruthy()
})
it('保存は呼び出し側だけが担当し、日付が変わったら編集中の追加を破棄する', () => {
  const onChange = vi.fn()
  const props = { planner, today: start, state: { entries: [] }, onChange }
  const { rerender } = render(<KomaToday {...props} />)
  click('＋ コマを追加')
  rerender(<KomaToday {...props} today="2028-01-01" />)
  expect(screen.queryByText('追加する')).toBeNull()
  expect(onChange).not.toHaveBeenCalled()
  click('作図 を完了')
  expect(onChange).toHaveBeenCalledOnce()
  expect(props.state.entries).toEqual([])
})
it('配分表の設定で週とカレンダーの見出し・日付が一緒に切り替わる', () => {
  const { container } = render(<Sample />)
  click('配分表')
  const sel = screen.getByLabelText('週の始まり') as HTMLSelectElement
  expect(sel.value).toBe('monday')
  expect(screen.getByText(/第1週（12\/31〜1\/2/)).toBeTruthy()
  fireEvent.change(sel, { target: { value: 'sunday' } })
  expect(screen.getByText(/第1週（12\/31〜1\/1/)).toBeTruthy()
  click('カレンダー')
  expect(container.querySelector('.km-calendar small')?.textContent).toBe('日')
  click('配分表')
  fireEvent.change(screen.getByLabelText('週の始まり'), { target: { value: 'plan' } })
  expect(screen.getByText(/第1週（12\/31〜1\/6/)).toBeTruthy()
  click('カレンダー')
  expect(container.querySelector('.km-calendar small')?.textContent).toBe('金')
})
