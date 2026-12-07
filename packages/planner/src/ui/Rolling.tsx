import { useState, type ReactNode } from 'react'
import {
  dayKey,
  dueLabelWeekday,
  everyName,
  EVERY_MONTHS,
  isRolling,
  PERIOD_NAME,
  repeatName,
  rollingDue,
  rollingLast,
  rollingOpenFrom,
  setHabitEvery,
  setHabitLastDone,
} from '../core'
import type { Habit, Period } from '../core'
import type { MenuItem } from './Menu'
import type { PlannerStore } from './types'
import { Dialog } from './Dialog'

type Apply = (c: Parameters<PlannerStore['apply']>[0]) => void

/**
 * 「◯か月ごと」（前にやってから数える）の習慣。2〜3 か月に 1 回の、だいたいの決まりごとに。
 * - チェックすると済み。every か月後が期日で、その 1 か月前から、また「まだ」に戻る
 * - 行の印: 済みの間は「次 3/7」、まだの間は「〜3/7」（3/7 までに。過ぎたら色が変わる）。まだ 1 回もやっていなければ「3か月ごと」
 * - … →「◯か月ごとにする…」「間隔・前にやった日を変える…」の小窓で、間隔と、前にやった日を決める
 */

/** くり返しの選択肢の値（毎日 day … ◯か月ごと month:3 …）。プロジェクトのくり返しの欄で使う */
export const REPEAT_VALUES: string[] = ['day', 'week', 'month', ...EVERY_MONTHS.map((n) => `month:${n}`), 'year']

/** 選択肢の名前（毎日・毎週・毎月・2か月ごと・3か月ごと・4か月ごと・半年ごと・毎年） */
export function repeatValueName(value: string): string {
  const [period, every] = value.split(':')
  return every ? everyName(Number(every)) : PERIOD_NAME[period as Period]
}

/** 選択肢の値を、くり返し（period）と間隔（every）に分ける */
export function parseRepeat(value: string): { period: Period; every?: number } {
  const [period, every] = value.split(':')
  return { period: period as Period, ...(every ? { every: Number(every) } : {}) }
}

/** 習慣の、今のくり返しの値 */
export function repeatValue(habit: Habit): string {
  return isRolling(habit) ? `month:${habit.every}` : habit.period
}

/** 習慣のくり返しを、選択肢の値に変える（◯か月ごとを選べば every が付き、ほかを選べば外れる） */
export function withRepeat(habit: Habit, value: string, now: Date): Habit {
  const { period, every } = parseRepeat(value)
  if (every) return setHabitEvery(habit, every, now)
  const { every: _e, ...rest } = habit
  return { ...rest, period, updatedAt: now.toISOString() }
}

/** 行に出す印（◯か月ごとの習慣だけ。ほかは undefined） */
export function rollingChip(habit: Habit, checked: boolean, now: Date): { text: string; over: boolean; title: string } | undefined {
  if (!isRolling(habit)) return undefined
  const name = repeatName(habit)
  const due = rollingDue(habit)
  const last = rollingLast(habit)
  if (!due || !last) return { text: name, over: false, title: `${name}（前にやってから数えます。まだ 1 回もやっていません）` }
  const label = `${due.getMonth() + 1}/${due.getDate()}`
  const full = dueLabelWeekday(dayKey(due), now)
  const lastLabel = dueLabelWeekday(dayKey(last), now)
  if (checked) {
    const from = rollingOpenFrom(habit)!
    return { text: `次 ${label}`, over: false, title: `${name}（前にやった日 ${lastLabel}）。次の期日は ${full}。${dueLabelWeekday(dayKey(from), now)}から、また「まだ」に戻ります` }
  }
  const over = dayKey(due) < dayKey(now)
  // 「〜12/20」: 12/20 までに（時間軸の行はせまいので、短く出す）
  return { text: `〜${label}`, over, title: `${name}（前にやった日 ${lastLabel}）。期日は ${full}${over ? '（過ぎています）' : ''}` }
}

/** … に足す「◯か月ごとにする…」「間隔・前にやった日を変える…」と、その小窓（毎月・◯か月ごとの習慣だけ） */
export function useRollingMenu(habit: Habit, apply: Apply, now: Date): { items: MenuItem[]; dialog: ReactNode; open: () => void } {
  const [editing, setEditing] = useState(false)
  const open = () => setEditing(true)
  const items: MenuItem[] =
    habit.period !== 'month'
      ? []
      : [{ label: isRolling(habit) ? `間隔・前にやった日を変える…（${repeatName(habit)}）` : '◯か月ごとにする…（2〜3 か月に 1 回など）', onSelect: open }]
  const dialog = editing ? (
    <RollingDialog
      habit={habit}
      now={now}
      onClose={() => setEditing(false)}
      onSave={(next) => {
        setEditing(false)
        if (next !== habit) apply({ habits: [next] })
      }}
    />
  ) : null
  return { items, dialog, open }
}

/** YYYY-MM-DD を、その日の正午に（端末の時刻）。読めなければ undefined */
function dateOf(key: string): Date | undefined {
  const [y, m, d] = key.split('-').map(Number)
  if (!y || !m || !d) return undefined
  const date = new Date(y, m - 1, d, 12)
  return dayKey(date) === key ? date : undefined
}

/** 間隔（毎月・2か月ごと …）と、前にやった日を決める小窓 */
export function RollingDialog({ habit, now, onClose, onSave }: { habit: Habit; now: Date; onClose: () => void; onSave: (next: Habit) => void }) {
  const today = dayKey(now)
  const last = isRolling(habit) || habit.period === 'month' ? rollingLast(habit) : undefined
  // はじめての人が開いたら、いちばんよく使う「3か月ごと」を選んでおく
  const [every, setEvery] = useState<number>(isRolling(habit) ? habit.every! : 3)
  const [lastKey, setLastKey] = useState(last ? dayKey(last) : '')
  // 前にやった日は、今日までの日だけ（「毎月」を選んでいるときは、使わないので見ない）
  const valid = every < 2 || !lastKey || (lastKey <= today && !!dateOf(lastKey))
  // 選んだ間隔・日で、どうなるか（次の期日と、「まだ」に戻る日）
  const draft = every >= 2 ? setHabitLastDone(setHabitEvery(habit, every, now), lastKey ? dateOf(lastKey) : undefined, now) : undefined
  const due = draft && valid ? rollingDue(draft) : undefined
  const from = draft && valid ? rollingOpenFrom(draft) : undefined
  return (
    <Dialog open onClose={onClose} title={`「${habit.title}」のくり返し`}>
      <form
        className="pl-stack"
        onSubmit={(e) => {
          e.preventDefault()
          if (!valid) return
          if (every < 2) return onSave(isRolling(habit) ? setHabitEvery(habit, undefined, now) : habit)
          const withEvery = isRolling(habit) && habit.every === every ? habit : setHabitEvery(habit, every, now)
          onSave(setHabitLastDone(withEvery, lastKey ? dateOf(lastKey) : undefined, now))
        }}
      >
        <p className="pl-note">
          「◯か月ごと」は、暦の月では区切らず、<b>前にやってから数えます</b>。チェックすると済みになり、期日の 1 か月前から、また「まだ」に戻ります。期日の週は今週の列、期日の日からは今日の列にも出ます。
        </p>
        <div className="pl-rolling-choices" role="radiogroup" aria-label="くり返し">
          {[1, ...EVERY_MONTHS].map((n) => (
            <button
              key={n}
              type="button"
              role="radio"
              aria-checked={every === n}
              className={`pl-button pl-rolling-choice${every === n ? ' pl-rolling-choice-on' : ''}`}
              onClick={() => setEvery(n)}
            >
              {n === 1 ? '毎月（暦の月ごと）' : everyName(n)}
            </button>
          ))}
        </div>
        {every >= 2 && (
          <>
            <label className="pl-doneday-label">
              前にやった日（まだなら、空のまま）
              <input type="date" className="pl-input" value={lastKey} max={today} onChange={(e) => setLastKey(e.target.value)} />
            </label>
            <p className="pl-note pl-rolling-preview" aria-live="polite">
              {!valid
                ? '前にやった日は、今日までの日を選んでください。'
                : due && from
                  ? `次の期日は ${dueLabelWeekday(dayKey(due), now)}。${dueLabelWeekday(dayKey(from), now)}から、また「まだ」に戻ります。`
                  : 'まだ 1 回もやっていない、として始めます（はじめてチェックした日から数えます）。'}
            </p>
          </>
        )}
        <div className="pl-row pl-row-end">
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
