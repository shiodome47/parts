export interface Scope {
  readonly project: string
  readonly source: string
}
export interface Row {
  id: string
  day: string
}
export interface DocumentV1 extends Scope {
  version: 1
  entries: Row[]
}
export interface Remote {
  revision: number
  value: unknown
}
export interface Client {
  pull(): Promise<Remote | null>
  push(value: DocumentV1, revision: number | null): Promise<unknown>
}
export interface Entry extends Row {
  subject: string
  at: number
  seed?: boolean
}
export interface Book {
  entries: Entry[]
  example?: boolean
}
export interface Day {
  day: string
  count: number
  own: Entry[]
}
export class ResultError extends Error {}
const exact = <K extends string>(v: unknown, keys: K[]): v is Record<K, unknown> =>
  !!v &&
  typeof v === 'object' &&
  !Array.isArray(v) &&
  Object.keys(v).length === keys.length &&
  keys.every((k) => Object.hasOwn(v, k))
const dayOK = (d: unknown): d is string =>
  typeof d === 'string' &&
  /^\d{4}-\d\d-\d\d$/.test(d) &&
  Number.isFinite(Date.parse(d)) &&
  new Date(d).toISOString().slice(0, 10) === d

// The scope is chosen by the application, never discovered from a received URL.
const slug = /^[a-z0-9][a-z0-9-]{0,31}$/
function validate({ project, source }: Scope) {
  if (
    typeof project !== 'string' ||
    typeof source !== 'string' ||
    !slug.test(project) ||
    !slug.test(source) ||
    project.length > 19
  )
    throw Error('Invalid result scope')
}

export function checkResults(doc: unknown, scope: Scope): DocumentV1 {
  validate(scope)
  if (
    !exact(doc, ['version', 'project', 'source', 'entries']) ||
    doc.version !== 1 ||
    doc.project !== scope.project ||
    doc.source !== scope.source ||
    !Array.isArray(doc.entries)
  )
    throw Error('Invalid result document')
  const seen = new Set<string>()
  for (const e of doc.entries) {
    if (
      !exact(e, ['id', 'day']) ||
      typeof e.id !== 'string' ||
      !/^[0-9a-f]{64}$/.test(e.id) ||
      !dayOK(e.day) ||
      seen.has(e.id)
    )
      throw Error('Invalid result row')
    seen.add(e.id)
  }
  return doc as unknown as DocumentV1
}

export async function resultsOf(
  scope: Scope,
  records: readonly Row[],
  secret: Uint8Array,
): Promise<DocumentV1> {
  validate(scope)
  if (!(secret instanceof Uint8Array) || secret.length !== 32 || !Array.isArray(records))
    throw Error('Invalid result input')
  const { project, source } = scope
  const byId = new Map<string, string>()
  for (const { id, day } of records) {
    if (typeof id !== 'string' || !id || !dayOK(day) || (byId.has(id) && byId.get(id) !== day))
      throw Error('Invalid source row')
    byId.set(id, day)
  }
  const key = await crypto.subtle.importKey(
    'raw',
    new Uint8Array(secret),
    { name: 'HMAC', hash: 'SHA-256' },
    false,
    ['sign'],
  )
  const enc = new TextEncoder()
  const entries = await Promise.all(
    [...byId].map(async ([original, day]) => {
      // Keep the exact v1 input order and byte encoding. Original IDs may contain private titles.
      const bytes = await crypto.subtle.sign(
        'HMAC',
        key,
        enc.encode(JSON.stringify([1, project, source, original])),
      )
      const id = Array.from(new Uint8Array(bytes), (b) => b.toString(16).padStart(2, '0')).join('')
      return { id, day }
    }),
  )
  entries.sort((a, b) => (a.id < b.id ? -1 : a.id > b.id ? 1 : 0))
  return { version: 1, project, source, entries }
}

function checked(remote: Remote | null, scope: Scope, min: number) {
  if (
    !remote ||
    !Number.isSafeInteger(remote.revision) ||
    remote.revision < 1 ||
    !Number.isSafeInteger(min) ||
    remote.revision < min
  )
    throw Error('Missing or stale results')
  return checkResults(remote.value, scope)
}

// Always reread both sides after a conflicting write. Only initial pairing can create a space.
export async function publishResults<T extends { doc: DocumentV1 }>(
  client: Client,
  scope: Scope,
  getCurrent: () => Promise<T>,
  conflict: (e: unknown) => boolean,
): Promise<T> {
  for (let attempt = 1; ; attempt++) {
    const remote = await client.pull()
    if (!remote) throw Error('Missing results')
    const previous = checked(remote, scope, 0)
    const current = await getCurrent()
    const doc = checkResults(current.doc, scope)
    if (JSON.stringify(doc) === JSON.stringify(previous)) return current
    try {
      await client.push(doc, remote.revision)
      return current
    } catch (e) {
      if (attempt >= 3 || !conflict(e)) throw e
    }
  }
}

const reserved = 'koma:v1:'
export const isImported = (e: Entry) => e.id.startsWith(reserved)
export const manual = (e: Entry) => !e.seed && !isImported(e)

export function createResults({ project, source }: Scope) {
  const scope = Object.freeze({ project, source })
  validate(scope)
  const prefix = reserved + project + ':' + source + ':'
  const owns = (e: Entry) => e.subject === project && e.id.startsWith(prefix)
  const received = (remote: Remote | null, minRevision = 0) => checked(remote, scope, minRevision).entries
  function overlap(book: Book, incoming: readonly Row[]): Day[] {
    const days = new Map<string, Day>()
    for (const { day } of incoming) {
      if (!days.has(day)) days.set(day, { day, count: 0, own: [] })
      days.get(day)!.count++
    }
    for (const e of book.entries) if (e.subject === project && manual(e)) days.get(e.day)?.own.push(e)
    return [...days.values()].sort((a, b) => a.day.localeCompare(b.day))
  }
  function replace<B extends Book>(
    book: B,
    remote: Remote | null,
    minRevision = 0,
    remove: ReadonlySet<string> = new Set(),
  ): B {
    if (book.example) throw Error('Demo books cannot be linked')
    const rows = received(remote, minRevision)
    const own = book.entries.filter((e) => !owns(e))
    if (own.some((e) => e.id.startsWith(prefix))) throw Error('Reserved result ID collision')
    if (remove.size) {
      let matches = 0
      for (const day of overlap(book, rows)) {
        const n = day.own.filter((e) => remove.has(e.id)).length
        if (n > day.count) throw new ResultError('取り消す手入力は、同じ日の受信数までにしてください。')
        matches += n
      }
      if (matches !== remove.size || own.filter((e) => remove.has(e.id)).length !== matches)
        throw new ResultError('重複候補が変わりました。')
    }
    // Noon JST satisfies the existing book schema. It is not an actual practice time.
    const incoming = rows.map(({ id, day }) => ({
      id: prefix + id,
      subject: project,
      day,
      at: Date.parse(day + 'T12:00:00+09:00'),
    }))
    // A second source polling the same book must not keep moving its rows to the end.
    if (!remove.size) {
      const previous = book.entries.filter(owns)
      if (
        previous.length === incoming.length &&
        previous.every(
          (e, i) => e.id === incoming[i].id && e.day === incoming[i].day && e.at === incoming[i].at,
        )
      )
        return book
    }
    return { ...book, entries: [...own.filter((e) => !remove.has(e.id)), ...incoming] }
  }
  const head = '#koma=v1.' + project + '.'
  function invitation(hash: string, isValid: (key: string) => boolean) {
    if (!hash.startsWith(head)) return null
    const key = hash.slice(head.length)
    return /^[A-Za-z0-9_-]{43}$/.test(key) && isValid(key) ? key : null
  }
  function invite(parent: string, key: string) {
    const u = new URL(parent)
    if (
      u.protocol !== 'https:' ||
      u.username ||
      u.password ||
      u.search ||
      u.hash ||
      !/^[A-Za-z0-9_-]{43}$/.test(key)
    )
      throw Error('Invalid result invitation')
    u.hash = head + key
    return u.href
  }
  return Object.freeze({
    scope,
    app: 'koma-results-' + project,
    owns,
    received,
    overlap,
    replace,
    invitation,
    invite,
  })
}
export type Results = ReturnType<typeof createResults>
