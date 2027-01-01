import { ResultError as Notice, type Results, type Remote, type Book } from './core.js'

export interface ReceiverState {
  connected: boolean
  at?: number
  count?: number
  error: string
  busy?: boolean
}
export interface ReceiverOptions<B extends Book> {
  results: Results
  database: string
  channelName: string
  active: () => boolean
  getBook: () => B
  saveBook: (book: B) => void | (() => void)
  update: (state: ReceiverState) => void
  pull: (key: string, app: string, signal: AbortSignal) => Promise<Remote | null>
  retired?: (value: unknown) => boolean
}
interface Link {
  id: string
  key: string
  revision: number
  count: number
  at: number
}
type Change = (link: Link | null) => { link: Link | null; rollback?: void | (() => void) }

// Requests run outside IndexedDB. Only the final read/check/write is serialized
// across tabs. Link material is never part of a book, UI state or broadcast.
function transact(database: string, project: string, change?: Change): Promise<Link | null> {
  return new Promise((resolve, reject) => {
    const open = indexedDB.open(database, 1)
    open.onupgradeneeded = () => open.result.createObjectStore('links')
    open.onerror = () => reject(open.error)
    open.onsuccess = () => {
      const db = open.result
      const tx = db.transaction('links', change ? 'readwrite' : 'readonly')
      db.close()
      const store = tx.objectStore('links')
      const get = store.get(project)
      let result: Link | null,
        failure: unknown,
        rollback: void | (() => void) = undefined
      tx.oncomplete = () => resolve(result)
      tx.onabort = () => {
        try {
          if (typeof rollback === 'function') rollback()
        } finally {
          reject(failure ?? tx.error)
        }
      }
      get.onsuccess = () => {
        result = get.result ?? null
        if (!change) return
        try {
          const next = change(result)
          rollback = next.rollback
          result = next.link
          if (result) store.put(result, project)
          else store.delete(project)
        } catch (e) {
          failure = e
          tx.abort()
        }
      }
    }
  })
}

const changed = '別の画面で連携が変わりました。もう一度確認してください。'
const problem = (e: unknown) =>
  e instanceof Notice
    ? e.message
    : !navigator.onLine
      ? 'オフラインです。接続が戻ると再試行します。'
      : '受信できませんでした。接続とブラウザの保存設定を確認してください。'

export function createReceiver<B extends Book>(options: ReceiverOptions<B>) {
  const { results, active, getBook, saveBook, update } = options
  const { received, owns, replace } = results
  const connection = (change?: Change) => transact(options.database, results.scope.project, change)
  async function pull(key: string, signal: AbortSignal) {
    if (!navigator.onLine) throw Error()
    const remote = await options.pull(key, results.app, signal)
    if (!remote) throw new Notice('実績が見つかりません。送信側の状況を確認してください。')
    if (options.retired?.(remote.value))
      throw new Notice('連携URLが失効しました。新しいURLを使ってください。')
    try {
      received(remote)
    } catch {
      throw new Notice('受信した実績の形式を確認できません。')
    }
    return remote
  }
  let generation = 0,
    request: AbortController | undefined,
    busy = false,
    paused = false,
    status: ReceiverState = { connected: false, error: '' },
    retry: ReturnType<typeof setTimeout> | undefined,
    activeId: string | undefined
  const channel = typeof BroadcastChannel === 'function' ? new BroadcastChannel(options.channelName) : null
  const publish = (link: Link | null, error = '') => {
    activeId = link?.id
    status = { connected: !!link, at: link?.at, count: link?.count, error }
    update(status)
  }
  const valid = (g: number) => g === generation && active()
  function cancel(hold = false) {
    generation++
    clearTimeout(retry)
    request?.abort()
    busy = false
    paused = hold
  }
  async function fetchRows(key: string) {
    const controller = (request = new AbortController())
    const timeout = setTimeout(() => controller.abort(), 15000)
    try {
      return await pull(key, controller.signal)
    } finally {
      clearTimeout(timeout)
    }
  }
  // Read the current book inside the transaction, *after* awaiting the network.
  // saveBook throws on conflict or quota error; never advance revision first.
  async function commit(
    g: number,
    original: Link | null,
    key: string,
    remote: Remote,
    remove?: ReadonlySet<string>,
    before?: string,
  ) {
    const pairing = before !== undefined
    const link = await connection((current) => {
      if (!valid(g) || current?.id !== original?.id) throw new Notice(changed)
      if (current?.key === key && remote.revision < current.revision)
        throw new Notice('古い版が届いたため、前回の実績を残しました。')
      const book = getBook()
      if (pairing && before !== JSON.stringify(book.entries)) throw new Notice(changed)
      const next = replace(book, remote, 0, remove)
      const link = {
        id: pairing ? crypto.randomUUID() : current!.id,
        key,
        revision: remote.revision,
        count: received(remote).length,
        at: Date.now(),
      }
      return { link, rollback: saveBook(next) }
    })
    if (pairing) channel?.postMessage('link')
    if (valid(g)) publish(link)
  }

  async function refresh() {
    if (busy || paused || !active()) return
    const g = generation
    busy = true
    clearTimeout(retry)
    let link: Link | null = null
    try {
      link = await connection()
      if (!valid(g)) return
      if (!link) return publish(null)
      publish(link)
      update({ ...status, busy: true })
      const remote = await fetchRows(link.key)
      if (valid(g)) await commit(g, link, link.key, remote)
    } catch (e) {
      if (valid(g)) {
        publish(link, problem(e))
        retry = setTimeout(() => {
          if (!document.hidden) refresh()
        }, 30000)
      }
    } finally {
      if (g === generation) busy = false
    }
  }
  // Opening a link stages it in memory. Even a valid preview requires explicit
  // confirmation before replacing a previous connection or touching the book.
  async function preview(key: string) {
    const g = generation
    const previous = await connection()
    if (!valid(g)) return
    const remote = await fetchRows(key)
    if (!valid(g)) return
    const rows = received(remote, previous?.key === key ? previous.revision : 0)
    const before = JSON.stringify(getBook().entries)
    return {
      rows,
      switching: !!previous && previous.key !== key,
      confirm: async (remove?: ReadonlySet<string>) => {
        if (!valid(g)) throw new Notice(changed)
        await commit(g, previous, key, remote, remove, before)
        if (valid(g)) resume()
      },
    }
  }
  async function detach(clear: boolean) {
    const g = generation
    const expected = activeId
    await connection((current) => {
      if (!valid(g) || !expected || current?.id !== expected) throw new Notice(changed)
      const book = getBook()
      const clean = { ...book, entries: book.entries.filter((e) => !owns(e)) }
      return { link: null, rollback: clear ? saveBook(clean) : undefined }
    })
    channel?.postMessage('link')
    if (valid(g)) publish(null)
  }
  function resume() {
    cancel()
    if (active()) refresh()
  }
  if (channel)
    channel.onmessage = () => {
      if (!paused && active()) resume()
    }
  window.addEventListener('online', refresh)
  const onShow = (e: PageTransitionEvent) => {
    if (e.persisted) refresh()
  }
  window.addEventListener('pageshow', onShow)
  const visible = () => {
    if (!document.hidden) refresh()
  }
  document.addEventListener('visibilitychange', visible)
  const timer = setInterval(visible, 60000)
  function dispose() {
    cancel(true)
    clearInterval(timer)
    window.removeEventListener('online', refresh)
    window.removeEventListener('pageshow', onShow)
    document.removeEventListener('visibilitychange', visible)
    channel?.close()
  }
  return { resume, refresh, preview, detach, cancel, problem, dispose }
}
