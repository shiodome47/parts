// @vitest-environment node
import { describe, it, expect } from 'vitest'
import { createKoma, extraCapacity, swapChoices, type Config, type State, type Action } from './core.js'
const start = '2028-02-28',
  end = '2028-03-07',
  tomorrow = '2028-02-29'
const base: Config = {
  start,
  end,
  daily: 2,
  capacity: 3,
  reserveDays: 1,
  subjects: [
    { id: 'a', title: '絵', weeks: [7, 1] },
    { id: 'b', title: '歌', weeks: [7, 1] },
  ],
}
const k = createKoma(base)
const empty: State = { entries: [] }
const act = (a: Action, s = empty, day = start) => k.apply(s, day, a)
const check = (key: string, s = empty) => act({ type: 'check', key }, s)
const first = k.plan(empty, start).checklist[0]

describe('設定と日付', () => {
  it.each([
    { start: '2027-02-29' },
    { start: end, end: start },
    { end: '2030-03-07' },
    { capacity: 1 },
    { daily: 0 },
    { minutes: NaN },
    { reserveDays: 9 },
    { subjects: [] },
    { subjects: [base.subjects[0], base.subjects[0]] },
    { subjects: [{ id: 'a', title: 'A', total: 2, steps: [[1, 'first']] }] },
    { subjects: [{ id: 'a', title: 'A', weeks: [2] }] },
    { subjects: [base.subjects[0], { id: 'b', title: 'B', total: 2 }] },
    { overrides: { [end]: { daily: 1 } } },
    { fixed: { day: start, after: 0, tasks: ['a', 'b', 'c'], subject: 'b' } },
  ])('不正な設定を弾く %j', (config) =>
    expect(() => createKoma({ ...base, ...config } as Config)).toThrow(RangeError),
  )
  it('年末からの週、予備、休み、月をまたぐ', () => {
    const p = createKoma({
      start: '2027-12-31',
      end: '2028-01-11',
      daily: 2,
      reserveDays: 2,
      overrides: { '2028-01-01': { daily: 0 } },
      subjects: [
        { id: 'a', title: '絵', total: 10 },
        { id: 'b', title: '歌', total: 8 },
      ],
    })
    expect(p.periods).toEqual([
      { start: '2027-12-31', end: '2028-01-06' },
      { start: '2028-01-07', end: '2028-01-09' },
    ])
    const f = p.forecast(empty, '2027-12-01')
    expect(f.days.size).toBe(12)
    expect(f.days.get('2028-01-01')?.items).toHaveLength(0)
    expect(f.remaining).toBe(0)
    expect(p.plan(empty, '2028-01-12').capacity).toBe(0)
    expect(p.plan(empty, '2027-12-30').checklist).toEqual([])
    expect(() => p.plan(empty, '2027-02-30')).toThrow()
  })
  it('設定を使い回しても独立', () => {
    const config = structuredClone(base)
    const planner = createKoma(config)
    config.subjects[0].title = '変更'
    expect(planner.plan(empty, start).rows[0].title).toBe('絵')
  })
})
describe('実績と予定', () => {
  it('チェック順・二重送信・メモ・取り消し・古い画面からの送信', () => {
    const last = k.plan(empty, start).checklist[1]
    const s = check(last.key)
    expect(check(last.key, s)).toBe(s)
    expect(k.plan(s, start).checklist[0].key).toBe(first.key)
    expect(act({ type: 'swap', key: last.key, to: 'a' }, s)).toBe(s)
    expect(act({ type: 'check', key: first.key }, s, tomorrow)).toBe(s)
    const noted = act({ type: 'memo', id: last.key, memo: '発声を2周' }, s)
    expect(k.forecast(noted, start).days.get(start)?.items[1].entry?.memo).toBe('発声を2周')
    expect(act({ type: 'undo', id: last.key }, noted)).toEqual(empty)
    expect(s.entries[0].memo).toBeUndefined()
  })
  it('重複・未知の項目・未来・期間外を除外し、超過は他の項目に充当しない', () => {
    const s = check(first.key)
    const item = s.entries[0]
    const entries = [
      item,
      item,
      { ...item, id: 'x', subject: 'c' },
      { ...item, id: 'y', day: tomorrow },
      { ...item, id: 'z', day: '2028-02-27' },
    ]
    expect(k.plan({ entries }, start).done).toBe(1)
    const p = k.plan({ entries: Array.from({ length: 12 }, (_, i) => ({ ...item, id: String(i) })) }, start)
    expect([p.done, p.count, p.remaining]).toEqual([8, 12, 8])
  })
  it('入替が後日の配分に反映され、実績が古い入替に優先する', () => {
    const s = act({ type: 'swap', key: first.key, to: 'b' })
    const swapped = k.plan(s, start).checklist[0]
    expect(s.entries).toEqual([])
    expect(swapped.key).toBe(first.key + ':b')
    const done = check(swapped.key, s)
    for (const data of [s, done]) {
      const f = k.forecast(data, start)
      expect(f.days.get(start)?.changes.map((x) => x.delta)).toEqual([-1, 1])
      expect(f.days.get(tomorrow)?.changes.map((x) => x.delta)).toEqual([1, -1])
      expect(f.remaining).toBe(0)
    }
    expect(k.plan({ entries: done.entries }, start).checklist[0].entry?.subject).toBe('b')
    expect(act({ type: 'swap', key: swapped.key, to: 'a' }, s).swaps).toEqual([])
  })
  it('追加済み2コマが通常の予定を奪わず、夜に整理し忘れても翌日は同じ', () => {
    const a = { type: 'add', count: 2, subject: 'a', batchId: 'd1', completed: true } as const
    const s = act(a)
    expect(act(a, s)).toBe(s)
    const p = k.plan(s, start)
    expect([p.count, p.dailyGoal, p.checklist.length]).toEqual([2, 2, 4])
    const t = act({ type: 'organize', changes: [{ key: first.key, defer: true }] }, s)
    expect(k.plan(t, start).deferred).toHaveLength(1)
    expect(k.plan(t, tomorrow)).toEqual(k.plan(s, tomorrow))
    expect(k.plan(t, start).entries).toEqual(k.plan(s, start).entries)
    const incoming = { ...t, entries: check(first.key, s).entries }
    expect(k.plan(incoming, start).deferred).toHaveLength(0)
    expect(k.plan(act({ type: 'organize', changes: [{ key: first.key, defer: false }] }, t), start)).toEqual(
      p,
    )
  })
  it('追加の予約は翌日実績に混入しない、上限と不正な数を検証', () => {
    const add = { type: 'add', count: 2, subject: 'a', batchId: 'two' } as const
    const s = act(add)
    const p = k.plan(s, start)
    expect(extraCapacity(p, p.rows[0])).toBe(5)
    expect(k.plan(s, tomorrow)).toEqual(k.plan(empty, tomorrow))
    for (const count of [0, -1, 1.5, 8, NaN]) expect(act({ ...add, count })).toBe(empty)
  })
  it('週を越えた入替で各週と全体の合計を保持', () => {
    const planner = createKoma({
      ...base,
      subjects: [
        { id: 'a', title: 'a', weeks: [14, 0] },
        { id: 'b', title: 'b', weeks: [0, 2] },
      ],
    })
    const s = planner.apply(empty, start, { type: 'swap', key: first.key, to: 'b' })
    expect(planner.plan(s, start).rows.map((r) => r.weeks)).toEqual([
      [13, 1],
      [1, 1],
    ])
    expect(planner.plan(s, tomorrow).rows.map((r) => r.weeks)).toEqual([
      [14, 0],
      [0, 2],
    ])
    expect(planner.forecast(s, start).remaining).toBe(0)
  })
  it('予備を複数使う場合も、表示順にチェックした結果と予測が一致', () => {
    const planner = createKoma({ ...base, capacity: 5 })
    let s = empty
    const f = planner.forecast(s, tomorrow)
    expect(f.days.get(tomorrow)?.items.length).toBe(4)
    for (const [day, d] of f.days) {
      for (const i of d.items) {
        const p = planner.plan(s, day)
        const slot = p.checklist.find((x) => !x.entry)!
        expect(slot.row.id).toBe(i.row.id)
        s = planner.apply(s, day, { type: 'check', key: slot.key })
      }
    }
    expect(s.entries.length).toBe(planner.goal)
    expect(f.done).toBe(0)
    expect(f.remaining).toBe(0)
    expect(planner.forecast(empty, end).remaining).toBe(11)
  })
  it('連続練習を予約。準備が遅れても、実施後は準備の続きから', () => {
    const planner = createKoma({
      ...base,
      subjects: [
        {
          id: 'a',
          title: '絵',
          weeks: [7, 1],
          steps: [
            [3, '準備'],
            [2, '本番'],
            [3, '復習'],
          ],
        },
        base.subjects[1],
      ],
      fixed: { subject: 'a', day: tomorrow, after: 3, tasks: ['前半', '後半'] },
    })
    let s = empty
    const p = planner.plan(s, tomorrow)
    expect(p.checklist.map((x) => x.task)).toEqual(['前半', '後半'])
    expect(swapChoices(p, p.checklist[0])).toHaveLength(0)
    for (const slot of p.checklist) s = planner.apply(s, tomorrow, { type: 'check', key: slot.key })
    expect(planner.plan(s, '2028-03-01').rows[0].step?.[1]).toBe('準備')
  })
  it('異なる日数と配分で、実績と予測が全項目で一致する', () => {
    for (let n = 1; n <= 32; n++) {
      const subjects = Array.from({ length: 5 }, (_, i) => ({
        id: String(i),
        title: 'テスト' + i,
        total: 1 + ((i * n) % 9),
      }))
      const planner = createKoma({ ...base, daily: (n % 4) + 1, capacity: 5, subjects })
      const s = planner.apply(empty, start, {
        type: 'add',
        batchId: 'dev',
        subject: '2',
        count: 1,
        completed: true,
      })
      const frozen = structuredClone(s)
      const f = planner.forecast(s, start)
      const items = [...f.days.values()].flatMap((d) => d.items)
      expect(items.length + f.remaining).toBe(planner.goal)
      for (const m of subjects)
        expect(items.filter((i) => i.row.id === m.id).length).toBeLessThanOrEqual(m.total)
      expect(s).toEqual(frozen)
    }
  })
})
it('配分の軽い週に使わなかった枠を遅れにしない', () => {
  const planner = createKoma({ ...base, subjects: [{ id: 'a', title: '絵', weeks: [1, 2] }] })
  const result = planner.plan({ entries: [{ day: start, id: 'old', subject: 'a' }] }, '2028-03-06')
  expect(result.catchUp).toBe(false)
  expect(result.target).toBe(2)
})
