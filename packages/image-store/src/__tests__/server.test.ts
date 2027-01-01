
import { describe, expect, it } from 'vitest'
import { handleImages, isImageRequestPath, MAX_IMAGE_BYTES, readBodyUpTo, type ImageBucket, type ImageStoreOptions } from '../index'

function fakeBucket() {
  const store = new Map<string, { data: ArrayBuffer; type?: string }>()
  const bucket: ImageBucket = {
    async put(key, value, options) {
      store.set(key, { data: value, type: options?.httpMetadata?.contentType })
    },
    async get(key) {
      const v = store.get(key)
      if (!v) return null
      return { body: new Response(v.data).body!, httpMetadata: { contentType: v.type }, size: v.data.byteLength }
    },
  }
  return { bucket, store }
}

const env = (bucket: ImageBucket, more: Partial<ImageStoreOptions> = {}): ImageStoreOptions => ({ bucket, token: 'secret-words', ...more })
const put = (body: BodyInit, type: string, token = 'secret-words') =>
  new Request('https://app.example/api/images', {
    method: 'PUT',
    headers: { authorization: `Bearer ${token}`, 'content-type': type },
    body,
  })
/** 少しずつ流れてくる本文（Content-Length なし）。どこまで読まれたかを数える */
function streamOf(total: number, chunk = 65536) {
  const s = { pulled: 0, cancelled: false, body: null as unknown as ReadableStream<Uint8Array> }
  s.body = new ReadableStream<Uint8Array>(
    {
      pull(controller) {
        if (s.pulled >= total) return controller.close()
        const n = Math.min(chunk, total - s.pulled)
        s.pulled += n
        controller.enqueue(new Uint8Array(n).fill(7))
      },
      cancel() {
        s.cancelled = true
      },
    },
    { highWaterMark: 0 },
  )
  return s
}
/** 本文を少しずつ送る PUT（Content-Length は、付けたいときだけ） */
const putStream = (body: ReadableStream<Uint8Array>, headers: Record<string, string> = {}) =>
  new Request('https://app.example/api/images', {
    method: 'PUT',
    headers: { authorization: 'Bearer secret-words', 'content-type': 'image/jpeg', ...headers },
    body,
    duplex: 'half',
  } as RequestInit)
const get = (path: string, token?: string) =>
  new Request(`https://app.example${path}`, { headers: token ? { authorization: `Bearer ${token}` } : {} })

describe('画像の置き場', () => {
  it('合言葉があれば置けて、合言葉を付ければ読める', async () => {
    const { bucket } = fakeBucket()
    const res = await handleImages(put(new Uint8Array([1, 2, 3]), 'image/webp'), env(bucket))
    expect(res.status).toBe(201)
    const { url } = (await res.json()) as { url: string }
    expect(url).toMatch(/^\/images\/[0-9a-f-]{36}\.webp$/)

    const ok = await handleImages(get(url, 'secret-words'), env(bucket))
    expect(ok.status).toBe(200)
    expect(ok.headers.get('content-type')).toBe('image/webp')
    expect(ok.headers.get('cache-control')).toContain('no-store')
    expect(new Uint8Array(await ok.arrayBuffer())).toEqual(new Uint8Array([1, 2, 3]))
  })

  it('合言葉が無い・違うと、置くことも読むこともできない', async () => {
    const { bucket, store } = fakeBucket()
    expect((await handleImages(put(new Uint8Array([1]), 'image/png', 'wrong'), env(bucket))).status).toBe(401)
    expect(store.size).toBe(0)
    const { url } = (await (await handleImages(put(new Uint8Array([1]), 'image/png'), env(bucket))).json()) as { url: string }
    expect((await handleImages(get(url), env(bucket))).status).toBe(401)
    expect((await handleImages(get(url, 'wrong'), env(bucket))).status).toBe(401)
  })

  it('画像以外・大きすぎるもの・変な名前は断る', async () => {
    const { bucket } = fakeBucket()
    expect((await handleImages(put('<svg/>', 'image/svg+xml'), env(bucket))).status).toBe(415)
    expect((await handleImages(put(new Uint8Array(10 * 1024 * 1024 + 1), 'image/jpeg'), env(bucket))).status).toBe(413)
    expect((await handleImages(get('/images/../secret.txt', 'secret-words'), env(bucket))).status).toBe(404)
    expect((await handleImages(get('/images/not-a-uuid.png', 'secret-words'), env(bucket))).status).toBe(404)
  })

  it('Content-Length の無い、10MB より大きい本文は、読み切らずに 413（置き場にも置かない）', async () => {
    const { bucket, store } = fakeBucket()
    const src = streamOf(200 * 1024 * 1024)
    const res = await handleImages(putStream(src.body), env(bucket))
    expect(res.status).toBe(413)
    // 200MB のうち、10MB を超えるところまでしか読んでいない
    expect(src.pulled).toBeGreaterThan(MAX_IMAGE_BYTES)
    expect(src.pulled).toBeLessThanOrEqual(MAX_IMAGE_BYTES + 2 * 65536)
    expect(src.cancelled).toBe(true)
    expect(store.size).toBe(0)
  })

  it('本当より小さい Content-Length を付けても同じ。Content-Length が 10MB より大きければ、読む前に断る', async () => {
    const { bucket, store } = fakeBucket()
    const lying = streamOf(200 * 1024 * 1024)
    expect((await handleImages(putStream(lying.body, { 'content-length': '100' }), env(bucket))).status).toBe(413)
    expect(lying.pulled).toBeLessThanOrEqual(MAX_IMAGE_BYTES + 2 * 65536)

    const declared = streamOf(200 * 1024 * 1024)
    expect((await handleImages(putStream(declared.body, { 'content-length': String(MAX_IMAGE_BYTES + 1) }), env(bucket))).status).toBe(413)
    expect(declared.pulled).toBe(0)
    expect(store.size).toBe(0)
  })

  it('少しずつ届く画像も、10MB までなら、つないで置ける（空なら 400）', async () => {
    const { bucket, store } = fakeBucket()
    const res = await handleImages(putStream(streamOf(MAX_IMAGE_BYTES, 1000003).body), env(bucket))
    expect(res.status).toBe(201)
    const [saved] = [...store.values()]
    expect(saved.data.byteLength).toBe(MAX_IMAGE_BYTES)
    expect(new Uint8Array(saved.data).every((b) => b === 7)).toBe(true)
    expect((await handleImages(putStream(streamOf(0).body), env(bucket))).status).toBe(400)
    expect(store.size).toBe(1)
  })

  it('readBodyUpTo: 上限ちょうどは読み、1 バイトでも超えたら null。本文なしは空', async () => {
    const req = (n: number) => putStream(streamOf(n, 3).body)
    expect(new Uint8Array((await readBodyUpTo(req(10), 10))!)).toEqual(new Uint8Array(10).fill(7))
    expect(await readBodyUpTo(req(11), 10)).toBeNull()
    expect((await readBodyUpTo(new Request('https://app.example/api/images', { method: 'PUT' }), 10))!.byteLength).toBe(0)
  })

  it('置き場や合言葉が設定されていなければ 503', async () => {
    expect((await handleImages(put(new Uint8Array([1]), 'image/png'), { bucket: undefined, token: undefined })).status).toBe(503)
  })

  it('窓口の場所・上限・種類・文言を変えられる', async () => {
    const { bucket } = fakeBucket()
    const opts = env(bucket, { uploadPath: '/api/photos', readPrefix: '/photos/', maxBytes: 4, types: { 'image/gif': 'gif' }, messages: { unauthorized: '合言葉が違います（設定 → 画像）' } })
    const req = (path: string, body: BodyInit, type: string, token = 'secret-words') =>
      new Request(`https://app.example${path}`, { method: 'PUT', headers: { authorization: `Bearer ${token}`, 'content-type': type }, body })
    const res = await handleImages(req('/api/photos', new Uint8Array([1, 2]), 'image/gif'), opts)
    expect(res.status).toBe(201)
    const { url } = (await res.json()) as { url: string }
    expect(url).toMatch(/^\/photos\/[0-9a-f-]{36}\.gif$/)
    expect((await handleImages(get(url, 'secret-words'), opts)).status).toBe(200)
    expect((await handleImages(req('/api/photos', new Uint8Array(5), 'image/gif'), opts)).status).toBe(413)
    expect((await handleImages(req('/api/photos', new Uint8Array(1), 'image/png'), opts)).status).toBe(415)
    const denied = await handleImages(req('/api/photos', new Uint8Array(1), 'image/gif', 'x'), opts)
    expect(await denied.json()).toEqual({ error: '合言葉が違います（設定 → 画像）' })
    expect(isImageRequestPath('/photos/a', opts)).toBe(true)
    expect(isImageRequestPath('/api/photos', opts)).toBe(true)
    expect(isImageRequestPath('/images/a')).toBe(true)
    expect(isImageRequestPath('/api/title')).toBe(false)
  })

  it('読むのは GET だけ・置くのは PUT か POST だけ・ほかの場所は 404', async () => {
    const { bucket } = fakeBucket()
    const r = (method: string, path: string) => new Request(`https://app.example${path}`, { method, headers: { authorization: 'Bearer secret-words' } })
    expect((await handleImages(r('DELETE', '/images/00000000-0000-0000-0000-000000000000.png'), env(bucket))).status).toBe(405)
    expect((await handleImages(r('GET', '/api/images'), env(bucket))).status).toBe(405)
    expect((await handleImages(r('GET', '/images/00000000-0000-0000-0000-000000000000.png'), env(bucket))).status).toBe(404)
    expect((await handleImages(r('GET', '/other'), env(bucket))).status).toBe(404)
  })
})
