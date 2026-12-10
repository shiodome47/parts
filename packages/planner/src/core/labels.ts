import type { BoardHorizon, Habit, HabitLevel, HabitTiers, Horizon, Period, Priority } from './types'
import type { PlaceTarget } from './logic'
import { isRolling, type EveryUnit } from './when'

/**
 * 列の名前。「1年」は、向こう 1 年くらいまでのもの（期日が 3 か月より先〜1 年以内）を置く列
 * （暦の今年ではないので、「今年」とは呼ばない。来年の 11 月の予定も、ここに出る）
 */
export const HORIZON_NAME: Record<BoardHorizon, string> = {
  today: '今日',
  week: '今週',
  month: '数か月',
  year: '1年',
  life: '一生',
}

/** 列の英語の呼び名（見出しの小さな文字） */
export const HORIZON_SUB: Record<BoardHorizon, string> = {
  today: 'Action',
  week: 'Week',
  month: 'Month',
  year: 'Year',
  life: '⭐',
}

export const HORIZON_OPTION: Record<Horizon, string> = { ...HORIZON_NAME, pool: '未定（置き場）' }

/** 下ろすボタンの言葉 */
export const PLACE_LABEL: Record<PlaceTarget, string> = {
  today: '今日やる',
  tomorrow: '明日やる',
  nextweek: '来週やる',
  week: '今週やる',
  month: '数か月以内にやる',
  year: '1年以内にやる',
  life: '一生のうちに',
}

/** 薄い表示のときの印（→今日 など） */
export const PLACED_MARK: Record<PlaceTarget, string> = {
  today: '今日',
  tomorrow: '明日',
  nextweek: '来週',
  week: '今週',
  month: '数か月',
  year: '1年',
  life: '一生',
}

export const PRIORITY_NAME: Record<Priority, string> = {
  A: '重要・緊急',
  B: '重要',
  C: '通常',
  D: '低',
  P: 'Private',
}

export const PERIOD_NAME: Record<Period, string> = {
  day: '毎日',
  week: '毎週',
  month: '毎月',
  year: '毎年',
}

/** 間隔の単位の名前（5 日ごと の「日」など） */
export const EVERY_UNIT_NAME: Record<EveryUnit, string> = { day: '日', week: '週間', month: 'か月' }

/** 間隔の名前（5日ごと・3週間ごと・2か月ごと・半年ごと …）。unit を決めなければ、か月 */
export function everyName(every: number, unit: EveryUnit = 'month'): string {
  if (unit === 'month' && every === 6) return '半年ごと'
  if (unit === 'month' && every === 12) return '1年ごと'
  return `${every}${EVERY_UNIT_NAME[unit]}ごと`
}

/** 習慣のくり返しの名前（毎日・毎週・毎月・毎年。間隔のある習慣は「5日ごと」「3か月ごと」など） */
export function repeatName(habit: Habit): string {
  return isRolling(habit) ? everyName(habit.every!, habit.period as EveryUnit) : PERIOD_NAME[habit.period]
}

/** 3 段階の名前 */
export const LEVEL_NAME: Record<HabitLevel, string> = { 1: '低', 2: '中', 3: '上' }

/** 3 段階の、中身（HabitTiers）の項目 */
export const LEVEL_TIER: Record<HabitLevel, keyof HabitTiers> = { 1: 'low', 2: 'mid', 3: 'top' }

/** 3 段階の中身を 1 行に（「低 3分・中 10分・上 30分」。中身の無い段階は出さない） */
export function tiersLabel(tiers: HabitTiers): string {
  return ([1, 2, 3] as const)
    .filter((l) => tiers[LEVEL_TIER[l]])
    .map((l) => `${LEVEL_NAME[l]} ${tiers[LEVEL_TIER[l]]}`)
    .join('・')
}
