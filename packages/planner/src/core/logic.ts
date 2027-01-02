import { addDays, dayKey, daysUntil, HORIZON_HABIT_PERIOD, HORIZON_PERIOD, inSamePeriod, monthDayDate, periodHorizon, periodKey, weekStart } from './period'
import {
  addEvery,
  autoDue,
  EVERY_MAX,
  habitChecked,
  habitClosedInPeriod,
  habitDoneInPeriod,
  habitSkippedInPeriod,
  isMonthOnly,
  isRolling,
  isYearlyDated,
  rollingAnchor,
  rollingDue,
  rollingLast,
  whenDate,
  yearlyDate,
  type EveryUnit,
} from './when'
import { HORIZONS, PRIORITIES, type BoardHorizon, type Habit, type HabitBreak, type HabitEnd, type HabitLevel, type HabitTiers, type Horizon, type MonthDay, type Period, type PlannerData, type Priority, type Project, type Task } from './types'

/**
 * 時間軸ボードの決まりごと（画面に依存しない計算）。
 *
 * - 番号は列ごと・優先度ごとに 1 から（A1, A2, B1 …）
 * - 「今日やる」などで下ろすと、元は列に残したまま薄く表示する。下ろした先で終えたら、元も終える
 * - 下ろした先の期間（今日・今週）が過ぎて終わっていなければ、下ろした先からは消え、元の薄い表示も戻る
 * - 今日の列の「明日」の欄は、日付が変わると今日の項目になる
 * - 終えた項目は、その列の今の期間のあいだは取り消し線で残し、期間が変わると見えなくなる（データには残る）
 *
 * 日付が変わっても、保存してあるデータは書き換えない（表示のときに判断する）。
 * 2 台で同時に「日付が変わったので書き換える」ことが起きず、同期で競合しないようにするため。
 */

/** 下ろす先。tomorrow は今日の列の「明日」の欄 */
/** tomorrow は今日の列の「明日」の欄、nextweek は今週の列の「来週」の欄 */
export type PlaceTarget = BoardHorizon | 'tomorrow' | 'nextweek'

const RANK: Record<BoardHorizon, number> = { today: 0, week: 1, month: 2, year: 3, life: 4 }

/** 元（下ろしてきた元、さらにその元。近い順）。データが壊れて輪になっていても止まる */
function ancestorsOf(task: Task, byId: Map<string, Task>): Task[] {
  const out: Task[] = []
  const seen = new Set([task.id])
  for (let p = task.parentId ? byId.get(task.parentId) : undefined; p && !seen.has(p.id); p = p.parentId ? byId.get(p.parentId) : undefined) {
    seen.add(p.id)
    out.push(p)
  }
  return out
}

/** どの習慣から下ろしたものか（下ろした先から、さらに下ろしたものでも、元をたどって見つける） */
function habitIdOf(task: Task, byId: Map<string, Task>): string | undefined {
  return task.habitId ?? ancestorsOf(task, byId).find((p) => p.habitId)?.habitId
}

/** YYYY-MM-DD の、その日の正午（端末の時刻） */
function noonOf(key: string): Date {
  const [y, m, d] = key.split('-').map(Number)
  return new Date(y, m - 1, d, 12)
}

/** 下ろした先が、どの期間のためのものかを表す値 */
export function placedForKey(target: PlaceTarget, now: Date): string | undefined {
  if (target === 'today') return dayKey(now)
  if (target === 'tomorrow') return dayKey(addDays(now, 1))
  if (target === 'nextweek') return periodKey('week', addDays(now, 7))
  if (target === 'week') return periodKey('week', now)
  if (target === 'month') return periodKey('month', now)
  return undefined
}

/** その列の今の期間を表す値（placedFor と比べる） */
function currentKey(h: Horizon, now: Date): string | undefined {
  if (h === 'today') return dayKey(now)
  if (h === 'week') return periodKey('week', now)
  if (h === 'month') return periodKey('month', now)
  return undefined
}

/** 下ろした先の項目の期間が過ぎたか */
export function isExpired(task: Task, now: Date): boolean {
  if (!(task.parentId || task.habitId) || !task.placedFor) return false
  const key = currentKey(task.horizon, now)
  return key !== undefined && task.placedFor < key
}

/** 今日の列で、「明日」の欄に出すものか */
/** 今週の列で、「来週」の欄に出すものか（来週のために置いたもの・期日が来週の期日目標） */
export function isForNextWeek(task: Task, now: Date): boolean {
  if (followsDue(task)) return goalDueNextWeek(task.due!, now)
  if (isProjectGoal(task)) return false
  return task.horizon === 'week' && !!task.placedFor && task.placedFor > periodKey('week', now)
}

/** 期日が来週（次の月曜〜日曜）か */
export function goalDueNextWeek(due: string, now: Date): boolean {
  const start = addDays(weekStart(now), 7)
  return due >= dayKey(start) && due <= dayKey(addDays(start, 6))
}

export function isForTomorrow(task: Task, now: Date): boolean {
  if (followsDue(task)) return daysUntil(task.due!, now) === 1
  return task.horizon === 'today' && !!task.placedFor && task.placedFor > dayKey(now)
}

/**
 * 日付（due）に合わせて列を自動で決める項目か。
 * 日付のある、やること・期日目標（下ろした先のコピーや、習慣から下ろしたものは除く）
 */
export function followsDue(task: Task): boolean {
  return !!task.due && !task.parentId && !task.habitId
}

/**
 * プロジェクトの期日目標か（下ろした先のコピーや、ルーチン目標（習慣）から下ろしたものではないもの）。
 * 習慣から下ろしたものも、習慣のプロジェクトを持つので、habitId でも除く
 */
export function isProjectGoal(task: Task): boolean {
  return !!task.projectId && !task.parentId && !task.habitId
}

/**
 * 期日から、時間軸のどの列に出すかを決める。
 * 今日まで（過ぎたものも）・明日 → 今日（明日は「明日」の欄）／今週の日曜まで → 今週／来週 → 今週の列の「来週」の欄／
 * 3 か月以内 → 数か月／1 年以内 → 1年／それより先 → 一生
 */
export function horizonForDue(due: string, now: Date): BoardHorizon {
  const days = daysUntil(due, now)
  if (days === null) return 'life'
  // 今日まで（過ぎたものも）と明日（今日の列の「明日」の欄）→ 今日
  if (days <= 1) return 'today'
  // 今週の日曜まで → 今週。来週の日曜まで → 今週の列の「来週」の欄
  if (due <= dayKey(addDays(weekStart(now), 13))) return 'week'
  if (days <= 92) return 'month'
  if (days <= 366) return 'year'
  return 'life'
}

/**
 * その項目が今いる列。
 * プロジェクトの期日目標は、期日から自動で決める（期日が無ければ、プロジェクトの中だけ＝pool）。
 * それ以外は、保存してある列。
 */
export function effectiveHorizon(task: Task, now: Date): Horizon {
  if (followsDue(task)) return horizonForDue(task.due!, now)
  // 期日の無い期日目標は、プロジェクトの中だけ
  if (isProjectGoal(task)) return 'pool'
  return task.horizon
}

/** 終えた項目を、まだ列に見せておくか（その列の今の期間に終えたものだけ） */
function doneStillVisible(task: Task, now: Date): boolean {
  if (!task.doneAt) return true
  const h = effectiveHorizon(task, now)
  if (h === 'pool') return true
  return inSamePeriod(HORIZON_PERIOD[h], task.doneAt, now)
}

/** 列に見せるか */
export function isVisible(task: Task, now: Date): boolean {
  if (isExpired(task, now)) return false
  return doneStillVisible(task, now)
}

/** 今日のもの（時間軸の今日の列に出ている習慣・やること）。値は、済んだか */
export interface TodayMarks {
  habits: Map<string, boolean>
  tasks: Map<string, boolean>
}

/**
 * 今日のもの。プロジェクトの画面で「今日」を目立たせるのに使う。
 * - 習慣: 今日の列の習慣（毎月の「その日」で出ているものも）。今日に下ろしたやることは、元の習慣に数える
 * - やること: 今日の列のやること（明日の欄・ほかの列に下ろして薄くなっているものは除く）。下ろした先は、元の目標に数える
 */
export function todayMarks(data: PlannerData, now: Date): TodayMarks {
  const today = buildColumns(data, now).find((c) => c.horizon === 'today')!
  const byId = new Map(data.tasks.map((t) => [t.id, t]))
  const habits = new Map<string, boolean>()
  const tasks = new Map<string, boolean>()
  for (const v of today.habits) habits.set(v.habit.id, v.checked)
  for (const v of today.tasks) {
    if (v.faded) continue
    const habitId = habitIdOf(v.task, byId)
    if (habitId) {
      habits.set(habitId, v.done || !!habits.get(habitId))
      continue
    }
    const chain = ancestorsOf(v.task, byId)
    const root = chain.length ? chain[chain.length - 1] : v.task
    tasks.set(root.id, v.done || !!root.doneAt)
  }
  return { habits, tasks }
}

/** その項目から下ろして、今も生きている項目（無ければ undefined） */
export function activeChild(task: Task, tasks: Task[], now: Date): Task | undefined {
  return tasks.find((t) => t.parentId === task.id && !isExpired(t, now))
}

/** 下ろせる先（自分の列より短い期間の列と、明日） */
export function placeTargets(h: Horizon): PlaceTarget[] {
  if (h === 'pool') return [...HORIZONS]
  if (h === 'today') return []
  const rank = RANK[h]
  const lower = HORIZONS.filter((x) => RANK[x] < rank)
  // 今日の次に「明日」を入れる
  return lower.flatMap((x): PlaceTarget[] => (x === 'today' ? ['today', 'tomorrow'] : x === 'week' ? ['week', 'nextweek'] : [x]))
}

/** すぐ下ろすボタンの先（1 つ短い列。今週 → 今日、数か月 → 今週、1年 → 数か月） */
export function quickTarget(h: Horizon): PlaceTarget | undefined {
  return placeTargets(h).filter((t) => t !== 'tomorrow' && t !== 'nextweek').at(-1)
}

/**
 * ドラッグで移せる、空の優先度の場所（項目が 1 つも無い優先度にも、ドラッグで移せるように）。
 * present は、項目のある優先度（A → P の順）。空の優先度を、並びの間に割り当てる。
 * before[p]: p のまとまりのすぐ上に出すもの／after: 最後のまとまりの下に出すもの。
 * 例: present が B・C なら、before.B = [A]、after = [D, P]
 */
export function emptyPriorityGaps(present: Priority[]): { before: Partial<Record<Priority, Priority[]>>; after: Priority[] } {
  const has = new Set(present)
  const before: Partial<Record<Priority, Priority[]>> = {}
  let waiting: Priority[] = []
  for (const p of PRIORITIES) {
    if (!has.has(p)) {
      waiting.push(p)
      continue
    }
    if (waiting.length) before[p] = waiting
    waiting = []
  }
  return { before, after: has.size ? waiting : [] }
}

/** 優先度ごと・順番どおりに並べ、番号（A1 など）を付ける */
export function numbered(tasks: Task[]): { task: Task; label: string }[] {
  const out: { task: Task; label: string }[] = []
  for (const p of PRIORITIES) {
    tasks
      .filter((t) => t.priority === p)
      .sort(byOrder)
      .forEach((task, i) => out.push({ task, label: `${p}${i + 1}` }))
  }
  return out
}

function byOrder(a: { order: number; createdAt: string }, b: { order: number; createdAt: string }): number {
  return a.order - b.order || byCreated(a, b)
}

/** 作った順（作った日時の無いデータ（ほかから持ってきたもの など）があっても、落ちないように） */
function byCreated(a: { createdAt: string }, b: { createdAt: string }): number {
  return (a.createdAt ?? '').localeCompare(b.createdAt ?? '')
}

// ─── 画面に出す形 ────────────────────────────────────────────

export interface TaskView {
  task: Task
  /** いま出している列（期日目標は期日から自動で決まる） */
  horizon: Horizon
  /** 番号（A1 など） */
  label: string
  done: boolean
  /** 下ろした先が生きているので、薄く表示する */
  faded: boolean
  /** 下ろした先（薄い表示のときに「→今日」などと出す） */
  placedTo?: PlaceTarget
  /** 下ろしてきた元（「←今週」などと出す） */
  from?: Horizon
  /** 下ろしてきた元の欄（元が「明日」「来週」の欄にあるとき、「←来週」と出すため。元が時間軸に出ていなければ無い） */
  fromList?: PlaceTarget
  project?: Project
}

export interface HabitView {
  habit: Habit
  checked: boolean
  /** この回（今の期間・行に出している回）を中止にした（済みなら false）。✕ と取り消し線で出す */
  skipped: boolean
  project?: Project
  /** 下ろした先が生きているので、薄く表示する */
  faded: boolean
  /** 下ろした先（「→今日」など） */
  placedTo?: PlaceTarget
  /** 毎月の「その日」が近いので、この列にも自動で出しているもの（並べ替えはしない） */
  auto: boolean
  /** この列での「その日」（auto のとき、または day を決めた毎月の習慣） */
  dueDay?: Date
}

export interface ColumnView {
  horizon: BoardHorizon
  habitPeriod?: Period
  habits: HabitView[]
  tasks: TaskView[]
  /** 今日の列だけ：明日の欄 */
  tomorrow: TaskView[]
  /** 今週の列だけ：来週の欄 */
  nextWeek: TaskView[]
  /** 今日の列だけ：明日の欄に出す習慣（毎年の日付を決めたもので、次の回が明日のもの。どれも auto） */
  tomorrowHabits: HabitView[]
  /** 今週の列だけ：来週の欄に出す習慣（毎年の日付を決めたもので、次の回が来週のもの。どれも auto） */
  nextWeekHabits: HabitView[]
  /** この列の期間の、終えた習慣（卒業・お休み。新しく終えた順）。一番下の「これまでの習慣」に出す */
  ended: Habit[]
}

/** 次の期日の決まる習慣（毎年の日付つき・◯日ごと・◯週間ごと・◯か月ごと）の「いまの回」 */
export interface HabitOccurrence {
  /** その回の日（毎年の月だけのものは、その月の 1 日） */
  due: Date
  /** その回が済みか */
  checked: boolean
  /** その回を中止にしたか（済みなら false） */
  skipped?: boolean
  /** 時間軸で出す欄（期日つきのやることと同じ近さの決め方。1 年より先でも「1年」） */
  list: PlaceTarget
}

/**
 * 毎年の、日付（か月）を決めた習慣の「いまの回」（次の 1 回）。ほかの習慣は undefined。
 * 時間軸では、この回だけを、近さに合う欄に 1 行で出す（1年 → 数か月 → 来週 → 今週 → 明日 → 今日）。
 * - 今年の分を、今日チェックした: 今日のあいだは、今年の回を、その欄に済みで残す（外せるように）
 * - 今年の分は済み（今日より前にチェックした・早めに済ませてあった）: 来年の回
 * - 去年の分がまだ: 去年の回（年を越しても、済ませるまで今日の欄に出たまま）。
 *   ただし、今年の回が 3 か月以内に近づいたら、今年の回に切り替える（1 年近く前の分を、いつまでも出さない）
 * - 今年の分がまだ: 今年の回（過ぎていれば、今日の欄に出たまま）。
 *   ただし、過ぎていて、来年の回が 3 か月以内に近づいたら、来年の回に切り替える
 * - 習慣を作った年より前の年の回は、数えない（作ったとたんに「去年の分がまだ」とは出さない）
 * 年をまたぐ回（去年の回・来年の回）のチェックは、その回の日付で記録する（checkHabitFor）ので、どの年の分かは、記録の年で見る
 */
export function yearlyOccurrence(habit: Habit, now: Date): HabitOccurrence | undefined {
  if (!isYearlyDated(habit)) return undefined
  const year = now.getFullYear()
  const lastYear = yearlyDate(habit, year - 1)
  const thisYear = yearlyDate(habit, year)
  const nextYear = yearlyDate(habit, year + 1)
  if (!lastYear || !thisYear || !nextYear) return undefined
  const today = dayKey(now)
  // その回の終わりの日（月だけのものは、その月の末日）
  const lastDay = (d: Date) => dayKey(isMonthOnly(habit) ? new Date(d.getFullYear(), d.getMonth() + 1, 0) : d)
  // その回が過ぎたか（月だけのものは、その月が終わったか）
  const past = (d: Date) => lastDay(d) < today
  const near = (d: Date) => (daysUntil(dayKey(d), now) ?? Infinity) <= 92
  const created = habit.createdAt ? new Date(habit.createdAt) : undefined
  const bornYear = created && !Number.isNaN(created.getTime()) ? created.getFullYear() : undefined
  const beforeBorn = (d: Date) => bornYear !== undefined && d.getFullYear() < bornYear
  // その回が片づいたか（チェックした・中止にした）
  const done = (d: Date) => habitClosedInPeriod(habit, d)
  // 今日、今年の分をチェックしたか（年をまたぐ回のチェックは、今のチェック checkedAt を変えないので、ここには当たらない）
  const at = habit.checkedAt ? new Date(habit.checkedAt) : undefined
  const checkedToday = !!at && !Number.isNaN(at.getTime()) && dayKey(at) === today
  let due: Date
  if (done(thisYear)) due = checkedToday ? thisYear : nextYear
  else if (!done(lastYear) && !beforeBorn(lastYear) && !near(thisYear)) due = lastYear
  else if (past(thisYear) && near(nextYear)) due = nextYear
  else due = thisYear
  const checked = habitDoneInPeriod(habit, due)
  return { due, checked, skipped: !checked && habitSkippedInPeriod(habit, due), list: occurrenceList(habit, due, now) }
}

/**
 * 間隔のある習慣（◯日ごと・◯週間ごと・◯か月ごと）の「いまの回」（次の 1 回）。ほかの習慣・まだ 1 回もやっていないものは undefined
 * （まだ 1 回もやっていないものは、ふつうに、くり返しの列に「まだ」で並べる）。
 * - 次の期日は、前にやった日から、間隔だけ先。時間軸では、その近さに合う欄に 1 行で出す（過ぎたら、済ませるまで今日）
 * - 今日チェックした: 今日のあいだは、チェックする前に出ていた欄に、済みで残す（外せるように）。次の日からは、次の回
 */
export function rollingOccurrence(habit: Habit, now: Date): HabitOccurrence | undefined {
  if (!isRolling(habit)) return undefined
  // 前にやった日か、中止にした日から数える（どちらも無ければ、ふつうに、くり返しの列に並べる）
  const last = rollingAnchor(habit)
  if (!last) return undefined
  const today = dayKey(now)
  if (!habitChecked(habit, now)) {
    const due = rollingDue(habit)!
    return { due, checked: false, list: occurrenceList(habit, due, now) }
  }
  // 今日のチェックを除いた形で、どこに出ていたかを見る（その前のチェックが無ければ、くり返しの列）
  const { checkedAt: _c, ...rest } = habit
  const before = rollingAnchor({ ...rest, history: (habit.history ?? []).filter((d) => d !== today) })
  if (!before) return { due: now, checked: true, list: periodHorizon(habit.period) }
  const due = addEvery(before, habit.every!, habit.period as EveryUnit)
  return { due, checked: true, list: occurrenceList(habit, due, now) }
}

/** 次の期日の決まる習慣の「いまの回」（毎年の日付つき・間隔のあるもの。ほかは undefined） */
export function habitOccurrence(habit: Habit, now: Date): HabitOccurrence | undefined {
  return yearlyOccurrence(habit, now) ?? rollingOccurrence(habit, now)
}

/** その回を出す欄（期日つきのやることと同じ近さの決め方。月だけのものは、その月に入ったら数か月） */
function occurrenceList(habit: Habit, due: Date, now: Date): PlaceTarget {
  const key = dayKey(due)
  const days = daysUntil(key, now) ?? 0
  if (isMonthOnly(habit)) return days <= 92 ? 'month' : 'year'
  if (days <= 0) return 'today'
  if (days === 1) return 'tomorrow'
  const h = horizonForDue(key, now)
  if (h === 'week') return goalDueNextWeek(key, now) ? 'nextweek' : 'week'
  // 1 年より先（今年の分を早めに済ませたとき など）も、1年の欄
  return h === 'month' ? 'month' : 'year'
}

export function buildColumns(data: PlannerData, now: Date): ColumnView[] {
  const projects = new Map(data.projects.map((p) => [p.id, p]))
  const byId = new Map(data.tasks.map((t) => [t.id, t]))
  const habitsById = new Map(data.habits.map((x) => [x.id, x]))
  const habitHorizon = (id: string): Horizon | undefined => {
    const habit = habitsById.get(id)
    return habit ? periodHorizon(habit.period) : undefined
  }

  const view = (task: Task, label: string): TaskView => {
    const child = activeChild(task, data.tasks, now)
    const parent = task.parentId ? byId.get(task.parentId) : undefined
    return {
      task,
      horizon: effectiveHorizon(task, now),
      label,
      done: !!task.doneAt,
      faded: !!child && !task.doneAt,
      placedTo: child ? (isForTomorrow(child, now) ? 'tomorrow' : isForNextWeek(child, now) ? 'nextweek' : (child.horizon as BoardHorizon)) : undefined,
      from: parent ? effectiveHorizon(parent, now) : task.habitId ? habitHorizon(task.habitId) : undefined,
      fromList: parent ? taskList(parent, now) : undefined,
      project: task.projectId ? projects.get(task.projectId) : undefined,
    }
  }

  // 終えた習慣（卒業・お休み）は、チェックの一覧には出さない
  const liveHabits = data.habits.filter((x) => !x.endedAt)
  // 次の期日の決まる習慣（毎年の日付つき・◯日ごと など）の「いまの回」（次の 1 回と、出す欄）
  const occurrences = new Map<string, HabitOccurrence>()
  for (const habit of liveHabits) {
    const turn = habitOccurrence(habit, now)
    if (turn) occurrences.set(habit.id, turn)
  }
  /** いまの回が、その欄（明日・来週）にある習慣。この列に下ろしたやることがあれば、そちらだけを出す */
  const turnsIn = (list: PlaceTarget): Habit[] =>
    liveHabits
      .filter((x) => occurrences.get(x.id)?.list === list)
      .filter((x) => activeHabitChild(x, data.tasks, now)?.horizon !== listColumn(list))
      .sort(byOrder)

  return HORIZONS.map((h) => {
    const visible = data.tasks.filter((t) => effectiveHorizon(t, now) === h && isVisible(t, now))
    const main = h === 'today' ? visible.filter((t) => !isForTomorrow(t, now)) : h === 'week' ? visible.filter((t) => !isForNextWeek(t, now)) : visible
    const tomorrow = h === 'today' ? visible.filter((t) => isForTomorrow(t, now)) : []
    const nextWeek = h === 'week' ? visible.filter((t) => isForNextWeek(t, now)) : []
    const habitPeriod = HORIZON_HABIT_PERIOD[h]
    const habitView = (habit: Habit, auto: boolean, dueDay?: Date): HabitView => {
      // 毎年の日付を決めたものは、どの欄でも「いまの回」（次の 1 回）で見る
      const turn = occurrences.get(habit.id)
      if (turn) dueDay = turn.due
      // 「その日」で出している前の期間（先月など）の分は、その期間のチェックで見る
      // ◯か月ごとは、どの列でも「前にやってから」で見る
      const checked = turn
        ? turn.checked
        : isRolling(habit)
          ? habitChecked(habit, now)
          : auto && dueDay
            ? habitDoneInPeriod(habit, dueDay)
            : habitChecked(habit, now)
      const skipped =
        !checked &&
        (turn ? !!turn.skipped : habitSkippedInPeriod(habit, !isRolling(habit) && auto && dueDay ? dueDay : now))
      const child = activeHabitChild(habit, data.tasks, now)
      return {
        habit,
        checked,
        skipped,
        project: habit.projectId ? projects.get(habit.projectId) : undefined,
        faded: !!child && !checked && !auto,
        placedTo: child && !auto ? (isForTomorrow(child, now) ? 'tomorrow' : isForNextWeek(child, now) ? 'nextweek' : (child.horizon as BoardHorizon)) : undefined,
        auto,
        dueDay: dueDay ?? whenDate(habit, now),
      }
    }
    const live = liveHabits
    // 毎年の日付を決めたものは、次の回が「1年」の欄にあるときだけ、1年の列に並べる（近づいたら、近い欄へ 1 行だけ出す）
    const own = habitPeriod
      ? live
          .filter((x) => x.period === habitPeriod && (!occurrences.has(x.id) || occurrences.get(x.id)!.list === h))
          .sort(byOrder)
          .map((x) => habitView(x, false))
      : []
    // 毎月の習慣で「その日」が近いもの（今日の列: その日を過ぎてまだのもの／今週の列: その日が今週のもの）と、
    // 毎年の日付を決めたもので、次の回がこの列のもの
    const autos: HabitView[] = []
    for (const habit of live.filter((x) => x.period !== habitPeriod).sort(byOrder)) {
      const turn = occurrences.get(habit.id)
      const due = turn ? (turn.list === h ? turn.due : undefined) : autoDue(habit, h, now)
      if (!due) continue
      // この列に下ろしたもの（やること）があれば、そちらだけを出す（同じものを 2 行出さない）
      const copy = activeHabitChild(habit, data.tasks, now)
      if (copy && copy.horizon === h) continue
      autos.push(habitView(habit, true, due))
    }
    const habits = [...own, ...autos]
    return {
      horizon: h,
      habitPeriod,
      habits,
      tasks: numbered(main).map(({ task, label }) => view(task, label)),
      tomorrow: numbered(tomorrow).map(({ task, label }) => view(task, label)),
      nextWeek: numbered(nextWeek).map(({ task, label }) => view(task, label)),
      tomorrowHabits: h === 'today' ? turnsIn('tomorrow').map((x) => habitView(x, true)) : [],
      nextWeekHabits: h === 'week' ? turnsIn('nextweek').map((x) => habitView(x, true)) : [],
      ended: habitPeriod ? endedHabits(data.habits.filter((x) => x.period === habitPeriod)) : [],
    }
  })
}

// ─── 変更（保存するものを返す。画面の外で保存する） ─────────────────

/**
 * 変更（保存するもの）。関数は、データを直接は変えずに、これを返す。
 * アプリは、これを保存先に書き、applyChanges で手元のデータにも当てる
 */
export interface Changes {
  tasks?: Task[]
  habits?: Habit[]
  projects?: Project[]
  deleteTaskIds?: string[]
  deleteHabitIds?: string[]
  deleteProjectIds?: string[]
}

const iso = (now: Date) => now.toISOString()

/** 同じ列・同じ優先度の末尾の順番（列は、日付から決まる目標なども含めて、いま出ている列で数える） */
function nextOrder(tasks: Task[], horizon: Horizon, priority: Priority, now: Date): number {
  const same = tasks.filter((t) => t.priority === priority && effectiveHorizon(t, now) === horizon)
  return same.length === 0 ? 0 : Math.max(...same.map((t) => t.order)) + 1
}

export function newTask(
  data: PlannerData,
  input: { title: string; horizon: Horizon; priority: Priority; tomorrow?: boolean; nextWeek?: boolean; projectId?: string; due?: string },
  now: Date,
): Task {
  const t = iso(now)
  // 日付のあるもの・プロジェクトの目標は、出る列が日付などから決まるので、その列の末尾に
  const column = effectiveHorizon({ horizon: input.horizon, projectId: input.projectId, due: input.due } as Task, now)
  return {
    id: crypto.randomUUID(),
    title: input.title,
    horizon: input.horizon,
    priority: input.priority,
    order: nextOrder(data.tasks, column, input.priority, now),
    ...(input.tomorrow ? { placedFor: placedForKey('tomorrow', now) } : {}),
    ...(input.nextWeek ? { placedFor: placedForKey('nextweek', now) } : {}),
    ...(input.projectId ? { projectId: input.projectId } : {}),
    ...(input.due ? { due: input.due } : {}),
    createdAt: t,
    updatedAt: t,
  }
}

/**
 * 下ろす（「今日やる」「明日やる」「今週やる」など）。
 * 元は残したまま、下ろした先に同じ名前・同じ優先度の項目を作る。
 * すでに下ろしてあって、まだ終えていなければ、そちらを動かす（2 つにはしない）。
 */
export function placeDown(data: PlannerData, task: Task, target: PlaceTarget, now: Date): Changes {
  const t = iso(now)
  const horizon: BoardHorizon = target === 'tomorrow' ? 'today' : target === 'nextweek' ? 'week' : target
  const existing = activeChild(task, data.tasks, now)
  const deleteTaskIds = existing && !existing.doneAt ? descendantsOf(data.tasks, existing.id, now).concat(existing.id) : []
  const child: Task = {
    id: crypto.randomUUID(),
    title: task.title,
    horizon,
    priority: task.priority,
    order: nextOrder(data.tasks, horizon, task.priority, now),
    parentId: task.id,
    // 習慣から下ろしたものを、さらに下ろしたときも、どの習慣のものかを持たせる（終えたら習慣にチェックが付くように）
    ...(task.habitId ? { habitId: task.habitId } : {}),
    ...(placedForKey(target, now) ? { placedFor: placedForKey(target, now) } : {}),
    ...(task.projectId ? { projectId: task.projectId } : {}),
    ...(task.due ? { due: task.due } : {}),
    ...(task.note ? { note: task.note } : {}),
    createdAt: t,
    updatedAt: t,
  }
  return { tasks: [child], deleteTaskIds }
}

/** 下ろした先から戻す（↩）。下ろした先の項目を消すと、元の薄い表示が戻る */
export function returnUp(data: PlannerData, task: Task, now: Date): Changes {
  return { deleteTaskIds: [task.id, ...descendantsOf(data.tasks, task.id, now)] }
}

/**
 * 列を移す。下ろした先の項目は、そのまま。
 * 日付のあるもの・プロジェクトの目標は、出る列が日付から決まるので動かさない（列に出すときは placeDown で下ろす）
 */
export function moveTo(data: PlannerData, task: Task, horizon: Horizon, now: Date): Changes {
  if (task.horizon === horizon || followsDue(task) || isProjectGoal(task)) return {}
  const { placedFor: _p, ...rest } = task
  return { tasks: [{ ...rest, horizon, order: nextOrder(data.tasks, horizon, task.priority, now), updatedAt: iso(now) }] }
}

/** 生きている子孫（下ろした先、さらにその先）。データが壊れて輪になっていても止まる */
function descendantsOf(tasks: Task[], id: string, now: Date, seen = new Set<string>([id])): string[] {
  const out: string[] = []
  for (const t of tasks) {
    if (t.parentId !== id || seen.has(t.id) || isExpired(t, now)) continue
    seen.add(t.id)
    out.push(t.id, ...descendantsOf(tasks, t.id, now, seen))
  }
  return out
}

/**
 * 終える・終えたのを取り消す（やめたものなら、やめたのを取り消す）。
 * 下ろした先で終えたら、元（さらにその元）も終える。元で終えたら、生きている下ろした先も終える。
 */
export function toggleDone(data: PlannerData, task: Task, now: Date): Changes {
  const finishing = !task.doneAt
  const tasks = doneTasks(data, task, finishing, now)
  // やめたのを取り消すときは、習慣のチェックには触れない（やめたときに付けていないので）。
  // 習慣から下ろしたものなら、やめたときに中止にした習慣の回を、元に戻す
  if (task.canceled) {
    const id = habitIdOf(task, new Map(data.tasks.map((t) => [t.id, t])))
    const habit = id ? data.habits.find((x) => x.id === id) : undefined
    const at = task.doneAt ? new Date(task.doneAt) : undefined
    const back = habit && at && !Number.isNaN(at.getTime()) ? withoutSkip(habit, at, now) : undefined
    return back && back !== habit ? { tasks, habits: [back] } : { tasks }
  }
  // 習慣から下ろしたもの（さらに下ろしたものも）なら、習慣の今の期間のチェックも合わせる。
  // 取り消すときは、今の期間に終えたものだけ（前の期間に終えたものを取り消しても、今の期間のチェックは外さない）
  const habitId = habitIdOf(task, new Map(data.tasks.map((t) => [t.id, t])))
  const habit = habitId ? data.habits.find((x) => x.id === habitId) : undefined
  if (!habit) return { tasks }
  // 次の 1 回だけを出す習慣（間隔のあるもの・毎年の日付つき）: 写しは、その回のもの。その回のチェックを合わせる
  if (isRolling(habit) || isYearlyDated(habit)) {
    const next = turnHabitChecked(habit, task, finishing, now)
    return next === habit ? { tasks } : { tasks, habits: [next] }
  }
  if (!finishing && !inSamePeriod(habit.period, task.doneAt, now)) return { tasks }
  if (habitChecked(habit, now) !== finishing) return { tasks, habits: [toggleHabit(habit, now)] }
  return { tasks }
}

/**
 * 次の 1 回だけを出す習慣の写し（下ろしたやること）を、終えた・取り消したときの、習慣のチェック（変えなければ、そのままの habit）。
 * - 間隔のあるもの: 終えたら、今日やったことにする。取り消したら、写しを終えた日のチェックを外す
 * - 毎年の日付つき: 終えたら、いまの回（来年の回のこともある）を済みにする。取り消したら、その回のチェックを外す
 *   （終えた次の日からは、次の回が出ているので、その 1 つ前の回）
 */
function turnHabitChecked(habit: Habit, task: Task, finishing: boolean, now: Date): Habit {
  if (isRolling(habit)) {
    if (finishing) return habitChecked(habit, now) ? habit : toggleHabit(habit, now)
    const day = task.doneAt ? new Date(task.doneAt) : undefined
    if (!day || Number.isNaN(day.getTime())) return habit
    if (dayKey(day) === dayKey(now)) return habitChecked(habit, now) ? toggleHabit(habit, now) : habit
    return withoutCheckDay(habit, dayKey(day), now)
  }
  const turn = yearlyOccurrence(habit, now)
  if (!turn) return habit
  if (finishing) return turn.checked ? habit : toggleTurn(habit, turn.due, now)
  const due = turn.checked ? turn.due : yearlyDate(habit, turn.due.getFullYear() - 1)
  return due && habitDoneInPeriod(habit, due) ? withoutYear(habit, due.getFullYear(), now) : habit
}

/** 毎年の日付つきの、その回のチェックを付ける・外す（年をまたぐ回は、その回の日付で記録する） */
function toggleTurn(habit: Habit, due: Date, now: Date): Habit {
  return periodKey('year', due) !== periodKey('year', now) ? toggleHabitOnDay(habit, due, now) : toggleHabit(habit, now)
}

/** その日のチェックを外す（記録から消す。今のチェックがその日なら、残った記録のいちばん新しい日にする） */
function withoutCheckDay(habit: Habit, key: string, now: Date): Habit {
  const history = habit.history ?? []
  const at = habit.checkedAt ? new Date(habit.checkedAt) : undefined
  const atKey = at && !Number.isNaN(at.getTime()) ? dayKey(at) : undefined
  if (!history.includes(key) && atKey !== key) return habit
  const { checkedAt, ...rest } = habit
  const kept = history.filter((d) => d !== key)
  const before = [...kept].sort().pop()
  const keptAt = atKey !== key ? checkedAt : before ? iso(noonOf(before)) : undefined
  return withLevelsKept({ ...rest, ...(keptAt ? { checkedAt: keptAt } : {}), history: kept, updatedAt: iso(now) })
}

/** その年のチェックを外す（その年の記録と、今のチェックがその年なら、それも消す） */
function withoutYear(habit: Habit, year: number, now: Date): Habit {
  const { checkedAt, ...rest } = habit
  const at = checkedAt ? new Date(checkedAt) : undefined
  const keepAt = !!at && !Number.isNaN(at.getTime()) && at.getFullYear() !== year
  const history = (habit.history ?? []).filter((d) => noonOf(d).getFullYear() !== year)
  return withLevelsKept({ ...rest, ...(keepAt ? { checkedAt } : {}), history, updatedAt: iso(now) })
}

/**
 * 終える・取り消す項目（その項目と、生きている下ろした先、元）。習慣のチェックは合わせない。
 * at は、終えた日時（前の日に終えたことにするときは、その日。書き換えた日時 updatedAt は、いつも今にする）。
 * redo が true なら、もう終えているものの終えた日時も、at に変える
 */
function doneTasks(data: PlannerData, task: Task, finishing: boolean, now: Date, at: Date = now, redo = false): Task[] {
  const byId = new Map(data.tasks.map((t) => [t.id, t]))
  byId.set(task.id, task)
  const ids = new Set<string>([task.id, ...descendantsOf(data.tasks, task.id, now), ...ancestorsOf(task, byId).map((p) => p.id)])
  const t = iso(now)
  const d = iso(at)
  return [...ids]
    .map((id) => byId.get(id))
    .filter((x): x is Task => !!x)
    .map((x) => {
      const { doneAt: _d, canceled: _c, ...rest } = x
      return finishing ? { ...x, doneAt: redo ? d : (x.doneAt ?? d), updatedAt: t } : { ...rest, updatedAt: t }
    })
}

/**
 * やめる（やらないことにする）。終えたのと同じく列から消える（その期間が過ぎるまでは、✕ と取り消し線で残る）。
 * 下ろした先・元も一緒に（終えるときと同じ。下ろした先は、同じものを短い列に置いたものなので）。
 * もう終えたものには付けない。習慣から下ろしたものでも、習慣のチェックは付けない（習慣をやめるのは「卒業・お休み」）。
 * 習慣から下ろしたものは、習慣のその回を中止にする（skipHabit と同じ。振り返りでは、数えない回）。
 * 取り消すときは toggleDone（✕ を押す。習慣の中止も戻る）
 */
export function cancelTask(data: PlannerData, task: Task, now: Date): Changes {
  if (task.doneAt) return {}
  const byId = new Map(data.tasks.map((t) => [t.id, t]))
  byId.set(task.id, task)
  const ids = new Set<string>([task.id, ...descendantsOf(data.tasks, task.id, now), ...ancestorsOf(task, byId).map((p) => p.id)])
  const t = iso(now)
  const tasks = [...ids]
    .map((id) => byId.get(id))
    .filter((x): x is Task => !!x && !x.doneAt)
    .map((x) => ({ ...x, doneAt: t, canceled: true as const, updatedAt: t }))
  if (!tasks.length) return {}
  // 習慣から下ろしたもの（今回だけ、やることにしたもの）なら、習慣のその回も中止にする
  // （やめた写しは、習慣とのつながりが切れるので、中止にしないと、習慣の行が「まだ」でまた出てくる）
  const habitId = habitIdOf(task, byId)
  const habit = habitId ? data.habits.find((x) => x.id === habitId) : undefined
  const skipped = habit ? withSkip(habit, turnDay(habit, now), now) : undefined
  return skipped && skipped !== habit ? { tasks, habits: [skipped] } : { tasks }
}

// ─── 中止（今回はお休み。臨時の開催中止など） ─────────────────

/** 中止の記録の上限（古いものから消す） */
export const HABIT_SKIPS_LIMIT = 200

/** 習慣の、いま片づける回の日（毎年の日付つきは、いまの回の日。ほかは今日） */
function turnDay(habit: Habit, now: Date): Date {
  return yearlyOccurrence(habit, now)?.due ?? now
}

/** その回（day を含む期間）を中止にした形（もう済み・もう中止なら、そのままの habit） */
function withSkip(habit: Habit, day: Date, now: Date): Habit {
  const at = isRolling(habit) ? now : day
  if (habitClosedInPeriod(habit, at)) return habit
  const key = dayKey(at)
  const skips = [...(habit.skips ?? []).filter((d) => d !== key), key].sort().slice(-HABIT_SKIPS_LIMIT)
  return { ...habit, skips, updatedAt: iso(now) }
}

/** その回（day を含む期間。毎年の日付つきは、day にいちばん近い回）の中止を取り消した形（中止が無ければ、そのままの habit） */
function withoutSkip(habit: Habit, day: Date, now: Date): Habit {
  const skips = habit.skips ?? []
  let drop: (d: string) => boolean
  if (isYearlyDated(habit)) {
    // 中止にした回の日は、中止にした日と違う（来年の回を早めに中止にしたときなど）。1 年以内で、いちばん近いもの
    const near = skips
      .map((d) => ({ d, gap: Math.abs(noonOf(d).getTime() - day.getTime()) }))
      .filter((x) => x.gap <= 366 * 86400000)
      .sort((a, b) => a.gap - b.gap)[0]
    drop = (d) => d === near?.d
  } else if (isRolling(habit)) {
    drop = (d) => d === dayKey(day)
  } else {
    const key = periodKey(habit.period, day)
    drop = (d) => periodKey(habit.period, noonOf(d)) === key
  }
  const kept = skips.filter((d) => !drop(d))
  if (kept.length === skips.length) return habit
  const { skips: _s, ...rest } = habit
  return { ...rest, ...(kept.length ? { skips: kept } : {}), updatedAt: iso(now) }
}

/**
 * 今回を中止にする（臨時のお休み・開催中止など）。その回は、済みと同じく「その日」の欄から外れるが、
 * できた数には入れない（振り返りでは、数えない期間）。◯日ごと などは、今日から次の回を数える。
 * day は、その回の日（行に出している回。前の期間の「その日」を出しているときなど）。省略すると今日（毎年の日付つきは、いまの回）。
 * 今回だけ、やることにしていた（下ろした）なら、そのやることも、やめたことにする。もう済んだ回には付けない
 */
export function skipHabit(data: PlannerData, habit: Habit, day: Date | undefined, now: Date): Changes {
  const next = withSkip(habit, day ?? turnDay(habit, now), now)
  if (next === habit) return {}
  const copy = activeHabitChild(habit, data.tasks, now)
  const canceled = copy && !copy.doneAt ? cancelTask({ ...data, habits: data.habits.filter((x) => x.id !== habit.id) }, copy, now).tasks : undefined
  return canceled?.length ? { habits: [next], tasks: canceled } : { habits: [next] }
}

/** 中止を取り消す（その回は、また「まだ」に戻る）。day は、中止にした回の日（省略すると今日） */
export function unskipHabit(habit: Habit, day: Date | undefined, now: Date): Changes {
  const next = withoutSkip(habit, day ?? now, now)
  return next === habit ? {} : { habits: [next] }
}

/** 同じ列・同じ優先度の中で、1 つ上・下と入れ替える */
export function moveStep(data: PlannerData, task: Task, step: -1 | 1, now: Date): Changes {
  const column = effectiveHorizon(task, now)
  const same = data.tasks
    .filter(
      (t) =>
        t.priority === task.priority &&
        effectiveHorizon(t, now) === column &&
        isVisible(t, now) &&
        isForTomorrow(t, now) === isForTomorrow(task, now) &&
        isForNextWeek(t, now) === isForNextWeek(task, now),
    )
    .sort(byOrder)
  const i = same.findIndex((t) => t.id === task.id)
  const j = i + step
  if (i < 0 || j < 0 || j >= same.length) return {}
  const t = iso(now)
  // 入れ替えてから 0, 1, 2 … と振り直す（同じ order が並んでいても動くように）。変わったものだけ保存する
  const swapped = [...same]
  ;[swapped[i], swapped[j]] = [swapped[j], swapped[i]]
  const before = new Map(same.map((x) => [x.id, x.order]))
  return {
    tasks: swapped.map((x, k) => ({ ...x, order: k, updatedAt: t })).filter((x) => before.get(x.id) !== x.order),
  }
}

/** 優先度を変える（新しい優先度の末尾へ） */
export function setPriority(data: PlannerData, task: Task, priority: Priority, now: Date): Changes {
  if (task.priority === priority) return {}
  return { tasks: [{ ...task, priority, order: nextOrder(data.tasks, effectiveHorizon(task, now), priority, now), updatedAt: iso(now) }] }
}

/** 消す（下ろした先も一緒に消す） */
export function removeTask(data: PlannerData, task: Task, now: Date): Changes {
  const ids = [task.id, ...descendantsOf(data.tasks, task.id, now)]
  // 消す目標を「中身」にしていたプロジェクトは、つなぎだけ外す（プロジェクトは残す）
  const projects = unlinkedFrom(data, new Set(ids), now)
  return { deleteTaskIds: ids, ...(projects.length ? { projects } : {}) }
}

/** 消える目標（ids）を中身にしていたプロジェクトの、つなぎを外したもの */
function unlinkedFrom(data: PlannerData, ids: Set<string>, now: Date, except = new Set<string>()): Project[] {
  return data.projects
    .filter((p) => p.goalId && ids.has(p.goalId) && !except.has(p.id))
    .map(({ goalId: _g, ...rest }) => ({ ...rest, updatedAt: iso(now) }))
}

// ─── 習慣 ───────────────────────────────────────────────────

export function newHabit(
  data: PlannerData,
  /** every: 「◯か月ごと」（2 以上。period が 'month' のときだけ） */
  input: { title: string; period: Period; projectId?: string; every?: number },
  now: Date,
): Habit {
  const same = data.habits.filter((h) => h.period === input.period)
  const t = iso(now)
  return {
    id: crypto.randomUUID(),
    title: input.title,
    period: input.period,
    ...(input.period !== 'year' && input.every && Number.isInteger(input.every) && input.every >= 2 && input.every <= EVERY_MAX ? { every: input.every } : {}),
    order: same.length === 0 ? 0 : Math.max(...same.map((h) => h.order)) + 1,
    ...(input.projectId ? { projectId: input.projectId } : {}),
    createdAt: t,
    updatedAt: t,
  }
}

/**
 * 習慣のチェックを付ける・外す（今の期間の分）。
 * ◯か月ごとは、付けると「今日やった」になり（次の期日は、今日から数える）、
 * 外すと、いちばん新しいチェックを消す（その前のチェックがあれば、そこから数え直す）
 */
export function toggleHabit(habit: Habit, now: Date): Habit {
  const { checkedAt: _c, ...rest } = habit
  const t = iso(now)
  const history = habit.history ?? []
  if (isRolling(habit)) {
    if (!habitChecked(habit, now)) return withLevelsKept({ ...rest, checkedAt: t, ...withHistoryDay(habit, dayKey(now)), updatedAt: t })
    // 外す: 今日のチェックを消す（その前のチェックがあれば、そこから数え直す）
    const kept = history.filter((d) => d !== dayKey(now))
    const before = [...kept].sort().pop()
    return withLevelsKept({ ...rest, ...(before ? { checkedAt: iso(noonOf(before)) } : {}), history: kept, updatedAt: t })
  }
  if (habitDoneInPeriod(habit, now)) {
    // 外す: 今の期間の記録も消す（振り返りから付け直した日も、早めにチェックしてあった分も。時間軸と振り返りが食い違わないように）
    const key = periodKey(habit.period, now)
    return withLevelsKept({ ...rest, history: history.filter((d) => periodKey(habit.period, noonOf(d)) !== key), updatedAt: t })
  }
  return withLevelsKept({ ...rest, checkedAt: t, ...withHistoryDay(habit, dayKey(now)), updatedAt: t })
}

/**
 * 記録に日を足す（上限を超えたら古い日から消し、残っている一番古い日を historyFrom に覚える）。
 * 3 段階を付けた習慣は、新しくチェックした日を「低」にする（中・上は、あとで上げる）
 */
function withHistoryDay(habit: Habit, key: string): Pick<Habit, 'history' | 'historyFrom' | 'levels'> {
  const before = habit.history ?? []
  const all = [...new Set([...before, key])].sort()
  const levels = habit.tiers && !before.includes(key) && !habit.levels?.[key] ? { levels: { ...habit.levels, [key]: 1 as const } } : {}
  if (all.length <= HABIT_HISTORY_LIMIT) return { history: all, ...(habit.historyFrom ? { historyFrom: habit.historyFrom } : {}), ...levels }
  const kept = all.slice(-HABIT_HISTORY_LIMIT)
  return { history: kept, historyFrom: habit.historyFrom && habit.historyFrom > kept[0] ? habit.historyFrom : kept[0], ...levels }
}

/** 段階の記録（levels）を、記録（history）に残っている日だけにする（1 つも無ければ消す） */
function withLevelsKept(habit: Habit): Habit {
  if (!habit.levels) return habit
  const days = new Set(habit.history ?? [])
  const kept = Object.entries(habit.levels).filter(([d]) => days.has(d))
  const { levels: _l, ...rest } = habit
  return kept.length ? { ...rest, levels: Object.fromEntries(kept) as Record<string, HabitLevel> } : rest
}

/**
 * 習慣を「◯日ごと・◯週間ごと・◯か月ごと」（前にやってから数える）にする・間隔を変える。
 * every が undefined（か 2 未満）なら、間隔を外して、ふつうのくり返し（毎日・毎週・毎月）に戻す。
 * unit は単位（決めなければ、今のくり返しのまま。毎年のものは、か月）。くり返し（period）は、その単位になる。
 * チェックの記録は、そのまま（いちばん新しいチェックの日から数える）
 */
export function setHabitEvery(habit: Habit, every: number | undefined, now: Date, unit?: EveryUnit): Habit {
  const { every: _e, ...rest } = habit
  const n = every && Number.isInteger(every) && every >= 2 && every <= EVERY_MAX ? every : undefined
  const period: EveryUnit = unit ?? (habit.period === 'year' ? 'month' : habit.period)
  return { ...rest, ...(n ? { period, every: n } : {}), updatedAt: iso(now) }
}

/**
 * 「◯か月ごと」の習慣の、前にやった日を決める・直す（次の期日は、この日から数える）。
 * 今の「前にやった日」（いちばん新しいチェック）を、その日に置き換える。day が undefined なら、消すだけ
 * （その前のチェックがあれば、そこから数え直す。無ければ「まだ 1 回もやっていない」）。先の日（明日より先）は、何もしない。
 * 決めた日より後の記録が残っていれば、それも消す（決めた日が、いちばん新しい記録＝前にやった日になるように）
 */
export function setHabitLastDone(habit: Habit, day: Date | undefined, now: Date): Habit {
  if (day && dayKey(day) > dayKey(now)) return habit
  const last = rollingLast(habit)
  if (day && last && dayKey(day) === dayKey(last)) return habit
  if (!day && !last) return habit
  const t = iso(now)
  const { checkedAt: _c, ...rest } = habit
  const kept = (habit.history ?? []).filter((d) => (!last || d !== dayKey(last)) && (!day || d <= dayKey(day)))
  const base: Habit = { ...rest, history: kept }
  if (!day) {
    const before = [...kept].sort().pop()
    return withLevelsKept({ ...base, ...(before ? { checkedAt: iso(noonOf(before)) } : {}), updatedAt: t })
  }
  const at = dayKey(day) === dayKey(now) ? now : noonOf(dayKey(day))
  return withLevelsKept({ ...base, checkedAt: iso(at), ...withHistoryDay(base, dayKey(day)), updatedAt: t })
}

/** 3 段階の中身 1 つの長さの上限（文字） */
export const TIER_TEXT_LIMIT = 30

/**
 * 習慣に 3 段階（低・中・上）を付ける・中身を変える。undefined なら 3 段階をやめる
 * （それまでの段階の記録は残す。振り返りの色はそのまま）。中身はどれも空でもよい
 */
export function setHabitTiers(habit: Habit, tiers: HabitTiers | undefined, now: Date): Habit {
  const { tiers: _t, ...rest } = habit
  if (!tiers) return { ...rest, updatedAt: iso(now) }
  const clean: HabitTiers = {}
  for (const k of ['low', 'mid', 'top'] as const) {
    const v = tiers[k]?.trim().slice(0, TIER_TEXT_LIMIT)
    if (v) clean[k] = v
  }
  return { ...rest, tiers: clean, updatedAt: iso(now) }
}

// ─── 回数を数えるルーチン（Habit.reps） ─────────────────────────

/** 回数のめざす数の上限 */
export const REPS_LIMIT = 9999

/** 回数を数える期間の名前（毎日なら日・毎週なら週 …。間隔のある習慣は日） */
function repsKey(habit: Habit, day: Date): string {
  return isRolling(habit) ? dayKey(day) : periodKey(habit.period, day)
}

/** その日を含む期間に数えた回数（回数を数えるルーチンでなければ 0） */
export function habitRepsOn(habit: Habit, day: Date): number {
  const log = habit.reps?.log
  if (!log) return 0
  const key = repsKey(habit, day)
  return Object.entries(log).reduce((sum, [d, n]) => (repsKey(habit, noonOf(d)) === key ? sum + n : sum), 0)
}

/**
 * 回数を数えるルーチンにする・めざす回数を変える（target が undefined なら、やめる。数えた記録も消す）。
 * done を渡すと、その日を含む期間の回数を、その数に直す（その日の記録で合わせる）
 */
export function setHabitReps(habit: Habit, input: { target: number; done?: number; day?: Date } | undefined, now: Date): Habit {
  const { reps: _r, ...rest } = habit
  if (!input) return { ...rest, updatedAt: iso(now) }
  if (!Number.isFinite(input.target)) return habit
  const target = Math.min(REPS_LIMIT, Math.max(1, Math.round(input.target)))
  let log = habit.reps?.log
  if (input.done !== undefined && Number.isFinite(input.done)) {
    const day = input.day ?? now
    const diff = Math.max(0, Math.round(input.done)) - habitRepsOn(habit, day)
    log = logReps(log, logDay(habit, day, now), diff)
  }
  return { ...rest, reps: { target, ...(log && Object.keys(log).length ? { log } : {}) }, updatedAt: iso(now) }
}

/** 数えた回数を記録する日（行に出している期間が今の期間なら今日、前・次の期間の分なら、その日） */
function logDay(habit: Habit, day: Date, now: Date): string {
  return repsKey(habit, day) === repsKey(habit, now) ? dayKey(now) : dayKey(day)
}

/** 日ごとの記録に足す（0 になった日は消す。古い日から消して、HABIT_HISTORY_LIMIT 日分まで） */
function logReps(log: Record<string, number> | undefined, key: string, diff: number): Record<string, number> | undefined {
  if (!diff) return log
  const next = { ...(log ?? {}) }
  const sum = Math.max(0, (next[key] ?? 0) + diff)
  if (sum) next[key] = sum
  else delete next[key]
  const days = Object.keys(next).sort()
  for (const d of days.slice(0, Math.max(0, days.length - HABIT_HISTORY_LIMIT))) delete next[d]
  return Object.keys(next).length ? next : undefined
}

/**
 * 回数を 1 回足す・へらす（delta は 1・-1 など）。day は、行に出している期間の日（「その日」で出している前の期間の分なら、その日）。
 * 足して、めざす回数に届いたら、check（その行のチェックを付ける変更。もう済みなら渡さない）も一緒に返す。
 * へらすときは、チェックを変えない。0 より下にはならない
 */
export function addHabitRep(
  data: PlannerData,
  habit: Habit,
  delta: number,
  day: Date,
  now: Date,
  check?: (data: PlannerData, habit: Habit) => Changes,
): Changes {
  if (!habit.reps || !Number.isFinite(delta) || delta === 0) return {}
  const before = habitRepsOn(habit, day)
  const diff = Math.max(-before, Math.round(delta))
  if (!diff) return {}
  const log = logReps(habit.reps.log, logDay(habit, day, now), diff)
  const next: Habit = { ...habit, reps: { target: habit.reps.target, ...(log ? { log } : {}) }, updatedAt: iso(now) }
  const counted: Changes = { habits: [next] }
  if (diff < 0 || !check || before + diff < habit.reps.target) return counted
  const checked = check(applyChanges(data, counted), next)
  const habits = new Map([next, ...(checked.habits ?? [])].map((h) => [h.id, h]))
  return { ...checked, habits: [...habits.values()] }
}

/** その日を含む期間に、チェックした日（その日にチェックがあればその日、無ければ期間の中でいちばん新しい日） */
export function checkDayIn(habit: Habit, day: Date): string | undefined {
  const history = habit.history ?? []
  if (history.includes(dayKey(day))) return dayKey(day)
  const key = periodKey(habit.period, day)
  return history.filter((d) => periodKey(habit.period, noonOf(d)) === key).sort().pop()
}

/**
 * どこまでできたか（1 低・2 中・3 上）を決める。その日を含む期間のチェックに付ける
 * （時間軸・プロジェクトでは今日、振り返りではその日）。チェックが無ければ変えない
 */
export function setHabitLevel(habit: Habit, day: Date, level: HabitLevel, now: Date): Habit {
  const key = checkDayIn(habit, day)
  if (!key || habit.levels?.[key] === level) return habit
  return { ...habit, levels: { ...habit.levels, [key]: level }, updatedAt: iso(now) }
}

/** 習慣の記録を残す日数の上限 */
export const HABIT_HISTORY_LIMIT = 800

// ─── 習慣を終える（卒業・お休み）・また始める ─────────────────────

/** 終えた習慣（卒業・お休み）だけを、新しく終えた順に */
export function endedHabits(habits: Habit[]): Habit[] {
  return habits.filter((h) => h.endedAt).sort((a, b) => b.endedAt!.localeCompare(a.endedAt!))
}

/**
 * 習慣を終える（卒業・お休み）。チェックの記録は残し、時間軸・プロジェクトのチェックの一覧からは外す
 * （一番下の「これまでの習慣」に出る）。下ろした先で、まだ終えていないやることは消す。
 * もう終えている習慣なら、終えた日はそのままで、終え方とひとことだけを変える
 */
export function endHabit(data: PlannerData, habit: Habit, as: HabitEnd, endNote: string, now: Date): Changes {
  const t = iso(now)
  const { endNote: _n, ...rest } = habit
  const note = endNote.trim()
  const next: Habit = { ...rest, endedAt: habit.endedAt ?? t, endedAs: as, ...(note ? { endNote: note } : {}), updatedAt: t }
  const open = habit.endedAt ? [] : openHabitCopies(data, habit, now)
  return { habits: [next], ...(open.length ? { deleteTaskIds: open } : {}) }
}

/**
 * 習慣を完全に消す（記録も）。下ろした先で、まだ終えていないやることも消す（終えたものは、振り返りに残すので消さない）
 */
export function removeHabit(data: PlannerData, habit: Habit, now: Date): Changes {
  const open = openHabitCopies(data, habit, now)
  return { deleteHabitIds: [habit.id], ...(open.length ? { deleteTaskIds: open } : {}) }
}

/** その習慣から下ろして（さらに下ろしたものも）、まだ終えていない、生きているやること */
function openHabitCopies(data: PlannerData, habit: Habit, now: Date): string[] {
  const byId = new Map(data.tasks.map((t) => [t.id, t]))
  return data.tasks.filter((x) => !x.doneAt && !isExpired(x, now) && habitIdOf(x, byId) === habit.id).map((x) => x.id)
}

/**
 * 終えた習慣を、また始める（同じ期間の習慣の一番下へ）。
 * 終えた日と同じ日なら、終えたのを取り消すだけ。別の日なら、休んでいた間（breaks）を残す
 * （振り返りで、休んでいた日を「できなかった日」に数えないため）
 */
export function resumeHabit(data: PlannerData, habit: Habit, now: Date): Changes {
  if (!habit.endedAt) return {}
  const t = iso(now)
  const { endedAt, endedAs, endNote, breaks: _b, ...rest } = habit
  const sameDay = dayKey(new Date(endedAt)) === dayKey(now)
  const gap: HabitBreak = { endedAt, endedAs: endedAs ?? 'paused', ...(endNote ? { endNote } : {}), resumedAt: t }
  const breaks = sameDay ? (habit.breaks ?? []) : [...(habit.breaks ?? []), gap]
  const same = data.habits.filter((h) => h.period === habit.period && !h.endedAt && h.id !== habit.id)
  const order = same.length === 0 ? 0 : Math.max(...same.map((h) => h.order)) + 1
  return { habits: [{ ...rest, ...(breaks.length ? { breaks } : {}), order, updatedAt: t }] }
}

// ─── プロジェクト ─────────────────────────────────────────────

export function newProject(data: PlannerData, input: { name: string; color: string; parentId?: string }, now: Date): Project {
  const t = iso(now)
  const siblings = data.projects.filter((p) => p.parentId === input.parentId)
  return {
    id: crypto.randomUUID(),
    name: input.name,
    color: input.color,
    order: siblings.length === 0 ? 0 : Math.max(...siblings.map((p) => p.order)) + 1,
    ...(input.parentId ? { parentId: input.parentId } : {}),
    createdAt: t,
    updatedAt: t,
  }
}

/** テーマの中のプロジェクト（順番どおり） */
export function childProjects(data: PlannerData, parentId: string): Project[] {
  return data.projects.filter((p) => p.parentId === parentId).sort((a, b) => a.order - b.order)
}

/** いちばん上に並べるカード（テーマ・プロジェクト）。入っているテーマが見つからないものも上に出す */
export function topProjects(data: PlannerData): Project[] {
  const ids = new Set(data.projects.map((p) => p.id))
  return data.projects.filter((p) => !p.parentId || !ids.has(p.parentId)).sort((a, b) => a.order - b.order)
}

/** プロジェクトを消す（期日目標・ルーチン目標も一緒に。列に置いたものも消す。テーマなら中のプロジェクトも） */
export function removeProject(data: PlannerData, project: Project, now = new Date()): Changes {
  const ids = new Set([project.id, ...childProjects(data, project.id).map((p) => p.id)])
  const deleteTaskIds = data.tasks.filter((t) => t.projectId && ids.has(t.projectId)).map((t) => t.id)
  // 消える目標を「中身」にしていた、ほかのプロジェクトは、つなぎだけ外す
  const projects = unlinkedFrom(data, new Set(deleteTaskIds), now, ids)
  return {
    deleteProjectIds: [...ids],
    deleteTaskIds,
    deleteHabitIds: data.habits.filter((h) => h.projectId && ids.has(h.projectId)).map((h) => h.id),
    ...(projects.length ? { projects } : {}),
  }
}

// ─── 回数の目標（リーディング 30/100 回 など） ──────────────────────

/** 回数を数える項目（その項目か、下ろしてきた元のうち回数の目標のもの）。無ければ undefined */
export function countedTask(data: PlannerData, task: Task): Task | undefined {
  if (task.count) return task
  return ancestorsOf(task, new Map(data.tasks.map((t) => [t.id, t]))).find((t) => t.count)
}

/** 回数の目標にできる項目か（下ろした先のコピーや、習慣から下ろしたものは、元で数える） */
export function countable(task: Task): boolean {
  return !task.parentId && !task.habitId
}

/** めざす回数・今の回数の上限 */
const COUNT_LIMIT = 1_000_000

/** 回数が変わった項目の、終えた・終えていないを、回数（めざす数に届いたか）に合わせる */
function followCount(data: PlannerData, next: Task, now: Date): Changes {
  const reached = !!next.count && next.count.done >= next.count.target
  if (reached === !!next.doneAt) return { tasks: [next] }
  // 終える・取り消すのは toggleDone に任せる（下ろした先・元も一緒に）
  const updated: PlannerData = { ...data, tasks: data.tasks.map((t) => (t.id === next.id ? next : t)) }
  return toggleDone(updated, next, now)
}

/**
 * 回数の目標にする・めざす数や今の数を直す（input を渡さなければ、ふつうの項目に戻す。日ごとの記録も消える）。
 * 今の数がめざす数に届いていれば終えたことに、届いていなければ終えていないことにする
 */
export function setCount(data: PlannerData, task: Task, input: { target: number; done: number } | undefined, now: Date): Changes {
  const t = iso(now)
  if (!input) {
    if (!task.count) return {}
    const { count: _c, ...rest } = task
    return { tasks: [{ ...rest, updatedAt: t }] }
  }
  if (!Number.isFinite(input.target) || !Number.isFinite(input.done)) return {}
  const target = Math.min(COUNT_LIMIT, Math.max(1, Math.round(input.target)))
  const done = Math.min(COUNT_LIMIT, Math.max(0, Math.round(input.done)))
  const log = task.count?.log
  return followCount(data, { ...task, count: { target, done, ...(log && Object.keys(log).length ? { log } : {}) }, updatedAt: t }, now)
}

/**
 * 回数を足す（delta は 1・-1 など）。足した数は、その日の記録にも残す。
 * めざす数に届いたら終える。終えた項目には足さない（チェックを外してから）
 */
export function addCount(data: PlannerData, task: Task, delta: number, now: Date): Changes {
  if (!task.count || task.doneAt) return {}
  if (!Number.isFinite(delta)) return {}
  const done = Math.min(COUNT_LIMIT, Math.max(0, task.count.done + Math.round(delta)))
  const added = done - task.count.done
  if (added === 0) return {}
  const day = dayKey(now)
  const log = { ...(task.count.log ?? {}) }
  const sum = (log[day] ?? 0) + added
  if (sum) log[day] = sum
  else delete log[day]
  const count = { target: task.count.target, done, ...(Object.keys(log).length ? { log } : {}) }
  const next = { ...task, count, updatedAt: iso(now) }
  // へらすときは、終えた・終えていないを変えない（チェックを外したあとに 1 回へらして、また終わってしまわないように）
  if (delta < 0) return { tasks: [next] }
  return followCount(data, next, now)
}

// ─── 目標を細かく分ける（中身のプロジェクト） ─────────────────────

/** その目標の「中身」のプロジェクトと、その進み具合（中身の期日目標のうち、終えた数／全部） */
export function goalBreakdown(data: PlannerData, goal: Task): { project: Project; done: number; total: number } | undefined {
  const project = data.projects.find((p) => p.goalId === goal.id)
  if (!project) return undefined
  // やめた目標は、数に入れない（2/5 のうち 1 つをやめたら 2/4）
  const goals = data.tasks.filter((t) => isProjectGoal(t) && t.projectId === project.id && !t.canceled)
  return { project, done: goals.filter((t) => t.doneAt).length, total: goals.length }
}

/** そのプロジェクトが「中身」になっている目標と、その目標のプロジェクト（無い・消えたなら undefined） */
export function breakdownOf(data: PlannerData, project: Project): { goal: Task; project: Project } | undefined {
  const goal = project.goalId ? data.tasks.find((t) => t.id === project.goalId) : undefined
  const owner = goal?.projectId ? data.projects.find((p) => p.id === goal.projectId) : undefined
  return goal && owner ? { goal, project: owner } : undefined
}

/**
 * 目標を細かく分ける: その目標の「中身」になるプロジェクトを新しく作る。
 * 置き場所は、入れ子が 1 段のままになるように、目標のプロジェクトと同じテーマの中（目標のプロジェクトのすぐ後ろ）。
 * 目標のプロジェクトがいちばん上のカードなら、その中（テーマになる）
 */
export function splitGoal(data: PlannerData, goal: Task, name: string, now: Date): Changes {
  const owner = data.projects.find((p) => p.id === goal.projectId)
  if (!owner || goalBreakdown(data, goal)) return {}
  const parentId = owner.parentId ?? owner.id
  const t = iso(now)
  const created: Project = { ...newProject(data, { name, color: owner.color, parentId }, now), goalId: goal.id }
  // 同じテーマの中で、目標のプロジェクトのすぐ後ろへ（並びを振り直す）
  const siblings = data.projects.filter((p) => p.parentId === parentId).sort((a, b) => a.order - b.order)
  const at = owner.parentId ? siblings.findIndex((p) => p.id === owner.id) + 1 : siblings.length
  const ordered = [...siblings.slice(0, at), created, ...siblings.slice(at)]
  const projects = ordered
    .map((p, order) => (p.id === created.id ? { ...p, order } : p.order === order ? undefined : { ...p, order, updatedAt: t }))
    .filter((p): p is Project => !!p)
  return { projects }
}

/** 目標の中身にできる、今あるプロジェクト（目標のプロジェクト・それを入れたテーマ・もう別の目標の中身のものは除く） */
export function linkableProjects(data: PlannerData, goal: Task): Project[] {
  const owner = data.projects.find((p) => p.id === goal.projectId)
  return data.projects.filter((p) => p.id !== owner?.id && p.id !== owner?.parentId && !p.goalId)
}

/** 今あるプロジェクトを、目標の「中身」にする（目標の中身は 1 つだけ。前の中身のつなぎは外す） */
export function linkGoal(data: PlannerData, goal: Task, project: Project, now: Date): Changes {
  const t = iso(now)
  const before = data.projects
    .filter((p) => p.goalId === goal.id && p.id !== project.id)
    .map(({ goalId: _g, ...rest }) => ({ ...rest, updatedAt: t }))
  return { projects: [...before, { ...project, goalId: goal.id, updatedAt: t }] }
}

/** 目標とのつなぎを外す（プロジェクトも目標も、そのまま残る） */
export function unlinkGoal(project: Project, now: Date): Changes {
  if (!project.goalId) return {}
  const { goalId: _g, ...rest } = project
  return { projects: [{ ...rest, updatedAt: iso(now) }] }
}

/**
 * プロジェクトをテーマの中へ入れる（parentId）・テーマから出す（undefined）。
 * 中にプロジェクトがあるもの（テーマ）は、ほかのテーマには入れない（1 段だけ）
 */
export function moveProject(data: PlannerData, project: Project, parentId: string | undefined, now: Date): Changes {
  if (parentId === project.parentId || parentId === project.id) return {}
  if (parentId && childProjects(data, project.id).length > 0) return {}
  // 入れる先は、いちばん上のプロジェクト・テーマだけ（入れ子は 1 段だけ）
  if (parentId && !data.projects.some((p) => p.id === parentId && !p.parentId)) return {}
  const siblings = data.projects.filter((p) => p.parentId === parentId && p.id !== project.id)
  const { parentId: _p, ...rest } = project
  return {
    projects: [
      {
        ...rest,
        ...(parentId ? { parentId } : {}),
        order: siblings.length === 0 ? 0 : Math.max(...siblings.map((p) => p.order)) + 1,
        updatedAt: iso(now),
      },
    ],
  }
}

/** id で、足す・置き換える・消す（並びは今のまま。新しいものは後ろへ） */
export function mergeById<T extends { id: string }>(list: T[], puts: T[] = [], dels: string[] = []): T[] {
  const gone = new Set(dels)
  const byId = new Map(puts.map((x) => [x.id, x]))
  const kept = list.filter((x) => !gone.has(x.id)).map((x) => byId.get(x.id) ?? x)
  const added = puts.filter((x) => !list.some((y) => y.id === x.id) && !gone.has(x.id))
  return [...kept, ...added]
}

/**
 * 保存せずに、変更を手元のデータに当てる（画面をすぐ変えるため・テスト用）。
 * データにアプリが足した項目（日記など）は、そのまま残す
 */
export function applyChanges<D extends PlannerData>(data: D, c: Changes): D {
  return {
    ...data,
    tasks: mergeById(data.tasks, c.tasks, c.deleteTaskIds),
    habits: mergeById(data.habits, c.habits, c.deleteHabitIds),
    projects: mergeById(data.projects, c.projects, c.deleteProjectIds),
  }
}

// ─── ドラッグでの並べ替え ──────────────────────────────────────

/** 並びの中で、from の位置のものを to の位置へ動かした新しい並び */
function moveInList<T>(list: T[], from: number, to: number): T[] {
  const next = [...list]
  const [item] = next.splice(from, 1)
  next.splice(to, 0, item)
  return next
}

/**
 * やることをドラッグで並べ替える。
 * ids は、いま画面に並んでいる順（優先度 A → P、各優先度の中は順番どおり）。
 * 落とした先の項目と同じ優先度になる（B のまとまりへ落とせば B に変わる）。
 * 変わったものだけを返す。
 */
export function reorderTasks(data: PlannerData, ids: string[], activeId: string, overId: string, now: Date): Changes {
  const from = ids.indexOf(activeId)
  const to = ids.indexOf(overId)
  if (from < 0 || to < 0 || from === to) return {}
  const byId = new Map(data.tasks.map((t) => [t.id, t]))
  const over = byId.get(overId)
  const active = byId.get(activeId)
  if (!over || !active) return {}
  const priority = over.priority
  const moved = moveInList(ids, from, to)
    .map((id) => byId.get(id))
    .filter((t): t is Task => !!t)
    .map((t) => (t.id === activeId ? { ...t, priority } : t))
  const t = iso(now)
  const changed: Task[] = []
  for (const p of PRIORITIES) {
    moved
      .filter((x) => x.priority === p)
      .forEach((x, order) => {
        const before = byId.get(x.id)!
        if (before.order !== order || before.priority !== x.priority) changed.push({ ...x, order, updatedAt: t })
      })
  }
  return { tasks: changed }
}

/** 習慣をドラッグで並べ替える（ids は、いま並んでいる順） */
export function reorderHabits(data: PlannerData, ids: string[], activeId: string, overId: string, now: Date): Changes {
  const from = ids.indexOf(activeId)
  const to = ids.indexOf(overId)
  if (from < 0 || to < 0 || from === to) return {}
  const byId = new Map(data.habits.map((h) => [h.id, h]))
  const t = iso(now)
  const habits = moveInList(ids, from, to)
    .map((id, order) => ({ habit: byId.get(id), order }))
    .filter((x): x is { habit: Habit; order: number } => !!x.habit && x.habit.order !== x.order)
    .map(({ habit, order }) => ({ ...habit, order, updatedAt: t }))
  return { habits }
}

/**
 * 習慣を、ほかのプロジェクトへ移す（時間軸で、プロジェクトのまとまりへドラッグしたとき）。
 * projectId が undefined なら、プロジェクトから外す。overId（落とした先の習慣）があれば、その位置へも並べ替える
 * （ids は、いま並んでいる順）。下ろした先のまだ終えていないやること（コピー）のプロジェクトも、そろえる
 */
export function moveHabitToProject(
  data: PlannerData,
  ids: string[],
  activeId: string,
  projectId: string | undefined,
  overId: string | undefined,
  now: Date,
): Changes {
  const habit = data.habits.find((h) => h.id === activeId)
  if (!habit) return {}
  if (projectId && !data.projects.some((p) => p.id === projectId)) return {}
  const sameProject = (habit.projectId ?? undefined) === projectId
  const reordered = overId ? (reorderHabits(data, ids, activeId, overId, now).habits ?? []) : []
  if (sameProject) return reordered.length ? { habits: reordered } : {}
  const t = iso(now)
  const withProject = <T extends { projectId?: string; updatedAt: string }>(x: T): T => {
    const { projectId: _p, ...rest } = x
    return { ...rest, ...(projectId ? { projectId } : {}), updatedAt: t } as T
  }
  const base = reordered.find((h) => h.id === activeId) ?? habit
  const habits = [...reordered.filter((h) => h.id !== activeId), withProject(base)]
  const copies = new Set(openHabitCopies(data, habit, now))
  const tasks = data.tasks.filter((x) => copies.has(x.id)).map(withProject)
  return { habits, ...(tasks.length ? { tasks } : {}) }
}

/**
 * プロジェクトのルーチン目標をドラッグで並べ替える（同じくり返しのものどうしだけ）。
 * 習慣の並び（order）は、時間軸の同じ期間の列と共有なので、その期間の習慣全体の並びの中で、
 * 落とした先の習慣の位置へ動かす（ほかのプロジェクトの習慣との前後は、できるだけそのまま）
 */
export function reorderRoutine(data: PlannerData, activeId: string, overId: string, now: Date): Changes {
  const active = data.habits.find((h) => h.id === activeId)
  const over = data.habits.find((h) => h.id === overId)
  if (!active || !over || active.id === over.id || active.period !== over.period) return {}
  const ids = data.habits.filter((h) => h.period === active.period).sort(byOrder).map((h) => h.id)
  return reorderHabits(data, ids, activeId, overId, now)
}

/** プロジェクトをドラッグで並べ替える（左ほど優先が高い） */
export function reorderProjects(data: PlannerData, activeId: string, overId: string, now: Date): Changes {
  // 同じところ（いちばん上・同じテーマの中）に並ぶものの中で並べ替える
  const active = data.projects.find((p) => p.id === activeId)
  const ids = [...data.projects]
    .filter((p) => p.parentId === active?.parentId)
    .sort((a, b) => a.order - b.order)
    .map((p) => p.id)
  const from = ids.indexOf(activeId)
  const to = ids.indexOf(overId)
  if (from < 0 || to < 0 || from === to) return {}
  const byId = new Map(data.projects.map((p) => [p.id, p]))
  const t = iso(now)
  const projects = moveInList(ids, from, to)
    .map((id, order) => ({ project: byId.get(id)!, order }))
    .filter(({ project, order }) => project.order !== order)
    .map(({ project, order }) => ({ ...project, order, updatedAt: t }))
  return { projects }
}

// ─── 習慣を下ろす・毎月の「その日」 ─────────────────────────────

/** その習慣から下ろして、今も生きている項目（無ければ undefined） */
export function activeHabitChild(habit: Habit, tasks: Task[], now: Date): Task | undefined {
  // 習慣から直接下ろしたもの（さらに下ろした先は除く）で、前の期間に終えたものは除く（週・月が変わったら、もう今の分ではない）。
  // やめたものも除く（習慣の行は薄くせず、チェックも、もう一度下ろすこともできる）
  // 次の 1 回だけを出す習慣（間隔のあるもの・毎年の日付つき）は、終えた写しは、その回のもの。
  // 終えた日のあいだだけ、つながったままにする（次の日からは、次の回が出るので、前の回の写しとは、もうつながない）
  const turnBased = isRolling(habit) || isYearlyDated(habit)
  const live = (doneAt: string) => (turnBased ? dayKey(new Date(doneAt)) === dayKey(now) : inSamePeriod(habit.period, doneAt, now))
  return tasks.find((t) => t.habitId === habit.id && !t.parentId && !t.canceled && !isExpired(t, now) && (!t.doneAt || live(t.doneAt)))
}

/** 習慣の下ろせる先（習慣の列より短い期間の列と、明日） */
export function habitPlaceTargets(habit: Habit): PlaceTarget[] {
  return placeTargets(periodHorizon(habit.period))
}

/**
 * 習慣を下ろす（今週やる・今日やる など）。習慣はそのまま残し、下ろした先に同じ名前のやること（C）を作る。
 * 下ろした先で終えたら、習慣の今の期間のチェックが付く。前に下ろして終えていないものは動かす
 */
export function placeHabitDown(data: PlannerData, habit: Habit, target: PlaceTarget, now: Date): Changes {
  const t = iso(now)
  const horizon: BoardHorizon = target === 'tomorrow' ? 'today' : target === 'nextweek' ? 'week' : target
  const existing = activeHabitChild(habit, data.tasks, now)
  const child: Task = {
    id: crypto.randomUUID(),
    title: habit.title,
    horizon,
    priority: 'C',
    order: nextOrder(data.tasks, horizon, 'C', now),
    habitId: habit.id,
    ...(placedForKey(target, now) ? { placedFor: placedForKey(target, now) } : {}),
    ...(habit.projectId ? { projectId: habit.projectId } : {}),
    ...(habit.note ? { note: habit.note } : {}),
    createdAt: t,
    updatedAt: t,
  }
  return { tasks: [child], deleteTaskIds: existing && !existing.doneAt ? [existing.id, ...descendantsOf(data.tasks, existing.id, now)] : [] }
}

/**
 * 「その日」が来て、やることの欄の上に出しているルーチンを、その欄のやることにする（優先度を決める・ドラッグで並べる）。
 * 下ろすのと同じ（習慣はそのまま。終えたら、習慣のチェックが付く。その期間が過ぎて、まだなら、写しは消えて、ルーチンの行に戻る）。
 * place: 落とした行（その行の優先度で、その位置へ）・優先度の帯（その優先度の一番下へ）。どちらも無ければ C の一番下
 */
export function placeHabitAt(data: PlannerData, habit: Habit, target: PlaceTarget, place: DropPlace, now: Date): Changes {
  const down = placeHabitDown(data, habit, target, now)
  const child = down.tasks?.[0]
  if (!child) return down
  const placed = placeInList(applyChanges(data, down), child.id, target, place, true, now)
  return mergeTaskChanges(down, { tasks: placed })
}

/** 習慣のチェックを付ける・外す。下ろした先があれば、その「終えた」も合わせる */
export function toggleHabitAll(data: PlannerData, habit: Habit, now: Date): Changes {
  const next = toggleHabit(habit, now)
  // 付けたのか、外したのか（◯か月ごとは、外しても、前のチェックで済みのままのことがあるので、前後を比べる）
  const checking = isRolling(habit) ? !habitChecked(habit, now) : habitChecked(next, now)
  const child = activeHabitChild(habit, data.tasks, now)
  // やめた下ろした先は、習慣のチェックに合わせて開け閉めしない（やめたまま）
  if (!child || child.canceled || !!child.doneAt === checking) return { habits: [next] }
  // 下ろした先と、そこからさらに下ろした先も一緒に
  return { habits: [next], tasks: doneTasks(data, child, checking, now) }
}

/**
 * 時間軸の習慣の行のチェック。「その日」で出している前の期間・次の期間の分（週が月をまたぐときの 11/30 や 12/1）は、
 * 今の期間ではなく、その日の期間にチェックを付ける（付け直す）
 */
export function checkHabitFor(data: PlannerData, habit: Habit, dueDay: Date | undefined, now: Date): Changes {
  // ◯か月ごとは、いつも「今日やった」で付ける（次の期日を、今日から数えるため）
  if (!isRolling(habit) && dueDay && periodKey(habit.period, dueDay) !== periodKey(habit.period, now)) {
    return { habits: [toggleHabitOnDay(habit, dueDay, now)] }
  }
  return toggleHabitAll(data, habit, now)
}

/**
 * 習慣を「やること」にする（1 回やれば終わるもの）。同じ期間の列の C に入れ、習慣は消す。
 * プロジェクトのルーチン目標なら、プロジェクトの期日目標（日付なし）にして、同じ期間の列にも下ろしておく（終えるまで列に残す）。
 * 習慣から下ろして、まだ終えていないやることは消す
 */
export function habitToTask(data: PlannerData, habit: Habit, now: Date): Changes {
  const horizon = periodHorizon(habit.period)
  const note = habit.note ? { note: habit.note } : {}
  const copies = openHabitCopies(data, habit, now)
  const cleanup = { deleteHabitIds: [habit.id], ...(copies.length ? { deleteTaskIds: copies } : {}) }
  if (!habit.projectId) {
    return { tasks: [{ ...newTask(data, { title: habit.title, horizon, priority: 'C' }, now), ...note }], ...cleanup }
  }
  const goal: Task = {
    ...newTask(data, { title: habit.title, horizon: 'pool', priority: 'C', projectId: habit.projectId }, now),
    goalOrder: nextGoalOrder(data, habit.projectId),
    ...note,
  }
  const t = iso(now)
  const copy: Task = {
    id: crypto.randomUUID(),
    title: habit.title,
    horizon,
    priority: 'C',
    order: nextOrder(data.tasks, horizon, 'C', now),
    parentId: goal.id,
    projectId: habit.projectId,
    ...note,
    createdAt: t,
    updatedAt: t,
  }
  return { tasks: [goal, copy], ...cleanup }
}

/** 毎月の習慣の、その月の「その日」（日が無い月は月末に寄せる） */
export function monthlyDueDate(habit: Habit, month: Date): Date | undefined {
  if (!habit.day) return undefined
  return monthDayDate(habit.day, month)
}

/** やることの日付を決める・外す（空なら外す）。日付があれば、日付に合わせて列が自動で決まる */
export function setDue(task: Task, due: string): Changes {
  const { due: _d, ...rest } = task
  const t = new Date().toISOString()
  return { tasks: [due ? { ...rest, due, updatedAt: t } : { ...rest, updatedAt: t }] }
}

/** 毎月の習慣の「その日」を決める・外す（undefined なら外す） */
export function withDay(habit: Habit, day: MonthDay | undefined): Habit {
  const { day: _d, ...rest } = habit
  return { ...rest, ...(day !== undefined ? { day } : {}), updatedAt: new Date().toISOString() }
}

// ─── 振り返りから付け直す・明日にまわす ─────────────────────────

/**
 * 習慣を、その日（過ぎた日も）にできた・できなかったことにする（振り返りから付け直す）。
 * 今の期間の日なら、今のチェック（checkedAt）も合わせる
 */
export function toggleHabitOnDay(habit: Habit, day: Date, now: Date): Habit {
  const key = dayKey(day)
  const history = habit.history ?? []
  const t = iso(now)
  const current = periodKey(habit.period, day) === periodKey(habit.period, now)
  if (history.includes(key)) {
    const next = history.filter((d) => d !== key)
    if (!habit.checkedAt || dayKey(new Date(habit.checkedAt)) !== key) return withLevelsKept({ ...habit, history: next, updatedAt: t })
    // 今のチェックの日を外した: 同じ期間にほかのチェックの日があれば、そちらを今のチェックにする（時間軸と振り返りが食い違わないように）
    const { checkedAt: _c, ...rest } = habit
    const other = next.filter((d) => periodKey(habit.period, noonOf(d)) === periodKey(habit.period, day)).pop()
    return withLevelsKept({ ...rest, ...(other ? { checkedAt: iso(noonOf(other)) } : {}), history: next, updatedAt: t })
  }
  const at = key === dayKey(now) ? now : new Date(day.getFullYear(), day.getMonth(), day.getDate(), 12)
  const check = current && !inSamePeriod(habit.period, habit.checkedAt, now)
  return withLevelsKept({ ...habit, ...(check ? { checkedAt: iso(at) } : {}), ...withHistoryDay(habit, key), updatedAt: t })
}

/** やることを、その日に終えたことにする（振り返りから付け直す。今日なら今の時刻、過ぎた日ならその日の正午） */
export function finishOnDay(data: PlannerData, task: Task, day: Date, now: Date): Changes {
  if (task.doneAt) return {}
  const at = dayKey(day) === dayKey(now) ? now : new Date(day.getFullYear(), day.getMonth(), day.getDate(), 12)
  const tasks = doneTasks(data, task, true, now, at)
  // 習慣から下ろしたものなら、その日の期間に習慣のチェックを付ける（今の期間のチェックを、前の日で上書きしない）
  const habitId = habitIdOf(task, new Map(data.tasks.map((t) => [t.id, t])))
  const habit = habitId ? data.habits.find((x) => x.id === habitId) : undefined
  // 間隔のあるものは、暦の期間では区切らない: その日の記録が無ければ、その日にやったことにする
  const recorded = habit && (isRolling(habit) ? (habit.history ?? []).includes(dayKey(day)) : habitDoneInPeriod(habit, day))
  if (!habit || recorded) return { tasks }
  return { tasks, habits: [toggleHabitOnDay(habit, day, now)] }
}

/**
 * やることの「終えた日」を決める（チェックし忘れていたものを、前の日に終えたことにする）。
 * - まだのもの: その日に終えたことにする（finishOnDay と同じ。今日なら今の時刻、過ぎた日ならその日の正午）
 * - もう終えたもの: 終えた日を、その日に変える（いったん取り消して、その日に終え直す。習慣のチェックも合わせる）
 * - やめたもの・先の日（明日より先）は、何もしない
 * 時間軸では、終えたものは、その列の今の期間に終えたものだけを見せるので、
 * 今日の列のものを前の日に終えたことにすると、列から消える（振り返りでは、その日に出る）
 */
export function setDoneDay(data: PlannerData, task: Task, day: Date, now: Date): Changes {
  if (task.canceled || dayKey(day) > dayKey(now)) return {}
  if (!task.doneAt) return finishOnDay(data, task, day, now)
  if (dayKey(new Date(task.doneAt)) === dayKey(day)) return {}
  const undone = toggleDone(data, task, now)
  const next = applyChanges(data, undone)
  const again = next.tasks.find((t) => t.id === task.id)
  if (!again) return {}
  const redone = finishOnDay(next, again, day, now)
  // 後ろ（終え直したほう）を優先して合わせる
  const tasks = mergeById(undone.tasks ?? [], redone.tasks)
  const habits = mergeById(undone.habits ?? [], redone.habits)
  return { tasks, ...(habits.length ? { habits } : {}) }
}

/**
 * 習慣を、その日にできたことにする・チェックした日を変える（チェックし忘れていたものを、やった日で付ける）。
 * - まだのもの（今の期間にチェックが無い）: その日にチェックを付ける。その日が今の期間の中なら、今の期間も済みになる。
 *   前の期間の日なら、その期間の記録になるだけ（今の期間は、まだのまま）
 * - 済みのもの: 今の期間のチェックを、その日に移す（3 段階の段階は、引き継ぐ）。前の期間の日へ移すと、今の期間は、まだに戻る
 * - ◯か月ごと: まだなら、その日にやったことにする（次の期日は、その日から数える）。済みなら、前にやった日を、その日に変える
 * - 今の期間が、済み・まだに変わったら、下ろしてあるやること（今日やる、などで下ろしたもの）も合わせる
 * - 今日より先の日・終えた習慣（卒業・お休み）は、何もしない
 */
export function setHabitCheckDay(data: PlannerData, habit: Habit, day: Date, now: Date): Changes {
  const key = dayKey(day)
  if (key > dayKey(now) || habit.endedAt) return {}
  const checked = habitChecked(habit, now)
  const recorded = (h: Habit) => (h.history ?? []).includes(key)
  let next: Habit
  if (isRolling(habit)) {
    // 今日のチェックを移すときは、その段階（3 段階）も引き継ぐ
    const level = checked ? habit.levels?.[dayKey(now)] : undefined
    next = checked ? setHabitLastDone(habit, day, now) : recorded(habit) ? habit : toggleHabitOnDay(habit, day, now)
    if (next !== habit && level && level > 1 && next.tiers && recorded(next)) next = { ...next, levels: { ...next.levels, [key]: level } }
  } else if (checked) {
    // 今の期間のチェックの日（と、その段階）を、その日に移す
    const old = checkDayIn(habit, now)
    if (old === key) return {}
    const level = old ? habit.levels?.[old] : undefined
    const cleared = toggleHabit(habit, now)
    next = recorded(cleared) ? cleared : toggleHabitOnDay(cleared, day, now)
    if (level && level > 1 && next.tiers) next = { ...next, levels: { ...next.levels, [key]: level } }
  } else {
    next = recorded(habit) ? habit : toggleHabitOnDay(habit, day, now)
  }
  if (next === habit) return {}
  const at = key === dayKey(now) ? now : noonOf(key)
  if (isRolling(habit)) {
    // 間隔のあるもの: 下ろしてあるやること（写し）は、その回のもの。その日に終えたことにする
    // （まだなら終える。今日終えていたら、終えた日を、その日に移す。やめたものは、そのまま）
    const child = activeHabitChild(habit, data.tasks, now)
    if (!child || child.canceled) return { habits: [next] }
    return { habits: [next], tasks: doneTasks(data, child, true, now, at, true) }
  }
  // 今の期間の済み・まだが変わったら、下ろしてあるやることも合わせる（やめたものは、そのまま）
  const after = habitChecked(next, now)
  const child = after !== checked ? activeHabitChild(habit, data.tasks, now) : undefined
  if (!child || child.canceled || !!child.doneAt === after) return { habits: [next] }
  return { habits: [next], tasks: doneTasks(data, child, after, now, after ? at : now) }
}

/**
 * 変更を、元に戻す変更（「取り消す」のため）。data は、変更を当てる前のデータ。
 * 書き換えたものは前の形に戻し、足したものは消し、消したものは戻す（updatedAt は今にする。同期で、戻したほうが新しくなるように）
 */
export function undoChanges(data: PlannerData, c: Changes, now: Date): Changes {
  const t = iso(now)
  const back = <T extends { id: string; updatedAt: string }>(list: T[], puts: T[] = [], dels: string[] = []) => {
    const before = new Map(list.map((x) => [x.id, x]))
    const ids = [...new Set([...puts.map((x) => x.id), ...dels])]
    return {
      put: ids.filter((id) => before.has(id)).map((id) => ({ ...before.get(id)!, updatedAt: t })),
      del: ids.filter((id) => !before.has(id)),
    }
  }
  const tasks = back(data.tasks, c.tasks, c.deleteTaskIds)
  const habits = back(data.habits, c.habits, c.deleteHabitIds)
  const projects = back(data.projects, c.projects, c.deleteProjectIds)
  return {
    ...(tasks.put.length ? { tasks: tasks.put } : {}),
    ...(habits.put.length ? { habits: habits.put } : {}),
    ...(projects.put.length ? { projects: projects.put } : {}),
    ...(tasks.del.length ? { deleteTaskIds: tasks.del } : {}),
    ...(habits.del.length ? { deleteHabitIds: habits.del } : {}),
    ...(projects.del.length ? { deleteProjectIds: projects.del } : {}),
  }
}

/**
 * 今日の列のやることを、明日にまわす（明日の欄へ）。
 * 日付のあるものは日付を明日に、それ以外は「明日の分」にする
 */
export function postponeToTomorrow(task: Task, now: Date): Changes {
  const t = iso(now)
  const tomorrow = dayKey(addDays(now, 1))
  if (followsDue(task)) return { tasks: [{ ...task, due: tomorrow, updatedAt: t }] }
  return { tasks: [{ ...task, horizon: task.parentId || task.habitId ? task.horizon : 'today', placedFor: tomorrow, updatedAt: t }] }
}

/** 明日の欄のやることを、今日にもどす */
export function bringToToday(task: Task, now: Date): Changes {
  const t = iso(now)
  if (followsDue(task)) return { tasks: [{ ...task, due: dayKey(now), updatedAt: t }] }
  if (task.parentId || task.habitId) return { tasks: [{ ...task, placedFor: dayKey(now), updatedAt: t }] }
  const { placedFor: _p, ...rest } = task
  return { tasks: [{ ...rest, horizon: 'today', updatedAt: t }] }
}

// ─── プロジェクトの期日目標の並び ─────────────────────────────

/**
 * プロジェクトの期日目標を並べる（open: 終えていないもの、done: 終えたもの。新しく終えた順。画面では一番下の「終えた目標」にたたむ）。
 * 並びは「席」で考える: どの目標も席（goalOrder）を持ち、
 * - 日付の無いものは、ドラッグで置いた席にそのまま座る（日付のあるものの間にも置ける）
 * - 日付のあるものが座る席には、いつも日付の遠い順に入れ直す（日付のルールは崩れない）
 * 席がまだ無いものは、日付の無いものは上、日付のあるものは下（前の版と同じ並び）
 */
export function projectGoals(data: PlannerData, projectId: string): { open: Task[]; done: Task[] } {
  const goals = data.tasks.filter((x) => isProjectGoal(x) && x.projectId === projectId)
  const open = goals.filter((g) => !g.doneAt)
  const seat = (g: Task) => g.goalOrder ?? (g.due ? Number.MAX_SAFE_INTEGER : Number.MIN_SAFE_INTEGER)
  const seats = [...open].sort((a, b) => seat(a) - seat(b) || byCreated(a, b))
  const byDate = open.filter((g) => g.due).sort((a, b) => b.due!.localeCompare(a.due!) || byCreated(a, b))
  let next = 0
  const ordered = seats.map((g) => (g.due ? byDate[next++] : g))
  const done = goals.filter((g) => g.doneAt).sort((a, b) => b.doneAt!.localeCompare(a.doneAt!) || byCreated(a, b))
  return { open: ordered, done }
}

/** 新しく足す期日目標の席（いちばん下） */
export function nextGoalOrder(data: PlannerData, projectId: string): number {
  const orders = data.tasks.filter((t) => t.projectId === projectId && t.goalOrder !== undefined).map((t) => t.goalOrder!)
  const count = data.tasks.filter((t) => isProjectGoal(t) && t.projectId === projectId).length
  return Math.max(count, ...orders.map((o) => o + 1))
}

/** 日付の無い期日目標を、ドラッグで好きな席へ動かす（ids は今の並び。日付のあるものも含めて席を振り直す） */
export function reorderGoals(data: PlannerData, ids: string[], activeId: string, overId: string, now: Date): Changes {
  const from = ids.indexOf(activeId)
  const to = ids.indexOf(overId)
  if (from < 0 || to < 0 || from === to) return {}
  const byId = new Map(data.tasks.map((t) => [t.id, t]))
  const t = iso(now)
  const tasks = moveInList(ids, from, to)
    .map((id, goalOrder) => ({ task: byId.get(id), goalOrder }))
    .filter((x): x is { task: Task; goalOrder: number } => !!x.task && x.task.goalOrder !== x.goalOrder)
    .map(({ task, goalOrder }) => ({ ...task, goalOrder, updatedAt: t }))
  return { tasks }
}

/** 期日目標をほかのプロジェクトへ移すときの、入る位置（落とした先の期日目標と、そのすぐ下か） */
export interface GoalDropPlace {
  overId?: string
  after?: boolean
}

/**
 * 期日目標を、ほかのプロジェクトへ移す（プロジェクトの画面で、ほかのカードへドラッグしたとき・… →「プロジェクトを変える…」）。
 * - 入る位置: place.overId（移す先の、終えていない期日目標）があれば、その上（after なら下）の席。無ければ、いちばん下の席。
 *   日付のあるものは、今までどおり日付の順に並ぶ（席は、日付の無いものの並びに効く）
 * - 下ろしてある、まだ終えていないやること（下ろした先・さらにその先）のプロジェクトも、そろえる
 * - 同じプロジェクト・プロジェクトが無い・期日目標でない（下ろした先など）・終えたものは、何もしない
 */
export function moveGoalToProject(data: PlannerData, goalId: string, projectId: string, place: GoalDropPlace, now: Date): Changes {
  const goal = data.tasks.find((x) => x.id === goalId)
  if (!goal || !isProjectGoal(goal) || goal.doneAt || goal.projectId === projectId) return {}
  if (!data.projects.some((p) => p.id === projectId)) return {}
  const t = iso(now)
  const moved: Task = { ...goal, projectId, updatedAt: t }
  const others = projectGoals(data, projectId).open.filter((x) => x.id !== goalId)
  const at = place.overId ? others.findIndex((x) => x.id === place.overId) : -1
  let seated: Task[]
  if (at < 0) {
    seated = [{ ...moved, goalOrder: nextGoalOrder(data, projectId) }]
  } else {
    // 落とした先の上（下）に入れて、移す先の席を 0, 1, 2 … と振り直す（変わったものだけ保存する）
    const ids = others.map((x) => x.id)
    ids.splice(at + (place.after ? 1 : 0), 0, goalId)
    const byId = new Map([...others.map((x) => [x.id, x] as const), [goalId, moved] as const])
    seated = ids
      .map((id, goalOrder) => ({ x: byId.get(id)!, goalOrder }))
      .filter(({ x, goalOrder }) => x.id === goalId || x.goalOrder !== goalOrder)
      .map(({ x, goalOrder }) => ({ ...x, goalOrder, updatedAt: t }))
  }
  const copies = new Set(descendantsOf(data.tasks, goalId, now))
  const follow = data.tasks.filter((x) => copies.has(x.id) && !x.doneAt).map((x) => ({ ...x, projectId, updatedAt: t }))
  return { tasks: [...seated, ...follow] }
}

// ─── ドラッグで、ほかの欄へ移す ─────────────────────────────────

/** やることの欄を、手前から先へ並べたもの（今日 → 明日 → 今週 → 来週 → 数か月 → 1年 → 一生） */
export const TASK_LISTS: PlaceTarget[] = ['today', 'tomorrow', 'week', 'nextweek', 'month', 'year', 'life']

const LIST_RANK: Record<PlaceTarget, number> = { today: 0, tomorrow: 1, week: 2, nextweek: 3, month: 4, year: 5, life: 6 }

/** その欄がある列（明日の欄は今日の列、来週の欄は今週の列） */
export function listColumn(list: PlaceTarget): BoardHorizon {
  return list === 'tomorrow' ? 'today' : list === 'nextweek' ? 'week' : list
}

/** やることが、いま出ている欄（時間軸に出ていない＝プロジェクトの中だけのものは undefined） */
export function taskList(task: Task, now: Date): PlaceTarget | undefined {
  const h = effectiveHorizon(task, now)
  if (h === 'pool') return undefined
  if (h === 'today') return isForTomorrow(task, now) ? 'tomorrow' : 'today'
  if (h === 'week') return isForNextWeek(task, now) ? 'nextweek' : 'week'
  return h
}

/** 下ろしたもの（コピー）の、元がある欄。元が見つからない・時間軸に出ていない（プロジェクトの中だけ）なら undefined */
function originList(data: PlannerData, task: Task, now: Date): PlaceTarget | undefined {
  if (task.parentId) {
    const parent = data.tasks.find((x) => x.id === task.parentId)
    return parent ? taskList(parent, now) : undefined
  }
  const habit = task.habitId ? data.habits.find((x) => x.id === task.habitId) : undefined
  return habit ? periodHorizon(habit.period) : undefined
}

/**
 * ドラッグで落とせないわけ。
 * same: 同じ欄（並べ替えになる）・時間軸に出ていない／done: 終えたもの／
 * dated: 日付のあるものを、日付より先の欄へ（日付で欄が決まるので、日付を変える）／
 * habit: 習慣から下ろしたものを、習慣の列より先へ
 */
export type DropBlock = 'same' | 'done' | 'dated' | 'habit'

/** ドラッグで落とす場所（どれも無ければ、その欄の、今の優先度の一番下） */
export interface DropPlace {
  /** 落とした先の行（その行の優先度になり、その位置へ入る） */
  overId?: string
  /** 行の下半分に落とした（その行のすぐ下へ。無ければ、すぐ上へ） */
  after?: boolean
  /** 優先度の帯に落とした（その優先度の一番下へ） */
  priority?: Priority
}

interface DropPlan {
  changes: Changes
  /** 落とした欄に出る項目（動かしたもの・下ろした先・元） */
  landed?: string
  /** 元に戻しただけ（元は、行や帯に落としたときだけ動かす） */
  returned?: boolean
}

/** やることの変更を 2 つ合わせる（後ろが優先。消すものは保存しない） */
function mergeTaskChanges(a: Changes, b: Changes): Changes {
  const dels = [...new Set([...(a.deleteTaskIds ?? []), ...(b.deleteTaskIds ?? [])])]
  const tasks = new Map<string, Task>()
  for (const x of [...(a.tasks ?? []), ...(b.tasks ?? [])]) tasks.set(x.id, x)
  for (const id of dels) tasks.delete(id)
  return { ...(tasks.size ? { tasks: [...tasks.values()] } : {}), ...(dels.length ? { deleteTaskIds: dels } : {}) }
}

/**
 * その欄に置いた形（列と、どの期間の分か）。
 * 下ろしたものは、どの期間の分かを持つ（過ぎたら消える）。ふつうのやることは、明日・来週の欄のときだけ持つ
 */
function placedAt(task: Task, target: PlaceTarget, now: Date): Task {
  const { placedFor: _p, ...rest } = task
  const copy = !!(task.parentId || task.habitId)
  const key = copy || target === 'tomorrow' || target === 'nextweek' ? placedForKey(target, now) : undefined
  return { ...rest, horizon: listColumn(target), ...(key ? { placedFor: key } : {}), updatedAt: iso(now) }
}

/**
 * そのやることから下ろしてあるもののうち、落とす欄より手前でないもの（とその先）。
 * 元が自分で手前へ来るので、いらなくなる（今週のものを今日へ移したら、今日に下ろしてあった分は消す）
 */
function fartherCopies(data: PlannerData, task: Task, target: PlaceTarget, now: Date): string[] {
  const byId = new Map(data.tasks.map((t) => [t.id, t]))
  const out = new Set<string>()
  for (const id of descendantsOf(data.tasks, task.id, now)) {
    const copy = byId.get(id)
    const list = copy ? taskList(copy, now) : undefined
    if (!list || LIST_RANK[list] < LIST_RANK[target]) continue
    out.add(id)
    for (const x of descendantsOf(data.tasks, id, now)) out.add(x)
  }
  return [...out]
}

/** ドラッグで落としたときに起きること（落とせなければ、わけ） */
function planDrop(data: PlannerData, task: Task, target: PlaceTarget, now: Date, depth = 0): DropPlan | DropBlock {
  const from = taskList(task, now)
  if (!from || from === target) return 'same'
  if (task.doneAt) return 'done'
  const moved = (): DropPlan => {
    const gone = fartherCopies(data, task, target, now)
    return { changes: { tasks: [placedAt(task, target, now)], ...(gone.length ? { deleteTaskIds: gone } : {}) }, landed: task.id }
  }
  // 下ろしたもの（←今週 などの印のあるもの）
  if (task.parentId || task.habitId) {
    const origin = originList(data, task, now)
    // 元より手前の欄へ: そこへ下ろし直す
    if (!origin || LIST_RANK[target] < LIST_RANK[origin]) return moved()
    const parent = task.parentId ? data.tasks.find((x) => x.id === task.parentId) : undefined
    const gone: Changes = { deleteTaskIds: [task.id, ...descendantsOf(data.tasks, task.id, now)] }
    // 元と同じ欄へ: 元に戻す（↩ と同じ）
    if (origin === target) return { changes: gone, landed: parent?.id, returned: true }
    // 元より先の欄へ: 元のほうを動かす（習慣は、やることの欄からは動かせない）
    if (!parent || depth > 20) return 'habit'
    const up = planDrop(data, parent, target, now, depth + 1)
    if (typeof up === 'string') return up
    return { ...up, changes: mergeTaskChanges(gone, up.changes) }
  }
  // 日付のあるもの（日付で欄が決まる）
  if (followsDue(task)) {
    // 今日 ↔ 明日: 日付を変える（「明日→」「今日↑」のボタンと同じ）
    if (LIST_RANK[from] <= 1 && LIST_RANK[target] <= 1) {
      return { changes: target === 'tomorrow' ? postponeToTomorrow(task, now) : bringToToday(task, now), landed: task.id }
    }
    // 手前の欄へ: 下ろす（元は日付の欄に残る。「今週やる」などと同じ）
    if (LIST_RANK[target] < LIST_RANK[from]) {
      const changes = placeDown(data, task, target, now)
      return { changes, landed: changes.tasks?.[0]?.id }
    }
    return 'dated'
  }
  // ふつうのやること: そのまま移す
  return moved()
}

/** ドラッグで、その欄へ落とせないわけ（落とせるなら undefined） */
export function taskDropBlock(data: PlannerData, task: Task, target: PlaceTarget, now: Date): DropBlock | undefined {
  const plan = planDrop(data, task, target, now)
  return typeof plan === 'string' ? plan : undefined
}

/** ドラッグで落とせる欄（いまの欄は除く） */
export function taskDropTargets(data: PlannerData, task: Task, now: Date): PlaceTarget[] {
  return TASK_LISTS.filter((list) => !taskDropBlock(data, task, list, now))
}

/** 欄に並んでいるやること（画面の順。優先度 A → P、その中は順番どおり） */
function listTasks(data: PlannerData, list: PlaceTarget, now: Date): Task[] {
  return numbered(data.tasks.filter((t) => taskList(t, now) === list && isVisible(t, now))).map((x) => x.task)
}

/** 欄の中の、落とした場所へ入れる（変わったものだけを返す） */
function placeInList(data: PlannerData, id: string, list: PlaceTarget, place: DropPlace, loose: boolean, now: Date): Task[] {
  const me = data.tasks.find((t) => t.id === id)
  if (!me) return []
  const rows = listTasks(data, list, now).filter((t) => t.id !== id)
  const over = place.overId ? rows.find((r) => r.id === place.overId) : undefined
  // 元に戻しただけのときは、行や帯に落としたときだけ動かす
  if (!over && !place.priority && !loose) return []
  const priority = over?.priority ?? place.priority ?? me.priority
  const same = rows.filter((r) => r.priority === priority)
  const at = over ? same.indexOf(over) + (place.after ? 1 : 0) : same.length
  const t = iso(now)
  return [...same.slice(0, at), { ...me, priority }, ...same.slice(at)]
    .map((x, order) => ({ x, order }))
    .filter(({ x, order }) => x.order !== order || (x.id === id && me.priority !== priority))
    .map(({ x, order }) => ({ ...x, order, updatedAt: t }))
}

/**
 * やることを、ドラッグでほかの欄へ落とす（今日 → 今週、来週 → 今週、今日 → 明日 など）。
 * - ふつうのやること: その欄へ移る
 * - 下ろしたもの（←今週 などの印のあるもの）: 元より手前の欄なら、そこへ下ろし直す。元と同じ欄なら、元に戻す（↩ と同じ）。
 *   元より先の欄なら、下ろした分は消して、元のほうを移す
 * - 日付のあるもの: 今日 ↔ 明日は、日付が変わる。日付の欄より手前へは「下ろす」（元は日付の欄に残る）。
 *   日付の欄より先へは動かせない（日付を変える）
 * - 終えたものは動かせない
 * 落とした行があれば、その行の優先度になり、その位置へ入る（並べ替えと同じ）。帯に落とせば、その優先度の一番下。
 * どちらでもなければ、今の優先度の一番下。落とせないときは、何も返さない（わけは taskDropBlock）
 */
export function dropTask(data: PlannerData, task: Task, target: PlaceTarget, place: DropPlace, now: Date): Changes {
  const plan = planDrop(data, task, target, now)
  if (typeof plan === 'string') return {}
  if (!plan.landed) return plan.changes
  const placed = placeInList(applyChanges(data, plan.changes), plan.landed, target, place, !plan.returned, now)
  return mergeTaskChanges(plan.changes, { tasks: placed })
}

/** 習慣を、ドラッグでほかの期間の列へ落とす場所 */
export interface HabitDropPlace {
  /** 落とした先の習慣（その位置へ入る） */
  overId?: string
  /** 行の下半分に落とした（その行のすぐ下へ） */
  after?: boolean
  /** そのプロジェクトへ移す（まとまりの見出し・まとまりの中の行へ落としたとき）。無ければ、今のまま */
  projectId?: string
}

/**
 * 習慣を、ドラッグでほかの期間の列へ移す（毎日 → 毎週 など）。
 * - ids: 落とした先の列に、いま並んでいる習慣（画面の順）。place.overId があれば、その位置へ。無ければ一番下
 * - チェック・記録・「その日」（曜日・日にち）は、そのまま残す（「その日」は、元の期間に戻せば、また効く）
 * - 間隔（◯日ごと など）は外す（ふつうの毎日・毎週・毎月・毎年になる。3か月ごとを今週の列へ落として、3週間ごとにはしない）
 * - 下ろしてあって、まだ終えていないやることのうち、新しい列より手前でないものは消す
 *   （今日に下ろしてある毎週の習慣を、毎日にしたとき など）。残るものは、プロジェクトをそろえる
 */
export function moveHabitToPeriod(data: PlannerData, habit: Habit, period: Period, ids: string[], place: HabitDropPlace, now: Date): Changes {
  if (habit.period === period || habit.endedAt) return {}
  if (place.projectId && !data.projects.some((p) => p.id === place.projectId)) return {}
  const t = iso(now)
  const byId = new Map(data.habits.map((h) => [h.id, h]))
  const rows = ids.filter((id) => id !== habit.id && byId.get(id)?.period === period)
  const projectId = place.projectId ?? habit.projectId
  const { projectId: _p, every: _e, ...rest } = habit
  const base: Habit = { ...rest, period, ...(projectId ? { projectId } : {}), updatedAt: t }
  let habits: Habit[]
  if (place.overId && rows.includes(place.overId)) {
    // 落とした行の位置へ入れて、並んでいる順に振り直す
    const at = rows.indexOf(place.overId) + (place.after ? 1 : 0)
    habits = [...rows.slice(0, at), habit.id, ...rows.slice(at)]
      .map((id, order) => ({ x: id === habit.id ? base : byId.get(id)!, order }))
      .filter(({ x, order }) => x.id === habit.id || x.order !== order)
      .map(({ x, order }) => ({ ...x, order, updatedAt: t }))
  } else {
    const same = data.habits.filter((h) => h.period === period && !h.endedAt && h.id !== habit.id)
    habits = [{ ...base, order: same.length === 0 ? 0 : Math.max(...same.map((h) => h.order)) + 1 }]
  }
  // 下ろしてある、まだのやること: 新しい列より手前でないものは消す。残るものは、プロジェクトをそろえる
  const tasksById = new Map(data.tasks.map((x) => [x.id, x]))
  const rank = RANK[periodHorizon(period)]
  const gone = new Set<string>()
  const open = openHabitCopies(data, habit, now)
  for (const id of open) {
    const copy = tasksById.get(id)
    if (!copy || copy.horizon === 'pool' || RANK[copy.horizon] < rank) continue
    gone.add(id)
    for (const x of descendantsOf(data.tasks, id, now)) gone.add(x)
  }
  const tasks =
    projectId === habit.projectId
      ? []
      : open
          .filter((id) => !gone.has(id))
          .map((id) => tasksById.get(id)!)
          .map(({ projectId: _q, ...x }) => ({ ...x, ...(projectId ? { projectId } : {}), updatedAt: t }))
  return { habits, ...(tasks.length ? { tasks } : {}), ...(gone.size ? { deleteTaskIds: [...gone] } : {}) }
}
