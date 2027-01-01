import { afterEach, expect, it, vi } from 'vitest'
import {
  createResults,
  createSender,
  resultsOf,
  manual,
  checkResults,
  publishResults,
  type SenderLink,
  type Remote,
  type Book,
  type Row,
  type Client,
} from '../src/index.js'

const en = createResults({ project: 'en', source: 'eigo-hideout' })
const yoga = createResults({ project: 'yoga', source: 'yoga-demo' })
const key = new Uint8Array(32)
const day = '2027-01-03'
const practice = { id: 'demo-練習', day, note: 'private' }
const entry = { id: 'manual', day, subject: 'en', at: 3 }
const snapshot = async (results = en, records: Row[] = [practice], revision = 1) => ({
  revision,
  value: await resultsOf(results.scope, records, key),
})
afterEach(() => {
  vi.unstubAllGlobals()
})

it('keeps v1 ids and discloses only id/day, even if the day changes', async () => {
  const { value } = await snapshot(en, [practice, practice])
  const id = '4d8955b8d26c84837fe4d7438e7ed41e6108e3683a919411d44668f58205a388'
  expect(value.entries).toEqual([{ id, day }])
  expect((await snapshot(en, [{ ...practice, day: '2027-01-04' }])).value.entries[0].id).toBe(id)
  expect((await snapshot(yoga)).value.entries[0].id).not.toBe(id)
  await expect(snapshot(en, [practice, { ...practice, day: '2027-01-04' }])).rejects.toThrow()
  await expect(resultsOf(en.scope, [practice], new Uint8Array(3))).rejects.toThrow()
})

it('rejects malformed, stale and cross-project responses instead of reading zero', async () => {
  const { value } = await snapshot(),
    row = value.entries[0]
  for (const bad of [
    null,
    {},
    { ...value, extra: true },
    { ...value, version: 2 },
    { ...value, project: 'yoga' },
    { ...value, source: 'wrong' },
    ...[
      [row, row],
      [{ ...row, memo: 'secret' }],
      [{ ...row, id: practice.id }],
      [{ ...row, day: '2027-02-29' }],
    ].map((entries) => ({ ...value, entries })),
  ])
    expect(() => checkResults(bad, en.scope)).toThrow()
  for (const remote of [
    null,
    { revision: 0, value },
    { revision: 1, value },
    { revision: 3.1, value },
    await snapshot(yoga),
  ])
    expect(() => en.replace({ entries: [] }, remote, 2)).toThrow()
  expect(() => en.replace({ entries: [], example: true }, { revision: 1, value })).toThrow()
})

it('keeps the same link format and binds it to a configured source', () => {
  const fake = 'a'.repeat(43),
    base = 'https://example.test/'
  const url = en.invite(base, fake)
  expect(url).toBe(base + '#koma=v1.en.' + fake)
  const hash = new URL(url).hash
  expect(en.invitation(hash, () => true)).toBe(fake)
  expect(yoga.invitation(hash, () => true)).toBeNull()
  expect(en.invitation(hash, () => false)).toBeNull()
  expect(en.invitation(hash + '#', () => true)).toBeNull()
  expect(() => en.invite('http://example.test/', fake)).toThrow()
  expect(() => createResults({ project: 'a:b', source: 'c' })).toThrow()
})

it('one source can only replace its own rows, even after another source updates', async () => {
  const a = await snapshot(),
    b = await snapshot(yoga),
    empty = await snapshot(en, [], 2)
  const book: Book = { entries: [entry] }
  const both = yoga.replace(en.replace(book, a), b)
  expect(both.entries.map((e) => e.subject)).toEqual(['en', 'en', 'yoga'])
  expect(both.entries.filter(manual)).toEqual([entry])
  expect(en.replace(both, a)).toBe(both)
  expect(en.replace(both, empty)).toEqual(yoga.replace(book, b))
  expect(yoga.replace(both, await snapshot(yoga, [], 2))).toEqual(en.replace(book, a))
  expect(en.overlap(both, a.value.entries)[0].own).toEqual([entry])
  expect(en.replace(both, a, 1, new Set(['manual'])).entries).toHaveLength(2)
  expect(() => en.replace(both, a, 1, new Set([both.entries[2].id]))).toThrow()
  expect(book.entries).toEqual([entry])
})
it('does not treat another source in the same project as a manual duplicate', async () => {
  const second = createResults({ project: 'en', source: 'other' })
  const book = second.replace({ entries: [] }, await snapshot(second))
  const remote = await snapshot()
  expect(en.replace(book, remote).entries).toHaveLength(2)
  expect(en.overlap(book, remote.value.entries)[0].own).toHaveLength(0)
})

it('rereads the source after CAS conflicts, retries at most three times, never recreates a missing space', async () => {
  const initial = await snapshot(en, []),
    updated = await snapshot()
  let remote: Remote | null = initial
  const push = vi.fn(async () => {
    throw Error('conflict')
  })
  const client = { pull: async () => remote, push }
  const current = vi.fn(async () => ({ doc: updated.value }))
  const publish = () => publishResults(client, en.scope, current, () => true)
  await expect(publish()).rejects.toThrow('conflict')
  expect(push).toHaveBeenCalledTimes(3)
  expect(current).toHaveBeenCalledTimes(3)
  remote = updated
  await publish()
  remote = null
  await expect(publish()).rejects.toThrow()
  expect(push).toHaveBeenCalledTimes(3)
})

it('after a lost PUT response and undo, reconciles a valid empty set on restart', async () => {
  vi.stubGlobal('navigator', { onLine: true })
  let link: SenderLink | undefined
  let remote: Remote | null = null,
    records: Row[] = []
  let fail = false
  const push = vi.fn(async (value: unknown, revision: number | null) => {
    expect(revision).toBe(remote?.revision ?? null)
    remote = { value, revision: (revision ?? 0) + 1 }
    if (fail) throw Error('lost response')
  })
  const client: Client = { pull: async () => remote, push }
  const create = () =>
    createSender({
      results: en,
      parent: 'https://example.test/',
      lockName: 'test',
      load: async () => link,
      save: async (l) => {
        link = l
      },
      clear: async () => {
        link = undefined
      },
      prepare: async () => ({ key: 'x'.repeat(43), seed: 'synthetic', group: null }),
      client: () => client,
      decodeSeed: () => key,
      isConflict: () => false,
      source: async () => ({ records, revision: null }),
    })
  const sender = create()
  expect(await sender.connect()).toBe(true)
  records = [practice]
  fail = true
  expect(await sender.send()).toBe(false)
  expect(link?.sent).toBeNull()
  records = []
  fail = false
  const restarted = create()
  expect(await restarted.send()).toBe(true)
  expect(en.received(await client.pull())).toEqual([])
  await Promise.all([restarted.send(), restarted.send()])
  expect(push).toHaveBeenCalledTimes(3)
  expect(restarted.getState().count).toBe(0)
  await restarted.detach()
  expect(link).toBeUndefined()
})
