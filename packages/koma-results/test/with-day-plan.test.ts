import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { createResults, type Remote, type SenderLink, type SenderState } from '../src/index.js'
import { dayPlan, withDayPlan, type DayPlan, type PlanOptions } from '../src/plan.js'

const day = '2027-01-02'
const initial = dayPlan('en', day, 5)
const extra = dayPlan('en', day, 5, 7)
const settled: SenderState = { active: true, busy: false, count: 3 }

// A sender notification starts background work. Flush its promises without
// advancing the simulated clock or waiting for a real network or browser.
const flush = () => vi.advanceTimersByTimeAsync(0)

function setup() {
  const link: SenderLink = { project: 'en', key: 'test', seed: 'test', group: null, sent: 'confirmed' }
  const load = vi.fn<PlanOptions['load']>().mockResolvedValue(link)
  const verifyPlan = vi.fn(async () => {})
  const source = { plan: initial, verifyPlan }
  const planSource = vi.fn(async () => source)
  let remote: Remote | null = null
  const pull = vi.fn(async () => remote)
  async function save(value: DayPlan, revision: number | null) {
    remote = { value, revision: (revision ?? 0) + 1 }
  }
  const push = vi.fn(save)
  function holdNextWrite() {
    let release!: () => void
    const pending = new Promise<void>((resolve) => {
      release = resolve
    })
    push.mockImplementationOnce(async (doc, revision) => {
      await save(doc, revision)
      await pending
    })
    return release
  }
  const client = vi.fn<PlanOptions['client']>(() => ({ pull, push }))

  let state = settled
  let notify: () => void
  function tick(next = settled) {
    state = next
    notify()
    return flush()
  }
  const sender = {
    getState: () => state,
    subscribe(fn: () => void) {
      notify = fn
      return () => {}
    },
    retry: vi.fn(async () => true),
    send: vi.fn(async () => true),
    connect: vi.fn(async () => true),
    detach: vi.fn(async () => true),
    invite: vi.fn(async () => ''),
    watch: vi.fn(() => () => {}),
  }
  const wrapped = withDayPlan(sender, {
    results: createResults({ project: 'en', source: 'eigo-hideout' }),
    lockName: 'test',
    isConflict: () => false,
    load,
    planSource,
    client,
  })
  return { wrapped, tick, sender, link, load, source, planSource, client, pull, push, save, holdNextWrite }
}

describe('withDayPlan', () => {
  beforeEach(() => {
    vi.useFakeTimers()
    vi.setSystemTime(new Date('2027-01-02T14:59:59Z'))
    vi.stubGlobal('navigator', {})
  })

  afterEach(() => {
    vi.useRealTimers()
    vi.unstubAllGlobals()
  })

  it('waits for an active, successful results tick and a confirmed link for this project', async () => {
    const { tick, load, link, planSource, client } = setup()
    await tick({ active: false, busy: false })
    await tick({ ...settled, busy: true })
    await tick({ ...settled, error: 'offline' })
    expect(load).not.toHaveBeenCalled()
    load
      .mockResolvedValueOnce(undefined)
      .mockResolvedValueOnce({ ...link, sent: null })
      .mockResolvedValueOnce({ ...link, project: 'yoga' })
    await tick()
    await tick()
    await tick()
    expect(planSource).not.toHaveBeenCalled()
    expect(client).not.toHaveBeenCalled()
    await tick()
    expect(client).toHaveBeenCalledWith(link.key, 'koma-plan-en', expect.any(AbortSignal))
  })

  it('sends plan-only changes once, keeping the results count and subscribers independent', async () => {
    const { tick, source, pull, push, wrapped, sender } = setup()
    const listener = vi.fn(() => wrapped.getState().plan)
    const unsubscribe = wrapped.subscribe(listener)
    await tick()
    await tick()
    expect(pull).toHaveBeenCalledTimes(1)
    source.plan = extra
    await tick()
    expect(push.mock.calls).toEqual([
      [initial, null],
      [extra, 1],
    ])
    expect(sender.send).not.toHaveBeenCalled()
    expect(wrapped.getState()).toEqual({ ...settled, plan: extra })
    expect(listener).toHaveLastReturnedWith(extra)
    unsubscribe()
    listener.mockClear()
    await tick()
    expect(listener).not.toHaveBeenCalled()
  })

  it('serializes writes under a separate plan lock and queues only the latest change', async () => {
    const request = vi.fn((_name: string, run: () => Promise<void>) => run())
    vi.stubGlobal('navigator', { locks: { request } })
    const { tick, wrapped, source, push, holdNextWrite } = setup()
    const finish = holdNextWrite()
    await tick()
    source.plan = dayPlan('en', day, 5, 6)
    await tick()
    source.plan = extra
    await tick()
    expect(push).toHaveBeenCalledOnce()
    finish()
    await flush()
    expect(request.mock.calls.map(([name]) => name)).toEqual(['test-plan', 'test-plan'])
    expect(push.mock.calls).toEqual([
      [initial, null],
      [extra, 1],
    ])
    expect(wrapped.getState().plan).toEqual(extra)
  })

  it('checks the remote on manual retry even when the local plan has not changed', async () => {
    const { tick, wrapped, pull, push } = setup()
    await tick()
    await wrapped.retry()
    await tick()
    expect(pull).toHaveBeenCalledTimes(2)
    expect(push).toHaveBeenCalledOnce()
  })

  it('blocks an unverified snapshot and clears the plan error after a successful retry', async () => {
    const { source, tick, push, sender, wrapped } = setup()
    source.verifyPlan.mockRejectedValueOnce(Error('stale'))
    await tick()
    expect(push).not.toHaveBeenCalled()
    expect(wrapped.getState()).toEqual({ ...settled, planError: true })
    await wrapped.retry()
    expect(sender.retry).toHaveBeenCalledOnce()
    await tick()
    expect(push.mock.calls).toEqual([[initial, null]])
    expect(wrapped.getState()).toEqual({ ...settled, plan: initial })
  })

  it('reads back a lost PUT response even when the user reverts to the last confirmed plan', async () => {
    const { tick, source, push, wrapped, save } = setup()
    await tick()
    push.mockImplementationOnce(async (doc, revision) => {
      await save(doc, revision)
      throw Error('response lost')
    })
    source.plan = extra
    await tick()
    expect(wrapped.getState().planError).toBe(true)
    source.plan = initial
    await tick()
    expect(push.mock.calls).toEqual([
      [initial, null],
      [extra, 1],
      [initial, 2],
    ])
    expect(wrapped.getState()).toEqual({ ...settled, plan: initial })
  })

  it('rechecks the link immediately before writing', async () => {
    const { tick, link, load, source, push, wrapped } = setup()
    source.verifyPlan.mockImplementationOnce(async () => {
      load.mockResolvedValue({ ...link, key: 'replacement' })
    })
    await tick()
    expect(push).not.toHaveBeenCalled()
    expect(wrapped.getState().planError).toBe(true)
  })

  it('rejects the previous day’s pending write at JST midnight, then sends the new rest day', async () => {
    const { tick, source, push, wrapped } = setup()
    source.verifyPlan.mockImplementationOnce(async () => {
      vi.setSystemTime(new Date('2027-01-02T15:00:00Z'))
    })
    await tick()
    expect(push).not.toHaveBeenCalled()
    expect(wrapped.getState().planError).toBe(true)
    source.plan = dayPlan('en', '2027-01-03', 0)
    await tick()
    expect(push.mock.calls).toEqual([[source.plan, null]])
    expect(wrapped.getState()).toEqual({ ...settled, plan: source.plan })
  })

  it('aborts on detach and ignores a late response', async () => {
    const { tick, client, load, push, wrapped, holdNextWrite } = setup()
    const finish = holdNextWrite()
    await tick()
    expect(push).toHaveBeenCalledOnce()
    const signal = client.mock.calls[0][2]
    expect(signal.aborted).toBe(false)
    load.mockResolvedValue(undefined)
    const detached = { active: false, busy: false }
    await tick(detached)
    expect(signal.aborted).toBe(true)
    finish()
    await flush()
    expect(wrapped.getState()).toEqual(detached)
  })
})
