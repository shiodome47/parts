import { describe, expect, it, vi } from 'vitest'
import { createImageClient, createImageUrlCache, isStoredImage, loadImage, pastedTitle, shrinkImage, uploadImage } from '../client'

type Call = { url: string; init?: RequestInit }
function fakeFetch(respond: (c: Call) => Response) {
  const calls: Call[] = []
  const f = (async (url: string, init?: RequestInit) => {
    const c = { url: String(url), init }
    calls.push(c)
    return respond(c)
  }) as unknown as typeof fetch
  return { f, calls }
}
const jsonRes = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } })

describe('置く・読む', () => {
  it('合言葉を付けて置き、URL を返す', async () => {
    const { f, calls } = fakeFetch(() => jsonRes({ url: '/images/a.webp' }, 201))
    const blob = new Blob([new Uint8Array([1, 2])], { type: 'image/png' })
    expect(await uploadImage(blob, 'aikotoba', { fetch: f })).toEqual({ url: '/images/a.webp' })
    expect(calls[0].url).toBe('/api/images')
    expect(calls[0].init?.method).toBe('PUT')
    expect((calls[0].init?.headers as Record<string, string>).authorization).toBe('Bearer aikotoba')
    expect((calls[0].init?.headers as Record<string, string>)['content-type']).toBe('image/png')
  })
  it('置けなければ、サーバーの文言で知らせる', async () => {
    const { f } = fakeFetch(() => jsonRes({ error: '10MB までです' }, 413))
    await expect(uploadImage(new Blob(['x'], { type: 'image/png' }), 't', { fetch: f })).rejects.toThrow('10MB までです')
    const { f: f2 } = fakeFetch(() => new Response('oops', { status: 502 }))
    await expect(uploadImage(new Blob(['x'], { type: 'image/png' }), 't', { fetch: f2 })).rejects.toThrow('HTTP 502')
  })
  it('読む: 401・429・404・ほかで、わかる文言にする。文言は差し替えられる', async () => {
    const at = (status: number) => fakeFetch(() => new Response('', { status })).f
    await expect(loadImage('/images/a', 't', { fetch: at(401) })).rejects.toThrow('合言葉が違います')
    await expect(loadImage('/images/a', 't', { fetch: at(401), messages: { unauthorized: '設定 → 画像' } })).rejects.toThrow('設定 → 画像')
    await expect(loadImage('/images/a', 't', { fetch: at(429) })).rejects.toThrow('回数が多すぎます')
    await expect(loadImage('/images/a', 't', { fetch: at(404) })).rejects.toThrow('見つかりません')
    await expect(loadImage('/images/a', 't', { fetch: at(500) })).rejects.toThrow('HTTP 500')
    const { f, calls } = fakeFetch(() => new Response(new Uint8Array([9])))
    expect((await loadImage('/images/a', 'tok', { fetch: f })).size).toBe(1)
    expect(calls[0].init?.cache).toBe('no-store')
  })
  it('縮められない場所（サーバーやテスト）では、そのまま', async () => {
    const blob = new Blob(['x'], { type: 'image/png' })
    expect(await shrinkImage(blob)).toBe(blob)
  })
})

describe('見分け・名前', () => {
  it('同じサイトの /images/ だけを、この置き場の画像とみなす', () => {
    const base = 'https://app.example/shelf'
    expect(isStoredImage('/images/a.webp', '/images/', base)).toBe(true)
    expect(isStoredImage('https://app.example/images/a.webp', '/images/', base)).toBe(true)
    expect(isStoredImage('https://other.example/images/a.webp', '/images/', base)).toBe(false)
    expect(isStoredImage('/photos/a.webp', '/images/', base)).toBe(false)
    expect(isStoredImage('http://[bad', '/images/', base)).toBe(false)
  })
  it('置いた画像の名前', () => {
    expect(pastedTitle(new Date(2026, 10, 17, 9, 5))).toBe('画像（11/17 09:05）')
    expect(pastedTitle(new Date(2026, 10, 17, 22, 10), '写真')).toBe('写真（11/17 22:10）')
  })
})

describe('linkshelf に渡す形', () => {
  it('置く → { url, title }。この置き場の画像は合言葉を付けて読み、ほかは URL のまま', async () => {
    vi.stubGlobal('location', new URL('https://app.example/'))
    try {
      const { f, calls } = fakeFetch((c) => (c.init?.method === 'PUT' ? jsonRes({ url: '/images/x.webp' }, 201) : new Response(new Uint8Array([1]))))
      const client = createImageClient({ token: 'tok', fetch: f, titleOf: () => '貼った画像' })
      expect(client.ready).toBe(true)
      expect(await client.upload(new Blob(['x'], { type: 'image/png' }))).toEqual({ url: '/images/x.webp', title: '貼った画像' })
      expect(await client.load('https://other.example/a.png')).toBe('https://other.example/a.png')
      expect(await client.load('/images/x.webp')).toBeInstanceOf(Blob)
      expect(calls).toHaveLength(2)
    } finally {
      vi.unstubAllGlobals()
    }
  })
  it('合言葉が無ければ、置けない・この置き場の画像は読めない（文言で知らせる）', async () => {
    vi.stubGlobal('location', new URL('https://app.example/'))
    try {
      const client = createImageClient({ token: '', messages: { needToken: '設定 → 画像 で合言葉を入れてください' } })
      expect(client.ready).toBe(false)
      await expect(client.upload(new Blob(['x']))).rejects.toThrow('設定 → 画像')
      await expect(client.load('/images/x.webp')).rejects.toThrow('設定 → 画像')
      expect(await client.load('https://other.example/a.png')).toBe('https://other.example/a.png')
    } finally {
      vi.unstubAllGlobals()
    }
  })
})

describe('表示用の URL を覚えておく', () => {
  it('同じ画像は 1 回だけ読む。失敗したら覚えない。clear で片づける', async () => {
    let made = 0
    URL.createObjectURL = vi.fn(() => `blob:test/${++made}`)
    URL.revokeObjectURL = vi.fn()
    let fail = true
    const load = vi.fn(async (url: string) => {
      if (url.includes('bad') && fail) throw new Error('x')
      return url.startsWith('http') ? url : new Blob(['x'])
    })
    const cache = createImageUrlCache(load)
    expect(await cache.get('/images/a', 't')).toBe('blob:test/1')
    expect(await cache.get('/images/a', 't')).toBe('blob:test/1')
    expect(await cache.get('https://e.com/p.png', 't')).toBe('https://e.com/p.png')
    await expect(cache.get('/images/bad', 't')).rejects.toThrow()
    fail = false
    expect(await cache.get('/images/bad', 't')).toBe('blob:test/2')
    expect(load).toHaveBeenCalledTimes(4)
    cache.clear()
    await new Promise((r) => setTimeout(r, 0))
    expect(URL.revokeObjectURL).toHaveBeenCalledTimes(2)
  })
})
