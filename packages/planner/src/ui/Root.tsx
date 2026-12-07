import type { ReactNode } from 'react'
import { DisplayContext } from './display'
import { NoticeHost } from './notice'

export interface PlannerViewProps {
  /** 説明の文字を減らした「すっきり表示」 */
  simple?: boolean
  /** 明るさ。渡さなければ端末の設定に合わせる */
  theme?: 'light' | 'dark' | 'system'
  className?: string
}

/** 画面の外枠（見た目は .planner の中だけに効く） */
export function PlannerRoot({ simple = false, theme = 'system', className, children }: PlannerViewProps & { children: ReactNode }) {
  return (
    <DisplayContext.Provider value={{ simple }}>
      <div className={['planner', simple ? 'pl-simple' : '', className ?? ''].filter(Boolean).join(' ')} data-theme={theme}>
        {/* 下に出す知らせ（ドラッグで落とせなかったわけ・前の日に終えたことにした、など） */}
        <NoticeHost>{children}</NoticeHost>
      </div>
    </DisplayContext.Provider>
  )
}
