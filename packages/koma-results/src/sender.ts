import {
  checkResults,
  publishResults,
  resultsOf,
  ResultError,
  type Results,
  type Row,
  type Client,
} from './core.js'

export interface Credentials {
  key: string
  seed: string
  group: string | null
}
export interface SenderLink extends Credentials {
  project: string
  revision?: number | null
  sent?: string | null
  count?: number
  at?: number
}
export interface SenderState {
  active: boolean
  busy: boolean
  paired?: boolean
  count?: number
  at?: number
  error?: string
}
export interface SenderOptions {
  results: Results
  parent: string
  lockName: string
  load(): Promise<SenderLink | undefined>
  save(link: SenderLink): Promise<unknown>
  clear(): Promise<unknown>
  prepare(code: string): Promise<Credentials>
  source(link: SenderLink): Promise<{ records: Row[]; revision: number | null; verify?: () => Promise<void> }>
  decodeSeed(seed: string): Uint8Array
  client(key: string, app: string): Client
  isConflict(e: unknown): boolean
  sync?(): Promise<unknown>
  events?: string[]
  channel?: BroadcastChannel | null
  ignore?(event: Event): boolean
}

// The host owns credentials, device pairing, local data and sync barriers.
// The sender serializes changes across tabs and rechecks the source after every conflict.
export function createSender(options: SenderOptions) {
  const { results, load, channel } = options
  const { scope } = results
  const listeners = new Set<() => void>()
  let state: SenderState = { active: false, busy: false },
    queue = Promise.resolve(true)
  let timer: ReturnType<typeof setTimeout> | undefined
  const summary = (link?: SenderLink) => ({
    active: !!link,
    count: link?.count,
    at: link?.at,
    paired: !!link?.group,
    busy: false,
  })
  const show = (s: SenderState) => {
    state = s
    for (const notify of listeners) notify()
  }
  const offline = 'オフラインです。接続が戻ると再送します。'
  const client = (link: SenderLink) => options.client(link.key, results.app)
  async function save(link: SenderLink) {
    await options.save(link)
    channel?.postMessage('refresh')
  }
  function run(fn: (link?: SenderLink) => Promise<void>) {
    const execute = async () => {
      let link
      try {
        link = await load()
        if (!link && fn === send && !state.active) return true
        if (link && link.project !== scope.project) throw Error('Wrong sender')
        await fn(link)
        show(summary(await load()))
        return true
      } catch (e) {
        const error =
          e instanceof ResultError
            ? e.message
            : !navigator.onLine
              ? offline
              : '送信できません。通信と実績用の同期区画の設定を確認してください。'
        show({ ...summary(link), error })
        return false
      }
    }
    const work = async () =>
      navigator.locks ? navigator.locks.request(options.lockName, execute) : execute()
    queue = queue.then(work, work).catch(() => {
      show({ ...state, busy: false, error: 'このブラウザの保存設定を確認してください。' })
      return false
    })
    return queue
  }
  async function current(link: SenderLink, verify: boolean) {
    const { records, revision, verify: confirmSource } = await options.source(link)
    const doc = await resultsOf(scope, records, options.decodeSeed(link.seed))
    if (verify) await confirmSource?.()
    return { doc, revision }
  }
  async function send(link?: SenderLink, force = false) {
    if (!link) return
    const prior = await current(link, false)
    if (!force && prior.revision === link.revision && JSON.stringify(prior.doc) === link.sent) return
    show({ ...summary(link), busy: true })
    if (!navigator.onLine) throw new ResultError(offline)
    // A PUT can commit even if its response gets lost. Persist uncertainty first.
    await options.save({ ...link, sent: null })
    const next = await publishResults(client(link), scope, () => current(link, true), options.isConflict)
    if ((await load())?.key !== link.key) return
    await save({
      ...link,
      revision: next.revision,
      sent: JSON.stringify(next.doc),
      count: next.doc.entries.length,
      at: Date.now(),
    })
  }
  const retry = () =>
    run(async (link) => {
      if (!link) return
      show({ ...summary(link), busy: true })
      await options.sync?.()
      await send(link, true)
    })
  const connect = (code = '') =>
    run(async (old) => {
      if (old) return
      show({ ...summary(), busy: true })
      if (!navigator.onLine) throw new ResultError('初回はオンラインで接続してください。')
      await options.sync?.()
      const { key, seed, group } = await options.prepare(code)
      const link = { project: scope.project, key, seed, group }
      const dest = client(link)
      if (code) {
        const remote = await dest.pull()
        if (!remote) throw new ResultError('実績の連携先が見つかりません。')
        results.received(remote)
        await save(link)
        show(summary(link))
        schedule()
      } else {
        const { doc, revision } = await current(link, true)
        checkResults(doc, scope)
        await dest.push(doc, null)
        await save({
          ...link,
          revision,
          sent: JSON.stringify(doc),
          count: doc.entries.length,
          at: Date.now(),
        })
      }
    })
  const detach = () =>
    run(async () => {
      await options.clear()
      channel?.postMessage('refresh')
    })
  async function invite() {
    const link = await load()
    if (!link || link.project !== scope.project) throw Error('Not connected')
    return results.invite(options.parent, link.key)
  }
  function schedule(event?: Event) {
    if (event && options.ignore?.(event)) return
    clearTimeout(timer)
    timer = setTimeout(() => run(send), 350)
  }
  function watch() {
    const visible = () => {
      if (!document.hidden) schedule()
    }
    const events = new Set(['online', 'storage', ...(options.events ?? [])])
    for (const name of events) window.addEventListener(name, schedule)
    document.addEventListener('visibilitychange', visible)
    channel?.addEventListener('message', schedule)
    const interval = setInterval(visible, 60000)
    run(send)
    return () => {
      clearTimeout(timer)
      clearInterval(interval)
      for (const name of events) window.removeEventListener(name, schedule)
      document.removeEventListener('visibilitychange', visible)
      channel?.removeEventListener('message', schedule)
    }
  }
  const subscribe = (fn: () => void) => {
    listeners.add(fn)
    return () => {
      listeners.delete(fn)
    }
  }
  return { retry, connect, detach, invite, subscribe, watch, getState: () => state, send: () => run(send) }
}
