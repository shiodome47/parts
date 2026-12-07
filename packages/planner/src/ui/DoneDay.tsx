import { useState, type ReactNode } from 'react'
import { addDays, dayKey, dueLabelWeekday, setDoneDay, undoChanges } from '../core'
import type { PlannerData, Task } from '../core'
import type { MenuItem } from './Menu'
import type { PlannerStore } from './types'
import { Dialog } from './Dialog'
import { useNotice } from './notice'

type Apply = (c: Parameters<PlannerStore['apply']>[0]) => void

/**
 * 終えた日を決める（チェックし忘れていたものを、前の日に終えたことにする）。
 * - 期日が過ぎているもの: … に「12/5（土）に終えた（期日の日）」（1 回で付く）
 * - … →「前の日に終えたことにする…」で、昨日・おととい・ほかの日を選ぶ小窓
 * - もう終えたものは「終えた日を変える…」
 * 前の日に終えたことにすると、今日の列からは消える（振り返りでは、その日に出る）ので、
 * 下に知らせを出し、「取り消す」で戻せるようにする
 */

/** YYYY-MM-DD を、その日の正午に（端末の時刻） */
function dateOf(key: string): Date | undefined {
  const [y, m, d] = key.split('-').map(Number)
  if (!y || !m || !d) return undefined
  const date = new Date(y, m - 1, d, 12)
  return dayKey(date) === key ? date : undefined
}

/** … に足す「前の日に終えたことにする…」などと、その小窓 */
export function useDoneDayMenu(task: Task, data: PlannerData, apply: Apply, now: Date): { items: MenuItem[]; dialog: ReactNode } {
  const [open, setOpen] = useState(false)
  const notify = useNotice()
  if (task.canceled) return { items: [], dialog: null }
  const today = dayKey(now)
  const done = !!task.doneAt
  const finish = (key: string) => {
    const day = dateOf(key)
    if (!day || key > today) return
    const changes = setDoneDay(data, task, day, now)
    if (!changes.tasks?.length) return
    apply(changes)
    // 今日でなければ、今日の列からは消えるので、どうなったかを知らせる（取り消せる）
    if (key !== today) {
      notify({
        text: `「${task.title}」を、${dueLabelWeekday(key, now)}に終えたことにしました（振り返りでは、その日に出ます）`,
        undo: () => apply(undoChanges(data, changes, new Date())),
      })
    }
  }
  const overdue = !done && task.due && task.due < today ? task.due : undefined
  const items: MenuItem[] = [
    ...(overdue ? [{ label: `${dueLabelWeekday(overdue, now)}に終えた（期日の日）`, onSelect: () => finish(overdue) }] : []),
    { label: done ? '終えた日を変える…' : '前の日に終えたことにする…', onSelect: () => setOpen(true) },
  ]
  const dialog = open ? (
    <DoneDayDialog
      task={task}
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

/** 終えた日を選ぶ小窓（昨日・おととい・期日の日は 1 回で。ほかの日は、カレンダーから） */
export function DoneDayDialog({ task, now, onClose, onPick }: { task: Task; now: Date; onClose: () => void; onPick: (key: string) => void }) {
  const today = dayKey(now)
  const done = !!task.doneAt
  const doneKey = task.doneAt ? dayKey(new Date(task.doneAt)) : undefined
  // すぐ選べる日（同じ日は 1 つにまとめる。今、終えたことになっている日は出さない）
  const quick: { key: string; name: string }[] = []
  const add = (key: string | undefined, name: string) => {
    if (!key || key > today || key === doneKey) return
    const same = quick.find((q) => q.key === key)
    if (same) same.name += `・${name}`
    else quick.push({ key, name })
  }
  if (done) add(today, '今日')
  add(dayKey(addDays(now, -1)), '昨日')
  add(dayKey(addDays(now, -2)), 'おととい')
  if (task.due && task.due < today) add(task.due, '期日の日')
  const [value, setValue] = useState(quick.find((q) => q.name.includes('期日の日'))?.key ?? quick.find((q) => q.key !== today)?.key ?? '')
  return (
    <Dialog open onClose={onClose} title={done ? `「${task.title}」を終えた日を変える` : `「${task.title}」を、前の日に終えたことにする`}>
      <div className="pl-stack">
        <p className="pl-note">
          チェックし忘れていたものを、やった日に終えたことにします。振り返りでは、その日に出ます（今日より前の日にすると、今日の列からは消えます）。
        </p>
        <div className="pl-doneday-quick" role="group" aria-label="終えた日">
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
            この日に終えた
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
