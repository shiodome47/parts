import { expect, it, vi } from 'vitest'
import { dayPlan, readPlan, jstDay, publishPlan, planApp } from '../src/plan.js'
const day = '2027-01-02'
const plan = dayPlan('en', day, 5, 7)
it('projects the shared counts only, including rest and a cleared plan', () => {
  expect(jstDay(Date.parse('2027-01-01T15:00:00Z'))).toBe(day)
  for (const project of ['en', 'abacus', 'sign', 'yoga']) {
    expect(planApp(project)).toBe('koma-plan-' + project)
    for (const count of [null, 0, 5]) {
      const value = dayPlan(project, day, count)
      expect(readPlan({ revision: 1, value }, project).planned).toBe(count)
    }
  }
  expect(() => planApp('other')).toThrow()
  for (const value of [
    { ...plan, memo: 'x' },
    { ...plan, goal: null },
    { ...plan, day: '2027-02-29' },
    { ...plan, project: 'yoga' },
    { ...plan, planned: -1 },
  ])
    expect(() => readPlan({ revision: 1, value }, 'en')).toThrow()
})
it('rechecks on conflict and never overwrites a newer day', async () => {
  const verify = vi.fn(async () => {})
  const source = async () => ({ plan, verify })
  const push = vi.fn().mockRejectedValueOnce(Error('changed')).mockResolvedValueOnce(undefined)
  const client = { pull: async () => ({ revision: 3, value: dayPlan('en', day, 3) }), push }
  await publishPlan(client, 'en', source, () => true)
  expect(verify).toHaveBeenCalledTimes(2)
  expect(push).toHaveBeenCalledWith(plan, 3)
  client.pull = async () => ({ revision: 4, value: plan })
  await publishPlan(client, 'en', source, () => false)
  client.pull = async () => ({ revision: 5, value: dayPlan('en', '2027-01-03', 1) })
  await expect(publishPlan(client, 'en', source, () => false)).rejects.toThrow()
  expect(push).toHaveBeenCalledTimes(2)
})
