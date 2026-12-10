import { useState, type ReactNode } from 'react'
import {
  dayKey,
  dueLabelWeekday,
  everyName,
  EVERY_MAX,
  EVERY_PRESETS,
  EVERY_UNIT_NAME,
  EVERY_UNITS,
  isRolling,
  PERIOD_NAME,
  repeatName,
  rollingDue,
  rollingLast,
  setHabitEvery,
  setHabitLastDone,
} from '../core'
import type { EveryUnit, Habit, Period } from '../core'
import type { MenuItem } from './Menu'
import type { PlannerStore } from './types'
import { Dialog } from './Dialog'

type Apply = (c: Parameters<PlannerStore['apply']>[0]) => void

/**
 * 間隔のある習慣（◯日ごと・◯週間ごと・◯か月ごと。前にやってから数える）。
 * 5 日に 1 回・数週間に 1 回・2〜3 か月に 1 回の、だいたいの決まりごとに。
 * - やった日から数えて、次の期日が決まる。時間軸には、次の 1 回だけが、期日の近さに合う欄に 1 行で出る
 * - 行の印: まだの間は「〜3/7」（3/7 までに。過ぎたら色が変わる）。やった日は「次 3/7」。まだ 1 回もやっていなければ「3か月ごと」
 * - … →「間隔を決める…」「間隔・前にやった日を変える…」の小窓で、間隔（数と単位）と、前にやった日を決める
 */

/** くり返しの選択肢の値（毎日 day・3日ごと day:3 … 毎年 year）。プロジェクトのくり返しの欄で使う */
export const REPEAT_VALUES: string[] = [...EVERY_UNITS.flatMap((unit) => [unit, ...EVERY_PRESETS[unit].map((n) => `${unit}:${n}`)]), 'year']

/** くり返しの欄で「ほかの間隔…」（小窓で、数と単位を決める）を選んだときの値 */
export const REPEAT_CUSTOM = 'custom'

/** 選択肢の名前（毎日・2日ごと …・毎週・2週間ごと …・毎月・2か月ごと …・半年ごと・毎年） */
export function repeatValueName(value: string): string {
  const { period, every } = parseRepeat(value)
  return every ? everyName(every, period as EveryUnit) : PERIOD_NAME[period]
}

/** 選択肢の値を、くり返し（period）と間隔（every）に分ける */
export function parseRepeat(value: string): { period: Period; every?: number } {
  const [period, every] = value.split(':')
  return { period: period as Period, ...(every ? { every: Number(every) } : {}) }
}

/** 習慣の、今のくり返しの値 */
export function repeatValue(habit: Habit): string {
  return isRolling(habit) ? `${habit.period}:${habit.every}` : habit.period
}

/** その習慣のくり返しの欄に並べる値（よく使うもの。今の値がそこに無ければ、足す） */
export function repeatValuesFor(habit: Habit): string[] {
  const current = repeatValue(habit)
  if (REPEAT_VALUES.includes(current)) return REPEAT_VALUES
  // 今の値（7日ごと など）を、同じ単位の並びの後ろへ
  const unit = habit.period
  const at = REPEAT_VALUES.reduce((last, v, i) => (parseRepeat(v).period === unit ? i : last), -1)
  return [...REPEAT_VALUES.slice(0, at + 1), current, ...REPEAT_VALUES.slice(at + 1)]
}

/** 習慣のくり返しを、選択肢の値に変える（間隔のあるものを選べば every が付き、ほかを選べば外れる） */
export function withRepeat(habit: Habit, value: string, now: Date): Habit {
  const { period, every } = parseRepeat(value)
  if (every && period !== 'year') return setHabitEvery(habit, every, now, period)
  const { every: _e, ...rest } = habit
  return { ...rest, period, updatedAt: now.toISOString() }
}

/** 行に出す印（間隔のある習慣だけ。ほかは undefined） */
export function rollingChip(habit: Habit, checked: boolean, now: Date): { text: string; over: boolean; title: string } | undefined {
  if (!isRolling(habit)) return undefined
  const name = repeatName(habit)
  const due = rollingDue(habit)
  const last = rollingLast(habit)
  if (!due || !last) return { text: name, over: false, title: `${name}（前にやってから数えます。まだ 1 回もやっていません）` }
  const label = `${due.getMonth() + 1}/${due.getDate()}`
  const full = dueLabelWeekday(dayKey(due), now)
  const lastLabel = dueLabelWeekday(dayKey(last), now)
  // やった日: 次の期日（次の日から、その近さに合う欄に出る）
  if (checked) return { text: `次 ${label}`, over: false, title: `${name}（前にやった日 ${lastLabel}）。次の期日は ${full}` }
  const over = dayKey(due) < dayKey(now)
  // 「〜12/20」: 12/20 までに（時間軸の行はせまいので、短く出す）
  return { text: `〜${label}`, over, title: `${name}（前にやった日 ${lastLabel}）。期日は ${full}${over ? '（過ぎています）' : ''}` }
}

/** … に足す「間隔を決める…」「間隔・前にやった日を変える…」と、その小窓（毎日・毎週・毎月と、間隔のある習慣） */
export function useRollingMenu(habit: Habit, apply: Apply, now: Date): { items: MenuItem[]; dialog: ReactNode; open: () => void } {
  const [editing, setEditing] = useState(false)
  const open = () => setEditing(true)
  const items: MenuItem[] =
    habit.period === 'year'
      ? []
      : [{ label: isRolling(habit) ? `間隔・前にやった日を変える…（${repeatName(habit)}）` : '間隔を決める…（◯日ごと・◯週間ごと・◯か月ごと）', onSelect: open }]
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

/** はじめに入れておく間隔（単位ごとの、よく使う数） */
const DEFAULT_EVERY: Record<EveryUnit, number> = { day: 3, week: 2, month: 3 }

/** 間隔（数と単位）と、前にやった日を決める小窓。間隔を外して、ふつうのくり返しに戻すこともできる */
export function RollingDialog({ habit, now, onClose, onSave }: { habit: Habit; now: Date; onClose: () => void; onSave: (next: Habit) => void }) {
  const today = dayKey(now)
  const rolling = isRolling(habit)
  const startUnit: EveryUnit = habit.period === 'year' ? 'month' : habit.period
  const last = rollingLast(habit)
  const [on, setOn] = useState(true)
  const [unit, setUnit] = useState<EveryUnit>(startUnit)
  const [count, setCount] = useState(String(rolling ? habit.every : DEFAULT_EVERY[startUnit]))
  const [lastKey, setLastKey] = useState(last ? dayKey(last) : '')
  const every = Number(count)
  const everyOk = Number.isInteger(every) && every >= 2 && every <= EVERY_MAX
  // 前にやった日は、今日までの日だけ（間隔を決めないときは、使わないので見ない）
  const lastOk = !lastKey || (lastKey <= today && !!dateOf(lastKey))
  const valid = !on || (everyOk && lastOk)
  // 選んだ間隔・日で、どうなるか（次の期日）
  const draft = on && everyOk && lastOk ? setHabitLastDone(setHabitEvery(habit, every, now, unit), lastKey ? dateOf(lastKey) : undefined, now) : undefined
  const due = draft ? rollingDue(draft) : undefined
  return (
    <Dialog open onClose={onClose} title={`「${habit.title}」のくり返し`}>
      <form
        className="pl-stack"
        onSubmit={(e) => {
          e.preventDefault()
          if (!valid) return
          if (!on) return onSave(rolling ? setHabitEvery(habit, undefined, now) : habit)
          const same = rolling && habit.every === every && habit.period === unit
          onSave(setHabitLastDone(same ? habit : setHabitEvery(habit, every, now, unit), lastKey ? dateOf(lastKey) : undefined, now))
        }}
      >
        <p className="pl-note">
          間隔を決めると、暦では区切らず、<b>前にやってから数えます</b>（5 日ごと・3 週間ごと・3 か月ごと など）。時間軸には、次の 1 回だけが、期日の近さに合う欄（1年・数か月 → 来週 → 今週 → 明日 → 今日）に出ます。
        </p>
        <div className="pl-rolling-choices" role="radiogroup" aria-label="くり返し">
          <button type="button" role="radio" aria-checked={on} className={`pl-button pl-rolling-choice${on ? ' pl-rolling-choice-on' : ''}`} onClick={() => setOn(true)}>
            間隔を決める
          </button>
          <button type="button" role="radio" aria-checked={!on} className={`pl-button pl-rolling-choice${on ? '' : ' pl-rolling-choice-on'}`} onClick={() => setOn(false)}>
            決めない（{PERIOD_NAME[habit.period]}）
          </button>
        </div>
        {on && (
          <>
            <div className="pl-rolling-every">
              <input
                type="number"
                className="pl-input pl-rolling-count"
                aria-label="間隔の数"
                inputMode="numeric"
                min={2}
                max={EVERY_MAX}
                step={1}
                value={count}
                onChange={(e) => setCount(e.target.value)}
              />
              <select className="pl-select pl-rolling-unit" aria-label="間隔の単位" value={unit} onChange={(e) => setUnit(e.target.value as EveryUnit)}>
                {EVERY_UNITS.map((u) => (
                  <option key={u} value={u}>
                    {EVERY_UNIT_NAME[u]}
                  </option>
                ))}
              </select>
              <span>ごと</span>
            </div>
            <label className="pl-doneday-label">
              前にやった日（まだなら、空のまま）
              <input type="date" className="pl-input" value={lastKey} max={today} onChange={(e) => setLastKey(e.target.value)} />
            </label>
            <p className="pl-note pl-rolling-preview" aria-live="polite">
              {!everyOk
                ? `間隔は、2〜${EVERY_MAX} の数で決めてください。`
                : !lastOk
                  ? '前にやった日は、今日までの日を選んでください。'
                  : due
                    ? `${everyName(every, unit)}。次の期日は ${dueLabelWeekday(dayKey(due), now)}。`
                    : `${everyName(every, unit)}。まだ 1 回もやっていない、として始めます（はじめてチェックした日から数えます）。`}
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
