import { childProjects, moveHabitToProject, reorderHabits, topProjects, type Changes, type HabitView, type PlannerData, type Project } from '../core'
import { projectCards, projectsInReadingOrder } from '../projects/projectCards'
import { projectLabel } from '../ui/Rows'

/** 同じプロジェクトの習慣をまとめた 1 行 */
export interface HabitGroup {
  project: Project
  /** 「ヨガ」「ヨガ・筋トレ」（テーマの中のプロジェクトは、テーマ・プロジェクト） */
  label: string
  views: HabitView[]
  /** チェックの残り */
  left: number
}

/**
 * 列の習慣を、プロジェクトごとにまとめる（時間軸でたたんで出すため）。
 * - 同じ列に、同じプロジェクトの習慣が min 個以上あるときだけまとめる（1 つだけなら、たたんでも行は減らない）
 * - 毎月の「その日」で出ているもの（auto）は、まとめない
 * - single: まとめないもの（今までの順のまま）／groups: プロジェクトの画面の並び（左上から右へ。テーマの中のものはテーマのすぐ後ろ）
 */
export function groupHabits(views: HabitView[], data: PlannerData, min = 2): { single: HabitView[]; groups: HabitGroup[] } {
  const order = projectsInReadingOrder(projectCards(data, topProjects(data))).flatMap((p) => [p, ...childProjects(data, p.id)])
  // プロジェクトが見つからない習慣（同期の行き違いで、プロジェクトだけ消えた など）は、まとめない（行が出なくなるので）
  const known = new Set(order.map((p) => p.id))
  const inProject = (v: HabitView) => !v.auto && !!v.habit.projectId && known.has(v.habit.projectId)
  const counts = new Map<string, number>()
  for (const v of views) if (inProject(v)) counts.set(v.habit.projectId!, (counts.get(v.habit.projectId!) ?? 0) + 1)
  const grouped = (v: HabitView) => inProject(v) && (counts.get(v.habit.projectId!) ?? 0) >= min
  const groups = order
    .map((project) => {
      const mine = views.filter((v) => grouped(v) && v.habit.projectId === project.id)
      return { project, label: projectLabel(data, project), views: mine, left: mine.filter((v) => !v.checked).length }
    })
    .filter((g) => g.views.length > 0)
  return { single: views.filter((v) => !grouped(v)), groups }
}

/**
 * 列の習慣の並べ方（ids は、並べ替えられる行 = 見えている行の、画面の並び順）。
 * - まとめる（ふつう）: 同じプロジェクトの習慣を、1 行のまとまりにたたむ（groupHabits）。閉じたまとまりの中の行は、ids に入れない
 * - 作業順（flat）: プロジェクトに関係なく、習慣の並び（order）のまま 1 本に並べる。まとまりは作らないので、ドラッグは並べ替えだけになる
 *   （並び（order）は、まとめたときの、まとまりの中の順・プロジェクトの画面のルーチン目標の順と同じものを使う）
 */
export function habitLayout(
  views: HabitView[],
  data: PlannerData,
  flat: boolean,
  isOpen: (projectId: string) => boolean,
): { single: HabitView[]; groups: HabitGroup[]; ids: string[] } {
  if (flat) return { single: views, groups: [], ids: views.map((v) => v.habit.id) }
  const { single, groups } = groupHabits(views, data)
  const ids = [...single, ...groups.flatMap((g) => (isOpen(g.project.id) ? g.views : []))].map((v) => v.habit.id)
  return { single, groups, ids }
}

/** まとまりの見出し（▸ ● ヨガ）を、ドラッグの落とし先にするときの id（習慣の id とぶつからないように頭に付ける） */
export const GROUP_DROP = 'habit-group:'

/**
 * 時間軸の習慣を、ドラッグで落としたときの変更（ids は、いま並んでいる順）。
 * - まとまりの見出しへ: そのプロジェクトへ移す（閉じているまとまりにも入れられる）
 * - ほかのまとまりの中の行へ: そのプロジェクトへ移し、その位置へ
 * - まとまりの中から、まとまりの外の行へ: プロジェクトから外し、その位置へ
 * - それ以外（同じまとまりの中どうし・まとまりの外どうし）: 並べ替えだけ（プロジェクトは変えない）
 */
export function habitDropChanges(
  data: PlannerData,
  ids: string[],
  groups: HabitGroup[],
  activeId: string,
  overId: string,
  now: Date,
): Changes {
  if (overId.startsWith(GROUP_DROP)) return moveHabitToProject(data, ids, activeId, overId.slice(GROUP_DROP.length), undefined, now)
  const groupOf = (id: string) => groups.find((g) => g.views.some((v) => v.habit.id === id))?.project.id
  const from = groupOf(activeId)
  const to = groupOf(overId)
  if (from === to) return reorderHabits(data, ids, activeId, overId, now)
  return moveHabitToProject(data, ids, activeId, to, overId, now)
}
