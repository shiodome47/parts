import { useState, type ReactNode } from 'react'
import { addDays, checkDayIn, dayKey, dueLabelWeekday, habitChecked, isRolling, periodKey, rollingLast, setDoneDay, setHabitCheckDay, undoChanges } from '../core'
import type { Changes, Habit, PlannerData, Task } from '../core'
import type { MenuItem } from './Menu'
import type { PlannerStore } from './types'
import { Dialog } from './Dialog'
import { useNotice } from './notice'

type Apply = (c: Parameters<PlannerStore['apply']>[0]) => void

/**
 * 終えた日・できた日を決める（チェックし忘れていたものを、前の日で付ける）。
 *
 * やること・期日目標（useDoneDayMenu）:
 * - 期日が過ぎているもの: … に「12/5（土）に終えた（期日の日）」（1 回で付く）
 * - … →「前の日に終えたことにする…」で、昨日・おととい・ほかの日を選ぶ小窓
 * - もう終えたものは「終えた日を変える…」
 *
 * 習慣・ルーチン目標（useCheckDayMenu）:
 * - 「その日」（毎月 1 日など）が過ぎているもの: … に「12/1（火）にできた（その日）」
 * - … →「前の日にできたことにする…」。もう済みのものは「チェックした日を変える…」
 *
 * 前の日にすると、今日の列からは消える（振り返りでは、その日に出る）ことがあるので、
 * 下に知らせを出し、「取り消す」で戻せるようにする
 */

/** YYYY-MM-DD を、その日の正午に（端末の時刻） */
function dateOf(key: string): Date | undefined {
  const [y, m, d] = key.split('-').map(Number)
  if (!y || !m || !d) return undefined
  const date = new Date(y, m - 1, d, 12)
  return dayKey(date) === key ? date : undefined
}

/** すぐ選べる日（同じ日は 1 つにまとめる。今日より先・skip の日は入れない） */
function quickDays(now: Date, skip: string | undefined, extra: { key?: string; name: string; first?: boolean }[]): { key: string; name: string }[] {
  const today = dayKey(now)
  const quick: { key: string; name: string }[] = []
  const add = (key: string | undefined, name: string) => {
    if (!key || key > today || key === skip) return
    const same = quick.find((q) => q.key === key)
    if (same) same.name += `・${name}`
    else quick.push({ key, name })
  }
  for (const e of extra.filter((x) => x.first)) add(e.key, e.name)
  add(dayKey(addDays(now, -1)), '昨日')
  add(dayKey(addDays(now, -2)), 'おととい')
  for (const e of extra.filter((x) => !x.first)) add(e.key, e.name)
  return quick
}

/** 変更を当てて、今日でない日にしたときは、下に知らせ（取り消せる）を出す */
function useApplyOnDay(data: PlannerData, apply: Apply, now: Date) {
  const notify = useNotice()
  return (changes: Changes, key: string, text: string) => {
    if (!changes.tasks?.length && !changes.habits?.length) return
    apply(changes)
    if (key !== dayKey(now)) notify({ text, undo: () => apply(undoChanges(data, changes, new Date())) })
  }
}

/** … に足す「前の日に終えたことにする…」などと、その小窓（やること・期日目標） */
export function useDoneDayMenu(task: Task, data: PlannerData, apply: Apply, now: Date): { items: MenuItem[]; dialog: ReactNode } {
  const [open, setOpen] = useState(false)
  const applyOnDay = useApplyOnDay(data, apply, now)
  if (task.canceled) return { items: [], dialog: null }
  const today = dayKey(now)
  const done = !!task.doneAt
  const finish = (key: string) => {
    const day = dateOf(key)
    if (!day || key > today) return
    // 今日でなければ、今日の列からは消えるので、どうなったかを知らせる（取り消せる）
    applyOnDay(setDoneDay(data, task, day, now), key, `「${task.title}」を、${dueLabelWeekday(key, now)}に終えたことにしました（振り返りでは、その日に出ます）`)
  }
  const overdue = !done && task.due && task.due < today ? task.due : undefined
  const items: MenuItem[] = [
    ...(overdue ? [{ label: `${dueLabelWeekday(overdue, now)}に終えた（期日の日）`, onSelect: () => finish(overdue) }] : []),
    { label: done ? '終えた日を変える…' : '前の日に終えたことにする…', onSelect: () => setOpen(true) },
  ]
  const doneKey = task.doneAt ? dayKey(new Date(task.doneAt)) : undefined
  const quick = quickDays(now, doneKey, [
    ...(done ? [{ key: today, name: '今日', first: true }] : []),
    ...(task.due && task.due < today ? [{ key: task.due, name: '期日の日' }] : []),
  ])
  const dialog = open ? (
    <PastDayDialog
      title={done ? `「${task.title}」を終えた日を変える` : `「${task.title}」を、前の日に終えたことにする`}
      note="チェックし忘れていたものを、やった日に終えたことにします。振り返りでは、その日に出ます（今日より前の日にすると、今日の列からは消えます）。"
      submit="この日に終えた"
      quick={quick}
      initial={quick.find((q) => q.name.includes('期日の日'))?.key ?? quick.find((q) => q.key !== today)?.key ?? ''}
      now={now}
      onClose={() => setOpen(false)}
      onPick={(key) => {
        setOpen(false)
        finish(key)
      }}
    />
  ) : null
  return { items, dialog }
}

/**
 * … に足す「前の日にできたことにする…」などと、その小窓（習慣・ルーチン目標）。
 * dueDay: 行に出している「その日」（毎月 1 日など。今日・今週の列に自動で出している行は、その行の日）
 */
export function useCheckDayMenu(habit: Habit, data: PlannerData, apply: Apply, now: Date, dueDay?: Date): { items: MenuItem[]; dialog: ReactNode } {
  const [open, setOpen] = useState(false)
  const applyOnDay = useApplyOnDay(data, apply, now)
  // 行に出しているのが、先の期間の回（毎年のもので、来年の回）のときは、前の日に付けるものが無いので出さない
  const ahead = !!dueDay && !isRolling(habit) && periodKey(habit.period, dueDay) > periodKey(habit.period, now)
  if (habit.endedAt || ahead) return { items: [], dialog: null }
  const today = dayKey(now)
  const checked = habitChecked(habit, now)
  const rolling = isRolling(habit)
  const check = (key: string) => {
    const day = dateOf(key)
    if (!day || key > today) return
    applyOnDay(setHabitCheckDay(data, habit, day, now), key, `「${habit.title}」を、${dueLabelWeekday(key, now)}にできたことにしました（振り返りでは、その日に出ます）`)
  }
  // 「その日」が過ぎていて、まだのもの: その日にできた、を 1 回で（◯か月ごとは、期日の日）
  const dueKey = dueDay ? dayKey(dueDay) : undefined
  const dueName = rolling ? '期日の日' : 'その日'
  const past = !checked && dueKey && dueKey < today ? dueKey : undefined
  const items: MenuItem[] = [
    ...(past ? [{ label: `${dueLabelWeekday(past, now)}にできた（${dueName}）`, onSelect: () => check(past) }] : []),
    { label: checked ? 'チェックした日を変える…' : '前の日にできたことにする…', onSelect: () => setOpen(true) },
  ]
  // 今のチェックの日（済みのとき。その日は、選ぶ先に出さない）
  const last = rolling ? rollingLast(habit) : undefined
  const current = !checked ? undefined : rolling ? (last ? dayKey(last) : undefined) : checkDayIn(habit, now)
  const quick = quickDays(now, current, [
    ...(checked ? [{ key: today, name: '今日', first: true }] : []),
    ...(dueKey && dueKey < today ? [{ key: dueKey, name: dueName }] : []),
  ])
  const dialog = open ? (
    <PastDayDialog
      title={checked ? `「${habit.title}」をチェックした日を変える` : `「${habit.title}」を、前の日にできたことにする`}
      note={
        rolling
          ? 'チェックし忘れていたものを、やった日にできたことにします。次の期日は、その日から数えます。'
          : 'チェックし忘れていたものを、やった日にできたことにします。振り返りでは、その日に出ます（前の週・前の月などの日にすると、その期間の記録になり、今の期間は、まだのままです）。'
      }
      submit="この日にできた"
      quick={quick}
      initial={quick.find((q) => q.name.includes(dueName))?.key ?? quick.find((q) => q.key !== today)?.key ?? ''}
      now={now}
      onClose={() => setOpen(false)}
      onPick={(key) => {
        setOpen(false)
        check(key)
      }}
    />
  ) : null
  return { items, dialog }
}

/** 日を選ぶ小窓（昨日・おととい・期日の日などは 1 回で。ほかの日は、カレンダーから。今日より先は選べない） */
export function PastDayDialog({
  title,
  note,
  submit,
  quick,
  initial,
  now,
  onClose,
  onPick,
}: {
  title: string
  note: string
  /** カレンダーで選んだ日に決めるボタンの名前（この日に終えた・この日にできた） */
  submit: string
  quick: { key: string; name: string }[]
  /** カレンダーに、はじめに入れておく日 */
  initial: string
  now: Date
  onClose: () => void
  onPick: (key: string) => void
}) {
  const today = dayKey(now)
  const [value, setValue] = useState(initial)
  return (
    <Dialog open onClose={onClose} title={title}>
      <div className="pl-stack">
        <p className="pl-note">{note}</p>
        <div className="pl-doneday-quick" role="group" aria-label="日を選ぶ">
          {quick.map((q) => (
            <button key={q.key} type="button" className="pl-button" onClick={() => onPick(q.key)}>
              <span className="pl-doneday-name">{q.name}</span>
              {dueLabelWeekday(q.key, now)}
            </button>
          ))}
        </div>
        <form
          className="pl-doneday-other"
          onSubmit={(e) => {
            e.preventDefault()
            if (value && value <= today) onPick(value)
          }}
        >
          <label className="pl-doneday-label">
            ほかの日
            <input type="date" className="pl-input" value={value} max={today} required onChange={(e) => setValue(e.target.value)} />
          </label>
          <button type="submit" className="pl-button pl-button-primary" disabled={!value || value > today}>
            {submit}
          </button>
        </form>
        <div className="pl-row pl-row-end">
          <button type="button" className="pl-button" onClick={onClose}>
            やめる
          </button>
        </div>
      </div>
    </Dialog>
  )
}
