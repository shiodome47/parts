import { skipHabit, undoChanges, unskipHabit, type Changes, type Habit, type PlannerData } from '../core'
import type { MenuItem } from './Menu'
import { useNotice } from './notice'

type Apply = (c: Changes) => void

/**
 * 今回は中止（臨時のお休み・開催中止など）の … の項目と、✕ を押したときの取り消し。
 * now は、画面の今（時間軸に渡している now）。day は、行に出している回の日（「その日」で出している前の期間の分・毎年の日付つきの、いまの回）。省略すると今日。
 * 中止にすると、下の知らせから取り消せる（✕ を押しても取り消せる）
 */
export function useSkipMenu(habit: Habit, data: PlannerData, apply: Apply, now: Date, day: Date | undefined, state: { checked: boolean; skipped: boolean }) {
  const notify = useNotice()
  const skip = () => {
    const changes = skipHabit(data, habit, day, now)
    if (!changes.habits) return
    apply(changes)
    notify({ text: `「${habit.title}」を、今回は中止にしました`, undo: () => apply(undoChanges(data, changes, new Date())) })
  }
  const unskip = () => apply(unskipHabit(habit, day, now))
  const items: MenuItem[] = state.skipped
    ? [{ label: '中止を取り消す', onSelect: unskip }]
    : state.checked
      ? []
      : [{ label: '今回は中止（お休み・開催中止）', onSelect: skip }]
  return { items, skip, unskip }
}
