import { act, cleanup, fireEvent, render, screen } from '@testing-library/react'
import { afterEach, describe, expect, it } from 'vitest'
import { applyChanges, dayKey, newHabit, newTask, type PlannerData } from '../../core'
import { Timeline } from '../index'

afterEach(cleanup)

/** 2026-12-02（水） */
const NOW = new Date(2026, 11, 2, 9, 0)

function sample(): PlannerData {
  let d: PlannerData = { tasks: [], habits: [], projects: [] }
  d = applyChanges(d, { tasks: [newTask(d, { title: '棚の整理', horizon: 'today', priority: 'B' }, NOW)] })
  d = applyChanges(d, { tasks: [newTask(d, { title: '振込', horizon: 'today', priority: 'B', due: dayKey(NOW) }, NOW)] })
  d = applyChanges(d, { habits: [newHabit(d, { title: '瞑想', period: 'day' }, NOW)] })
  return d
}

const zone = (list: string) => document.querySelector(`[data-drop-list="${list}"]`)!
const ok = (list: string) => zone(list).classList.contains('pl-drop-ok')

/** キーボードで行をつかむ（スペース） */
function pick(title: string) {
  const row = screen.getByText(title).closest('li')!
  row.focus()
  fireEvent.keyDown(row, { code: 'Space', key: ' ' })
}

/** やめる（Esc）。キーボードの合図は、つかんだ少しあとから受け付ける */
async function cancel() {
  await act(() => new Promise((r) => setTimeout(r, 0)))
  fireEvent.keyDown(document, { code: 'Escape', key: 'Escape' })
}

describe('列をまたぐドラッグ（時間軸）', () => {
  it('やること・習慣の欄は、どれも落とし先（明日・来週の欄も。一生の列に習慣の欄は無い）', () => {
    render(<Timeline data={sample()} now={NOW} onChange={() => {}} />)
    const lists = [...document.querySelectorAll('[data-drop-list]')].map((e) => e.getAttribute('data-drop-list'))
    expect(lists.sort()).toEqual(
      [
        'habits:day',
        'habits:month',
        'habits:week',
        'habits:year',
        'tasks:life',
        'tasks:month',
        'tasks:nextweek',
        'tasks:today',
        'tasks:tomorrow',
        'tasks:week',
        'tasks:year',
      ].sort(),
    )
  })

  it('やることをつかむと、ほかのやることの欄が全部「落とせる」になる（つかんだ欄・習慣の欄は、ならない）', async () => {
    render(<Timeline data={sample()} now={NOW} onChange={() => {}} />)
    expect(ok('tasks:week')).toBe(false)
    pick('棚の整理')
    for (const list of ['tasks:tomorrow', 'tasks:week', 'tasks:nextweek', 'tasks:month', 'tasks:year', 'tasks:life']) expect(ok(list)).toBe(true)
    expect(ok('tasks:today')).toBe(false)
    expect(ok('habits:week')).toBe(false)
    expect(document.querySelector('.pl-board')!.classList.contains('pl-board-dragging')).toBe(true)
    await cancel()
    expect(ok('tasks:week')).toBe(false)
    expect(document.querySelector('.pl-board')!.classList.contains('pl-board-dragging')).toBe(false)
  })

  it('日付のあるものは、日付より先の欄へは落とせない（今日が期日 → 明日だけ）', async () => {
    render(<Timeline data={sample()} now={NOW} onChange={() => {}} />)
    pick('振込')
    expect(ok('tasks:tomorrow')).toBe(true)
    for (const list of ['tasks:week', 'tasks:nextweek', 'tasks:month', 'tasks:year', 'tasks:life']) expect(ok(list)).toBe(false)
    await cancel()
  })

  it('習慣をつかむと、ほかの期間の習慣の欄が「落とせる」になる（やることの欄は、ならない）', async () => {
    render(<Timeline data={sample()} now={NOW} onChange={() => {}} />)
    pick('瞑想')
    for (const list of ['habits:week', 'habits:month', 'habits:year']) expect(ok(list)).toBe(true)
    expect(ok('habits:day')).toBe(false)
    expect(ok('tasks:week')).toBe(false)
    await cancel()
  })

  it('つかんでいる間、行の写し（番号と名前）が出る', async () => {
    render(<Timeline data={sample()} now={NOW} onChange={() => {}} />)
    expect(document.querySelector('.pl-drag-ghost')).toBeNull()
    pick('棚の整理')
    expect(document.querySelector('.pl-drag-ghost')!.textContent).toBe('B1棚の整理')
    await cancel()
    // 写しは、ドラッグの場（DragOverlay）が次の描き直しで片づける
    await act(() => new Promise((r) => setTimeout(r, 0)))
    expect(document.querySelector('.pl-drag-ghost')).toBeNull()
  })
})
