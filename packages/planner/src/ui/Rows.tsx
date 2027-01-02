import { Check, CornerUpLeft, FileText, X } from 'lucide-react'
import { useEffect, useRef, useState, type FormEvent } from 'react'
import { dayKey, dueLabelWeekday, periodHorizon, undoChanges } from '../core'
import { HORIZON_NAME, PERIOD_NAME, PLACE_LABEL, PLACED_MARK, PRIORITY_NAME } from '../core'
import {
  habitPlaceTargets,
  habitToTask,
  placeDown,
  placeHabitAt,
  placeHabitDown,
  placeTargets,
  quickTarget,
  removeTask,
  returnUp,
  setDue,
  setPriority,
  toggleDone,
  cancelTask,
  checkHabitFor,
  bringToToday,
  isForTomorrow,
  postponeToTomorrow,
  type HabitView,
  type TaskView,
} from '../core'
import { PRIORITIES, type BoardHorizon, type PlaceTarget, type PlannerData, type Priority, type Project } from '../core'
import type { PlannerStore } from './types'
import { Menu, type MenuItem } from './Menu'
import { useDisplay } from './display'
import { useSortableRow } from './dnd'
import { DueChip } from './DueChip'
import { WhenSelect } from './WhenSelect'
import { levelClass, TierLine, useTiersMenu } from './Tiers'
import { useProjectMenu } from './ProjectPick'
import { useNotice } from './notice'
import { isMonthOnly, isRolling, isYearlyDated, whenLabel } from '../core'
import { NoteDialog, useClickOrDouble } from './NoteDialog'
import { useHabitEnd } from './EndedHabits'
import { CountControl, useCountMenu } from './Count'
import { RepsControl, useRepsMenu } from './Reps'
import { useCheckDayMenu, useDoneDayMenu } from './DoneDay'
import { rollingChip, useRollingMenu } from './Rolling'
import { useSkipMenu } from './Skip'

/** やること 1 行（番号・丸いチェック・名前・下ろすボタン・…） */
export function TaskRow({
  view,
  data,
  store,
  now,
}: {
  view: TaskView
  data: PlannerData
  store: PlannerStore
  now: Date
}) {
  const { task, label, done, faded, placedTo, from, project } = view
  // 下ろしてきた元の名前（「今週」。元が明日・来週の欄にあれば「明日」「来週」）
  const fromName = view.fromList ? PLACED_MARK[view.fromList] : from && from !== 'pool' ? HORIZON_NAME[from as BoardHorizon] : undefined
  // やめた（やらないことにした）もの。✓ ではなく ✕ で、取り消し線
  const canceled = done && !!task.canceled
  const { simple } = useDisplay()
  const [renaming, setRenaming] = useState(false)
  const [noteOpen, setNoteOpen] = useState(false)
  const sortable = useSortableRow(task.id, renaming)
  /** 日付を決められるか（下ろした先のコピーや、習慣から下ろしたものは、元に合わせるので決めない） */
  const datable = !task.parentId && !task.habitId
  const openDate = useRef<(() => void) | null>(null)
  const titleClicks = useClickOrDouble(() => setNoteOpen(true), () => setRenaming(true))
  const targets = placeTargets(view.horizon)
  const quick = quickTarget(view.horizon)
  const apply = (c: Parameters<PlannerStore['apply']>[0]) => void store.apply(c)
  // 回数の目標（30/100 回 ＋1）のメニューと小窓
  const count = useCountMenu(task, data, apply)
  // チェックし忘れていたものを、前の日に終えたことにする（… のメニューと小窓）
  const doneDay = useDoneDayMenu(task, data, apply, now)
  // 今日の列: 今日の分は「明日へ」、明日の欄のものは「今日へ」
  const inToday = view.horizon === 'today' && !done && !faded
  const forTomorrow = inToday && isForTomorrow(task, now)

  const items: (MenuItem | 'separator')[] = [
    ...(inToday
      ? [
          forTomorrow
            ? { label: '今日やる（今日にもどす）', onSelect: () => apply(bringToToday(task, now)) }
            : { label: '明日にまわす', onSelect: () => apply(postponeToTomorrow(task, now)) },
        ]
      : []),
    ...targets.map((t) => ({ label: PLACE_LABEL[t], onSelect: () => apply(placeDown(data, task, t, now)), disabled: done })),
    ...(targets.length ? ['separator' as const] : []),
    { label: '名前を変える', onSelect: () => setRenaming(true) },
    ...(datable
      ? [
          { label: task.due ? '日付を変える' : '日付を決める', onSelect: () => openDate.current?.() },
          ...(task.due ? [{ label: '日付を外す', onSelect: () => apply(setDue(task, '')) }] : []),
        ]
      : []),
    { label: task.note ? 'メモを見る' : 'メモを書く', onSelect: () => setNoteOpen(true) },
    ...count.items,
    'separator',
    ...(task.parentId || task.habitId ? [{ label: `${fromName ?? '元'}に戻す`, onSelect: () => apply(returnUp(data, task, now)) }] : []),
    ...doneDay.items,
    // やらないことにした: ✕ と取り消し線で残り、終えたものと同じく、その期間が過ぎたら列から消える（✕ を押すと取り消せる）
    ...(!done ? [{ label: 'やめる（やらないことにする）', onSelect: () => apply(cancelTask(data, task, now)) }] : []),
    { label: '消す', danger: true, onSelect: () => apply(removeTask(data, task, now)) },
  ]


  return (
    <li
      ref={sortable.ref}
      style={sortable.style}
      className={`pl-task pl-p-${task.priority}${faded ? ' pl-faded' : ''}${done ? ' pl-done' : ''}${canceled ? ' pl-canceled' : ''}${sortable.isDragging ? ' pl-dragging' : ''}${sortable.hintClass}`}
      {...sortable.handleProps}
    >
      <span className="pl-task-label">{label}</span>
      <button
        type="button"
        role="checkbox"
        aria-checked={done}
        aria-label={canceled ? `「${task.title}」をやめたのを取り消す` : done ? `「${task.title}」を終えたのを取り消す` : `「${task.title}」を終える`}
        title={canceled ? 'やめた（押すと取り消す）' : undefined}
        className="pl-circle"
        onClick={() => apply(toggleDone(data, task, now))}
      >
        {canceled ? <X aria-hidden="true" /> : done && <Check aria-hidden="true" />}
      </button>
      <div className="pl-task-main">
        {renaming ? (
          <InlineInput
            initial={task.title}
            label="名前"
            onDone={(title) => {
              setRenaming(false)
              if (title && title !== task.title) apply({ tasks: [{ ...task, title, updatedAt: new Date().toISOString() }] })
            }}
          />
        ) : (
          <button type="button" className="pl-task-title pl-title-button" title={task.note ? `${task.title}（押すとメモ）` : task.title} {...titleClicks}>
            {/* プロジェクトは色の丸 1 つで（名前は丸に重ねると出る）。名前の幅を広く取るため */}
            {project && <ProjectDot name={projectLabel(data, project)} color={project.color} />}
            <span className="pl-title-text">{task.title}</span>
            {task.note && <FileText className="pl-note-mark" aria-label="メモあり" />}
          </button>
        )}
        {!renaming && (
          <span className="pl-task-meta">
            {!simple && placedTo && <span className="pl-chip">→{PLACED_MARK[placedTo]}</span>}
            {!simple && fromName && <span className="pl-chip">←{fromName}</span>}
            {datable ? (
              <DueChip
                variant="inline"
                due={task.due}
                now={now}
                done={done}
                label={`「${task.title}」の日付`}
                opener={(open) => (openDate.current = open)}
                onChange={(value) => apply(setDue(task, value))}
              />
            ) : (
              task.due && <span className="pl-chip">{dueLabelWeekday(task.due, now)}</span>
            )}
            <CountControl task={task} data={data} apply={apply} />
          </span>
        )}
      </div>
      <div className="pl-task-actions">
        {(task.parentId || task.habitId) && (
          <button
            type="button"
            className="pl-row-button"
            aria-label={`「${task.title}」を${fromName ?? '元'}に戻す`}
            title={`${fromName ?? '元'}に戻す`}
            onClick={() => apply(returnUp(data, task, now))}
          >
            <CornerUpLeft aria-hidden="true" />
          </button>
        )}
        {quick && !done && !faded && (
          <button type="button" className="pl-place-button" onClick={() => apply(placeDown(data, task, quick, now))} title={PLACE_LABEL[quick]}>
            {PLACED_MARK[quick]}↓
          </button>
        )}
        {inToday && (
          <button
            type="button"
            className="pl-place-button"
            onClick={() => apply(forTomorrow ? bringToToday(task, now) : postponeToTomorrow(task, now))}
            title={forTomorrow ? '今日やる（今日にもどす）' : '明日にまわす'}
            aria-label={forTomorrow ? `「${task.title}」を今日にもどす` : `「${task.title}」を明日にまわす`}
          >
            {forTomorrow ? '今日↑' : '明日→'}
          </button>
        )}
        <Menu
          label={`「${task.title}」の操作`}
          items={items}
          header={
            <div className="pl-menu-priorities" role="group" aria-label="優先度">
              {PRIORITIES.map((p) => (
                <button
                  key={p}
                  type="button"
                  className={`pl-pchip pl-p-${p}`}
                  aria-pressed={task.priority === p}
                  title={PRIORITY_NAME[p]}
                  onClick={() => apply(setPriority(data, task, p, now))}
                >
                  {p}
                </button>
              ))}
            </div>
          }
        />
      </div>
      <NoteDialog
        open={noteOpen}
        title={task.title}
        note={task.note ?? ''}
        onClose={() => setNoteOpen(false)}
        onSave={(note) => {
          const { note: _n, ...rest } = task
          apply({ tasks: [{ ...rest, ...(note ? { note } : {}), updatedAt: new Date().toISOString() }] })
        }}
      />
      {count.dialog}
      {doneDay.dialog}
    </li>
  )
}

/** 「その日」を決めるメニューの名前 */
const WHEN_NAME: Record<string, string> = { week: '毎週の曜日', month: '毎月の日', year: '毎年の日付・月' }

/** 習慣 1 行 */
export function HabitRow({
  view,
  data,
  store,
  now,
  column,
  slot,
}: {
  view: HabitView
  data: PlannerData
  store: PlannerStore
  now: Date
  /** 出している列（「その日」で自動で出している行は、同じ習慣がいくつかの列に出るので、行の id を列ごとに分ける） */
  column?: string
  /**
   * やることの欄の上に出しているとき、その欄（今日・明日・今週 …）。
   * ドラッグで、やることの並びへ落とせる。… のメニューで優先度を決められる（どちらも、その欄のやることになる）
   */
  slot?: PlaceTarget
}) {
  const { habit, checked, skipped, project, faded, placedTo, auto, dueDay } = view
  const { simple } = useDisplay()
  const [renaming, setRenaming] = useState(false)
  const [noteOpen, setNoteOpen] = useState(false)
  const [dayEditing, setDayEditing] = useState(false)
  // 「その日」で自動で出しているもの（毎月の習慣を今日・今週の列に出したもの）は並べ替えない
  // やることの欄の上に出しているものは、やることの並びへドラッグできる（落とすと、その欄のやることになる）
  const sortable = useSortableRow(auto ? `auto-${column ? `${column}-` : ''}${habit.id}` : habit.id, renaming || (auto && !slot))
  const titleClicks = useClickOrDouble(() => setNoteOpen(true), () => setRenaming(true))
  const apply = (c: Parameters<PlannerStore['apply']>[0]) => void store.apply(c)
  const targets = auto ? [] : habitPlaceTargets(habit)
  const quick = auto ? undefined : quickTarget(periodHorizon(habit.period))
  const overdue = auto && dueDay && !isMonthOnly(habit) && dayKey(dueDay) < dayKey(now)
  // ◯か月ごと（前にやってから数える）: 行の印（次 3/7・〜3/7）と、間隔・前にやった日を決める小窓
  const rolling = rollingChip(habit, checked, now)
  const rollingMenu = useRollingMenu(habit, apply, now)
  const when = rolling ? undefined : whenLabel(habit)
  // チェックし忘れていたものを、前の日にできたことにする（… のメニューと小窓。「その日」が過ぎていれば、その日も選べる）
  const checkDay = useCheckDayMenu(habit, data, apply, now, dueDay)
  // 卒業・お休みにする／完全に消す（と、その小窓）
  const end = useHabitEnd(habit, data, apply)
  // 3 段階（低・中・上）。「その日」で出している前・次の期間の分は、その期間のチェックの段階
  const tiers = useTiersMenu(habit, apply)
  // 間隔のあるもの（◯日ごと など）は、期日ではなく、チェックした日（今日）に記録するので、今日の段階
  const levelDay = auto && dueDay && !isRolling(habit) ? dueDay : now
  // プロジェクトへ入れる・移す・外す
  const projectMenu = useProjectMenu(habit, data, apply, now)
  // 回数を数える（ヴァジュラサットバ 21 回 など）。数えるのは、段階と同じく、行に出している期間の分
  const repsMenu = useRepsMenu(habit, data, levelDay, apply)
  // その行のチェック（回数がめざす数に届いたときにも使う）
  const checkRow = (d: PlannerData, h: typeof habit) => checkHabitFor(d, h, auto || isYearlyDated(h) ? dueDay : undefined, now)
  // 今回は中止（臨時のお休み・開催中止など）。行に出している回（チェックと同じ回）を中止にする。✕ を押すと取り消す
  const skip = useSkipMenu(habit, data, apply, now, auto || isYearlyDated(habit) ? dueDay : undefined, { checked, skipped })
  // やることに移す: 習慣（と、チェックの記録）は消えるので、下の知らせから取り消せるようにする
  const notify = useNotice()
  const moveToTask = () => {
    const changes = habitToTask(data, habit, now)
    apply(changes)
    notify({ text: `「${habit.title}」を、やることに移しました`, undo: () => apply(undoChanges(data, changes, new Date())) })
  }
  const title = renaming ? (
    <InlineInput
      initial={habit.title}
      label="習慣の名前"
      onDone={(title) => {
        setRenaming(false)
        if (title && title !== habit.title) apply({ habits: [{ ...habit, title, updatedAt: new Date().toISOString() }] })
      }}
    />
  ) : (
    <button type="button" className="pl-task-title pl-title-button" title={habit.note ? `${habit.title}（押すとメモ）` : habit.title} {...titleClicks}>
      {project && <ProjectDot name={projectLabel(data, project)} color={project.color} />}
      <span className="pl-title-text">{habit.title}</span>
      {habit.note && <FileText className="pl-note-mark" aria-label="メモあり" />}
    </button>
  )

  return (
    <li
      ref={sortable.ref}
      style={sortable.style}
      className={`pl-habit${checked ? ' pl-done' : ''}${skipped ? ' pl-canceled pl-habit-skipped' : ''}${habit.tiers ? ' pl-habit-tiered' : ''}${levelClass(habit, checked, levelDay)}${faded ? ' pl-faded' : ''}${auto ? ' pl-habit-auto' : ''}${sortable.isDragging ? ' pl-dragging' : ''}${sortable.hintClass}`}
      {...sortable.handleProps}
    >
      <button
        type="button"
        role="checkbox"
        aria-checked={checked}
        aria-label={skipped ? `「${habit.title}」の中止を取り消す` : checked ? `「${habit.title}」のチェックを外す` : `「${habit.title}」をチェック`}
        title={skipped ? '今回は中止（押すと取り消す）' : undefined}
        className="pl-square"
        // 「その日」で出している前・次の期間の分（11/30 など）は、その期間にチェックを付ける
        // 毎年の日付を決めたものは、どの欄でも、行に出している回（次の 1 回）にチェックを付ける
        // 中止にした回は、押すと中止を取り消す（まだに戻る）
        onClick={() => (skipped ? skip.unskip() : apply(checkRow(data, habit)))}
      >
        {skipped ? <X aria-hidden="true" /> : checked && <Check aria-hidden="true" />}
      </button>
      {/* 3 段階の習慣は、名前の下に中身（まだ）か、低・中・上（済み）。回数を数えるものは「12/21 回 ＋1」。名前の幅を狭めないように */}
      {habit.tiers || habit.reps ? (
        <div className="pl-goal-main">
          {title}
          {habit.tiers && <TierLine habit={habit} checked={checked} day={levelDay} apply={apply} />}
          <RepsControl habit={habit} data={data} day={levelDay} checked={checked} check={checkRow} apply={apply} />
        </div>
      ) : (
        title
      )}
      {dayEditing ? (
        <WhenSelect
          autoFocus
          habit={habit}
          onBlur={habit.period === 'year' ? undefined : () => setDayEditing(false)}
          onChange={(next) => {
            apply({ habits: [next] })
            // 毎年は月と日の 2 つを選ぶので、閉じずに続けて選べるようにする
            if (habit.period !== 'year') setDayEditing(false)
          }}
        />
      ) : rolling ? (
        // 押すと、間隔・前にやった日を決める小窓
        <button type="button" className={`pl-day pl-day-button${rolling.over ? ' pl-day-over' : ''}`} title={rolling.title} onClick={rollingMenu.open}>
          {rolling.text}
        </button>
      ) : (
        when && (
          <span
            className={`pl-day${overdue && !checked ? ' pl-day-over' : ''}`}
            title={`${PERIOD_NAME[habit.period]}${when}${auto && dueDay ? `（${dueDay.getMonth() + 1}/${dueDay.getDate()}）` : ''}`}
          >
            {when}
          </span>
        )
      )}
      {dayEditing && habit.period === 'year' && (
        // 選んでいる間は、いつも見せる（行にマウスが無いと、終えるボタンが見えなくなっていた）
        <button type="button" className="pl-place-button pl-place-button-on" onClick={() => setDayEditing(false)}>
          決定
        </button>
      )}
      {!simple && placedTo && <span className="pl-chip">→{PLACED_MARK[placedTo]}</span>}
      {quick && !checked && !skipped && !faded && (
        <button type="button" className="pl-place-button" onClick={() => apply(placeHabitDown(data, habit, quick, now))} title={PLACE_LABEL[quick]}>
          {PLACED_MARK[quick]}↓
        </button>
      )}
      <Menu
        label={`「${habit.title}」の操作`}
        // やることの欄の上に出しているもの: 優先度を選ぶと、その欄のやることになる（A1・B2 … と並ぶ。ドラッグで並べ替えられる）
        header={(close) =>
          slot && !checked && !skipped ? (
            <div className="pl-menu-priorities" role="group" aria-label="優先度を決めて、やることにする">
              {PRIORITIES.map((p) => (
                <button
                  key={p}
                  type="button"
                  className={`pl-pchip pl-p-${p}`}
                  aria-pressed={false}
                  title={`${PRIORITY_NAME[p]}にして、やることにする`}
                  onClick={() => apply(placeHabitAt(data, habit, slot, { priority: p }, now))}
                >
                  {p}
                </button>
              ))}
            </div>
          ) : targets.length > 0 && !checked && !skipped ? (
            // 今回だけ、やることにする（今週やる など）。名前を押すと C、A〜D を押すと、その優先度のやることになる（ルーチンはそのまま）
            <div className="pl-menu-place" role="group" aria-label="今回だけ、やることにする">
              <div className="pl-menu-place-title">今回だけ、やることにする</div>
              {targets.map((t) => (
                <div key={t} className="pl-menu-place-row">
                  <button
                    type="button"
                    role="menuitem"
                    className="pl-menu-item pl-menu-place-name"
                    onClick={() => {
                      close()
                      apply(placeHabitDown(data, habit, t, now))
                    }}
                  >
                    {PLACE_LABEL[t]}
                  </button>
                  {PRIORITIES.map((p) => (
                    <button
                      key={p}
                      type="button"
                      className={`pl-pchip pl-p-${p}`}
                      aria-label={`${PLACE_LABEL[t]}（${PRIORITY_NAME[p]}）`}
                      title={`${PLACE_LABEL[t]}（${PRIORITY_NAME[p]}のやることにする）`}
                      onClick={() => {
                        close()
                        apply(placeHabitAt(data, habit, t, { priority: p }, now))
                      }}
                    >
                      {p}
                    </button>
                  ))}
                </div>
              ))}
            </div>
          ) : undefined
        }
        items={[
          { label: '名前を変える', onSelect: () => setRenaming(true) },
          { label: habit.note ? 'メモを見る' : 'メモを書く', onSelect: () => setNoteOpen(true) },
          // 間隔のあるもの（◯日ごと など）は、前にやった日から数えるので、曜日・毎月の日は決めない
          ...(habit.period !== 'day' && !rolling
            ? [{ label: when ? `${WHEN_NAME[habit.period]}を変える（${when}）` : `${WHEN_NAME[habit.period]}を決める`, onSelect: () => setDayEditing(true) }]
            : []),
          ...rollingMenu.items,
          tiers.item,
          ...repsMenu.items,
          ...projectMenu.items,
          'separator',
          ...skip.items,
          ...checkDay.items,
          { label: 'やることに移す（1 回で終わるもの）', onSelect: moveToTask },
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
      <NoteDialog
        open={noteOpen}
        title={habit.title}
        note={habit.note ?? ''}
        onClose={() => setNoteOpen(false)}
        onSave={(note) => {
          const { note: _n, ...rest } = habit
          apply({ habits: [{ ...rest, ...(note ? { note } : {}), updatedAt: new Date().toISOString() }] })
        }}
      />
    </li>
  )
}

/** その場で書き換える入力欄（Enter・外を押すと保存、Esc でやめる） */
export function InlineInput({ initial, label, onDone }: { initial: string; label: string; onDone: (value: string) => void }) {
  const [value, setValue] = useState(initial)
  const ref = useRef<HTMLInputElement>(null)
  const done = useRef(false)
  useEffect(() => {
    ref.current?.focus()
    ref.current?.select()
  }, [])
  const finish = (v: string) => {
    if (done.current) return
    done.current = true
    onDone(v.trim())
  }
  return (
    <input
      ref={ref}
      className="pl-inline-input"
      value={value}
      aria-label={label}
      onChange={(e) => setValue(e.target.value)}
      onKeyDown={(e) => {
        // 日本語の変換の途中（確定の Enter・取り消しの Esc）では、終えない（Safari は、確定の Enter を、変換が終わったあとに送ることがあるので、229 も見る）
        const composing = e.nativeEvent.isComposing || e.keyCode === 229
        if (e.key === 'Enter' && !composing) finish(value)
        if (e.key === 'Escape' && !composing) finish(initial)
      }}
      onBlur={() => finish(value)}
    />
  )
}

/** 追加の入力欄（打って Enter。続けて打てる） */
export function AddInput({
  placeholder,
  label,
  onAdd,
  priority,
  onPriority,
}: {
  placeholder: string
  label: string
  onAdd: (title: string) => void
  /** 優先度を選ばせるとき */
  priority?: Priority
  onPriority?: (p: Priority) => void
}) {
  // 書きかけは、タブを切り替えても残す（この端末のこの画面のあいだだけ。足すと消える）
  const draftKey = `planner:draft:${label}`
  const [value, setValueState] = useState(() => readDraft(draftKey))
  const setValue = (v: string) => {
    setValueState(v)
    writeDraft(draftKey, v)
  }
  const { simple } = useDisplay()
  const submit = (e: FormEvent) => {
    e.preventDefault()
    const title = value.trim()
    if (!title) return
    onAdd(title)
    setValue('')
  }
  return (
    <form className="pl-add" onSubmit={submit}>
      {priority && onPriority && (
        <div className="pl-add-priorities" role="radiogroup" aria-label="優先度">
          {PRIORITIES.map((p, i) => (
            <button
              key={p}
              type="button"
              role="radio"
              aria-checked={priority === p}
              // Tab で止まるのは選んでいるものだけ。ほかへは ← → で移る（ラジオボタンのふつうの動き）
              tabIndex={priority === p ? 0 : -1}
              title={PRIORITY_NAME[p]}
              className={`pl-pchip pl-p-${p}`}
              // 押しても、書く欄から目印（フォーカス）を外さない。外れると、この並びが隠れて、押したことにならない
              // （Safari では、ボタンを押してもボタンにフォーカスが移らない）
              onMouseDown={(e) => e.preventDefault()}
              onClick={() => onPriority(p)}
              onKeyDown={(e) => {
                const step = e.key === 'ArrowRight' || e.key === 'ArrowDown' ? 1 : e.key === 'ArrowLeft' || e.key === 'ArrowUp' ? -1 : 0
                if (!step) return
                e.preventDefault()
                const next = (i + step + PRIORITIES.length) % PRIORITIES.length
                onPriority(PRIORITIES[next])
                const chips = e.currentTarget.parentElement?.querySelectorAll<HTMLElement>('[role="radio"]')
                chips?.[next]?.focus()
              }}
            >
              {p}
            </button>
          ))}
        </div>
      )}
      <div className="pl-add-line">
        <input
          className="pl-add-input"
          value={value}
          placeholder={simple ? '＋' : placeholder}
          aria-label={label}
          enterKeyHint="done"
          onChange={(e) => setValue(e.target.value)}
          onKeyDown={(e) => {
            // 日本語の変換を確定する Enter では追加しない
            if (e.key === 'Enter' && e.nativeEvent.isComposing) e.preventDefault()
          }}
        />
        {/* 書いているときは「追加」のボタンも出す（スマホでは Enter に気づきにくい） */}
        {value.trim() && (
          <button type="submit" className="pl-add-submit" aria-label={`${label}（追加）`}>
            追加
          </button>
        )}
      </div>
    </form>
  )
}

function readDraft(key: string): string {
  try {
    return sessionStorage.getItem(key) ?? ''
  } catch {
    return ''
  }
}
function writeDraft(key: string, value: string) {
  try {
    if (value) sessionStorage.setItem(key, value)
    else sessionStorage.removeItem(key)
  } catch {
    // 残せなくても、書くこと自体はできる
  }
}

/** プロジェクトの印（すっきり表示のとき、名前の代わりに色の点だけ出す） */
/** 丸に重ねたときに出す名前（テーマの中のプロジェクトは「自治会・防災イベント」） */
export function projectLabel(data: PlannerData, project: Project): string {
  const parent = project.parentId ? data.projects.find((p) => p.id === project.parentId) : undefined
  return parent ? `${parent.name}・${project.name}` : project.name
}

export function ProjectDot({ name, color }: { name: string; color: string }) {
  return <span className={`pl-pdot pl-color-${color}`} role="img" aria-label={name} title={name} />
}
