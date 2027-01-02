import { cleanup, render, screen, fireEvent, waitFor } from '@testing-library/react'
import { it, expect, vi, afterEach } from 'vitest'
import { KomaOutline, makeOutline, type KomaOutlineProps } from './index.js'
const row = (id: string, day = '2027-01-02') => ({ id, day })
const example = {
  total: 30,
  entries: [row('a'), row('b'), row('c')],
  suggestions: Array.from({ length: 30 }, (_, i) => '課題' + (i + 1)),
}
afterEach(cleanup)
it('numbers are stable, preserve blank overrides and accept fixed sessions with late prep', () => {
  const outline = makeOutline({ ...example, values: { 5: '' } })
  expect(outline.next?.number).toBe(4)
  expect(outline.rows[4].text).toBe('')
  expect(outline.rows[9].text).toBe('課題10')
  const fixed = { day: '2027-01-04', after: 7, count: 5 }
  const x = makeOutline({
    ...example,
    fixed,
    entries: [row('a'), row('b', fixed.day), row('b', fixed.day), row('c', '2027-01-05')],
  })
  expect(x.rows[7].entry?.id).toBe('b')
  expect(x.done).toBe(3)
  expect(x.next?.number).toBe(3)
  expect(makeOutline({ ...example, fixed, today: fixed.day }).next?.number).toBe(8)
  expect(makeOutline({ ...example, total: 2 }).next).toBeUndefined()
})
function open(save = vi.fn(), renderRowAction?: KomaOutlineProps['renderRowAction']) {
  HTMLDialogElement.prototype.showModal = function () {
    this.open = true
  }
  HTMLDialogElement.prototype.close = function () {
    this.open = false
  }
  render(
    <KomaOutline
      title="教材"
      outline={makeOutline(example)}
      onSave={save}
      renderRowAction={renderRowAction}
    />,
  )
  fireEvent.click(screen.getByRole('button', { name: '教材の30コマの内訳' }))
  return save
}
const cell = (i: number) => screen.getByLabelText(i + 'コマ目の内容') as HTMLTextAreaElement
it('compares any positions and saves only changed cells, including completed and blank rows', async () => {
  const save = open()
  expect(screen.getAllByRole('textbox')).toHaveLength(30)
  fireEvent.change(cell(1), { target: { value: 'やったこと' } })
  fireEvent.paste(cell(5), { clipboardData: { getData: () => '修正\n\n予定' } })
  expect(cell(10).value).toBe('課題10')
  expect(cell(6).value).toBe('')
  fireEvent.keyDown(cell(9), { key: 'Enter' })
  expect(document.activeElement).toBe(cell(10))
  fireEvent.click(screen.getByText('内訳を保存'))
  await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull())
  expect(save.mock.calls[0][0].map((x: { number: number }) => x.number)).toEqual([1, 5, 6, 7])
  expect(example.entries).toHaveLength(3)
})
it('retains draft on failure, confirms discard and prevents oversized pastes', async () => {
  const save = open(vi.fn().mockResolvedValue(false))
  fireEvent.paste(cell(30), { clipboardData: { getData: () => 'a\nb' } })
  expect(cell(30).value).toBe('課題30')
  fireEvent.change(cell(4), { target: { value: '途中' } })
  fireEvent.click(screen.getByText('内訳を保存'))
  await screen.findByRole('alert')
  expect(cell(4).value).toBe('途中')
  fireEvent.click(screen.getByLabelText('内訳を閉じる'))
  fireEvent.click(screen.getByText('破棄する'))
  expect(save).toHaveBeenCalledTimes(1)
})

it('lets the caller act on a completed entry without saving or resetting the draft', () => {
  const select = vi.fn()
  const save = open(vi.fn(), ({ entry, number }) =>
    entry ? (
      <button type="button" onClick={() => select(entry.id)}>
        {number}コマ目のメモ
      </button>
    ) : null,
  )
  expect(screen.getAllByRole('button', { name: /コマ目のメモ/ })).toHaveLength(3)
  fireEvent.change(cell(5), { target: { value: '下書き' } })
  fireEvent.click(screen.getByRole('button', { name: '2コマ目のメモ' }))
  expect(select).toHaveBeenCalledWith('b')
  expect(cell(5).value).toBe('下書き')
  expect(save).not.toHaveBeenCalled()
})
