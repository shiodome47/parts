import { describe, expect, it, vi } from 'vitest'

vi.mock('node:dns', () => ({
  lookup: (host: string, _opts: unknown, cb: (err: Error | null, list: { address: string; family: number }[]) => void) => {
    const table: Record<string, { address: string; family: number }[]> = {
      'good.example': [{ address: '93.184.216.34', family: 4 }],
      'evil.example': [{ address: '93.184.216.34', family: 4 }, { address: '10.0.0.5', family: 4 }],
      'meta.example': [{ address: '::ffff:169.254.169.254', family: 6 }],
    }
    const list = table[host]
    if (!list) return cb(Object.assign(new Error('ENOTFOUND'), { code: 'ENOTFOUND' }), [])
    cb(null, list)
  },
}))

const { safeLookup, handleTitle, checkTargetUrl } = await import('../node')

const look = (host: string, all = false) =>
  new Promise<{ err: NodeJS.ErrnoException | null; address: unknown; family?: number }>((resolve) =>
    safeLookup(host, { all }, (err, address, family) => resolve({ err, address, family })),
  )

describe('Node: 名前解決した IP を検査する', () => {
  it('ふつうの IP だけなら通す', async () => {
    expect(await look('good.example')).toEqual({ err: null, address: '93.184.216.34', family: 4 })
    expect((await look('good.example', true)).address).toEqual([{ address: '93.184.216.34', family: 4 }])
  })
  it('内部の IP が 1 つでも混じっていれば断る', async () => {
    expect((await look('evil.example')).err?.code).toBe('EBLOCKED')
    expect((await look('meta.example')).err?.code).toBe('EBLOCKED')
  })
  it('名前解決の失敗はそのまま返す', async () => {
    expect((await look('none.example')).err?.code).toBe('ENOTFOUND')
  })
  it('ほかの関数も、この入口から使える', async () => {
    expect(checkTargetUrl('http://127.0.0.1/')).toBeNull()
    const res = await handleTitle(new Request('https://app.example/api/title?url=http%3A%2F%2Flocalhost%2F', { headers: { 'sec-fetch-site': 'same-origin' } }))
    expect(res.status).toBe(400)
  })
})
