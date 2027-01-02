/**
 * 時間軸とプロジェクトのデータの形（@shiodome47/planner の土台）。
 * 日付は端末の時刻で数える（YYYY-MM-DD など）。日時は ISO 8601 の文字列。
 */

/** 時間軸の列。pool はプロジェクトの置き場（まだ列に置いていない） */
export type Horizon = 'today' | 'week' | 'month' | 'year' | 'life' | 'pool'

/** 列に並べる順の時間軸（pool を除く） */
export const HORIZONS = ['today', 'week', 'month', 'year', 'life'] as const
export type BoardHorizon = (typeof HORIZONS)[number]

/** 重要度・優先度。A 重要・緊急／B 重要／C 通常／D 低／P Private */
export type Priority = 'A' | 'B' | 'C' | 'D' | 'P'
export const PRIORITIES: Priority[] = ['A', 'B', 'C', 'D', 'P']

/** 習慣のくり返し（列の期間と同じ） */
export type Period = 'day' | 'week' | 'month' | 'year'

/** やること（期日目標もこれ） */
export interface Task {
  id: string
  title: string
  horizon: Horizon
  priority: Priority
  /** 同じ列・同じ優先度の中での順番（小さいほど上） */
  order: number
  /**
   * 下ろした先の項目のとき、元の項目の id。
   * 元は列に残したまま、少し薄く表示する。
   */
  parentId?: string
  /**
   * 下ろした先の項目が、どの期間のためのものか（today なら日付、week なら週）。
   * その期間が過ぎて終わっていなければ、消えた扱い（元の項目は薄い表示から戻る）。
   * 今日の列では、明日の日付なら「明日」の欄に出る。
   */
  placedFor?: string
  /** 期日（YYYY-MM-DD）。期日目標に付ける */
  due?: string
  /** どのプロジェクトのものか */
  projectId?: string
  /** プロジェクトの画面での並び（日付の無い期日目標をドラッグで並べたとき。時間軸の並びとは別） */
  goalOrder?: number
  /**
   * 習慣から下ろした項目のとき、元の習慣の id（parentId と同じ扱い。
   * 下ろした先で終えたら、習慣の今の期間のチェックが付く）
   */
  habitId?: string
  /** 終えた日時（やめたときも、やめた日時が入る） */
  doneAt?: string
  /**
   * やめた（やらないことにした）。doneAt と一緒に付く。列から消える時期は、終えたものと同じ。
   * 印は ✓ ではなく ✕ で、振り返り・目標の中身の進み具合では、終えたものに数えない
   */
  canceled?: true
  /** メモ（名前を押すと開く） */
  note?: string
  /** 回数の目標（例: リーディング 100 回）。回数がめざす数に届くと、終えたことになる */
  count?: TaskCount
  createdAt: string
  updatedAt: string
}

/** 回数の目標（Task.count） */
export interface TaskCount {
  /** めざす回数（1 以上） */
  target: number
  /** 今の回数 */
  done: number
  /** 日ごとに足した回数（YYYY-MM-DD → その日に足した数）。振り返りに使う */
  log?: Record<string, number>
}

/** 習慣（ルーチン目標もこれ） */
export interface Habit {
  id: string
  title: string
  period: Period
  order: number
  /** チェックした日時。今の期間（今日・今週…）のものなら済み */
  checkedAt?: string
  /** チェックした日（YYYY-MM-DD）の記録。振り返りに使う（古いものから消し、最大 800 日分） */
  history?: string[]
  /** 記録が上限まであって古い日を消したとき、残っている一番古い日（YYYY-MM-DD）。振り返りの数は、この日から数える */
  historyFrom?: string
  /** メモ（名前を押すと開く。アファメーションの文章・朝ルーチンの手順など） */
  note?: string
  /**
   * 毎月の習慣の「その日」。1〜31（日にち）、'end'（月末）、'w2-3'（第 2 水曜。曜日は 0 日曜〜6 土曜）、
   * 'wL-5'（最終金曜）。決めておくと、その日がある週は今週の列に、
   * その日（過ぎてチェックしていなければその後も）は今日の列にも、自動で出る
   */
  day?: MonthDay
  /** 毎週の習慣の曜日（0 日曜〜6 土曜）。決めておくと、その曜日から（その週にまだなら）今日の列にも出る */
  weekday?: number
  /**
   * 「◯か月ごと」（2 以上。period が 'month' のときだけ効く）。暦の月では区切らず、**前にやってから数える**:
   * チェックすると済みになり、every か月後が期日。期日の 1 か月前から、また「まだ」に戻る
   * （期日の週は今週の列、期日の日からは今日の列にも出る）。2〜3 か月に 1 回の、だいたいの決まりごとに
   */
  every?: number
  /**
   * 毎年の習慣の日付 'MM-DD'（例 '12-06'）か、月 'MM'（例 '12'）。
   * 決めると、時間軸では、くり返す期日つきのやることのように、**次の 1 回だけ**を、近さに合う欄に 1 行で出す
   * （1年 → 数か月 → 来週 → 今週 → 明日 → 今日。月だけのものは、3 か月以内に近づいたら数か月）。済ませると、次の日から来年の回
   */
  yearDay?: string
  projectId?: string
  /**
   * 終えた日時（卒業・お休み）。あれば時間軸・プロジェクトのチェックの一覧には出さず、
   * 一番下の「これまでの習慣」に出す。チェックの記録（history）は消さない
   */
  endedAt?: string
  /** どう終えたか（endedAt と一緒に付ける） */
  endedAs?: HabitEnd
  /** 終えたときのひとこと（理由・気づいたこと） */
  endNote?: string
  /** 前に終えて、また始めたときの記録（古い順）。休んでいた間は、振り返りの数に入れない */
  breaks?: HabitBreak[]
  /**
   * 3 段階（低・中・上）の中身（例: 低 3分・中 10分・上 30分）。付けたい習慣にだけ付ける。
   * 付けると、チェックは「低」で付き、中・上までやれた日は上げられる
   */
  tiers?: HabitTiers
  /**
   * チェックした日（history の日）ごとの段階。1 低・2 中・3 上。
   * 段階を付けた習慣でチェックすると 1 が入る。無い日は、段階を付ける前のチェック（ふつうに、できた）
   */
  levels?: Record<string, HabitLevel>
  /**
   * 回数を数えるルーチン（ヴァジュラサットバ 21 回 など）。やりながら ＋1 で数え、めざす回数に届くとチェックが付く。
   * 数は期間ごと（毎日なら日ごと、毎週なら週ごと。間隔のある習慣は日ごと）に 0 から
   */
  reps?: HabitReps
  /**
   * 中止にした回（臨時のお休み・開催中止など）。その回の日（YYYY-MM-DD）の一覧（古い順。最大 200 件）。
   * その日を含む期間（毎週ならその週）は、済みと同じく、時間軸の「その日」の欄から外れる。
   * ただし、できた数には入れない（振り返りでは、数えない期間。続いている日数も途切れない）。
   * ◯日ごと などは、中止にした日から、次の回を数える
   */
  skips?: string[]
  createdAt: string
  updatedAt: string
}

/** 回数を数えるルーチンの、めざす回数と、数えた記録（Habit.reps） */
export interface HabitReps {
  /** めざす回数（1 以上） */
  target: number
  /** 日（YYYY-MM-DD）ごとに数えた回数。今の期間の回数は、この期間の日の合計（振り返りにも使う） */
  log?: Record<string, number>
}

/** 3 段階の中身（どれも、なくてもよい。例: { low: '3分', mid: '10分', top: '30分' }） */
export interface HabitTiers {
  low?: string
  mid?: string
  top?: string
}

/** どこまでできたか。1 低・2 中・3 上 */
export type HabitLevel = 1 | 2 | 3
export const HABIT_LEVELS: HabitLevel[] = [1, 2, 3]

/** 習慣の終え方。graduated 卒業（身についた）／paused お休み（続かなかった・今はやめる） */
export type HabitEnd = 'graduated' | 'paused'

/** 習慣を終えて、また始めるまでの間 */
export interface HabitBreak {
  endedAt: string
  endedAs: HabitEnd
  endNote?: string
  /** また始めた日時 */
  resumedAt: string
}

/** 毎月の「その日」（Habit.day） */
export type MonthDay = number | 'end' | `w${1 | 2 | 3 | 4 | 5 | 'L'}-${0 | 1 | 2 | 3 | 4 | 5 | 6}`

/**
 * プロジェクト（期日目標とルーチン目標の 2 本柱）。
 * 「英語」「自治会」のような続けていくテーマもこれ。テーマの中に、プロジェクトを入れられる（1 段だけ）
 */
export interface Project {
  id: string
  name: string
  color: string
  order: number
  /** 入っているテーマ（プロジェクト）の id。無ければ、いちばん上のカード */
  parentId?: string
  /** プロジェクトの画面で置いた列（0 から。ドラッグで決める。無ければ、いちばん短い列へ自動で詰める） */
  column?: number
  /**
   * このプロジェクトが「中身」になっている期日目標の id（目標を細かく分けたもの）。
   * 目標の行に中身の進み具合が出て、このプロジェクトには、どの目標の中身かが出る
   */
  goalId?: string
  createdAt: string
  updatedAt: string
}

/**
 * 時間軸とプロジェクトが共有するデータ。
 * アプリは、これに自分の項目（日記など）を足した形で持ってよい（関数は足した項目を変えずに残す）
 */
export interface PlannerData {
  tasks: Task[]
  habits: Habit[]
  projects: Project[]
}
