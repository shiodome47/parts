import type { Remote, SenderLink, SenderState, createSender, SenderOptions } from './index.js'
export interface DayPlan {
  version: 1
  project: string
  day: string
  goal: number | null
  planned: number | null
}
export interface PlanClient {
  pull(): Promise<Remote | null>
  push(doc: DayPlan, revision: number | null): Promise<unknown>
}
export interface PlanOptions extends Pick<SenderOptions, 'load' | 'isConflict' | 'results' | 'lockName'> {
  planSource(link: SenderLink): Promise<{ plan: DayPlan; verifyPlan(): Promise<void> }>
  client(key: string, app: string, signal: AbortSignal): PlanClient
}
export interface PlanState extends SenderState {
  plan?: DayPlan
  planError?: boolean
}

// Shared by the four senders and lamp2. Keep the results v1 document immutable.
// Only the current calendar day's counts cross this boundary. Never spread a study object.
export function planApp(project: string) {
  if (!['en', 'yoga', 'abacus', 'sign'].includes(project)) throw Error('Unknown project')
  return 'koma-plan-' + project
}

export function jstDay(now = Date.now()) {
  return new Date(+now + 9 * 3600000).toISOString().slice(0, 10)
}

export function dayPlan(project: string, day: string, goal: number | null, planned = goal): DayPlan {
  planApp(project)
  const count = (n: unknown) => typeof n === 'number' && Number.isSafeInteger(n) && n >= 0 && n <= 1440
  if (
    typeof day !== 'string' ||
    !/^\d{4}-\d\d-\d\d$/.test(day) ||
    !Number.isFinite(Date.parse(day)) ||
    new Date(day).toISOString().slice(0, 10) !== day ||
    !((goal === null && planned === null) || (count(goal) && count(planned)))
  )
    throw Error('Invalid day plan')
  return { version: 1, project, day, goal, planned }
}

export function readPlan(remote: Remote, project: string) {
  const v = remote?.value as Partial<DayPlan> | undefined
  if (
    !Number.isSafeInteger(remote?.revision) ||
    remote.revision < 1 ||
    v?.version !== 1 ||
    v.planned === undefined ||
    v.goal === undefined ||
    typeof v.day !== 'string' ||
    v.project !== project ||
    Object.keys(v).sort().join() !== 'day,goal,planned,project,version'
  )
    throw Error('Invalid plan')
  return dayPlan(project, v.day, v.goal, v.planned)
}

// Optimistic revision check plus a new source/verification on every retry.
// A missing goal clears an earlier plan. A zero goal is a real rest day.
export async function publishPlan(
  client: PlanClient,
  project: string,
  source: () => Promise<{ plan: DayPlan; verify(): Promise<void> }>,
  conflict: PlanOptions['isConflict'],
): Promise<DayPlan> {
  for (let attempt = 0; attempt < 3; attempt++) {
    const remote = await client.pull()
    const prior = remote && readPlan(remote, project)
    const { plan, verify } = await source()
    const doc = readPlan({ revision: 1, value: plan }, project)
    if (prior && prior.day > doc.day) throw Error('Newer plan')
    if (
      (!prior && doc.goal === null) ||
      (prior && prior.day === doc.day && prior.goal === doc.goal && prior.planned === doc.planned)
    )
      return doc
    await verify()
    try {
      await client.push(doc, remote?.revision ?? null)
      return doc
    } catch (error) {
      if (!conflict(error) || attempt === 2) throw error
    }
  }
  throw Error('Plan retry limit')
}

// Follow the results sender's successful ticks (including no-op sends, visibility
// changes and retries). No second interval, persistent credential or wake-up needed.
export function withDayPlan(
  sender: ReturnType<typeof createSender>,
  { load, planSource, client, isConflict, results, lockName }: PlanOptions,
) {
  const project = results.scope.project
  const listeners = new Set<() => void>()
  let latest: PlanState = sender.getState(),
    info: Pick<PlanState, 'plan' | 'planError'> = {},
    sent: string | undefined,
    controller: AbortController | undefined,
    queued = false,
    running = false
  function update(extra = info) {
    info = extra
    latest = { ...sender.getState(), ...info }
    for (const f of listeners) f()
  }
  async function sync() {
    const link = await load()
    if (!link || link.project !== project || !link.sent) return
    const snapshot = async () => {
      const { plan, verifyPlan } = await planSource(link)
      return {
        plan,
        verify: async () => {
          await verifyPlan()
          if ((await load())?.key !== link.key || plan.day !== jstDay()) throw Error('Changed')
        },
      }
    }
    const { plan } = await snapshot()
    const id = JSON.stringify([link.key, plan])
    if (sent === id && !info.planError) return
    // A lost PUT response is ambiguous. Read back even if the user then undoes the change.
    sent = undefined
    controller = new AbortController()
    const timer = setTimeout(() => controller?.abort(), 12000)
    try {
      const dest = client(link.key, planApp(project), controller.signal)
      const doc = await publishPlan(dest, project, snapshot, isConflict)
      if ((await load())?.key !== link.key) return
      sent = JSON.stringify([link.key, doc])
      update({ plan: doc })
    } finally {
      clearTimeout(timer)
      controller = undefined
    }
  }
  async function drain() {
    if (running) return
    running = true
    while (queued) {
      queued = false
      try {
        if (navigator.locks) await navigator.locks.request(lockName + '-plan', sync)
        else await sync()
      } catch {
        sent = undefined
        if (sender.getState().active) update({ planError: true })
      }
    }
    running = false
  }
  sender.subscribe(() => {
    const s = sender.getState()
    if (!s.active) {
      sent = undefined
      controller?.abort()
      update({})
      return
    }
    update()
    if (!s.busy && !s.error) {
      queued = true
      void drain()
    }
  })
  return {
    ...sender,
    getState: () => latest,
    subscribe(fn: () => void) {
      listeners.add(fn)
      return () => listeners.delete(fn)
    },
    retry() {
      sent = undefined
      return sender.retry()
    },
  }
}
