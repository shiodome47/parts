import { cleanup, fireEvent, render, screen, within } from '@testing-library/react'
import { useState } from 'react'
import { afterEach, describe, expect, it } from 'vitest'
import type { Priority } from '../../core'
import { AddInput } from '../Rows'

afterEach(cleanup)

function Harness() {
  const [p, setP] = useState<Priority>('B')
  return <AddInput placeholder="やることを追加" label="やること" onAdd={() => {}} priority={p} onPriority={setP} />
}

describe('足す欄の優先度（A・B・C・D・P）', () => {
  it('Tab で止まるのは選んでいるものだけ。← → で選び直し、フォーカスも移る', () => {
    render(<Harness />)
    const group = screen.getByRole('radiogroup', { name: '優先度' })
    const radios = () => within(group).getAllByRole('radio')
    expect(radios().map((r) => r.tabIndex)).toEqual([-1, 0, -1, -1, -1])
    radios()[1].focus()
    fireEvent.keyDown(radios()[1], { key: 'ArrowRight' })
    expect(radios()[2].getAttribute('aria-checked')).toBe('true')
    expect(document.activeElement).toBe(radios()[2])
    // 端からは反対の端へ回る
    fireEvent.keyDown(radios()[2], { key: 'ArrowLeft' })
    fireEvent.keyDown(radios()[1], { key: 'ArrowLeft' })
    fireEvent.keyDown(radios()[0], { key: 'ArrowLeft' })
    expect(radios()[4].getAttribute('aria-checked')).toBe('true')
    expect(document.activeElement).toBe(radios()[4])
    fireEvent.keyDown(radios()[4], { key: 'ArrowDown' })
    expect(radios()[0].getAttribute('aria-checked')).toBe('true')
    expect(radios().map((r) => r.tabIndex)).toEqual([0, -1, -1, -1, -1])
  })

  it('押しても、書く欄からフォーカスを外さない（外れると並びが隠れて、押せない）', () => {
    render(<Harness />)
    const a = within(screen.getByRole('radiogroup', { name: '優先度' })).getAllByRole('radio')[0]
    // mousedown の既定の動き（フォーカスを移す）を止めている
    expect(fireEvent.mouseDown(a)).toBe(false)
  })
})
