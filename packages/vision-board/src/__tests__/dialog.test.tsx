import { cleanup, fireEvent, render, screen } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { Dialog } from '../Dialog'

afterEach(cleanup)

// jsdom には小窓を開く showModal が無いので、開いた印（open）を付けるだけのものを用意する
HTMLDialogElement.prototype.showModal ??= function (this: HTMLDialogElement) {
  this.setAttribute('open', '')
}
HTMLDialogElement.prototype.close ??= function (this: HTMLDialogElement) {
  this.removeAttribute('open')
}

describe('小窓を外側で閉じる', () => {
  it('外側で押し始めて、外側で離したら閉じる', () => {
    const onClose = vi.fn()
    render(
      <Dialog open onClose={onClose} title="言葉を貼る">
        <textarea aria-label="貼る言葉" />
      </Dialog>,
    )
    const dialog = screen.getByRole('dialog')
    fireEvent.pointerDown(dialog)
    fireEvent.click(dialog)
    expect(onClose).toHaveBeenCalledTimes(1)
  })

  it('中で押し始めて、外で離しても閉じない（文字をドラッグで選んで、マウスが外に出たとき）', () => {
    const onClose = vi.fn()
    render(
      <Dialog open onClose={onClose} title="言葉を貼る">
        <textarea aria-label="貼る言葉" />
      </Dialog>,
    )
    fireEvent.pointerDown(screen.getByLabelText('貼る言葉'))
    // ブラウザは、押し始めた所と離した所の共通の親＝小窓そのものに、クリックを届ける
    fireEvent.click(screen.getByRole('dialog'))
    expect(onClose).not.toHaveBeenCalled()
  })
})
