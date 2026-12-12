import {
  closestCenter,
  pointerWithin,
  useDroppable,
  type Collision,
  type CollisionDetection,
  type DragEndEvent,
  type DragMoveEvent,
  type DragStartEvent,
  type DroppableContainer,
  type KeyboardCoordinateGetter,
  type Over,
} from '@dnd-kit/core'
import { sortableKeyboardCoordinates } from '@dnd-kit/sortable'
import type { CardBoardDnd } from 'linkshelf'
import { createContext, useContext, useState, type CSSProperties, type ReactNode } from 'react'
import {
  moveGoalToProject,
  moveHabitToProject,
  projectGoals,
  reorderGoals,
  reorderProjects,
  reorderRoutine,
  undoChanges,
  type Changes,
  type PlannerData,
} from '../core'
import { DropHintContext, type DropHint } from '../ui/dnd'
import type { Notice } from '../ui/notice'

/**
 * プロジェクトの画面の、行のドラッグ（カードの並べ替えは <CardBoard> のまま。行は、その DndContext を一緒に使う）。
 *
 * - 並び（SortableContext の id）: ルーチン目標 'routines:プロジェクトの id'、期日目標 'goals:プロジェクトの id'、
 *   テーマの中のプロジェクト 'subs:テーマの id'
 * - つかんだカードの中では、今までどおりの並べ替え（ルーチン目標は同じくり返しのものどうし。日付のある期日目標は動かない）
 * - ルーチン目標・期日目標は、ほかのプロジェクト（カード・テーマの中のプロジェクト）へ落とすと、そのプロジェクトへ移る。
 *   ルーチン目標は、時間軸の並び（作業順）を変えないよう、並びはそのまま（落とした位置には入れない）。
 *   期日目標は、ほかのカードの期日目標の行に重ねると、その上（下半分なら下）に入る
 * - テーマの中のプロジェクトの並べ替えは、そのテーマの中だけ
 * - キーボード（スペース → 矢印 → スペース）は、つかんだ並びの中だけ
 */

type Kind = 'routines' | 'goals' | 'subs'

/** いまのドラッグ */
export interface ProjectsDrag {
  kind: Kind
  id: string
  /** つかんだ行のプロジェクト（テーマの中のプロジェクトを並べ替えるときは、テーマ） */
  home: string
  /** いま重ねている、ほかのプロジェクト（落とすと、そこへ移る） */
  over: string | null
}

const DragContext = createContext<ProjectsDrag | null>(null)

/** いまのドラッグ（していなければ null） */
export function useProjectsDrag(): ProjectsDrag | null {
  return useContext(DragContext)
}

const ZONE = 'project-drop:'

type RowData = { sortable?: { containerId?: string }; role?: string; projectId?: string; fixed?: boolean }
const dataOf = (c: { data: { current?: Record<string, unknown> } }) => c.data.current as RowData | undefined

/** 行の並び（'routines:…' など）。行でなければ undefined */
function listOf(c: { data: { current?: Record<string, unknown> } }): string | undefined {
  const id = dataOf(c)?.sortable?.containerId
  return id === undefined ? undefined : String(id)
}
const kindOf = (list: string) => list.slice(0, list.indexOf(':')) as Kind
const projectOf = (list: string) => list.slice(list.indexOf(':') + 1)
const isZone = (c: { data: { current?: Record<string, unknown> } }) => dataOf(c)?.role === 'project'

/** 行の、上半分か下半分か（after: 下半分）を付けた当たり */
function rowHit(hit: Collision, after: boolean): Collision {
  return { id: hit.id, data: { ...hit.data, after } }
}

/**
 * どこに重ねているかを決める（カード以外のドラッグのとき。カードの受け皿は、<CardBoard> が外してから渡す）。
 * - 指の下の、いちばん内側のプロジェクト（テーマの中のプロジェクトは、テーマより内側）が、つかんだ行のプロジェクトなら、
 *   今までどおり、つかんだ並びの中で、いちばん近い行
 * - ほかのプロジェクトなら、そのプロジェクト（期日目標は、指の下の期日目標の行があれば、その行）
 * - どのカードの上でもなければ、どこにも落とさない
 */
export const projectsCollisions: CollisionDetection = (args) => {
  const from = listOf(args.active)
  if (!from) return closestCenter(args)
  const kind = kindOf(from)
  const rowsIn = (list: string) => args.droppableContainers.filter((c) => !isZone(c) && listOf(c) === list)
  const own = (): Collision[] =>
    dataOf(args.active)?.fixed ? [] : closestCenter({ ...args, droppableContainers: rowsIn(from) }).slice(0, 1)
  const point = args.pointerCoordinates
  if (kind === 'subs' || !point) return own()
  const zones = args.droppableContainers.filter(isZone)
  const area = (c: DroppableContainer) => {
    const r = args.droppableRects.get(c.id)
    return r ? r.width * r.height : Infinity
  }
  const hits = new Set(pointerWithin({ ...args, droppableContainers: zones }).map((h) => h.id))
  const zone = zones.filter((z) => hits.has(z.id)).sort((a, b) => area(a) - area(b))[0]
  if (!zone) return []
  const target = dataOf(zone)!.projectId!
  if (target === projectOf(from)) return own()
  if (kind === 'goals') {
    const rows = rowsIn(`goals:${target}`)
    const row = pointerWithin({ ...args, droppableContainers: rows })[0]
    const rect = row && args.droppableRects.get(row.id)
    if (row && rect) return [rowHit(row, point.y > rect.top + rect.height / 2)]
  }
  return [{ id: zone.id }]
}

/** キーボードの矢印で動く先は、つかんだ並びの中だけ（カードのドラッグは、今までどおり） */
export const projectsCoordinates: KeyboardCoordinateGetter = (event, args) => {
  const { active, droppableContainers } = args.context
  const from = active ? listOf(active) : undefined
  if (!from) return sortableKeyboardCoordinates(event, args)
  const own = (c: DroppableContainer | undefined) => !!c && !isZone(c) && listOf(c) === from
  const scoped = {
    getEnabled: () => droppableContainers.getEnabled().filter(own),
    get: (id: Parameters<typeof droppableContainers.get>[0]) => droppableContainers.get(id),
  } as unknown as typeof droppableContainers
  return sortableKeyboardCoordinates(event, { ...args, context: { ...args.context, droppableContainers: scoped } })
}

/** 重ねている先: ほかのプロジェクト（project）か、行（row） */
type At = { project: string; row?: { id: string; list: string; after: boolean } }

function readOver(over: Over | null, collisions: Collision[] | null): At | null {
  if (!over) return null
  const d = dataOf(over)
  if (d?.role === 'project' && d.projectId) return { project: d.projectId }
  const list = listOf(over)
  if (!list) return null
  const after = !!collisions?.find((c) => c.id === over.id)?.data?.after
  return { project: projectOf(list), row: { id: String(over.id), list, after } }
}

/**
 * 行のドラッグの動き（<CardBoard dnd={…}> に渡すもの）と、ドラッグ中の見え方（Provider で包む）。
 * - apply: 変更を保存する。notify: 下に知らせを出す（ほかのプロジェクトへ移したとき「取り消す」付きで）
 * - onRoutineMoved: ルーチン目標を、ほかのプロジェクトへ移した（たたんでいれば開いて、入ったのを見せる）
 */
export function useProjectsDnd({
  data,
  apply,
  notify,
  onRoutineMoved,
}: {
  data: PlannerData
  apply: (c: Changes) => void
  notify: (notice: Notice | null) => void
  onRoutineMoved: (projectId: string) => void
}): { dnd: CardBoardDnd; wrap: (children: ReactNode) => ReactNode; style?: CSSProperties } {
  const [drag, setDrag] = useState<ProjectsDrag | null>(null)
  const [hint, setHint] = useState<DropHint | null>(null)
  const [height, setHeight] = useState<number | undefined>()

  const start = ({ active, activatorEvent }: DragStartEvent) => {
    const from = listOf(active)
    if (!from) return
    const row = activatorEvent.target instanceof Element ? activatorEvent.target.closest('li, section') : null
    setHeight(row?.getBoundingClientRect().height)
    setDrag({ kind: kindOf(from), id: String(active.id), home: projectOf(from), over: null })
    notify(null)
  }
  const move = ({ over, collisions }: DragMoveEvent) => {
    if (!drag) return
    const at = readOver(over, collisions)
    const other = at && at.project !== drag.home ? at.project : null
    if (other !== drag.over) setDrag({ ...drag, over: other })
    // ほかのカードの期日目標の行に重ねているときだけ、入る場所を空けて見せる
    const next = other && at?.row ? { id: at.row.id, after: at.row.after } : null
    if (next?.id !== hint?.id || next?.after !== hint?.after) setHint(next)
  }
  const stop = () => {
    setDrag(null)
    setHint(null)
  }
  const end = ({ active, over, collisions }: DragEndEvent) => {
    const now = drag
    stop()
    const at = readOver(over, collisions)
    if (!now || !at) return
    if (at.project === now.home) {
      // つかんだ並びの中の並べ替え（今までどおり）
      if (!at.row || at.row.list !== `${now.kind}:${now.home}` || at.row.id === now.id) return
      const t = new Date()
      if (now.kind === 'subs') apply(reorderProjects(data, now.id, at.row.id, t))
      else if (now.kind === 'routines') apply(reorderRoutine(data, now.id, at.row.id, t))
      else apply(reorderGoals(data, projectGoals(data, now.home).open.map((g) => g.id), now.id, at.row.id, t))
      return
    }
    if (now.kind === 'subs') return
    moveTo(now.kind, String(active.id), at.project, at.row ? { overId: at.row.id, after: at.row.after } : {})
  }

  /** ほかのプロジェクトへ移して、「取り消す」付きの知らせを出す */
  const moveTo = (kind: 'routines' | 'goals', id: string, projectId: string, place: { overId?: string; after?: boolean }) => {
    const t = new Date()
    const changes =
      kind === 'routines' ? moveHabitToProject(data, [], id, projectId, undefined, t) : moveGoalToProject(data, id, projectId, place, t)
    if (!changes.habits?.length && !changes.tasks?.length) return
    apply(changes)
    if (kind === 'routines') onRoutineMoved(projectId)
    const title = (kind === 'routines' ? data.habits : data.tasks).find((x) => x.id === id)?.title ?? ''
    const name = projectName(data, projectId)
    notify({ text: `「${title}」を「${name}」へ移しました`, undo: () => apply(undoChanges(data, changes, new Date())) })
  }

  const ghostTitle = drag ? (drag.kind === 'routines' ? data.habits : drag.kind === 'goals' ? data.tasks : data.projects).find((x) => x.id === drag.id) : undefined
  const ghost = ghostTitle ? (
    <div className={`pl-drag-ghost${drag?.over ? ' pl-drag-ghost-move' : ''}`}>
      <span className="pl-title-text">{'title' in ghostTitle ? ghostTitle.title : ghostTitle.name}</span>
      {drag?.over && <span className="pl-drag-ghost-to">→ {projectName(data, drag.over)}</span>}
    </div>
  ) : null

  return {
    dnd: {
      collisionDetection: projectsCollisions,
      onDragStart: start,
      onDragMove: move,
      onDragCancel: stop,
      onDragEnd: end,
      // テーマの中のプロジェクトの並べ替えは、今までどおり、その場で動かす（写しは出さない）
      overlay: drag?.kind === 'subs' ? null : ghost,
    },
    wrap: (children) => (
      <DragContext.Provider value={drag}>
        <DropHintContext.Provider value={hint}>{children}</DropHintContext.Provider>
      </DragContext.Provider>
    ),
    ...(drag && height ? { style: { '--pl-drop-gap': `${Math.round(height)}px` } as CSSProperties } : {}),
  }
}

/** 「ヨガ」「ヨガ・筋トレ」（テーマの中のプロジェクトは、テーマ・プロジェクト） */
function projectName(data: PlannerData, id: string): string {
  const p = data.projects.find((x) => x.id === id)
  if (!p) return ''
  const parent = p.parentId ? data.projects.find((x) => x.id === p.parentId) : undefined
  return parent ? `${parent.name}・${p.name}` : p.name
}

/**
 * プロジェクト（カード・テーマの中のプロジェクト）を、行の落とし先にする。
 * ドラッグの間、落とせるカードには点線の枠（pl-drop-ok）、いま重ねているカードには実線の枠（pl-drop-over）
 */
export function useProjectDropZone(projectId: string): { ref: (el: HTMLElement | null) => void; className: string } {
  const drag = useProjectsDrag()
  const { setNodeRef } = useDroppable({ id: `${ZONE}${projectId}`, data: { role: 'project', projectId } })
  const can = !!drag && drag.kind !== 'subs' && drag.home !== projectId
  return {
    ref: setNodeRef,
    className: can ? ` pl-drop-ok${drag.over === projectId ? ' pl-drop-over' : ''}` : '',
  }
}

