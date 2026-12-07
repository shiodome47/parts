import { createContext, useContext, useEffect, useState, type ReactNode } from 'react'

/** 画面の下に、しばらく出す知らせ（undo があれば「取り消す」のボタンも出す） */
export interface Notice {
  text: string
  /** 取り消す（押すと、知らせは消える） */
  undo?: () => void
}

const NoticeContext = createContext<(notice: Notice | null) => void>(() => {})

/** 知らせを出す・消す（null で消す）。<Timeline>・<Projects> の中で使う */
export function useNotice(): (notice: Notice | null) => void {
  return useContext(NoticeContext)
}

/**
 * 知らせを出す場所（画面の外枠 PlannerRoot に 1 つ置く）。
 * 知らせは、しばらくすると消える（「取り消す」があるものは、少し長く出す）
 */
export function NoticeHost({ children }: { children: ReactNode }) {
  const [notice, setNotice] = useState<Notice | null>(null)
  useEffect(() => {
    if (!notice) return
    const timer = setTimeout(() => setNotice(null), notice.undo ? 12000 : 6000)
    return () => clearTimeout(timer)
  }, [notice])
  return (
    <NoticeContext.Provider value={setNotice}>
      {children}
      {notice && (
        <div className="pl-board-notice" role="status">
          <span>{notice.text}</span>
          {notice.undo && (
            <button
              type="button"
              className="pl-button pl-notice-undo"
              onClick={() => {
                notice.undo?.()
                setNotice(null)
              }}
            >
              取り消す
            </button>
          )}
        </div>
      )}
    </NoticeContext.Provider>
  )
}
