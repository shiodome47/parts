import { ArrowDownUp, ChevronRight, ListOrdered, Maximize2, Minimize2 } from 'lucide-react'
import { useEffect, useMemo, useRef, useState, type CSSProperties, type ReactNode, type RefObject } from 'react'
import { safeLocalStore } from '../ui/storage'
import { periodLabel } from '../core'
import { HORIZON_NAME, HORIZON_SUB, PRIORITY_NAME } from '../core'
import {
  applyChanges,
  buildColumns,
  dropTask,
  emptyPriorityGaps,
  habitPlaceTargets,
  listColumn,
  moveHabitToPeriod,
  newHabit,
  newTask,
  placeHabitAt,
  reorderTasks,
  setPriority,
  taskDropBlock,
  taskDropTargets,
  type ColumnView,
  type DropBlock,
  type Habit,
  type PlaceTarget,
  type TaskView,
} from '../core'
import { useDroppable } from '@dnd-kit/core'
import { SortableContext, verticalListSortingStrategy } from '@dnd-kit/sortable'
import { BoardDnd, DropZone, useBoardDrag, type BoardDrop, type ListKey } from './boardDnd'
import { PRIORITIES, type Period, type PlannerData, type Priority } from '../core'
import type { PlannerStore } from '../ui/types'
import { AddInput, HabitRow, ProjectDot, TaskRow } from '../ui/Rows'
import { GROUP_DROP, groupHabits, habitDropChanges, habitLayout as layoutHabits, type HabitGroup } from './habitGroups'
import type { HabitView } from '../core'
import { JumpBar, scrollToElement } from '../ui/JumpBar'
import { EndedHabits } from '../ui/EndedHabits'
import { useNotice } from '../ui/notice'
import { useTasksFirst } from '../ui/tasksFirst'

/** 広げている列（この端末だけに覚えておく） */
const WIDE_KEY = 'planner:wideColumn'
/** 開いている、プロジェクトごとの習慣のまとまり（「today:プロジェクトの id」の一覧。この端末だけに覚えておく） */
const GROUPS_KEY = 'planner:openHabitGroups'

/** 習慣を、プロジェクトでまとめずに作業順に並べている列（「today」などの一覧。この端末だけに覚えておく） */
const FLAT_KEY = 'planner:flatHabitColumns'

function readKeySet(storeKey: string): Set<string> {
  try {
    const list: unknown = JSON.parse(safeLocalStore.get(storeKey) ?? '[]')
    return new Set(Array.isArray(list) ? list.filter((x): x is string => typeof x === 'string') : [])
  } catch {
    return new Set()
  }
}

/** 覚えている一覧と、入れる・外す（ほかの列の分を消さないよう、覚えている値を読み直してから書く） */
function useKeySet(storeKey: string): [Set<string>, (key: string) => void] {
  const [set, setSet] = useState(() => readKeySet(storeKey))
  const toggle = (key: string) => {
    const next = readKeySet(storeKey)
    if (next.has(key)) next.delete(key)
    else next.add(key)
    safeLocalStore.set(storeKey, JSON.stringify([...next]))
    setSet(next)
  }
  return [set, toggle]
}

/** 開いているまとまりと、開く・閉じる */
const useOpenGroups = () => useKeySet(GROUPS_KEY)
/** 作業順に並べている列と、切り替え */
const useFlatColumns = () => useKeySet(FLAT_KEY)

/** 欄の名前（ドラッグの落とし先）。やること: tasks:today・tasks:tomorrow …／習慣: habits:day・habits:week … */
const taskKey = (list: PlaceTarget): ListKey => `tasks:${list}`
const habitKey = (period: Period): ListKey => `habits:${period}`
const groupKey = (h: string, projectId: string) => `${h}:${projectId}`
/** やることの欄の上に出しているルーチンの並びの名前（slot:today など） */
const SLOT = 'slot:'

/**
 * 習慣の欄に並べるもの（この列の期間の習慣）。
 * ほかの期間のルーチンで「その日」が来たもの（今日の列に出る、毎週・毎月・毎年の回 など）は、
 * 毎日のルーチンにまぎれないよう、習慣の欄ではなく、やることの欄の上に出す（slotHabits）
 */
const ownHabits = (col: ColumnView): HabitView[] => col.habits.filter((v) => !v.auto)
const slotHabits = (col: ColumnView): HabitView[] => col.habits.filter((v) => v.auto)

/**
 * 列の習慣の並び。ids は、並べ替えられる行（この列の期間の習慣で、見えているもの）。画面の並び順。
 * ふつうは、同じプロジェクトの習慣が 2 つ以上あれば、1 行（「ヨガ あと 8」）にまとめてたたむ。
 * flat（作業順）なら、まとめずに、習慣の並びのまま 1 本に並べる
 */
function habitLayout(col: ColumnView, data: PlannerData, openGroups: Set<string>, flat: boolean): { single: HabitView[]; groups: HabitGroup[]; ids: string[] } {
  return layoutHabits(ownHabits(col), data, flat, (projectId) => openGroups.has(groupKey(col.horizon, projectId)))
}

/** ドラッグで落とせなかったときに出す、わけ */
const BLOCK_TEXT: Record<DropBlock, string> = {
  same: '',
  done: '終えたものは、ほかの欄へ移せません。',
  dated: '日付のあるものは、日付で欄が決まります。先の欄へ送るときは、日付を変えてください。',
  habit: '習慣から下ろしたものは、習慣の列より先へは移せません。',
}

/**
 * 時間軸ボード。今日・今週・数か月・1年・一生を横に並べる（スマホでは横にめくる）。
 * どの列も「習慣」と「やること（A1, B1 …）」の 2 段。今日の列だけ「明日」の欄がある。
 * 行は、ドラッグで並べ替えられ、ほかの欄（ほかの列・明日・来週）へも移せる（やることは、やることの欄へ。習慣は、習慣の欄へ）。
 * 習慣は、習慣の列より短い期間の列の、やることの欄へも落とせる（今回だけ、やることにする。習慣はそのまま）
 */
export function Board({ data, store, now }: { data: PlannerData; store: PlannerStore; now: Date }) {
  const columns = useMemo(() => buildColumns(data, now), [data, now])
  const boardRef = useRef<HTMLDivElement>(null)
  const [openGroups, toggleGroup] = useOpenGroups()
  const [flatColumns, toggleFlat] = useFlatColumns()
  // やることを、習慣より上に出す（すべての列と、プロジェクトの画面で 1 つの設定。見せ方だけ）
  const [tasksFirst, toggleTasksFirst] = useTasksFirst()
  // ドラッグで落とせなかったときの、わけ（下に、しばらく出す）
  const notify = useNotice()

  /** その欄に並んでいるやること（画面の順） */
  const taskViews = (list: PlaceTarget): TaskView[] => {
    const col = columns.find((c) => c.horizon === listColumn(list))
    return !col ? [] : list === 'tomorrow' ? col.tomorrow : list === 'nextweek' ? col.nextWeek : col.tasks
  }

  /** やることの欄の上に出しているルーチンの行（欄の名前は slot:today など。行の id は auto-today-習慣の id） */
  const slotHabit = (id: string, from: ListKey): Habit | undefined => {
    if (!from.startsWith(SLOT)) return undefined
    const prefix = `auto-${from.slice(SLOT.length)}-`
    return id.startsWith(prefix) ? data.habits.find((x) => x.id === id.slice(prefix.length)) : undefined
  }

  const targetsOf = (kind: 'task' | 'habit', id: string, from: ListKey): ListKey[] => {
    // ルーチンの行は、下ろせる欄のやることへ（落とすと、そこのやることになる）
    if (from.startsWith(SLOT)) {
      const habit = slotHabit(id, from)
      return habit ? habitPlaceTargets(habit).map(taskKey) : []
    }
    if (kind === 'habit') {
      // ほかの期間の習慣の欄（その期間の習慣になる）
      const periods = columns.flatMap((c) => (c.habitPeriod && habitKey(c.habitPeriod) !== from ? [habitKey(c.habitPeriod)] : []))
      // 習慣の列より短い期間の列の、やることの欄（今回だけ、やることにする）。済んだものは、やることにしない
      const habit = data.habits.find((x) => x.id === id)
      const view = columns.flatMap((c) => c.habits).find((v) => v.habit.id === id && !v.auto)
      const once = habit && view && !view.checked ? habitPlaceTargets(habit).map(taskKey) : []
      return [...periods, ...once]
    }
    const task = data.tasks.find((t) => t.id === id)
    return task ? taskDropTargets(data, task, now).map(taskKey) : []
  }

  /**
   * ルーチンの行を、やることの並びへ落とした: その欄のやることにする（落とした行の優先度・位置へ。帯なら、その優先度の一番下）。
   * やることの欄の上に出しているルーチン（slot）と、習慣の欄の行（今回だけ、やることにする）の、どちらも
   */
  const dropRoutineToTasks = ({ kind, id, from, to, over }: BoardDrop) => {
    const habit = kind === 'habit' ? data.habits.find((x) => x.id === id) : slotHabit(id, from)
    if (!habit || !to.startsWith('tasks:') || !targetsOf(kind, id, from).includes(to)) return
    const list = to.slice('tasks:'.length) as PlaceTarget
    notify(null)
    void store.apply(
      placeHabitAt(
        data,
        habit,
        list,
        { ...(over.role === 'row' ? { overId: over.id, after: over.after } : {}), ...(over.role === 'priority' ? { priority: over.priority } : {}) },
        now,
      ),
    )
  }

  const dropTaskRow = (drop: BoardDrop) => {
    if (drop.from.startsWith(SLOT)) return dropRoutineToTasks(drop)
    const { id, from, to, over } = drop
    const task = data.tasks.find((t) => t.id === id)
    if (!task) return
    const list = to.slice('tasks:'.length) as PlaceTarget
    if (from === to) {
      // 同じ欄の中: 並べ替え（落とした行の優先度になる）か、空の優先度の帯へ
      if (over.role === 'priority') void store.apply(setPriority(data, task, over.priority, new Date()))
      else if (over.role === 'row')
        void store.apply(reorderTasks(data, taskViews(list).map((v) => v.task.id), id, over.id, new Date()))
      return
    }
    const block = taskDropBlock(data, task, list, now)
    if (block) return notify(BLOCK_TEXT[block] ? { text: BLOCK_TEXT[block] } : null)
    notify(null)
    void store.apply(
      dropTask(
        data,
        task,
        list,
        { ...(over.role === 'row' ? { overId: over.id, after: over.after } : {}), ...(over.role === 'priority' ? { priority: over.priority } : {}) },
        now,
      ),
    )
  }

  const dropHabitRow = ({ id, from, to, over }: BoardDrop) => {
    const period = to.slice('habits:'.length) as Period
    const col = columns.find((c) => c.habitPeriod === period)
    const habit = data.habits.find((x) => x.id === id)
    if (!col || !habit) return
    const flat = flatColumns.has(col.horizon)
    // 作業順の列には、まとまりが無い（並べ替えだけ。ほかの列から落としても、プロジェクトはそのまま）
    const { groups, ids } = habitLayout(col, data, openGroups, flat)
    const open = (projectId: string) => {
      if (!openGroups.has(groupKey(col.horizon, projectId))) toggleGroup(groupKey(col.horizon, projectId))
    }
    if (from === to) {
      if (over.role !== 'row' && over.role !== 'group') return
      // まとまり（プロジェクト）へ落とせば、そのプロジェクトへ移る。外へ出せば外れる。ほかは並べ替え
      const overId = over.role === 'group' ? GROUP_DROP + over.projectId : over.id
      void store.apply(habitDropChanges(data, ids, groups, id, overId, new Date()))
      // 閉じているまとまりの見出しへ落としたら、開いて、入ったのが見えるようにする
      if (over.role === 'group') open(over.projectId)
      return
    }
    // ほかの期間の列へ: その期間の習慣になる。まとまりの見出し・まとまりの中の行へ落とせば、そのプロジェクトへも移る
    const projectId =
      over.role === 'group' ? over.projectId : over.role === 'row' ? groups.find((g) => g.views.some((v) => v.habit.id === over.id))?.project.id : undefined
    const changes = moveHabitToPeriod(
      data,
      habit,
      period,
      ids,
      { ...(over.role === 'row' ? { overId: over.id, after: over.after } : {}), ...(projectId ? { projectId } : {}) },
      now,
    )
    void store.apply(changes)
    // 入った先が、閉じているまとまりなら、開いて見えるようにする
    const after = applyChanges(data, changes)
    const next = buildColumns(after, now).find((c) => c.habitPeriod === period)
    const joined = next && !flat ? groupHabits(ownHabits(next), after).groups.find((g) => g.views.some((v) => v.habit.id === id)) : undefined
    if (joined) open(joined.project.id)
  }

  /** つかんでいる間、指に付いて動く写し（番号と名前だけ） */
  const ghost = (kind: 'task' | 'habit', id: string, into: boolean) => {
    if (kind === 'habit' || id.startsWith('auto-')) {
      const habit = data.habits.find((x) => x.id === id) ?? data.habits.find((x) => id.endsWith(`-${x.id}`))
      return habit ? (
        <div className={`pl-drag-ghost${into ? ' pl-drag-ghost-into' : ''}`}>
          <span className="pl-title-text">{habit.title}</span>
        </div>
      ) : null
    }
    const view = columns.flatMap((c) => [...c.tasks, ...c.tomorrow, ...c.nextWeek]).find((v) => v.task.id === id)
    return view ? (
      <div className={`pl-drag-ghost pl-p-${view.task.priority}`}>
        <span className="pl-task-label">{view.label}</span>
        <span className="pl-title-text">{view.task.title}</span>
      </div>
    ) : null
  }
  // 見出しを押して広げている列（全文を折り返して出す）。この端末だけに覚えておく
  const [wide, setWideState] = useState<string | null>(() => safeLocalStore.get(WIDE_KEY))
  const setWide = (h: string | null) => {
    setWideState(h)
    if (h) safeLocalStore.set(WIDE_KEY, h)
    else safeLocalStore.remove(WIDE_KEY)
  }
  // スマホ（横にめくる）で、今見ている列
  const [active, setActive] = useState<string | null>(columns[0]?.horizon ?? null)
  useEffect(() => {
    const board = boardRef.current
    if (!board || typeof IntersectionObserver === 'undefined') return
    const io = new IntersectionObserver(
      (entries) => {
        const seen = entries.filter((e) => e.isIntersecting).sort((a, b) => b.intersectionRatio - a.intersectionRatio)[0]
        const h = seen?.target.getAttribute('data-horizon')
        if (h) setActive(h)
      },
      { root: board, threshold: [0.6] },
    )
    board.querySelectorAll('[data-horizon]').forEach((el) => io.observe(el))
    return () => io.disconnect()
  }, [columns.length])
  return (
    <>
      <JumpBar
        className="pl-jump-board"
        label="列へ移動"
        items={columns.map((c) => ({ id: c.horizon, label: HORIZON_NAME[c.horizon] }))}
        active={active}
        onJump={(h) => {
          setActive(h)
          scrollToElement(boardRef.current?.querySelector(`[data-horizon="${h}"]`), true)
        }}
      />
      <BoardDnd targetsOf={targetsOf} onStart={() => notify(null)} onDrop={(drop) => (drop.kind === 'task' ? dropTaskRow(drop) : drop.to.startsWith('tasks:') ? dropRoutineToTasks(drop) : dropHabitRow(drop))} ghost={ghost}>
        <BoardGrid
          boardRef={boardRef}
          // PC: 広げた列だけ 2 倍の幅に（スマホでは CSS で横に並べてめくるので、これは効かない）
          style={wide ? { gridTemplateColumns: columns.map((c) => (c.horizon === wide ? 'minmax(440px, 2fr)' : 'minmax(260px, 1fr)')).join(' ') } : undefined}
        >
        {columns.map((col) => (
          <Column
            key={col.horizon}
            col={col}
            data={data}
            store={store}
            now={now}
            openGroups={openGroups}
            toggleGroup={toggleGroup}
            flat={flatColumns.has(col.horizon)}
            onToggleFlat={() => toggleFlat(col.horizon)}
            tasksFirst={tasksFirst}
            // 切り替えは、いちばん左の列（今日）の見出しの横に 1 つだけ出す（押すと、すべての列が入れ替わる）
            onToggleTasksFirst={col === columns[0] ? toggleTasksFirst : undefined}
            wide={wide === col.horizon}
            onToggleWide={() => {
              const next = wide === col.horizon ? null : col.horizon
              setWide(next)
              // 広げた（戻した）列が見えるように
              requestAnimationFrame(() => scrollToElement(boardRef.current?.querySelector(`[data-horizon="${col.horizon}"]`), true))
            }}
          />
        ))}
        </BoardGrid>
      </BoardDnd>
    </>
  )
}

/** 列を並べる枠。ドラッグの間は、印（pl-board-dragging）を付ける（スマホで、横にめくる位置合わせを止めて、端で送れるように） */
function BoardGrid({ boardRef, style, children }: { boardRef: RefObject<HTMLDivElement | null>; style?: CSSProperties; children: ReactNode }) {
  const drag = useBoardDrag()
  return (
    <div
      ref={boardRef}
      className={`pl-board${drag ? ' pl-board-dragging' : ''}`}
      role="list"
      aria-label="時間軸"
      // ほかの欄で、入る場所を空ける高さ（つかんだ行の高さ）
      style={drag?.height ? ({ ...style, '--pl-drop-gap': `${Math.round(drag.height)}px` } as CSSProperties) : style}
    >
      {children}
    </div>
  )
}

function Column({
  col,
  data,
  store,
  now,
  openGroups,
  toggleGroup,
  flat,
  onToggleFlat,
  tasksFirst,
  onToggleTasksFirst,
  wide,
  onToggleWide,
}: {
  col: ColumnView
  data: PlannerData
  store: PlannerStore
  now: Date
  /** 開いている、プロジェクトごとの習慣のまとまり */
  openGroups: Set<string>
  toggleGroup: (key: string) => void
  /** 習慣を、プロジェクトでまとめずに作業順に並べる */
  flat: boolean
  onToggleFlat: () => void
  /** 習慣とやることの上下を入れ替えて、やることを上に出す（見せ方だけ。すべての列で同じ） */
  tasksFirst: boolean
  /** 上下を入れ替える切り替え（この列に切り替えを出すときだけ） */
  onToggleTasksFirst?: () => void
  wide: boolean
  onToggleWide: () => void
}) {
  const [priority, setPriority] = useState<Priority>('B')
  const [tomorrowPriority, setTomorrowPriority] = useState<Priority>('B')
  const h = col.horizon
  // 習慣の欄に並べるもの（毎日のルーチン など、この列の期間のもの）と、やることの欄の上に出すもの（「その日」が来た、ほかの期間のルーチン）
  const own = ownHabits(col)
  const slot = slotHabits(col)
  const doneHabits = own.filter((x) => x.checked).length
  // 今回は中止にしたものは、数に入れない（済みにも、あと何個にも）
  const countedHabits = own.filter((x) => !x.skipped).length
  // 同じプロジェクトの習慣は、1 行にまとめてたたむ（作業順なら、まとめずに 1 本に並べる）。並べ替えるのは、この列の期間の習慣で、見えているものだけ
  const { single, groups, ids: ownHabitIds } = habitLayout(col, data, openGroups, flat)
  // 切り替えは、まとまりができるとき（同じプロジェクトの習慣が 2 つ以上あるとき）だけ出す。作業順にしている間は、戻せるように出す
  const canFlat = !!col.habitPeriod && (flat || groupHabits(own, data).groups.length > 0)
  const openTasks = col.tasks.filter((x) => !x.done && !x.faded).length + slot.filter((x) => !x.checked && !x.skipped).length

  // 習慣の欄（この列の期間の習慣）
  const habitsBlock = col.habitPeriod && (
    <DropZone key="habits" list={habitKey(col.habitPeriod)} column={h} main className="pl-block">
      <h3 className="pl-block-title">
        習慣
        {own.length > 0 && (
          <span className={`pl-count${doneHabits === countedHabits ? ' pl-count-full' : ''}`} data-testid={`habits-${h}`}>
            {doneHabits}/{countedHabits}
          </span>
        )}
      </h3>
      {/* 落としたときの動き（並べ替え・プロジェクトへ移す・ほかの期間へ移す）は、Board の dropHabitRow */}
      <SortableContext id={habitKey(col.habitPeriod)} items={ownHabitIds} strategy={verticalListSortingStrategy}>
        <ul className="pl-list">
          {single.map((v) => (
            <HabitRow key={v.habit.id} view={v} data={data} store={store} now={now} column={h} />
          ))}
          {groups.map((g) => (
            <HabitGroupRow
              key={g.project.id}
              group={g}
              list={habitKey(col.habitPeriod!)}
              column={h}
              open={openGroups.has(groupKey(h, g.project.id))}
              onToggle={() => toggleGroup(groupKey(h, g.project.id))}
              data={data}
              store={store}
              now={now}
            />
          ))}
        </ul>
      </SortableContext>
      <AddInput
        placeholder="＋ 習慣を足す"
        label={`${HORIZON_NAME[h]}の習慣を足す`}
        onAdd={(title) => void store.apply({ habits: [newHabit(data, { title, period: col.habitPeriod! }, now)] })}
      />
      {/* 終えた習慣（卒業・お休み）は、一番下にたたんでおく */}
      <EndedHabits habits={col.ended} data={data} store={store} now={now} />
    </DropZone>
  )

  // やることの欄（「その日」が来た、ほかの期間のルーチンも、やることの上に）
  const tasksBlock = (
    <DropZone key="tasks" list={taskKey(h)} column={h} main className="pl-block">
      <h3 className="pl-block-title">
        やること
        {openTasks > 0 && <span className="pl-count">{openTasks}</span>}
      </h3>
      {/* 「その日」が来た、ほかの期間のルーチン（毎週・毎月・毎年の回 など）。その日にやることとして、やることの上に出す（並べ替えはしない） */}
      <SlotHabits views={slot} column={h} data={data} store={store} now={now} />
      <TaskGroups list={h} views={col.tasks} data={data} store={store} now={now} />
      <AddInput
        placeholder="＋ やることを足す"
        label={`${HORIZON_NAME[h]}のやることを足す`}
        priority={priority}
        onPriority={setPriority}
        onAdd={(title) => void store.apply({ tasks: [newTask(data, { title, horizon: h, priority }, now)] })}
      />
    </DropZone>
  )

  return (
    <section
      className={`pl-column pl-column-${h}${wide ? ' pl-column-wide' : ''}`}
      role="listitem"
      aria-label={HORIZON_NAME[h]}
      data-horizon={h}
    >
      <header className="pl-column-header">
        {/* 見出しを押すと、列を広げて名前を全部出す（もう一度押すと戻す） */}
        <button
          type="button"
          className="pl-column-toggle"
          aria-expanded={wide}
          title={wide ? '列の幅を戻す' : '列を広げて、名前を全部出す'}
          onClick={onToggleWide}
        >
          <h2>
            {HORIZON_NAME[h]}
            <span className="pl-column-sub">{HORIZON_SUB[h]}</span>
          </h2>
          {wide ? <Minimize2 className="pl-wide-mark" aria-hidden="true" /> : <Maximize2 className="pl-wide-mark" aria-hidden="true" />}
        </button>
        <span className="pl-column-tools">
          {/* 習慣を、プロジェクトに関係なく作業順に並べる（押すと、プロジェクトごとのまとまりに戻る）。この端末だけに覚えておく */}
          {canFlat && (
            <button
              type="button"
              className={`pl-flat-toggle${flat ? ' pl-flat-on' : ''}`}
              aria-pressed={flat}
              aria-label={`${HORIZON_NAME[h]}の習慣を、作業順に並べる`}
              title={flat ? 'プロジェクトごとにまとめて出す' : 'プロジェクトに関係なく、作業順に並べる（ドラッグで並べ替え）'}
              onClick={onToggleFlat}
            >
              <ListOrdered aria-hidden="true" />
            </button>
          )}
          {/* 習慣とやることの上下を入れ替える（見せ方だけ。データは変わらない）。すべての列と、プロジェクトの画面も一緒に入れ替わる。この端末だけに覚えておく */}
          {onToggleTasksFirst && (
            <button
              type="button"
              className={`pl-flat-toggle${tasksFirst ? ' pl-flat-on' : ''}`}
              aria-pressed={tasksFirst}
              aria-label="習慣とやることの上下を入れ替える"
              title={tasksFirst ? '習慣を上に戻す（すべての列・プロジェクトの画面）' : 'やることを上に出す（すべての列・プロジェクトの画面で、上下を入れ替える）'}
              onClick={onToggleTasksFirst}
            >
              <ArrowDownUp aria-hidden="true" />
            </button>
          )}
        </span>
        {own.length > 0 && (
          <span className={`pl-header-count${doneHabits === countedHabits ? ' pl-count-full' : ''}`} title="済んだ習慣">
            {doneHabits}/{countedHabits}
          </span>
        )}
        <span className="pl-column-period">{periodLabel(h, now)}</span>
      </header>

      {/* 習慣の欄とやることの欄（上下を入れ替えているときは、やることが上） */}
      {tasksFirst ? [tasksBlock, habitsBlock] : [habitsBlock, tasksBlock]}

      {h === 'today' && (
        <DropZone list={taskKey('tomorrow')} column={h} className="pl-block pl-tomorrow">
          <h3 className="pl-block-title">明日</h3>
          {/* 毎年の日付を決めたルーチンで、次の回が明日のもの（並べ替えはしない） */}
          <SlotHabits views={col.tomorrowHabits} column="tomorrow" data={data} store={store} now={now} />
          <TaskGroups list="tomorrow" views={col.tomorrow} data={data} store={store} now={now} />
          <AddInput
            placeholder="＋ 明日やることを足す"
            label="明日やることを足す"
            priority={tomorrowPriority}
            onPriority={setTomorrowPriority}
            onAdd={(title) =>
              void store.apply({ tasks: [newTask(data, { title, horizon: 'today', priority: tomorrowPriority, tomorrow: true }, now)] })
            }
          />
        </DropZone>
      )}

      {h === 'week' && (
        <DropZone list={taskKey('nextweek')} column={h} className="pl-block pl-tomorrow">
          <h3 className="pl-block-title">来週</h3>
          {/* 毎年の日付を決めたルーチンで、次の回が来週のもの（並べ替えはしない） */}
          <SlotHabits views={col.nextWeekHabits} column="nextweek" data={data} store={store} now={now} />
          <TaskGroups list="nextweek" views={col.nextWeek} data={data} store={store} now={now} />
          <AddInput
            placeholder="＋ 来週やることを足す"
            label="来週やることを足す"
            priority={tomorrowPriority}
            onPriority={setTomorrowPriority}
            onAdd={(title) =>
              void store.apply({ tasks: [newTask(data, { title, horizon: 'week', priority: tomorrowPriority, nextWeek: true }, now)] })
            }
          />
        </DropZone>
      )}
    </section>
  )
}

/**
 * やることの欄に出す、ルーチンの行。
 * 列のやることの欄: ほかの期間のルーチンで「その日」が来たもの。明日・来週の欄: 毎年の日付を決めたもので、次の回が明日・来週のもの
 */
function SlotHabits({ views, column, data, store, now }: { views: HabitView[]; column: PlaceTarget; data: PlannerData; store: PlannerStore; now: Date }) {
  if (views.length === 0) return null
  // ドラッグで、やることの並びへ落とせるように（この並びの中での並べ替えはしない。落とすと、その欄のやることになる）
  return (
    <SortableContext id={`${SLOT}${column}`} items={views.map((v) => `auto-${column}-${v.habit.id}`)} strategy={verticalListSortingStrategy}>
      <ul className="pl-list pl-slot-habits">
        {views.map((v) => (
          <HabitRow key={`auto-${v.habit.id}`} view={v} data={data} store={store} now={now} column={column} slot={column} />
        ))}
      </ul>
    </SortableContext>
  )
}

/**
 * プロジェクトの習慣をまとめた 1 行（▸ ● ヨガ　あと 8）。押すと、その場で開いてチェックもできる
 */
function HabitGroupRow({
  group,
  list,
  column,
  open,
  onToggle,
  data,
  store,
  now,
}: {
  group: HabitGroup
  /** この列の習慣の欄（ドラッグの落とし先） */
  list: ListKey
  column: string
  open: boolean
  onToggle: () => void
  data: PlannerData
  store: PlannerStore
  now: Date
}) {
  const { project, label, views, left } = group
  // 見出しは、習慣をドラッグで落とせる（そのプロジェクトへ移る）。同じプロジェクトのまとまりが、いくつかの列にあるので、id は列ごとに分ける
  const drop = useDroppable({ id: `${GROUP_DROP}${column}:${project.id}`, data: { role: 'group', list, projectId: project.id } })
  return (
    <li className={`pl-habit-group${open ? ' pl-habit-group-open' : ''}${left === 0 ? ' pl-done' : ''}`}>
      <button
        ref={drop.setNodeRef}
        type="button"
        className={`pl-habit-group-toggle${drop.isOver ? ' pl-habit-group-drop-over' : ''}`}
        aria-expanded={open}
        aria-label={`「${label}」の習慣 ${views.length} 個（${left ? `あと ${left}` : '全部済み'}）`}
        onClick={onToggle}
      >
        <ChevronRight className="pl-habit-group-chevron" aria-hidden="true" />
        <ProjectDot name={label} color={project.color} />
        <span className="pl-title-text">{label}</span>
        <span className={`pl-habit-group-left${left === 0 ? ' pl-count-full' : ''}`}>{left ? `あと ${left}` : '✓ 済み'}</span>
      </button>
      {open && (
        <ul className="pl-list pl-habit-group-items">
          {views.map((v) => (
            <HabitRow key={v.habit.id} view={v} data={data} store={store} now={now} column={column} />
          ))}
        </ul>
      )}
    </li>
  )
}

/**
 * 優先度ごとのまとまり（A 重要・緊急 … P Private）。空のまとまりは出さない。
 * ドラッグしている間だけ、空の優先度の落とし先（細い帯）を、その優先度の場所に重ねて出す
 * （B の上に A、C の下に D・P など）。帯に落とすと、その優先度に変わる。
 * 帯は行の上に重ねるので、出ても行は動かない（つかんだ行が指からずれない）。
 * 帯を出すのは、つかんだ行の欄だけ（ほかの欄へ落とすときは、優先度は今のまま。行に落とせば、その行の優先度）。
 * 落としたときの動きは、Board の dropTaskRow
 */
function TaskGroups({ list, views, data, store, now }: { list: PlaceTarget; views: TaskView[]; data: PlannerData; store: PlannerStore; now: Date }) {
  const drag = useBoardDrag()
  const key = taskKey(list)
  const dragging = drag?.kind === 'task' && drag.from === key
  if (views.length === 0) return null
  // 画面に並んでいる順（A → P）。別の優先度のまとまりへ落とすと、その優先度になる
  const ids = views.map((v) => v.task.id)
  const present = PRIORITIES.filter((p) => views.some((v) => v.task.priority === p))
  const gaps = emptyPriorityGaps(present)
  const last = present[present.length - 1]
  return (
    <SortableContext id={key} items={ids} strategy={verticalListSortingStrategy}>
      {present.map((p, i) => {
        const group = views.filter((v) => v.task.priority === p)
        const above = gaps.before[p]
        return (
          <div key={p} className="pl-group">
            {dragging && above && <PriorityDrops list={key} priorities={above} place={i === 0 ? 'top' : 'between'} />}
            <div className={`pl-group-title pl-p-${p}`}>
              <span className="pl-pbadge">{p}</span>
              {PRIORITY_NAME[p]}
            </div>
            <ul className="pl-list">
              {group.map((v) => (
                <TaskRow key={v.task.id} view={v} data={data} store={store} now={now} />
              ))}
            </ul>
            {dragging && p === last && gaps.after.length > 0 && <PriorityDrops list={key} priorities={gaps.after} place="bottom" />}
          </div>
        )
      })}
    </SortableContext>
  )
}

/** 空の優先度の落とし先を横に並べた帯（place: まとまりの上の端・まとまりの間・最後のまとまりの下） */
function PriorityDrops({ list, priorities, place }: { list: ListKey; priorities: Priority[]; place: 'top' | 'between' | 'bottom' }) {
  return (
    <div className={`pl-pdrops pl-pdrops-${place}`} aria-hidden="true">
      {priorities.map((p) => (
        <PriorityDrop key={p} list={list} priority={p} />
      ))}
    </div>
  )
}

function PriorityDrop({ list, priority }: { list: ListKey; priority: Priority }) {
  // 行の id とぶつからないように頭に付ける。欄ごとに分ける（ほかの欄にも、同じ優先度の帯が出るので）
  const { setNodeRef, isOver } = useDroppable({ id: `priority:${list}:${priority}`, data: { role: 'priority', list, priority } })
  return (
    <div ref={setNodeRef} className={`pl-pdrop pl-p-${priority}${isOver ? ' pl-pdrop-over' : ''}`} data-testid={`priority-drop-${priority}`}>
      <span className="pl-pbadge">{priority}</span>
      {PRIORITY_NAME[priority]}へ
    </div>
  )
}
