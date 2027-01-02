import { addDays, dayKey, monthDayDate, periodKey, weekStart, dayLabel } from './period'
import type { BoardHorizon, Habit } from './types'

/**
 * 習慣の「その日」（毎週の曜日・毎月の日・毎年の日付や月）。
 * 決めておくと、その日が近づいたときに、短い期間の列（今日・今週・数か月）にも自動で出る。
 */

const WEEKDAYS = ['日', '月', '火', '水', '木', '金', '土']

// ─── ◯日ごと・◯週間ごと・◯か月ごと（前にやってから数える） ─────────────

/** 間隔の単位（くり返し period と同じ値。毎年には付けない） */
export type EveryUnit = 'day' | 'week' | 'month'
export const EVERY_UNITS: EveryUnit[] = ['day', 'week', 'month']

/** 間隔の上限（99日ごと・99週間ごと・99か月ごと まで） */
export const EVERY_MAX = 99

/** よく使う間隔（くり返しの欄に並べるもの。ほかの数は、小窓で決める） */
export const EVERY_PRESETS: Record<EveryUnit, number[]> = { day: [2, 3, 5], week: [2, 3], month: [2, 3, 4, 6] }

/** 「◯か月ごと」のよく使う間隔（前の版の名前。EVERY_PRESETS.month と同じ） */
export const EVERY_MONTHS = [2, 3, 4, 6] as const

/**
 * 「◯日ごと・◯週間ごと・◯か月ごと」の習慣か（毎日・毎週・毎月の習慣に、2 以上の間隔 every を付けたもの）。
 * 暦では区切らず、前にやってから数える。時間軸では、次の 1 回だけを、期日の近さに合う欄に 1 行で出す（logic の habitOccurrence）
 */
export function isRolling(h: Habit): boolean {
  return (
    (h.period === 'day' || h.period === 'week' || h.period === 'month') &&
    typeof h.every === 'number' &&
    Number.isInteger(h.every) &&
    h.every >= 2 &&
    h.every <= EVERY_MAX
  )
}

/** その日から n か月後（同じ日が無い月は、月末に寄せる） */
function addMonths(d: Date, n: number): Date {
  const first = new Date(d.getFullYear(), d.getMonth() + n, 1)
  const last = new Date(first.getFullYear(), first.getMonth() + 1, 0).getDate()
  return new Date(first.getFullYear(), first.getMonth(), Math.min(d.getDate(), last))
}

/** その日から、間隔 n（単位は unit）だけ先の日 */
export function addEvery(d: Date, n: number, unit: EveryUnit): Date {
  return unit === 'day' ? addDays(d, n) : unit === 'week' ? addDays(d, n * 7) : addMonths(d, n)
}

/** YYYY-MM-DD の形で、暦にある日か（2026-13-45 のようなものは、日付として読まない） */
function isDayKey(d: unknown): d is string {
  return typeof d === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(d) && dayKey(dayDate(d)) === d
}

/** チェックした日（記録 history と、今のチェック checkedAt の日。暦にある日だけ） */
function checkDays(h: Habit): string[] {
  const days = (h.history ?? []).filter(isDayKey)
  const at = h.checkedAt ? new Date(h.checkedAt) : undefined
  if (at && !Number.isNaN(at.getTime())) days.push(dayKey(at))
  return days
}

/** 中止にした日（暦にある日だけ） */
function skipDays(h: Habit): string[] {
  return (h.skips ?? []).filter(isDayKey)
}

/** 前にやった日（いちばん新しいチェックの日。まだ 1 回もやっていなければ undefined。中止にした日は入れない） */
export function rollingLast(h: Habit): Date | undefined {
  const last = checkDays(h).sort().pop()
  return last ? dayDate(last) : undefined
}

/** 次の回を数えはじめる日（前にやった日か、中止にした日の、新しいほう。どちらも無ければ undefined） */
export function rollingAnchor(h: Habit): Date | undefined {
  const last = [...checkDays(h), ...skipDays(h)].sort().pop()
  return last ? dayDate(last) : undefined
}

/** 次の期日（前にやった日・中止にした日から、間隔だけ先。間隔のある習慣でない・まだ 1 回もやっていなければ undefined） */
export function rollingDue(h: Habit): Date | undefined {
  const last = isRolling(h) ? rollingAnchor(h) : undefined
  return last ? addEvery(last, h.every!, h.period as EveryUnit) : undefined
}

/**
 * その日を含む期間（毎週ならその週）の回を、中止にしたか。
 * ◯日ごと などは、その日に中止にしたか（中止にした日から、次の回を数える）
 */
export function habitSkippedInPeriod(h: Habit, day: Date): boolean {
  const days = skipDays(h)
  if (days.length === 0) return false
  if (isRolling(h)) return days.includes(dayKey(day))
  const key = periodKey(h.period, day)
  return days.some((d) => periodKey(h.period, dayDate(d)) === key)
}

/** その日を含む期間の回が、もう片づいているか（チェックした・中止にした） */
export function habitClosedInPeriod(h: Habit, day: Date): boolean {
  return habitDoneInPeriod(h, day) || habitSkippedInPeriod(h, day)
}

/**
 * 習慣が、今、済みか。
 * - 毎日・毎週・毎月・毎年: 今の期間（今日・今週・今月・今年）にチェックがあるか
 *   （今のチェック checkedAt か、日ごとの記録 history。毎月の「その日」を、前の月のうちに早めにチェックした分も、その月の済みに数える）
 * - ◯日ごと・◯週間ごと・◯か月ごと: 今日チェックしたか（次の日からは、次の回が「まだ」で出る）
 */
export function habitChecked(h: Habit, now: Date): boolean {
  if (!isRolling(h)) return habitDoneInPeriod(h, now)
  // 「いちばん新しい記録が今日か」では見ない（ほかの端末の時計のずれで、先の日の記録があっても、今日の付け外しができるように）
  return checkDays(h).includes(dayKey(now))
}

/** 'MM-DD' / 'MM' を読む。形が違えば null */
export function parseYearDay(v: string | undefined): { month: number; day?: number } | null {
  const m = v ? /^(\d{1,2})(?:-(\d{1,2}))?$/.exec(v) : null
  if (!m) return null
  const month = Number(m[1])
  const day = m[2] ? Number(m[2]) : undefined
  if (month < 1 || month > 12 || (day !== undefined && (day < 1 || day > 31))) return null
  return { month, ...(day ? { day } : {}) }
}

/** その日を決めているか */
export function hasWhen(h: Habit): boolean {
  // 間隔のあるもの: 「その日」は、次の期日（前にやった日から数える。毎月の日 day・曜日 weekday は使わない）
  if (isRolling(h)) return !!rollingDue(h)
  if (h.period === 'month') return !!h.day
  if (h.period === 'week') return h.weekday !== undefined && h.weekday >= 0 && h.weekday <= 6
  if (h.period === 'year') return !!parseYearDay(h.yearDay)
  return false
}

/** 短い印（毎月: 20日・第2水・月末／毎週: 水曜／毎年: 12/6・12月） */
export function whenLabel(h: Habit): string | undefined {
  if (!hasWhen(h)) return undefined
  if (isRolling(h)) {
    const due = rollingDue(h)!
    return `${due.getMonth() + 1}/${due.getDate()}`
  }
  if (h.period === 'month') return dayLabel(h.day!)
  if (h.period === 'week') return `${WEEKDAYS[h.weekday!]}曜`
  const y = parseYearDay(h.yearDay)!
  // その月に無い日（2/30・11/31）は、月末に寄せて出す（回の日付も、月末に寄せている。2 月は 29 日まで）
  return y.day ? `${y.month}/${Math.min(y.day, new Date(2024, y.month, 0).getDate())}` : `${y.month}月`
}

/** 今の期間の「その日」（毎年の月だけのときは、その月の 1 日） */
export function whenDate(h: Habit, now: Date): Date | undefined {
  if (!hasWhen(h)) return undefined
  if (isRolling(h)) return rollingDue(h)
  if (h.period === 'month') return monthDayDate(h.day!, now)
  if (h.period === 'week') return addDays(weekStart(now), (h.weekday! + 6) % 7)
  const y = parseYearDay(h.yearDay)!
  const last = new Date(now.getFullYear(), y.month, 0).getDate()
  return new Date(now.getFullYear(), y.month - 1, Math.min(y.day ?? 1, last))
}

/** YYYY-MM-DD を、その日の Date に（端末の時刻） */
function dayDate(key: string): Date {
  const [y, m, d] = key.split('-').map(Number)
  return new Date(y, m - 1, d)
}

/**
 * 習慣の、その日を含む期間（毎月ならその月）に、チェックがあるか（今のチェック checkedAt か、日ごとの記録）。
 * 「今」の期間ではなく、その日の期間で見る（週や月の変わり目に、前の期間の分を正しく扱うため）
 */
export function habitDoneInPeriod(h: Habit, day: Date): boolean {
  const key = periodKey(h.period, day)
  const at = h.checkedAt ? new Date(h.checkedAt) : undefined
  if (at && !Number.isNaN(at.getTime()) && periodKey(h.period, at) === key) return true
  return (h.history ?? []).some((d) => isDayKey(d) && periodKey(h.period, dayDate(d)) === key)
}

/**
 * 毎年の、日付（か月）を決めた習慣か。
 * 時間軸では、くり返す期日つきのやることのように、**次の 1 回だけ**を、近さに合う欄に 1 行で出す（logic の yearlyOccurrence）
 */
export function isYearlyDated(h: Habit): boolean {
  return h.period === 'year' && !!parseYearDay(h.yearDay)
}

/** 毎年の「その日」の、その年の日付（日が無い月は月末に寄せる。月だけのときは 1 日） */
export function yearlyDate(h: Habit, year: number): Date | undefined {
  return yearDate(h, year)
}

/** 毎年の「その日」の、その年の日付（日が無い月は月末に寄せる。月だけのときは 1 日） */
function yearDate(h: Habit, year: number): Date | undefined {
  const y = parseYearDay(h.yearDay)
  if (!y) return undefined
  const last = new Date(year, y.month, 0).getDate()
  return new Date(year, y.month - 1, Math.min(y.day ?? 1, last))
}

/** その週（月〜日）の中の「その日」（毎月・毎年。週が月・年をまたぐときは、両方の月・年を見る） */
function datesInWeek(h: Habit, now: Date): Date[] {
  const start = weekStart(now)
  const end = addDays(start, 6)
  const found = new Map<string, Date>()
  for (const m of [start, end]) {
    const due = h.period === 'month' ? monthDayDate(h.day!, m) : yearDate(h, m.getFullYear())
    if (due && dayKey(due) >= dayKey(start) && dayKey(due) <= dayKey(end)) found.set(dayKey(due), due)
  }
  return [...found.values()].sort((a, b) => a.getTime() - b.getTime())
}

/**
 * その列に、自動で出す「その日」（出さないなら undefined）。その日の期間に、もうチェックした・中止にしたなら出さない
 * - 今日: 毎月の日・毎週の曜日が、今日か、過ぎていてまだのとき（今の期間の分）
 * - 今週: 毎月の日が、今週のとき（週が月をまたぐときは、両方の分）
 * - 毎年の日付（月）を決めたもの・間隔のあるもの（◯日ごと など）は、ここでは出さない
 *   （habitOccurrence で、次の 1 回を、近さに合う欄に 1 行だけ出す）
 */
export function autoDue(h: Habit, column: BoardHorizon, now: Date): Date | undefined {
  if (!hasWhen(h) || h.period === 'day') return undefined
  // 毎年の日付（月）を決めたものは、ここでは扱わない（次の 1 回を、近さに合う欄に 1 行だけ出す。logic の yearlyOccurrence）
  if (isYearlyDated(h)) return undefined
  // 間隔のあるもの（◯日ごと・◯週間ごと・◯か月ごと）も、ここでは扱わない（次の 1 回を 1 行だけ出す。logic の habitOccurrence）
  if (isRolling(h)) return undefined
  const yearMonthOnly = isMonthOnly(h)
  if (column === 'today') {
    if (yearMonthOnly) return undefined
    const due = whenDate(h, now)
    return due && dayKey(due) <= dayKey(now) && !habitClosedInPeriod(h, due) ? due : undefined
  }
  if (column === 'week') {
    if (h.period === 'week' || yearMonthOnly) return undefined
    return datesInWeek(h, now).find((d) => !habitClosedInPeriod(h, d))
  }
  if (column === 'month') {
    if (h.period !== 'year') return undefined
    const due = whenDate(h, now)
    return due && due.getMonth() === now.getMonth() && !habitClosedInPeriod(h, due) ? due : undefined
  }
  return undefined
}

/** その日を決める・外す（value は 曜日 0〜6 / 'MM-DD'・'MM'。undefined で外す。毎月は withDay を使う） */
export function withWhen(h: Habit, value: number | string | undefined): Habit {
  const { weekday: _w, yearDay: _y, ...rest } = h
  const t = new Date().toISOString()
  if (h.period === 'week') return { ...rest, ...(h.yearDay ? { yearDay: h.yearDay } : {}), ...(typeof value === 'number' ? { weekday: value } : {}), updatedAt: t }
  if (h.period === 'year')
    return { ...rest, ...(h.weekday !== undefined ? { weekday: h.weekday } : {}), ...(typeof value === 'string' && parseYearDay(value) ? { yearDay: value } : {}), updatedAt: t }
  return h
}

/** 毎年の「月だけ」か（その月のあいだ出すだけで、過ぎた日という考えは無い） */
export function isMonthOnly(h: Habit): boolean {
  return h.period === 'year' && !!parseYearDay(h.yearDay) && !parseYearDay(h.yearDay)!.day
}
