import { X } from 'lucide-react'
import { useEffect, useRef, type ReactNode } from 'react'

const stop = (e: { stopPropagation: () => void }) => e.stopPropagation()

/**
 * 画面の手前に出す小窓（Esc・外側を押すと閉じる）。
 *
 * 外側で閉じるのは、外側で押し始めて、外側で離したときだけ。小窓の中で押し始めて外で離したとき
 * （文字をドラッグで選んでいて、指・マウスが小窓の外に出たとき）は閉じない。
 * 前は、書き換えの途中で文字を選ぶと小窓が閉じて、書きかけが消えていた
 */
export function Dialog({
  open,
  onClose,
  title,
  children,
  dismissible = true,
  guard = false,
  onGuarded,
  wide = false,
}: {
  open: boolean
  onClose: () => void
  title: string
  children: ReactNode
  /** false のときは、Esc や外側では閉じない（選んでもらう必要があるとき） */
  dismissible?: boolean
  /**
   * true の間は、Esc や外側では閉じない（書きかけがあるとき。うっかり閉じて消さないように）。
   * × のボタンと、中のボタン（保存・やめる）では閉じられる
   */
  guard?: boolean
  /** guard のために、閉じるのを止めたとき（「書きかけがあります」と知らせるのに使う） */
  onGuarded?: () => void
  /** 画像などを大きく見せるとき */
  wide?: boolean
}) {
  const ref = useRef<HTMLDialogElement>(null)
  /** 外側（うしろの暗いところ）で押し始めたか */
  const pressedOutside = useRef(false)
  /** 開く直前にフォーカスのあったところ（… のボタン など）。閉じたら、そこへ戻す */
  const opener = useRef<HTMLElement | null>(null)
  const wasOpen = useRef(false)
  if (open && !wasOpen.current && typeof document !== 'undefined') opener.current = document.activeElement as HTMLElement | null
  wasOpen.current = open
  /** 開く前のところへ、フォーカスを戻す（閉じたあと、フォーカスが行き場をなくしているときだけ） */
  const focusBack = () => {
    const back = opener.current
    const at = document.activeElement
    if (back?.isConnected && (!at || at === document.body || !!ref.current?.contains(at))) back.focus?.()
  }
  useEffect(() => {
    const d = ref.current
    if (!d) return
    if (open && !d.open) {
      d.showModal?.()
      // showModal は、最初のボタン（見出しの「閉じる」）へフォーカスを移すので、そのままだと、Enter で、すぐ閉じてしまう。
      // 中に「はじめからカーソルを持つ欄」（data-autofocus）があれば、そこへ。無ければ、小窓そのものに置く
      ;(d.querySelector<HTMLElement>('[data-autofocus]') ?? d).focus?.()
    }
    if (!open && d.open) {
      d.close?.()
      focusBack()
      opener.current = null
    }
  }, [open])
  // 小窓ごと取り外されたときも、開く前のところ（… のボタン など）へフォーカスを戻す（キーボードで、続けて操作できるように）
  useEffect(() => {
    const d = ref.current
    return () => {
      // まだ画面にあるなら、取り外されていない（開発のときの、確かめのための付け外し）
      if (d?.isConnected) return
      focusBack()
    }
  }, [])

  /** Esc・外側で閉じようとしたとき */
  const dismiss = () => {
    if (!dismissible) return
    if (guard) onGuarded?.()
    else onClose()
  }
  // 小窓は、並べ替えられる行（メモつきの習慣など）の中に置かれることがある。
  // 小窓の中での押す・ドラッグ・キー操作が外の行に届くと、行をつかんで動かしてしまうので、ここで止める
  const press = (e: { stopPropagation: () => void; target: EventTarget | null; currentTarget: EventTarget | null }) => {
    e.stopPropagation()
    pressedOutside.current = e.target === e.currentTarget
  }

  return (
    <dialog
      ref={ref}
      className={wide ? 'pl-dialog pl-dialog-wide' : 'pl-dialog'}
      aria-label={title}
      tabIndex={-1}
      onCancel={(e) => {
        e.preventDefault()
        dismiss()
      }}
      // Esc を続けて押すと、ブラウザが onCancel を通さずに小窓を閉じることがある。
      // 開いているはずなのに閉じられたら、閉じてよいときは閉じたことにし、止めているときは開き直す
      onClose={() => {
        if (!open) return
        if (dismissible && !guard) onClose()
        else ref.current?.showModal?.()
      }}
      onClick={(e) => {
        e.stopPropagation()
        // クリックは、押し始めた所と離した所の共通の親に届く。中で押して外で離すと、小窓そのものに届くので、
        // 「外側で押し始めた」ときだけ、外側を押したことにする
        const outside = pressedOutside.current && e.target === e.currentTarget
        pressedOutside.current = false
        if (outside) dismiss()
      }}
      onPointerDown={press}
      onMouseDown={press}
      onTouchStart={stop}
      onKeyDown={stop}
      onDoubleClick={stop}
    >
      {open && (
        <div className="pl-dialog-body">
          <header className="pl-dialog-header">
            <h2>{title}</h2>
            {dismissible && (
              <button type="button" className="pl-icon-button" onClick={onClose} aria-label="閉じる">
                <X aria-hidden="true" />
              </button>
            )}
          </header>
          {children}
        </div>
      )}
    </dialog>
  )
}
