import { Check } from 'lucide-react'
import { useState, type ReactNode } from 'react'
import { childProjects, moveGoalToProject, moveHabitToProject, topProjects } from '../core'
import type { Habit, PlannerData, Project, Task } from '../core'
import type { MenuItem } from './Menu'
import type { PlannerStore } from './types'
import { Dialog } from './Dialog'

type Apply = (c: Parameters<PlannerStore['apply']>[0]) => void

/**
 * 習慣を、プロジェクトへ入れる・ほかのプロジェクトへ移す・外す（… →「プロジェクトを決める…」）。
 * 時間軸で書いた習慣を、あとからプロジェクトへ入れるときに（前は、まとまりの見出しへドラッグするしかなく、
 * まとまりの無いプロジェクトへは、入れられなかった）。
 * - 入れると、そのプロジェクトのカードのルーチン目標にも並ぶ（時間軸の出方は同じ。色の点が付き、まとまりに入る）
 * - 下ろしてある、まだのやること（コピー）のプロジェクトも、そろえる（moveHabitToProject）
 * - プロジェクトが 1 つも無く、習慣もプロジェクトに入っていなければ、メニューに出さない
 */
export function useProjectMenu(habit: Habit, data: PlannerData, apply: Apply, now: Date): { items: MenuItem[]; dialog: ReactNode } {
  const [open, setOpen] = useState(false)
  const current = habit.projectId ? data.projects.find((p) => p.id === habit.projectId) : undefined
  const items: MenuItem[] =
    data.projects.length === 0
      ? []
      : [{ label: current ? `プロジェクトを変える…（${current.name}）` : 'プロジェクトを決める…', onSelect: () => setOpen(true) }]
  const pick = (projectId: string | undefined) => {
    setOpen(false)
    if ((current?.id ?? undefined) === projectId) return
    apply(moveHabitToProject(data, [], habit.id, projectId, undefined, now))
  }
  const dialog = open ? (
    <ProjectPickDialog
      title={`「${habit.title}」のプロジェクト`}
      note="プロジェクトに入れると、そのカードのルーチン目標にも並びます（時間軸での出方は、同じです）。"
      data={data}
      currentId={current?.id}
      allowNone
      onPick={pick}
      onClose={() => setOpen(false)}
    />
  ) : null
  return { items, dialog }
}

/**
 * 期日目標を、ほかのプロジェクトへ移す（… →「プロジェクトを変える…」）。
 * 期日目標はプロジェクトのものなので、「どのプロジェクトにも入れない」は無い。移すと、移す先のいちばん下に並ぶ（moveGoalToProject）
 */
export function useGoalProjectMenu(goal: Task, data: PlannerData, apply: Apply, now: Date): { items: MenuItem[]; dialog: ReactNode } {
  const [open, setOpen] = useState(false)
  const current = data.projects.find((p) => p.id === goal.projectId)
  const items: MenuItem[] = !current || goal.doneAt || data.projects.length < 2 ? [] : [{ label: `プロジェクトを変える…（${current.name}）`, onSelect: () => setOpen(true) }]
  const pick = (projectId: string | undefined) => {
    setOpen(false)
    if (!projectId || projectId === current?.id) return
    apply(moveGoalToProject(data, goal.id, projectId, {}, now))
  }
  const dialog = open ? (
    <ProjectPickDialog
      title={`「${goal.title}」のプロジェクト`}
      note="移すと、そのプロジェクトのカードの期日目標に並びます（時間軸に置いたものも、一緒に移ります）。"
      data={data}
      currentId={current?.id}
      onPick={pick}
      onClose={() => setOpen(false)}
    />
  ) : null
  return { items, dialog }
}

/** プロジェクトを選ぶ小窓（allowNone: 「どのプロジェクトにも入れない」も出す） */
function ProjectPickDialog({
  title,
  note,
  data,
  currentId,
  allowNone = false,
  onPick,
  onClose,
}: {
  title: string
  note: string
  data: PlannerData
  currentId?: string
  allowNone?: boolean
  onPick: (projectId: string | undefined) => void
  onClose: () => void
}) {
  return (
    <Dialog open onClose={onClose} title={title}>
      <div className="pl-stack">
        <p className="pl-note">{note}</p>
        <div className="pl-project-pick" role="radiogroup" aria-label="プロジェクト">
          {allowNone && <PickRow label="どのプロジェクトにも入れない" on={!currentId} onPick={() => onPick(undefined)} />}
          {topProjects(data).map((p) => (
            <ProjectRows key={p.id} project={p} data={data} currentId={currentId} onPick={onPick} />
          ))}
        </div>
        <div className="pl-row pl-row-end">
          <button type="button" className="pl-button" onClick={onClose}>
            やめる
          </button>
        </div>
      </div>
    </Dialog>
  )
}

/** プロジェクト（テーマ）と、その中のプロジェクト（1 段下げる） */
function ProjectRows({ project, data, currentId, onPick }: { project: Project; data: PlannerData; currentId?: string; onPick: (id: string) => void }) {
  return (
    <>
      <PickRow label={project.name} color={project.color} on={project.id === currentId} onPick={() => onPick(project.id)} />
      {childProjects(data, project.id).map((c) => (
        <PickRow key={c.id} label={c.name} color={c.color} on={c.id === currentId} child onPick={() => onPick(c.id)} />
      ))}
    </>
  )
}

function PickRow({ label, color, on, child = false, onPick }: { label: string; color?: string; on: boolean; child?: boolean; onPick: () => void }) {
  return (
    <button type="button" role="radio" aria-checked={on} className={`pl-project-pick-row${on ? ' pl-project-pick-on' : ''}${child ? ' pl-project-pick-child' : ''}`} onClick={onPick}>
      {color ? <span className={`pl-dot pl-color-${color}`} aria-hidden="true" /> : <span className="pl-project-pick-none" aria-hidden="true" />}
      <span className="pl-project-pick-name">{label}</span>
      {on && <Check className="pl-project-pick-check" aria-hidden="true" />}
    </button>
  )
}
