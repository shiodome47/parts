import { cleanup, fireEvent, render, screen, within } from '@testing-library/react'
import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest'
import { applyChanges, newProject, newTask, type PlannerData } from '../../core'
import { Projects } from '../../projects'
import { Dialog } from '../Dialog'
import { NoteDialog } from '../NoteDialog'

afterEach(cleanup)

beforeAll(() => {
  // jsdom には小窓を開く showModal が無いので、開いた印（open）を付けるだけのものを用意する
  const proto = HTMLDialogElement.prototype
  if (!proto.showModal) proto.showModal = function (this: HTMLDialogElement) { this.setAttribute('open', '') }
  if (!proto.close) proto.close = function (this: HTMLDialogElement) { this.removeAttribute('open') }
})

/** 外側（小窓そのもの＝うしろの暗いところ）を押す */
function pressOutside(dialog: HTMLElement) {
  fireEvent.pointerDown(dialog)
  fireEvent.mouseDown(dialog)
  fireEvent.click(dialog)
}

describe('小窓を外側で閉じる', () => {
  it('外側で押し始めて、外側で離したら閉じる', () => {
    const onClose = vi.fn()
    render(
      <Dialog open onClose={onClose} title="メモ">
        <textarea aria-label="本文" />
      </Dialog>,
    )
    pressOutside(screen.getByRole('dialog'))
    expect(onClose).toHaveBeenCalledTimes(1)
  })

  it('中で押し始めて、外で離しても閉じない（文字をドラッグで選んで、マウスが外に出たとき）', () => {
    const onClose = vi.fn()
    render(
      <Dialog open onClose={onClose} title="メモ">
        <textarea aria-label="本文" />
      </Dialog>,
    )
    const dialog = screen.getByRole('dialog')
    const text = screen.getByLabelText('本文')
    fireEvent.pointerDown(text)
    fireEvent.mouseDown(text)
    // ブラウザは、押し始めた所（本文）と離した所（外側）の共通の親＝小窓そのものに、クリックを届ける
    fireEvent.click(dialog)
    expect(onClose).not.toHaveBeenCalled()
    // そのあと、あらためて外側を押せば閉じる
    pressOutside(dialog)
    expect(onClose).toHaveBeenCalledTimes(1)
  })

  it('guard の間は、外側・Esc では閉じず、知らせる。× では閉じる', () => {
    const onClose = vi.fn()
    const onGuarded = vi.fn()
    render(
      <Dialog open onClose={onClose} title="メモ" guard onGuarded={onGuarded}>
        <textarea aria-label="本文" />
      </Dialog>,
    )
    const dialog = screen.getByRole('dialog')
    pressOutside(dialog)
    fireEvent(dialog, new Event('cancel', { cancelable: true }))
    expect(onClose).not.toHaveBeenCalled()
    expect(onGuarded).toHaveBeenCalledTimes(2)
    fireEvent.click(screen.getByRole('button', { name: '閉じる' }))
    expect(onClose).toHaveBeenCalledTimes(1)
  })
})

describe('メモの小窓', () => {
  function open(note: string) {
    const onClose = vi.fn()
    const onSave = vi.fn()
    render(<NoteDialog open title="使用教材" note={note} onClose={onClose} onSave={onSave} />)
    return { onClose, onSave, dialog: screen.getByRole('dialog') }
  }

  it('書きかけがある間は、外側を押しても・Esc でも閉じず、「書きかけがあります」と出す', () => {
    const { onClose, dialog } = open('1. ALL IN ONE')
    fireEvent.click(within(dialog).getByRole('button', { name: '書き換える' }))
    const text = within(dialog).getByLabelText('「使用教材」のメモ') as HTMLTextAreaElement
    fireEvent.change(text, { target: { value: '1. ALL IN ONE\n2. 金の文法' } })
    pressOutside(dialog)
    expect(onClose).not.toHaveBeenCalled()
    expect(within(dialog).getByRole('status').textContent).toMatch(/書きかけがあります/)
    fireEvent(dialog, new Event('cancel', { cancelable: true }))
    expect(onClose).not.toHaveBeenCalled()
    // 書いたものは残っている
    expect(text.value).toBe('1. ALL IN ONE\n2. 金の文法')
  })

  it('書き換えていなければ（読んでいるだけ・開いただけ）、外側で閉じる', () => {
    const { onClose, dialog } = open('1. ALL IN ONE')
    fireEvent.click(within(dialog).getByRole('button', { name: '書き換える' }))
    pressOutside(dialog)
    expect(onClose).toHaveBeenCalledTimes(1)
  })

  it('「やめる」で、書きかけを捨てて読む画面に戻れる', () => {
    const { onClose, dialog } = open('1. ALL IN ONE')
    fireEvent.click(within(dialog).getByRole('button', { name: '書き換える' }))
    fireEvent.change(within(dialog).getByLabelText('「使用教材」のメモ'), { target: { value: 'x' } })
    fireEvent.click(within(dialog).getByRole('button', { name: 'やめる' }))
    expect(onClose).not.toHaveBeenCalled()
    expect(within(dialog).getByText('1. ALL IN ONE')).toBeTruthy()
    // 書きかけが無くなったので、外側で閉じられる
    pressOutside(dialog)
    expect(onClose).toHaveBeenCalledTimes(1)
  })
})

describe('書き換えの途中で、画面が描き直されても（時刻が進む・ほかの項目が変わる）', () => {
  it('プロジェクトのメモの小窓は開いたままで、書きかけも残る', async () => {
    const NOW = new Date(2026, 11, 1, 9, 0)
    let d: PlannerData = { tasks: [], habits: [], projects: [] }
    const p = newProject(d, { name: '英語', color: 'blue' }, NOW)
    d = applyChanges(d, { projects: [p] })
    d = applyChanges(d, { tasks: [{ ...newTask(d, { title: '使用教材', horizon: 'pool', priority: 'C', projectId: p.id }, NOW), note: '1. ALL IN ONE' }] })
    const { rerender } = render(<Projects data={d} now={NOW} onChange={() => {}} />)
    fireEvent.click(screen.getByText('使用教材'))
    const dialog = await screen.findByRole('dialog', { name: '使用教材' })
    fireEvent.click(within(dialog).getByRole('button', { name: '書き換える' }))
    fireEvent.change(within(dialog).getByLabelText('「使用教材」のメモ'), { target: { value: '書きかけ' } })
    // 1 分たって時刻が進み、ほかの目標が足された（同期で届いた、など）
    const later = new Date(2026, 11, 1, 9, 1)
    const d2 = applyChanges(d, { tasks: [newTask(d, { title: '金の文法', horizon: 'pool', priority: 'C', projectId: p.id }, later)] })
    rerender(<Projects data={d2} now={later} onChange={() => {}} />)
    expect((within(dialog).getByLabelText('「使用教材」のメモ') as HTMLTextAreaElement).value).toBe('書きかけ')
    expect(dialog.hasAttribute('open')).toBe(true)
  })
})
