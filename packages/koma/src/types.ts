/** ISO calendar date (YYYY-MM-DD), independent of the runtime time zone. */
export type Day = string
export type WeekStart = 'monday' | 'sunday' | 'plan'
export type Step = readonly [count: number, title: string, detail?: string]
export type Subject = {
  id: string
  title: string
  color?: string
  steps?: readonly Step[]
} & ({ total: number; weeks?: never } | { weeks: readonly number[]; total?: never })
export interface Config {
  /** Reporting week. Defaults to Monday. Input quotas remain anchored to start. */
  weekStart?: WeekStart
  start: Day
  /** Last available day, including any reserve days. */
  end: Day
  daily: number
  /** Number of available slots per day, including daily. Defaults to daily. */
  capacity?: number
  minutes?: number
  reserveDays?: number
  overrides?: Readonly<Record<Day, { daily: number; capacity?: number }>>
  /** All subjects use totals, or all specify quotas for each seven-day period. */
  subjects: readonly Subject[]
  /** A contiguous block held for one date, e.g. a rehearsal after 7 prep slots. */
  fixed?: { day: Day; subject: string; after: number; tasks: readonly string[] }
}
export interface Entry {
  id: string
  day: Day
  subject: string
  at?: number
  memo?: string
}
export interface Swap {
  id: string
  day: Day
  from: string
  to: string
}
export type Edit = { id: string; day: Day } & (
  { subject: string; slot?: never } | { slot: string; subject?: never }
)
export interface State {
  weekStart?: WeekStart
  entries: readonly Entry[]
  swaps?: readonly Swap[]
  edits?: readonly Edit[]
}
export type Action =
  | { type: 'weekStart'; value: WeekStart }
  | { type: 'check'; key: string; at?: number }
  | { type: 'undo'; id: string }
  | { type: 'memo'; id: string; memo: string }
  | { type: 'swap'; key: string; to: string }
  | { type: 'add'; subject: string; batchId: string; count: number; completed?: boolean; at?: number }
  | { type: 'organize'; changes: readonly { key: string; defer: boolean }[] }
export interface Material {
  id: string
  title: string
  color?: string
  steps: readonly Step[]
  weeks: readonly number[]
  total: number
}
export interface Row extends Material {
  done: number
  actual: number
  assigned: number
  prior: number
  due: number
  step?: Step
  left: number
  behind: number
  /** Upper bound for this subject on this day, respecting a fixed session. */
  limit: number
}
export interface Slot {
  key: string
  baseKey?: string
  original?: string
  row: Row
  task: string
  step?: Step
  entry?: Entry
  extra?: boolean
  reserve?: boolean
  fixed?: boolean
  changed?: boolean
}
export interface Plan {
  weekStart: WeekStart
  periods: readonly Period[]
  today: Day
  day: number
  week: number
  rows: Row[]
  entries: Entry[]
  done: number
  remaining: number
  count: number
  left: number
  behind: number
  capacity: number
  buffer: number
  target: number
  dailyGoal: number
  catchUp: boolean
  fixedLeft: number
  next: Row | null
  checklist: Slot[]
  deferred: Slot[]
}
export interface ForecastItem {
  row: Row
  task: string
  entry?: Entry
  done: boolean
  reserve: boolean
  fixed: boolean
  extra: boolean
}
export interface ForecastDay {
  items: ForecastItem[]
  changes: { subject: Material; delta: number }[]
  dailyGoal: number
  deferred: number
}
export interface Forecast {
  days: Map<Day, ForecastDay>
  done: number
  remaining: number
}
export interface Period {
  start: Day
  end: Day
}
export interface Koma {
  readonly start: Day
  readonly end: Day
  readonly goal: number
  readonly minutes?: number
  /** Default periods. Use plan(state, today).periods for a saved preference. */
  readonly periods: readonly Period[]
  readonly weekStart: WeekStart
  plan(state: State, today: Day): Plan
  forecast(state: State, today: Day): Forecast
  /** Invalid or obsolete actions leave the same state object unchanged. */
  apply(state: State, today: Day, action: Action): State
}
