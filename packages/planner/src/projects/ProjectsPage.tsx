import { ArrowDownUp, Check, ChevronRight, ChevronsDownUp, ChevronsUpDown, GripVertical, Plus, Sun, X } from 'lucide-react'
import { SortableContext, verticalListSortingStrategy } from '@dnd-kit/sortable'
import { useLampSensors, useSortableRow } from '../ui/dnd'
import { projectsCoordinates, useProjectDropZone, useProjectsDnd } from './projectsDnd'
import { useNotice } from '../ui/notice'
import { CardBoard, type CardBoardCardState } from 'linkshelf'
import { changedProjects, projectCards, projectsInReadingOrder } from './projectCards'
import { createContext, useContext, useEffect, useMemo, useRef, useState } from 'react'
import { safeLocalStore } from '../ui/storage'
import { checkHabitFor, habitChecked, habitSkippedInPeriod, whenDate, yearlyOccurrence } from '../core'
import { useSkipMenu } from '../ui/Skip'
import {
  childProjects,
  goalBreakdown,
  moveProject,
  nextGoalOrder,
  projectGoals,
  newHabit,
  newProject,
  newTask,
  removeProject,
  removeTask,
  toggleDone,
  cancelTask,
  toggleHabitAll,
  todayMarks,
  topProjects,
  unlinkGoal,
  type TodayMarks,
} from '../core'
import { endedHabits, type Habit, type PlannerData, type Period, type Project, type Task } from '../core'
import { PROJECT_COLORS } from './colors'
import type { PlannerStore } from '../ui/types'
import { Menu, type MenuItem } from '../ui/Menu'
import { AddInput, InlineInput } from '../ui/Rows'
import { DueChip } from '../ui/DueChip'
import { NoteTitle } from '../ui/NoteDialog'
import { JumpBar, scrollToElement } from '../ui/JumpBar'
import { WhenSelect } from '../ui/WhenSelect'
import { EndedHabits, useHabitEnd } from '../ui/EndedHabits'
import { BreakdownChip, BreakdownOf, SplitGoalDialog, jumpToProject } from './Breakdown'
import { CountControl, useCountMenu } from '../ui/Count'
import { useCheckDayMenu, useDoneDayMenu } from '../ui/DoneDay'
import { parseRepeat, REPEAT_CUSTOM, REPEAT_VALUES, repeatValue, repeatValueName, repeatValuesFor, rollingChip, useRollingMenu, withRepeat } from '../ui/Rolling'
import { levelClass, TierLine, useTiersMenu } from '../ui/Tiers'
import { RepsControl, useRepsMenu } from '../ui/Reps'
import { useGoalProjectMenu, useProjectMenu } from '../ui/ProjectPick'
import { useTasksFirst } from '../ui/tasksFirst'

const PERIODS: Period[] = ['day', 'week', 'month', 'year']

/** カードの幅の下限と、カードの間 */
const CARD_MIN = 290
const CARD_GAP = 10

type Apply = (c: Parameters<PlannerStore['apply']>[0]) => void

/** 「今日」を目立たせているか（この端末だけに覚えておく） */
const TODAY_KEY = 'planner:projectsToday'
/** 「今日」を目立たせているときの、今日のもの（目立たせていなければ null） */
const TodayContext = createContext<TodayMarks | null>(null)

/**
 * ルーチン目標をたたんでいるか（プロジェクトごと。この端末だけに覚えておく）。
 * 決めていないプロジェクトは、ルーチン目標があれば開き、無ければたたむ（期日目標だけのプロジェクトは、見出しの 1 行だけ）
 */
const ROUTINE_FOLD_KEY = 'planner:routineFold'
type FoldChoice = 'open' | 'folded'
type FoldMap = Record<string, FoldChoice>

function readRoutineFold(): FoldMap {
  try {
    const v: unknown = JSON.parse(safeLocalStore.get(ROUTINE_FOLD_KEY) ?? '{}')
    if (!v || typeof v !== 'object' || Array.isArray(v)) return {}
    return Object.fromEntries(Object.entries(v).filter(([, c]) => c === 'open' || c === 'folded')) as FoldMap
  } catch {
    return {}
  }
}

/** たたんでいるか（count: 続けているルーチン目標の数） */
function routineFolded(choice: FoldMap, id: string, count: number): boolean {
  return (choice[id] ?? (count > 0 ? 'open' : 'folded')) === 'folded'
}

const RoutineFoldContext = createContext<{ choice: FoldMap; set: (id: string, c: FoldChoice) => void }>({ choice: {}, set: () => {} })

/** そのプロジェクト（ids）の、今日のものの数と、まだの数 */
function todayCount(data: PlannerData, marks: TodayMarks, ids: Set<string>): { total: number; left: number } {
  let total = 0
  let left = 0
  for (const t of data.tasks) {
    const done = t.projectId && ids.has(t.projectId) ? marks.tasks.get(t.id) : undefined
    if (done === undefined) continue
    total++
    if (!done) left++
  }
  for (const h of data.habits) {
    const done = h.projectId && ids.has(h.projectId) ? marks.habits.get(h.id) : undefined
    if (done === undefined) continue
    total++
    if (!done) left++
  }
  return { total, left }
}

/** カードの見出しに出す「今日 あと 4」（目立たせていないとき・今日のものが無いときは出さない） */
function TodayBadge({ data, ids }: { data: PlannerData; ids: string[] }) {
  const marks = useContext(TodayContext)
  if (!marks) return null
  const { total, left } = todayCount(data, marks, new Set(ids))
  if (total === 0) return null
  return <span className={`pl-today-badge${left === 0 ? ' pl-today-badge-done' : ''}`}>{left ? `今日 あと ${left}` : '今日 ✓'}</span>
}

/** 今日のものが 1 つも無いカードか（目立たせているときだけ。薄く出す） */
function useTodayNone(data: PlannerData, ids: string[]): boolean {
  const marks = useContext(TodayContext)
  return !!marks && todayCount(data, marks, new Set(ids)).total === 0
}

/**
 * プロジェクト。1 枚のカードが 1 つのプロジェクト（または「英語」「自治会」のような続けていくテーマ）で、
 * 「ルーチン目標」（毎日・毎週…の習慣。時間軸の同じ期間の列に並ぶ）と
 * 「期日目標」（期日つきのやること。期日から自動で時間軸の列に出る。優先度は時間軸で変える）の 2 本柱。
 * 並びは、時間軸の列と同じ（上にルーチン目標、下に期日目標）。ルーチン目標は、見出しを押すと、たたんでおける。
 * テーマのカードの中には、プロジェクト（防災イベントの開催 など）を入れられる。
 */
export function ProjectsPage({ data, store, now }: { data: PlannerData; store: PlannerStore; now: Date }) {
  const [adding, setAdding] = useState(false)
  const cards = projectCards(data, topProjects(data))
  // キーボードの矢印は、行をつかんだときは、その並びの中だけ（projectsDnd）
  const sensors = useLampSensors(projectsCoordinates)
  const notify = useNotice()
  // 「今日」: 時間軸の今日の列に出ているものを目立たせ、ほかを薄くする
  const [todayOn, setTodayOn] = useState(() => safeLocalStore.get(TODAY_KEY) === '1')
  const marks = useMemo(() => (todayOn ? todayMarks(data, now) : null), [todayOn, data, now])
  const allLeft = marks ? todayCount(data, marks, new Set(data.projects.map((p) => p.id))).left : 0
  const toggleToday = () => {
    setTodayOn((on) => {
      if (on) safeLocalStore.remove(TODAY_KEY)
      else safeLocalStore.set(TODAY_KEY, '1')
      return !on
    })
  }
  // ルーチン目標と期日目標の上下を入れ替える（時間軸の、習慣とやることと 1 つの設定。見せ方だけ）
  const [tasksFirst, toggleTasksFirst] = useTasksFirst()
  // ルーチン目標をたたむ・開く（プロジェクトごと。消したプロジェクトの分は、書くときに捨てる）
  const [fold, setFold] = useState(readRoutineFold)
  const saveFold = (change: (m: FoldMap) => void) => {
    const known = new Set(data.projects.map((p) => p.id))
    const next = Object.fromEntries(Object.entries(readRoutineFold()).filter(([id]) => known.has(id))) as FoldMap
    change(next)
    safeLocalStore.set(ROUTINE_FOLD_KEY, JSON.stringify(next))
    setFold(next)
  }
  const foldStore = { choice: fold, set: (id: string, c: FoldChoice) => saveFold((m) => void (m[id] = c)) }
  // 行のドラッグ（カードの中の並べ替えと、ほかのプロジェクトへ移す）。カードのドラッグと同じ場（<CardBoard> の DndContext）で扱う
  const rows = useProjectsDnd({
    data,
    apply: (c) => void store.apply(c),
    notify,
    // ルーチン目標を移した先がたたんであれば、開いて、入ったのを見せる
    onRoutineMoved: (id) => {
      if (routineFolded(readRoutineFold(), id, 1)) foldStore.set(id, 'open')
    },
  })
  // 続けているルーチン目標のあるプロジェクト（まとめて、たたむ・開く相手）
  const routineCount = new Map<string, number>()
  for (const h of data.habits) if (h.projectId && !h.endedAt) routineCount.set(h.projectId, (routineCount.get(h.projectId) ?? 0) + 1)
  const withRoutines = data.projects.filter((p) => routineCount.has(p.id))
  const anyOpen = withRoutines.some((p) => !routineFolded(fold, p.id, routineCount.get(p.id) ?? 0))
  const foldAll = () =>
    saveFold((m) => {
      // たたむ: どれも見出しの 1 行に。開く: ルーチン目標のあるものを開く（無いものは、決めていない形＝たたんだまま）
      for (const p of data.projects) {
        if (anyOpen) m[p.id] = 'folded'
        else if (routineCount.has(p.id)) m[p.id] = 'open'
        else delete m[p.id]
      }
    })
  const addCard = adding ? (
    <section className="pl-project pl-project-new">
      <AddInput
        placeholder="名前（例: そろばん・英語・自治会）"
        label="新しいプロジェクトの名前"
        onAdd={(name) => {
          const color = PROJECT_COLORS[data.projects.length % PROJECT_COLORS.length]
          void store.apply({ projects: [newProject(data, { name, color }, now)] })
          setAdding(false)
        }}
      />
      <button type="button" className="pl-button" onClick={() => setAdding(false)}>
        やめる
      </button>
    </section>
  ) : (
    <button type="button" className="pl-project-add" onClick={() => setAdding(true)}>
      <Plus aria-hidden="true" /> プロジェクト・テーマを足す
    </button>
  )
  return (
    <>
      <JumpBar
        className="pl-jump-projects"
        label="プロジェクトへ移動"
        items={projectsInReadingOrder(cards).map((p) => ({ id: p.id, label: p.name, color: p.color }))}
        onJump={(id) => scrollToElement(document.querySelector(`[data-project="${CSS.escape(id)}"]`))}
      />
      <div className="pl-projects-tools">
        <button
          type="button"
          className="pl-today-toggle"
          aria-pressed={todayOn}
          title={todayOn ? '目立たせるのをやめる' : '今日の列に出ているものを目立たせる'}
          onClick={toggleToday}
        >
          <Sun aria-hidden="true" />
          今日
          {todayOn && <span className="pl-today-toggle-left">{allLeft ? `あと ${allLeft}` : '✓'}</span>}
        </button>
        {withRoutines.length > 0 && (
          <button
            type="button"
            className="pl-today-toggle pl-fold-all"
            title={anyOpen ? 'どのプロジェクトも、ルーチン目標をたたむ（期日目標を見わたす）' : 'ルーチン目標を、開く'}
            onClick={foldAll}
          >
            {anyOpen ? <ChevronsDownUp aria-hidden="true" /> : <ChevronsUpDown aria-hidden="true" />}
            {anyOpen ? 'ルーチンをたたむ' : 'ルーチンを開く'}
          </button>
        )}
        {/* ルーチン目標と期日目標の上下を入れ替える（見せ方だけ）。時間軸の、習慣とやることも一緒に入れ替わる */}
        <button
          type="button"
          className="pl-today-toggle pl-swap-toggle"
          aria-pressed={tasksFirst}
          title={tasksFirst ? 'ルーチン目標を上に戻す（時間軸も）' : '期日目標を上に出す（時間軸も、やることが上になる）'}
          onClick={toggleTasksFirst}
        >
          <ArrowDownUp aria-hidden="true" />
          上下を入れ替える
        </button>
        {todayOn && <span className="pl-note pl-today-hint">今日の列に出ているものを目立たせています</span>}
      </div>
      {/*
        左上ほど優先が高い。見出しの ⋮⋮ をつかんで並べ替える。
        並べ方とドラッグは linkshelf の <CardBoard>（棚と同じ）。カードは列ごとに上から詰める
      */}
      <TodayContext.Provider value={marks}>
      <RoutineFoldContext.Provider value={foldStore}>
      {rows.wrap(
      <CardBoard
        className={todayOn ? 'pl-projects pl-projects-today' : 'pl-projects'}
        style={rows.style}
        dnd={rows.dnd}
        columnClassName="pl-projects-col"
        cards={cards}
        minColumnWidth={CARD_MIN}
        gap={CARD_GAP}
        columnEndHeight={40}
        dropLineColor="var(--pl-accent, var(--accent))"
        sensors={sensors}
        addon={addCard}
        onMove={(places) => {
          const changed = changedProjects(cards, places, new Date())
          if (changed.length) void store.apply({ projects: changed })
        }}
        renderCard={(card, state) => <ProjectCard project={card.project} data={data} store={store} now={now} drag={state} />}
      />,
      )}
      </RoutineFoldContext.Provider>
      </TodayContext.Provider>
    </>
  )
}

/** いちばん上のカード（プロジェクト、またはテーマ） */
function ProjectCard({
  project,
  data,
  store,
  now,
  drag,
}: {
  project: Project
  data: PlannerData
  store: PlannerStore
  now: Date
  /** <CardBoard> から（つかむところ・ドラッグ中か） */
  drag: CardBoardCardState
}) {
  const [renaming, setRenaming] = useState(false)
  const [confirmDelete, setConfirmDelete] = useState(false)
  const [addingChild, setAddingChild] = useState(false)
  const apply: Apply = (c) => void store.apply(c)
  const children = childProjects(data, project.id)
  // ほかのテーマに入れられるのは、中にプロジェクトが無いものだけ（1 段だけ）
  const themes = children.length === 0 ? topProjects(data).filter((p) => p.id !== project.id) : []
  const ids = [project.id, ...children.map((c) => c.id)]
  const quiet = useTodayNone(data, ids)
  // ほかのカードの行を、ここへ落とせる（このプロジェクトへ移る）
  const zone = useProjectDropZone(project.id)

  return (
    <section
      ref={zone.ref}
      className={`pl-project${drag.isDragging ? ' pl-dragging' : ''}${quiet ? ' pl-today-none' : ''}${zone.className}`}
      aria-label={project.name}
      data-project={project.id}
    >
      <header className="pl-project-header">
        <button
          type="button"
          className="pl-grip"
          aria-label={`「${project.name}」を並べ替える（左ほど優先）`}
          title="ドラッグで並べ替え（左ほど優先）"
          {...(renaming ? {} : drag.dragHandle)}
        >
          <GripVertical aria-hidden="true" />
        </button>
        <span className={`pl-dot pl-color-${project.color}`} aria-hidden="true" />
        {renaming ? (
          <InlineInput
            initial={project.name}
            label="プロジェクトの名前"
            onDone={(name) => {
              setRenaming(false)
              if (name && name !== project.name) apply({ projects: [{ ...project, name, updatedAt: new Date().toISOString() }] })
            }}
          />
        ) : (
          <h2 onDoubleClick={() => setRenaming(true)}>{project.name}</h2>
        )}
        <TodayBadge data={data} ids={ids} />
        <Menu
          label={`「${project.name}」の操作`}
          items={[
            { label: '名前を変える', onSelect: () => setRenaming(true) },
            { label: '中にプロジェクトを足す', onSelect: () => setAddingChild(true) },
            ...colorItems(project, apply),
            ...(themes.length ? ['separator' as const] : []),
            ...themes.map((th) => ({ label: `「${th.name}」の中に入れる`, onSelect: () => apply(moveProject(data, project, th.id, new Date())) })),
            ...unlinkItems(project, apply),
            'separator' as const,
            { label: children.length ? 'テーマを消す' : 'プロジェクトを消す', danger: true, onSelect: () => setConfirmDelete(true) },
          ]}
        />
      </header>
      <BreakdownOf project={project} data={data} />

      {confirmDelete && (
        <ConfirmRemove
          project={project}
          extra={children.length ? `中のプロジェクト（${children.map((c) => c.name).join('・')}）も消えます。` : ''}
          onCancel={() => setConfirmDelete(false)}
          onRemove={() => apply(removeProject(data, project))}
        />
      )}

      <ProjectBody project={project} data={data} apply={apply} now={now} compact={children.length > 0} />

      {/* 中のプロジェクト（テーマのとき） */}
      {children.length > 0 && (
        // 並べ替えたときの動きは projectsDnd（テーマの中だけ）
        <SortableContext id={`subs:${project.id}`} items={children.map((c) => c.id)} strategy={verticalListSortingStrategy}>
          {children.map((c) => (
            <SubProject key={c.id} project={c} parent={project} data={data} apply={apply} now={now} />
          ))}
        </SortableContext>
      )}
      {addingChild ? (
        <div className="pl-subproject pl-subproject-new">
          <AddInput
            placeholder="中のプロジェクトの名前（例: 防災イベントの開催）"
            label={`${project.name}の中にプロジェクトを足す`}
            onAdd={(name) => {
              apply({ projects: [newProject(data, { name, color: project.color, parentId: project.id }, now)] })
              setAddingChild(false)
            }}
          />
          <button type="button" className="pl-button" onClick={() => setAddingChild(false)}>
            やめる
          </button>
        </div>
      ) : (
        children.length > 0 && (
          <button type="button" className="pl-subproject-add" onClick={() => setAddingChild(true)}>
            <Plus aria-hidden="true" /> 中にプロジェクトを足す
          </button>
        )
      )}
    </section>
  )
}

/** テーマの中のプロジェクト */
function SubProject({ project, parent, data, apply, now }: { project: Project; parent: Project; data: PlannerData; apply: Apply; now: Date }) {
  const [renaming, setRenaming] = useState(false)
  const [confirmDelete, setConfirmDelete] = useState(false)
  const sortable = useSortableRow(project.id, renaming)
  const otherThemes = topProjects(data).filter((p) => p.id !== parent.id)
  const quiet = useTodayNone(data, [project.id])
  const zone = useProjectDropZone(project.id)
  return (
    <section
      ref={(el) => {
        sortable.ref(el)
        zone.ref(el)
      }}
      style={sortable.style}
      className={`pl-subproject${sortable.isDragging ? ' pl-dragging' : ''}${quiet ? ' pl-today-none' : ''}${zone.className}`}
      aria-label={`${parent.name}・${project.name}`}
      data-project={project.id}
    >
      <header className="pl-subproject-header">
        <button
          type="button"
          ref={sortable.activatorRef}
          className="pl-grip"
          aria-label={`「${project.name}」を並べ替える`}
          title="ドラッグで並べ替え"
          {...sortable.handleProps}
        >
          <GripVertical aria-hidden="true" />
        </button>
        <span className={`pl-dot pl-color-${project.color}`} aria-hidden="true" />
        {renaming ? (
          <InlineInput
            initial={project.name}
            label="プロジェクトの名前"
            onDone={(name) => {
              setRenaming(false)
              if (name && name !== project.name) apply({ projects: [{ ...project, name, updatedAt: new Date().toISOString() }] })
            }}
          />
        ) : (
          <h3 onDoubleClick={() => setRenaming(true)}>{project.name}</h3>
        )}
        <TodayBadge data={data} ids={[project.id]} />
        <Menu
          label={`「${project.name}」の操作`}
          items={[
            { label: '名前を変える', onSelect: () => setRenaming(true) },
            ...colorItems(project, apply),
            'separator',
            { label: `「${parent.name}」から出す`, onSelect: () => apply(moveProject(data, project, undefined, new Date())) },
            ...otherThemes.map((th) => ({ label: `「${th.name}」の中に移す`, onSelect: () => apply(moveProject(data, project, th.id, new Date())) })),
            ...unlinkItems(project, apply),
            'separator',
            { label: 'プロジェクトを消す', danger: true, onSelect: () => setConfirmDelete(true) },
          ]}
        />
      </header>
      <BreakdownOf project={project} data={data} />
      {confirmDelete && (
        <ConfirmRemove project={project} extra="" onCancel={() => setConfirmDelete(false)} onRemove={() => apply(removeProject(data, project))} />
      )}
      <ProjectBody project={project} data={data} apply={apply} now={now} />
    </section>
  )
}

function ConfirmRemove({ project, extra, onCancel, onRemove }: { project: Project; extra: string; onCancel: () => void; onRemove: () => void }) {
  // 開いたら「キャンセル」にフォーカス（Enter をうっかり押しても消えないように）。Esc でやめる
  const cancelRef = useRef<HTMLButtonElement>(null)
  useEffect(() => cancelRef.current?.focus(), [])
  return (
    <div
      className="pl-confirm"
      role="alertdialog"
      aria-label="プロジェクトを消す"
      onKeyDown={(e) => {
        if (e.key !== 'Escape') return
        e.stopPropagation()
        onCancel()
      }}
    >
      <p className="pl-text">
        「{project.name}」と、その期日目標・ルーチン目標（列に置いたものも）を消します。{extra}取り消せません。
      </p>
      <div className="pl-row pl-row-end">
        <button ref={cancelRef} type="button" className="pl-button" onClick={onCancel}>
          キャンセル
        </button>
        <button type="button" className="pl-button pl-button-danger" onClick={onRemove}>
          消す
        </button>
      </div>
    </div>
  )
}

/** 目標の「中身」になっているプロジェクトの … に足す、つなぎを外す */
function unlinkItems(project: Project, apply: Apply): MenuItem[] {
  return project.goalId ? [{ label: '目標の中身をやめる（つなぎを外す）', onSelect: () => apply(unlinkGoal(project, new Date())) }] : []
}

function colorItems(project: Project, apply: Apply): MenuItem[] {
  return PROJECT_COLORS.filter((c) => c !== project.color).map((c) => ({
    label: `色: ${COLOR_NAME[c]}`,
    onSelect: () => apply({ projects: [{ ...project, color: c, updatedAt: new Date().toISOString() }] }),
  }))
}

/** ルーチン目標と期日目標（カードにも、テーマの中のプロジェクトにも）。時間軸の列と同じく、ルーチン目標が上 */
function ProjectBody({
  project,
  data,
  apply,
  now,
  compact = false,
}: {
  project: Project
  data: PlannerData
  apply: Apply
  now: Date
  /** 中にプロジェクトのあるテーマ: 自分の目標が何も無ければ、足す欄を 1 行にたたむ */
  compact?: boolean
}) {
  const [open, setOpen] = useState(false)
  // 足す欄の日付も、タブを切り替えても残す（足すと消える）
  const dueKey = `planner:draftDue:${project.id}`
  const [due, setDueState] = useState(() => {
    try {
      // 日付として読めるものだけ（書きかけの控えが壊れていても、おかしな期日で足さない）
      const kept = sessionStorage.getItem(dueKey) ?? ''
      return /^\d{4}-\d{2}-\d{2}$/.test(kept) && !Number.isNaN(new Date(`${kept}T12:00:00`).getTime()) ? kept : ''
    } catch {
      return ''
    }
  })
  const setDue = (v: string) => {
    setDueState(v)
    try {
      if (v) sessionStorage.setItem(dueKey, v)
      else sessionStorage.removeItem(dueKey)
    } catch {
      // 残せなくても、選ぶこと自体はできる
    }
  }
  // 足すルーチン目標のくり返し（毎日 day … ◯か月ごと month:3 …）
  const [period, setPeriod] = useState('day')
  // 期日目標を、ルーチン目標より上に出す（時間軸と同じ 1 つの設定。見せ方だけ）
  const [tasksFirst] = useTasksFirst()
  /** 各行の「メモを開く」「名前を変える」（… のメニューから呼ぶ） */
  const openers: Record<string, { note: () => void; rename: () => void }> = {}

  // 期日目標: プロジェクトのやることのうち、下ろした先（コピー）でないもの。
  // 日付の無いものは上に自由な順で、日付のあるものはその下に遠い順（下へ行くほど今日に近い）、終えたものは一番下
  const { open: goals, done } = projectGoals(data, project.id)
  const mine = data.habits.filter((h) => h.projectId === project.id)
  // 終えたルーチン目標（卒業・お休み）は、一番下にたたんでおく
  const routines = mine
    .filter((h) => !h.endedAt)
    .sort((a, b) => PERIODS.indexOf(a.period) - PERIODS.indexOf(b.period) || a.order - b.order)
  const ended = endedHabits(mine)
  const empty = goals.length + done.length + mine.length === 0
  // ルーチン目標をたたんでいるか（見出しを押して決める。決めていなければ、あれば開き、無ければたたむ）
  const foldStore = useContext(RoutineFoldContext)
  const folded = routineFolded(foldStore.choice, project.id, routines.length)
  // たたんだ中の、今日のもの（「今日」を目立たせているときだけ）
  const marks = useContext(TodayContext)
  const todayIn = marks ? routines.filter((r) => marks.habits.has(r.id)) : []
  const todayLeft = todayIn.filter((r) => !marks?.habits.get(r.id)).length
  // 「＋ ルーチン目標を足す」から開いたときは、足す欄にカーソルを置く
  const addRow = useRef<HTMLDivElement>(null)
  const focusAdd = useRef(false)
  useEffect(() => {
    if (folded || !focusAdd.current) return
    focusAdd.current = false
    addRow.current?.querySelector<HTMLInputElement>('.pl-add-input')?.focus()
  }, [folded])

  if (compact && empty && !open) {
    return (
      <button type="button" className="pl-subproject-add pl-own-add" onClick={() => setOpen(true)}>
        <Plus aria-hidden="true" /> 「{project.name}」に目標を足す
      </button>
    )
  }

  // ルーチン目標の欄
  const routineBlock = (
    <div key="routines" className="pl-block">
      {/* この見出しは、押すもの（たたむ・開く・足す）なので、すっきり表示でも出す（pl-block-title-fold） */}
      <h3 className="pl-block-title pl-block-title-fold">
        {folded && routines.length === 0 ? (
          // ルーチン目標が無いとき: 足す入口の 1 行（押すと、足す欄が開いて、すぐ書ける）
          <button
            type="button"
            className="pl-block-fold pl-block-fold-add"
            aria-expanded={false}
            aria-label={`${project.name}にルーチン目標を足す（足す欄を開く）`}
            onClick={() => {
              focusAdd.current = true
              foldStore.set(project.id, 'open')
            }}
          >
            <Plus className="pl-block-fold-chevron" aria-hidden="true" />
            ルーチン目標を足す
          </button>
        ) : (
          // 見出しを押すと、たたむ・開く（たたむと、数だけ。期日目標を見わたしやすい）
          <button
            type="button"
            className={`pl-block-fold${folded ? '' : ' pl-block-fold-open'}`}
            aria-expanded={!folded}
            aria-label={`${project.name}のルーチン目標（${routines.length} 個）`}
            title={folded ? 'ルーチン目標を開く' : 'ルーチン目標をたたむ'}
            onClick={() => foldStore.set(project.id, folded ? 'open' : 'folded')}
          >
            <ChevronRight className="pl-block-fold-chevron" aria-hidden="true" />
            ルーチン目標
            {folded && <span className="pl-block-fold-count">（{routines.length}）</span>}
          </button>
        )}
        {/* たたんでいても、今日のものが中にあれば知らせる（「今日」を目立たせているとき） */}
        {folded && todayIn.length > 0 && (
          <span className={`pl-today-badge${todayLeft === 0 ? ' pl-today-badge-done' : ''}`}>{todayLeft ? `今日 あと ${todayLeft}` : '今日 ✓'}</span>
        )}
      </h3>
      {!folded && (
        <>
          {/* 行をつかんで並べ替える（同じくり返しのものどうし。毎日は毎日の中で）。ほかのカードへ落とすと、そのプロジェクトへ移る（projectsDnd） */}
          <SortableContext id={`routines:${project.id}`} items={routines.map((r) => r.id)} strategy={verticalListSortingStrategy}>
            <ul className="pl-list">
              {routines.map((r) => (
                <RoutineRow key={r.id} r={r} data={data} apply={apply} now={now} />
              ))}
            </ul>
          </SortableContext>
          <div className="pl-add-row" ref={addRow}>
            <AddInput
              placeholder="＋ ルーチン目標を足す"
              label={`${project.name}のルーチン目標を足す`}
              onAdd={(title) => apply({ habits: [newHabit(data, { title, ...parseRepeat(period), projectId: project.id }, now)] })}
            />
            <select className="pl-select" value={period} onChange={(e) => setPeriod(e.target.value)} aria-label="足すルーチン目標のくり返し">
              {REPEAT_VALUES.map((v) => (
                <option key={v} value={v}>
                  {repeatValueName(v)}
                </option>
              ))}
            </select>
          </div>
          <EndedHabits habits={ended} data={data} store={{ apply }} now={now} label="これまでのルーチン目標" />
        </>
      )}
    </div>
  )

  // 期日目標の欄
  const goalBlock = (
    <div key="goals" className="pl-block">
      <h3 className="pl-block-title">期日目標</h3>
      <ul className="pl-list">
        {/* 日付の無いものは、行をつかんで好きな位置へ（日付のあるものの間にも）。日付のあるものは、日付の遠い順のまま。
            どちらも、ほかのカードへ落とすと、そのプロジェクトへ移る（projectsDnd） */}
        <SortableContext id={`goals:${project.id}`} items={goals.map((g) => g.id)} strategy={verticalListSortingStrategy}>
          {goals.map((g) => (
            <GoalRow key={g.id} g={g} data={data} apply={apply} now={now} openers={openers} sortable={g.due ? 'fixed' : 'drag'} />
          ))}
        </SortableContext>
      </ul>
      {/* 足す欄も、上の行と同じ並び: [＋][期日][名前] */}
      <div className="pl-goal pl-goal-add">
        {/* 左の ＋ も押せる: 名前を書いてあれば足す。まだなら、名前の欄へ（キーボードでは、欄そのものへ行けるので飛ばす） */}
        <button
          type="button"
          className="pl-goal-add-mark"
          tabIndex={-1}
          aria-hidden="true"
          title="期日目標を足す"
          onClick={(e) => {
            const input = e.currentTarget.parentElement?.querySelector<HTMLInputElement>('.pl-add-input')
            if (!input) return
            if (input.value.trim()) input.form?.requestSubmit()
            else input.focus()
          }}
        >
          <Plus />
        </button>
        <DueChip due={due || undefined} now={now} done={false} label="足す期日目標の期日" onChange={setDue} />
        <AddInput
          placeholder="期日目標を足す"
          label={`${project.name}の期日目標を足す`}
          onAdd={(title) => {
            // 新しいものは、いちばん下の席に（日付のあるものは、日付の順の席へ）
            const task = newTask(data, { title, horizon: 'pool', priority: 'C', projectId: project.id, due: due || undefined }, now)
            apply({ tasks: [{ ...task, goalOrder: nextGoalOrder(data, project.id) }] })
            setDue('')
          }}
        />
      </div>
      {/* 終えた目標は、一番下にたたんでおく（新しく終えた順。開けば見られ、チェックを外せば上へ戻る） */}
      {done.length > 0 && (
        <details className="pl-ended">
          {/* やめた目標（✕）も、ここにたたむ。あれば見出しを「終えた・やめた目標」に */}
          <summary className="pl-ended-summary">{done.some((g) => g.canceled) ? '終えた・やめた目標' : '終えた目標'}（{done.length}）</summary>
          <ul className="pl-list">
            {done.map((g) => (
              <GoalRow key={g.id} g={g} data={data} apply={apply} now={now} openers={openers} />
            ))}
          </ul>
        </details>
      )}
    </div>
  )

  return (
    <>
      {/* ふつうは時間軸の列と同じ並び: 上にルーチン目標（習慣）、下に期日目標（やること）。上下を入れ替えているときは、期日目標が上 */}
      {tasksFirst ? [goalBlock, routineBlock] : [routineBlock, goalBlock]}
    </>
  )
}

/** ルーチン目標 1 行（チェック・名前・くり返し・その日・…） */
function RoutineRow({ r, data, apply, now }: { r: Habit; data: PlannerData; apply: Apply; now: Date }) {
  const t = () => new Date().toISOString()
  const opener: { note?: () => void; rename?: () => void } = {}
  // 卒業・お休みにする／完全に消す（と、その小窓）
  const end = useHabitEnd(r, data, apply)
  // 毎年の日付を決めたものは、時間軸と同じく「いまの回」（次の 1 回）で見る
  const turn = yearlyOccurrence(r, now)
  const checked = turn ? turn.checked : habitChecked(r, now)
  // 今回は中止（臨時のお休み・開催中止など）にした回。✕ と取り消し線で出し、押すと取り消す
  const skipped = !checked && (turn ? !!turn.skipped : habitSkippedInPeriod(r, now))
  const skip = useSkipMenu(r, data, apply, now, turn?.due, { checked, skipped })
  // ◯か月ごと（前にやってから数える）: 行の印（次 3/7・〜3/7）と、間隔・前にやった日を決める小窓
  const rolling = rollingChip(r, checked, now)
  const rollingMenu = useRollingMenu(r, apply, now)
  // チェックし忘れていたものを、前の日にできたことにする（「その日」が過ぎていれば、その日も選べる）
  const checkDay = useCheckDayMenu(r, data, apply, now, turn?.due ?? whenDate(r, now))
  const today = useContext(TodayContext)?.habits.has(r.id)
  // 行をつかんでドラッグで並べ替える（マウスは少し動かすと、指は長押しで）
  const row = useSortableRow(r.id)
  // 3 段階（低・中・上）
  const tiers = useTiersMenu(r, apply)
  // ほかのプロジェクトへ移す・外す
  const projectMenu = useProjectMenu(r, data, apply, now)
  // 回数を数える（時間軸と同じ。毎年の日付を決めたものは、いまの回の期間の分）
  const repsDay = turn ? turn.due : now
  const repsMenu = useRepsMenu(r, data, repsDay, apply)
  const checkRow = (d: PlannerData, h: Habit) => (turn ? checkHabitFor(d, h, turn.due, now) : toggleHabitAll(d, h, now))
  const title = (
    <NoteTitle
      title={r.title}
      note={r.note}
      wrap
      renameLabel="ルーチン目標の名前"
      menuOpener={(o) => Object.assign(opener, o)}
      onRename={(title) => apply({ habits: [{ ...r, title, updatedAt: t() }] })}
      onSaveNote={(note) => {
        const { note: _n, ...rest } = r
        apply({ habits: [{ ...rest, ...(note ? { note } : {}), updatedAt: t() }] })
      }}
    />
  )
  return (
    <li
      ref={row.ref}
      style={row.style}
      className={`pl-habit${checked ? ' pl-done' : ''}${skipped ? ' pl-canceled pl-habit-skipped' : ''}${r.tiers ? ' pl-habit-tiered' : ''}${levelClass(r, checked, now)}${today ? ' pl-today' : ''}${row.isDragging ? ' pl-dragging' : ''}`}
      {...row.handleProps}
    >
      <button
        type="button"
        role="checkbox"
        aria-checked={checked}
        aria-label={skipped ? `「${r.title}」の中止を取り消す` : checked ? `「${r.title}」のチェックを外す` : `「${r.title}」をチェック`}
        title={skipped ? '今回は中止（押すと取り消す）' : undefined}
        className="pl-square"
        // 時間軸に下ろしたもの（やること）があれば、その「終えた」も合わせる（時間軸のチェックと同じ）
        onClick={() => (skipped ? skip.unskip() : apply(checkRow(data, r)))}
      >
        {skipped ? <X aria-hidden="true" /> : checked && <Check aria-hidden="true" />}
      </button>
      {/* 名前と、くり返し・その日。カードがせまくて並ばないときは、くり返し・その日を、名前の下の行へ回す（名前を押しつぶさない） */}
      <div className="pl-routine-main">
        {/* 3 段階のものは、名前の下に中身（まだ）か、低・中・上（済み）。回数を数えるものは「12/21 回 ＋1」 */}
        {r.tiers || r.reps ? (
          <div className="pl-goal-main">
            {title}
            {r.tiers && <TierLine habit={r} checked={checked} day={now} apply={apply} />}
            <RepsControl habit={r} data={data} day={repsDay} checked={checked} check={checkRow} apply={apply} />
          </div>
        ) : (
          title
        )}
        <span className="pl-routine-when">
          {/* くり返し（毎日・3日ごと…・毎週・2週間ごと…・毎月・3か月ごと…・毎年）。間隔のあるものは、前にやってから数える。
              「ほかの間隔…」は、小窓で、数と単位を決める */}
          <select
            className="pl-select"
            value={repeatValue(r)}
            aria-label={`「${r.title}」のくり返し`}
            onChange={(e) => (e.target.value === REPEAT_CUSTOM ? rollingMenu.open() : apply({ habits: [withRepeat(r, e.target.value, new Date())] }))}
          >
            {repeatValuesFor(r).map((v) => (
              <option key={v} value={v}>
                {repeatValueName(v)}
              </option>
            ))}
            <option value={REPEAT_CUSTOM}>ほかの間隔…</option>
          </select>
          {rolling ? (
            // ◯か月ごと: 次の期日（押すと、間隔・前にやった日を決める小窓）
            <button type="button" className={`pl-select pl-rolling-chip${rolling.over ? ' pl-day-over' : ''}`} title={rolling.title} onClick={rollingMenu.open}>
              {rolling.text === repeatValueName(repeatValue(r)) ? '前にやった日…' : rolling.text}
            </button>
          ) : (
            // 毎週は曜日・毎月は日（第2水曜 など）・毎年は月と日を決められる。決めると、その日が近いときに時間軸の短い列にも出る
            r.period !== 'day' && <WhenSelect className="pl-select pl-select-day" habit={r} onChange={(next) => apply({ habits: [next] })} />
          )}
        </span>
      </div>
      <Menu
        label={`「${r.title}」の操作`}
        items={[
          { label: '名前を変える', onSelect: () => opener.rename?.() },
          { label: r.note ? 'メモを見る' : 'メモを書く', onSelect: () => opener.note?.() },
          ...rollingMenu.items,
          tiers.item,
          ...repsMenu.items,
          ...projectMenu.items,
          'separator',
          ...skip.items,
          ...checkDay.items,
          end.items[0],
          'separator',
          end.items[1],
        ]}
      />
      {end.dialogs}
      {tiers.dialog}
      {rollingMenu.dialog}
      {checkDay.dialog}
      {projectMenu.dialog}
      {repsMenu.dialog}
    </li>
  )
}

/** 期日目標 1 行（日付の無いものは、行をつかんでドラッグで並べ替えられる） */
function GoalRow({
  g,
  data,
  apply,
  now,
  openers,
  sortable,
}: {
  g: Task
  data: PlannerData
  apply: Apply
  now: Date
  openers: Record<string, { note: () => void; rename: () => void }>
  /**
   * 'drag': つかんで並べ替えられる（日付の無いもの）／'fixed': カードの中では動かない（日付の順。間には落とせる）。
   * どちらも、ほかのカードへは持っていける（終えたものは undefined で、動かさない）
   */
  sortable?: 'drag' | 'fixed'
}) {
  const t = () => new Date().toISOString()
  const row = useSortableRow(g.id, !sortable, sortable === 'fixed' ? { fixed: true } : undefined)
  // ほかのプロジェクトへ移す
  const projectMenu = useGoalProjectMenu(g, data, apply, now)
  // 目標を細かく分ける（中身のプロジェクト）
  const [splitting, setSplitting] = useState(false)
  const inner = goalBreakdown(data, g)
  // 回数の目標（30/100 回 ＋1）のメニューと小窓
  const count = useCountMenu(g, data, apply)
  // チェックし忘れていたものを、前の日に終えたことにする
  const doneDay = useDoneDayMenu(g, data, apply, now)
  const today = useContext(TodayContext)?.tasks.has(g.id)
  const title = (
    <NoteTitle
      title={g.title}
      note={g.note}
      wrap
      renameLabel="期日目標の名前"
      menuOpener={(o) => (openers[g.id] = o)}
      onRename={(title) => apply({ tasks: [{ ...g, title, updatedAt: t() }] })}
      onSaveNote={(note) => {
        const { note: _n, ...rest } = g
        apply({ tasks: [{ ...rest, ...(note ? { note } : {}), updatedAt: t() }] })
      }}
    />
  )
  return (
            <li
              ref={sortable ? row.ref : undefined}
              style={sortable ? row.style : undefined}
              className={`pl-goal${g.doneAt ? ' pl-done' : ''}${g.doneAt && g.canceled ? ' pl-canceled' : ''}${sortable ? ' pl-goal-free' : ''}${row.isDragging ? ' pl-dragging' : ''}${today ? ' pl-today' : ''}${row.hintClass}`}
              {...(sortable ? row.handleProps : {})}
            >
              <button
                type="button"
                role="checkbox"
                aria-checked={!!g.doneAt}
                aria-label={
                  g.doneAt && g.canceled ? `「${g.title}」をやめたのを取り消す` : g.doneAt ? `「${g.title}」を終えたのを取り消す` : `「${g.title}」を終える`
                }
                title={g.doneAt && g.canceled ? 'やめた（押すと取り消す）' : undefined}
                className="pl-circle"
                onClick={() => apply(toggleDone(data, g, now))}
              >
                {g.doneAt && g.canceled ? <X aria-hidden="true" /> : g.doneAt && <Check aria-hidden="true" />}
              </button>
              <DueChip
                due={g.due}
                now={now}
                done={!!g.doneAt}
                label={`「${g.title}」の期日`}
                onChange={(value) => {
                  const { due: _d, ...rest } = g
                  apply({ tasks: [value ? { ...rest, due: value, updatedAt: t() } : { ...rest, updatedAt: t() }] })
                }}
              />
              {/* 回数・中身があれば、名前の下に（名前の幅を狭めないように） */}
              {inner || g.count ? (
                <div className="pl-goal-main">
                  {title}
                  <div className="pl-goal-meta">
                    <CountControl task={g} data={data} apply={apply} />
                    <BreakdownChip goal={g} data={data} />
                  </div>
                </div>
              ) : (
                title
              )}
              <Menu
                label={`「${g.title}」の操作`}
                items={[
                  { label: '名前を変える', onSelect: () => openers[g.id]?.rename() },
                  { label: g.note ? 'メモを見る' : 'メモを書く', onSelect: () => openers[g.id]?.note() },
                  ...count.items,
                  ...(inner
                    ? [
                        { label: `中身「${inner.project.name}」へ移動`, onSelect: () => jumpToProject(inner.project.id) },
                        { label: '中身とのつなぎを外す', onSelect: () => apply(unlinkGoal(inner.project, new Date())) },
                      ]
                    : [{ label: '細かく分ける…', onSelect: () => setSplitting(true) }]),
                  ...projectMenu.items,
                  'separator',
                  ...doneDay.items,
                  // やらないことにした: ✕ と取り消し線で「終えた目標」にたたまれる（✕ を押すと取り消せる）
                  ...(!g.doneAt ? [{ label: 'やめる（やらないことにする）', onSelect: () => apply(cancelTask(data, g, now)) }] : []),
                  { label: '消す', danger: true, onSelect: () => apply(removeTask(data, g, now)) },
                ]}
              />
              {splitting && <SplitGoalDialog goal={g} data={data} apply={apply} onClose={() => setSplitting(false)} />}
              {count.dialog}
              {doneDay.dialog}
              {projectMenu.dialog}
            </li>
  )
}

const COLOR_NAME: Record<string, string> = {
  teal: 'ティール',
  blue: 'ブルー',
  purple: 'パープル',
  pink: 'ピンク',
  orange: 'オレンジ',
  red: 'レッド',
  yellow: 'イエロー',
  green: 'グリーン',
}
