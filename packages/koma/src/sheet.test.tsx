import { expect, it, vi } from 'vitest'
import { render, fireEvent, screen, waitFor } from '@testing-library/react'
import { createKoma, makeOutline, completionPace, sheetRows } from './core.js'
import { KomaSheet } from './KomaSheet.js'

const today = '2027-01-02'
const k = createKoma({
  start: '2027-01-01',
  end: '2027-01-04',
  daily: 2,
  capacity: 2,
  subjects: [
    { id: 'a', title: '読解', total: 4 },
    { id: 'b', title: '音読', total: 4 },
  ],
})
const state = { entries: [{ id: 'old', day: '2027-01-01', subject: 'a' }] }
const p = k.plan(state, today)
const plan = {
  ...p,
  outlines: Object.fromEntries(
    p.rows.map((row) => [
      row.id,
      makeOutline({
        total: row.total,
        entries: p.entries.filter((e) => e.subject === row.id),
        suggestions: ['a', 'b'],
      }),
    ]),
  ),
}
const forecast = k.forecast(state, today)
it('places real days and projected days without losing undated positions', () => {
  const all = sheetRows(plan, forecast, 'date')
  expect(new Set(all.map((c) => c.id)).size).toBe(8)
  expect(all[0].day).toBe('2027-01-01')
  expect(all.filter((c) => c.day === today)).toHaveLength(2)
  expect(all.filter((c) => !c.day)).toHaveLength(1)
  expect(all.filter((c) => c.entry)).toHaveLength(1)
})
it('counts calendar days, ignores future dates and stops on completion', () => {
  const input = { start: '2027-01-01', today, target: 5, planned: '2027-01-08' }
  expect(completionPace({ ...input, days: ['2027-01-01', '2027-01-09'] })).toMatchObject({
    done: 1,
    span: 2,
    expected: '2027-01-10',
  })
  expect(completionPace({ ...input, days: [] }).expected).toBeNull()
  expect(completionPace({ ...input, days: Array(6).fill(today) }).achieved).toBe(today)
})
it('keeps blank edits independent from history and surfaces failed saves', async () => {
  const save = vi.fn().mockRejectedValue(new Error('conflict'))
  render(<KomaSheet plan={plan} forecast={forecast} onSave={save} />)
  const input = screen.getByLabelText('読解 1コマ目の内容')
  fireEvent.focus(input)
  fireEvent.change(input, { target: { value: '' } })
  fireEvent.blur(input)
  await waitFor(() => expect(screen.getByRole('alert')).toBeTruthy())
  expect(save.mock.calls[0][1]).toEqual({ number: 1, previous: 'a', text: '' })
  expect(state.entries).toHaveLength(1)
})
