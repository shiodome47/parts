import {
  closestCenter,
  DndContext,
  DragOverlay,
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
import { createContext, useContext, useMemo, useRef, useState, type ReactNode } from 'react'
import type { BoardHorizon, Priority } from '../core'
import { DropHintContext, useLampSensors, type DropHint } from '../ui/dnd'

/**
 * 時間軸ボード全体を、1 つのドラッグの場にする（列をまたいで、行をほかの欄へ落とせるように）。
 *
 * - 欄（ListKey）: やることは 'tasks:today'・'tasks:tomorrow'・'tasks:week' …、習慣は 'habits:day'・'habits:week' …
 *   行は、その欄の SortableContext（id が欄の名前）の中に置く
 * - やることは、やることの欄へだけ。習慣は、習慣の欄へ（ほかの期間の習慣になる）と、
 *   落とせると決めたやることの欄へ（今回だけ、やることにする。0.21.0）
 * - つかんだ欄の中では、今までどおり（近い行と入れ替わる。行がよけて場所を空ける）
 * - ほかの欄では、指の下のもの（まとまりの見出し → 行 → 欄の空いたところ）へ落とす。
 *   行に重ねると、その行が下へよけて、入る場所を空けて見せる（DropHintContext）。
 *   並びの最後の行は、下半分に重ねると、その下を空ける
 * - つかんでいる間は、行の写し（ghost）が指に付いて動く。元の行は、薄くなってその場に残る
 * - キーボード（スペース → 矢印 → スペース）は、今までどおり、つかんだ欄の中だけ（並べ替え・優先度の帯・まとまりの見出し）
 */

/** 欄の名前（'tasks:today'・'habits:week' など） */
export type ListKey = string

/** いまのドラッグ */
export interface BoardDrag {
  kind: 'task' | 'habit'
  id: string
  /** つかんだ行の欄 */
  from: ListKey
  /** いま重ねている欄（どこにも重ねていなければ null） */
  over: ListKey | null
  /** 落とせる欄（つかんだ欄は除く） */
  targets: ReadonlySet<ListKey>
  /** つかんだ行の高さ（px）。ほかの欄で、入る場所を空けるのに使う */
  height?: number
  /** まとまりの見出しに重ねている（落とすと、その中へ入る。写しを薄くして、下の見出しを見せる） */
  into?: boolean
}

/** 落とした先 */
export type DropOver =
  | { role: 'row'; id: string; after: boolean }
  | { role: 'priority'; priority: Priority }
  | { role: 'group'; projectId: string }
  | { role: 'zone' }

export interface BoardDrop {
  kind: 'task' | 'habit'
  id: string
  from: ListKey
  to: ListKey
  over: DropOver
}

const BoardDragContext = createContext<BoardDrag | null>(null)

/** いまのドラッグ（していなければ null） */
export function useBoardDrag(): BoardDrag | null {
  return useContext(BoardDragContext)
}

type Role = 'row' | 'zone' | 'priority' | 'group'

/** 落とし先が、どの欄のものか（行は、入っている SortableContext の id） */
function listOf(c: { data: { current?: Record<string, unknown> } }): ListKey | undefined {
  const d = c.data.current as { list?: string; sortable?: { containerId?: string } } | undefined
  return d?.list ?? (d?.sortable?.containerId !== undefined ? String(d.sortable.containerId) : undefined)
}

function roleOf(c: { data: { current?: Record<string, unknown> } }): Role | undefined {
  const d = c.data.current as { role?: Role; sortable?: unknown } | undefined
  return d?.role ?? (d?.sortable ? 'row' : undefined)
}

/** 行の、上半分か下半分か（after: 下半分）を付けた当たり */
function rowHit(hit: Collision, after: boolean): Collision {
  return { id: hit.id, data: { ...hit.data, after } }
}

/**
 * どこに重ねているかを決める。
 * - つかんだ欄の上: 今までどおり、つかんだ行にいちばん近い行・帯・見出し
 * - ほかの欄の上: 指の下の、帯 → 見出し → 行 → 欄そのもの
 * - どの欄の上でもない: 指のある列の主な欄（列の見出しなどに落としても、その列へ入る）。
 *   つかんだ行と同じ列なら、今までどおり、つかんだ欄の中で並べ替え
 * - キーボード: つかんだ欄の中の、近い行・帯・見出し
 */
export function boardCollisions(targets: () => ReadonlySet<ListKey> = () => new Set()): CollisionDetection {
  return (args) => {
    const from = listOf(args.active)
    if (!from) return closestCenter(args)
    // 習慣は習慣の欄へ、やること（と、やることの欄の上に出しているルーチン slot:…）は、やることの欄へ。
    // 習慣は、落とせるやることの欄（今回だけ、やることにする）へも
    const kind = from.startsWith('habits:') ? 'habits:' : 'tasks:'
    const extra = kind === 'habits:' ? targets() : new Set<ListKey>()
    const mine = args.droppableContainers.filter((c) => {
      const list = listOf(c)
      return !!list && (list.startsWith(kind) || extra.has(list))
    })
    const pick = (role: Role, list?: ListKey): DroppableContainer[] => mine.filter((c) => roleOf(c) === role && (!list || listOf(c) === list))
    const zones = pick('zone')
    const own = (): Collision[] => {
      const near = closestCenter({ ...args, droppableContainers: mine.filter((c) => listOf(c) === from && roleOf(c) !== 'zone') })
      return near.slice(0, 1)
    }
    const point = args.pointerCoordinates
    if (!point) return own()
    const under = (list: DroppableContainer[]): Collision | undefined => pointerWithin({ ...args, droppableContainers: list })[0]
    let zone = zones.find((z) => z.id === under(zones)?.id)
    if (!zone) {
      // 欄の外（列の見出しなど）では、つかんだものと同じ種類の欄へ（習慣なら、その列の習慣の欄）
      const column = zones
        .filter((z) => listOf(z)?.startsWith(kind))
        .find((z) => {
          const rect = args.droppableRects.get(z.id)
          return z.data.current?.main && rect && point.x >= rect.left && point.x <= rect.right
        })
      if (!column) return []
      const home = zones.find((z) => listOf(z) === from)
      if (home && home.data.current?.column === column.data.current?.column) return own()
      zone = column
      if (listOf(zone) !== from) return [{ id: zone.id }]
    }
    const list = listOf(zone)!
    if (list === from) {
      const near = own()
      return near.length ? near : [{ id: zone.id }]
    }
    const hit = under(pick('priority', list)) ?? under(pick('group', list))
    if (hit) return [hit]
    const row = under(pick('row', list))
    if (!row) return [{ id: zone.id }]
    // 行に重ねたら、その行の場所へ入る（その行は下へよける）。並びの最後の行だけは、下半分に重ねると、その下へ入る
    const rect = args.droppableRects.get(row.id)
    const node = pick('row', list).find((c) => c.id === row.id)?.node.current
    const next = node?.nextElementSibling
    const last = !next || !next.matches('li.pl-task, li.pl-habit')
    return [rowHit(row, last && !!rect && point.y > rect.top + rect.height / 2)]
  }
}

/**
 * キーボードの矢印で動く先は、つかんだ欄の中の落とし先だけにする
 * （ボード全体が 1 つの場なので、そのままだと、ほかの列の行や欄へ飛んでしまう）
 */
const ownListCoordinates: KeyboardCoordinateGetter = (event, args) => {
  const { active, droppableContainers } = args.context
  const from = active ? listOf(active) : undefined
  if (!from) return sortableKeyboardCoordinates(event, args)
  const own = (c: DroppableContainer | undefined) => !!c && listOf(c) === from && roleOf(c) !== 'zone'
  // 欄の中のものだけを見せる（sortableKeyboardCoordinates が読むのは、この 2 つ）
  const scoped = {
    getEnabled: () => droppableContainers.getEnabled().filter(own),
    get: (id: Parameters<typeof droppableContainers.get>[0]) => droppableContainers.get(id),
  } as unknown as typeof droppableContainers
  return sortableKeyboardCoordinates(event, { ...args, context: { ...args.context, droppableContainers: scoped } })
}

/** 重ねている先を読む */
function readOver(over: Over | null, collisions: Collision[] | null): { list: ListKey; over: DropOver } | null {
  if (!over) return null
  const list = listOf(over)
  if (!list) return null
  const d = over.data.current as { priority?: Priority; projectId?: string } | undefined
  const role = roleOf(over)
  if (role === 'zone') return { list, over: { role: 'zone' } }
  if (role === 'priority' && d?.priority) return { list, over: { role: 'priority', priority: d.priority } }
  if (role === 'group' && d?.projectId) return { list, over: { role: 'group', projectId: d.projectId } }
  const after = !!collisions?.find((c) => c.id === over.id)?.data?.after
  return { list, over: { role: 'row', id: String(over.id), after } }
}

export function BoardDnd({
  targetsOf,
  onStart,
  onDrop,
  ghost,
  children,
}: {
  /** つかんだ行を落とせる欄（つかんだ欄は除く） */
  targetsOf: (kind: 'task' | 'habit', id: string, from: ListKey) => Iterable<ListKey>
  /** つかんだ */
  onStart?: () => void
  /** 落とした（つかんだ行そのものへ落としたときは呼ばない） */
  onDrop: (drop: BoardDrop) => void
  /** つかんでいる間、指に付いて動く写し（into: まとまりの見出しに重ねている） */
  ghost: (kind: 'task' | 'habit', id: string, into: boolean) => ReactNode
  children: ReactNode
}) {
  const sensors = useLampSensors(ownListCoordinates)
  const [drag, setDrag] = useState<BoardDrag | null>(null)
  // いまつかんでいる行を落とせる欄（当たりの決め方が読む。つかんだときに決める）
  const targetsRef = useRef<ReadonlySet<ListKey>>(new Set())
  const collisions = useMemo(() => boardCollisions(() => targetsRef.current), [])
  const [hint, setHint] = useState<DropHint | null>(null)

  const start = ({ active, activatorEvent }: DragStartEvent) => {
    const from = listOf(active)
    if (!from) return
    const kind = from.startsWith('habits:') ? 'habit' : 'task'
    const id = String(active.id)
    const row = activatorEvent.target instanceof Element ? activatorEvent.target.closest('li') : null
    const height = row?.getBoundingClientRect().height
    const targets = new Set(targetsOf(kind, id, from))
    targetsRef.current = targets
    setDrag({ kind, id, from, over: null, targets, ...(height ? { height } : {}) })
    onStart?.()
  }
  const move = ({ over, collisions }: DragMoveEvent) => {
    if (!drag) return
    const at = readOver(over, collisions)
    const list = at?.list ?? null
    const into = at?.over.role === 'group'
    if (list !== drag.over || into !== !!drag.into) setDrag({ ...drag, over: list, into })
    // ほかの欄の行に重ねているときだけ、入る場所を空ける（落とせない欄では空けない）
    const next = at && at.over.role === 'row' && at.list !== drag.from && drag.targets.has(at.list) ? { id: at.over.id, after: at.over.after } : null
    if (next?.id !== hint?.id || next?.after !== hint?.after) setHint(next)
  }
  const stop = () => {
    setDrag(null)
    setHint(null)
    targetsRef.current = new Set()
  }
  const end = ({ over, collisions }: DragEndEvent) => {
    const now = drag
    stop()
    const at = readOver(over, collisions)
    if (!now || !at) return
    if (at.over.role === 'row' && at.over.id === now.id) return
    onDrop({ kind: now.kind, id: now.id, from: now.from, to: at.list, over: at.over })
  }

  return (
    <DndContext sensors={sensors} collisionDetection={collisions} onDragStart={start} onDragMove={move} onDragCancel={stop} onDragEnd={end}>
      <BoardDragContext.Provider value={drag}>
        <DropHintContext.Provider value={hint}>{children}</DropHintContext.Provider>
      </BoardDragContext.Provider>
      {/* 落としたあとの「元の場所へ戻る動き」は付けない（ほかの欄へ移したときに、戻ったように見えるので） */}
      <DragOverlay dropAnimation={null}>{drag ? ghost(drag.kind, drag.id, !!drag.into) : null}</DragOverlay>
    </DndContext>
  )
}

/**
 * 欄そのもの（落とし先）。行の無いところ・空の欄へも落とせるようにする。
 * ドラッグの間、落とせる欄には点線の枠、重ねている欄には実線の枠を出す
 */
export function DropZone({
  list,
  column,
  main = false,
  className,
  children,
}: {
  list: ListKey
  /** この欄がある列 */
  column: BoardHorizon
  /** 列の主な欄（やること・習慣）。列の見出しなどへ落としたときに入る先（明日・来週の欄は主ではない） */
  main?: boolean
  className: string
  children: ReactNode
}) {
  const drag = useBoardDrag()
  const { setNodeRef } = useDroppable({ id: `zone:${list}`, data: { role: 'zone', list, column, main } })
  const ok = !!drag && drag.from !== list && drag.targets.has(list)
  const over = ok && drag.over === list
  // 習慣をやることの欄へ: 今回だけ、やることにする（習慣の期間は変わらない）。まちがえないように、欄に書いて見せる
  const once = ok && drag.kind === 'habit' && list.startsWith('tasks:')
  return (
    <div
      ref={setNodeRef}
      className={`${className}${ok ? ' pl-drop-ok' : ''}${over ? ' pl-drop-over' : ''}${once ? ' pl-drop-once' : ''}`}
      data-drop-list={list}
      {...(once ? { 'data-drop-label': '今回だけ、やることにする' } : {})}
    >
      {children}
    </div>
  )
}
