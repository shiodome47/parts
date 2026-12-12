import { useState, type CSSProperties, type ReactNode } from 'react'
import { addHabitRep, habitRepsOn, isRolling, setHabitReps, type Changes, type Habit, type PlannerData } from '../core'
import type { MenuItem } from './Menu'
import type { PlannerStore } from './types'
import { Dialog } from './Dialog'

type Apply = (c: Parameters<PlannerStore['apply']>[0]) => void

/**
 * 回数を数えるルーチン（ヴァジュラサットバ 21 回 など）。
 * - 行の名前の下に「12/21 回 ＋1」。やりながら ＋1 で数える。めざす回数に届くと、チェックが付く
 * - 数は期間ごと（毎日なら日ごと、毎週なら週ごと）に 0 から。数えた日は記録に残る（repsOn）
 * - … から「回数を数える…」「回数を変える…」「1 回へらす」
 */

/** 行に出す回数と ＋1（回数を数えるルーチンでなければ何も出さない） */
export function RepsControl({
  habit,
  data,
  day,
  checked,
  check,
  apply,
}: {
  habit: Habit
  data: PlannerData
  /** 行に出している期間の日（「その日」で出している前の期間の分なら、その日） */
  day: Date
  /** その行が済みか */
  checked: boolean
  /** その行のチェックを付ける変更（めざす回数に届いたとき、まだなら一緒に付ける） */
  check: (data: PlannerData, habit: Habit) => Changes
  apply: Apply
}) {
  if (!habit.reps) return null
  const target = habit.reps.target
  const done = habitRepsOn(habit, day)
  const reached = done >= target
  const pct = Math.min(100, Math.round((done / target) * 100))
  return (
    <span className={`pl-count-control pl-reps${reached ? ' pl-count-finished' : ''}`}>
      <span className="pl-count-value" style={{ '--pl-count-pct': `${pct}%` } as CSSProperties} title={`${target} 回のうち ${done} 回`}>
        {done}/{target} 回
      </span>
      {/* 届いて済みになったら、もう数えない（数え直すときは … の「1 回へらす」か「回数を変える…」） */}
      {!(reached && checked) && (
        <button
          type="button"
          className="pl-count-plus"
          aria-label={`「${habit.title}」を 1 回数える（今 ${done}/${target} 回）`}
          onClick={() => apply(addHabitRep(data, habit, 1, day, new Date(), checked ? undefined : check))}
        >
          ＋1
        </button>
      )}
    </span>
  )
}

/** … に足す、回数のメニューと、その小窓 */
export function useRepsMenu(habit: Habit, data: PlannerData, day: Date, apply: Apply): { items: MenuItem[]; dialog: ReactNode } {
  const [editing, setEditing] = useState(false)
  const done = habitRepsOn(habit, day)
  const items: MenuItem[] = habit.reps
    ? [
        { label: '回数を変える…', onSelect: () => setEditing(true) },
        ...(done > 0 ? [{ label: '1 回へらす', onSelect: () => apply(addHabitRep(data, habit, -1, day, new Date())) }] : []),
      ]
    : [{ label: '回数を数える…', onSelect: () => setEditing(true) }]
  const dialog = editing ? (
    <RepsDialog
      habit={habit}
      done={done}
      onClose={() => setEditing(false)}
      onSave={(input) => {
        setEditing(false)
        apply({ habits: [setHabitReps(habit, input ? { ...input, day } : undefined, new Date())] })
      }}
    />
  ) : null
  return { items, dialog }
}

/** 名前の中の「21回」「21 回」から、めざす回数の目安を読む（無ければ空） */
export function repsFromTitle(title: string): string {
  const m = title.match(/(\d{1,4})\s*回/)
  return m ? String(Number(m[1])) : ''
}

/** 回数を数えるルーチンにする・変える小窓（めざす回数・今の回数）。やめることもできる */
function RepsDialog({
  habit,
  done,
  onClose,
  onSave,
}: {
  habit: Habit
  /** 今の期間に数えた回数 */
  done: number
  onClose: () => void
  onSave: (input: { target: number; done: number } | undefined) => void
}) {
  const editing = !!habit.reps
  const [target, setTarget] = useState(String(habit.reps?.target ?? repsFromTitle(habit.title)))
  const [now, setNow] = useState(String(done))
  const t = Number(target)
  const d = Number(now)
  const valid = target.trim() !== '' && Number.isFinite(t) && t >= 1 && Number.isFinite(d) && d >= 0
  return (
    <Dialog open onClose={onClose} title={editing ? `「${habit.title}」の回数を変える` : `「${habit.title}」の回数を数える`}>
      <form
        className="pl-stack"
        onSubmit={(e) => {
          e.preventDefault()
          if (valid) onSave({ target: t, done: d })
        }}
      >
        <p className="pl-note">
          行に「{Number.isFinite(d) ? d : 0}/{t >= 1 ? t : '◯'} 回」と ＋1 が出ます。やりながら ＋1 で数え、めざす回数に届くとチェックが付きます。回数は、
          {habit.period === 'day' || isRolling(habit) ? '毎日' : habit.period === 'week' ? '毎週' : habit.period === 'month' ? '毎月' : '毎年'} 0 から数え直します。
        </p>
        <div className="pl-count-fields">
          <label className="pl-count-field">
            <span>めざす回数</span>
            <input className="pl-input" type="number" inputMode="numeric" min={1} step={1} value={target} autoFocus data-autofocus="" onChange={(e) => setTarget(e.target.value)} />
          </label>
          <label className="pl-count-field">
            <span>今の回数</span>
            <input className="pl-input" type="number" inputMode="numeric" min={0} step={1} value={now} onChange={(e) => setNow(e.target.value)} />
          </label>
        </div>
        <div className="pl-row pl-row-end">
          {editing && (
            <button type="button" className="pl-button pl-button-danger pl-count-stop" onClick={() => onSave(undefined)}>
              回数を数えるのをやめる
            </button>
          )}
          <button type="button" className="pl-button" onClick={onClose}>
            やめる
          </button>
          <button type="submit" className="pl-button pl-button-primary" disabled={!valid}>
            決める
          </button>
        </div>
      </form>
    </Dialog>
  )
}
