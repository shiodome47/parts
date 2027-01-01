/**
 * @shiodome47/image-store — 合言葉つきの、非公開の画像の置き場（サーバーの側）。
 *
 * Cloudflare Workers と R2（Cloudflare のファイルの置き場）向け。置き場は「put と get があるもの」なら何でもよい。
 *
 * - 置くのも読むのも「合言葉」（Authorization: Bearer …）が要る。URL を知られても、合言葉が無ければ開けない
 * - 画像の名前は推測できないもの（ランダムな UUID）。既定は JPEG・PNG・WebP だけ、1 枚 10MB まで
 * - 本文は少しずつ読み、上限を超えたところで読むのをやめる（大きな本文をぜんぶメモリに載せない）
 * - 読むときは、ブラウザやほかの場所にキャッシュさせない
 *
 * PUT  /api/images        画像を置く → 201 { url: "/images/<名前>" }
 * GET  /images/<名前>      画像を読む（画面の側が合言葉を付けて読む。'@shiodome47/image-store/client'）
 */

/** 置き場から読んだもの（R2 の R2ObjectBody の、使うところだけ） */
export interface StoredImage {
  body: ReadableStream
  httpMetadata?: { contentType?: string }
  size: number
}

/** 画像の置き場（R2 の R2Bucket の、使うところだけ） */
export interface ImageBucket {
  put(key: string, value: ArrayBuffer, options?: { httpMetadata?: { contentType?: string } }): Promise<unknown>
  get(key: string): Promise<StoredImage | null>
}

export interface ServerMessages {
  notConfigured: string
  unauthorized: string
  unsupportedType: string
  tooLarge: (maxBytes: number) => string
  empty: string
}

export const DEFAULT_SERVER_MESSAGES: ServerMessages = {
  notConfigured: '画像の置き場が設定されていません',
  unauthorized: '合言葉が違います',
  unsupportedType: '画像（JPEG・PNG・WebP）を選んでください',
  tooLarge: (max) => `${Math.floor(max / 1024 / 1024)}MB までです`,
  empty: '空のファイルです',
}

export interface ImageStoreOptions {
  /** 画像の置き場（Workers なら env.IMAGES など、R2 のバケット）。無ければ 503 */
  bucket: ImageBucket | undefined
  /** 合言葉（Workers のシークレットに登録したもの）。無ければ 503 */
  token: string | undefined
  /** 置く窓口。既定 '/api/images' */
  uploadPath?: string
  /** 読む窓口の頭。既定 '/images/'。置いた画像の URL は `${readPrefix}<名前>` */
  readPrefix?: string
  /** 1 枚の上限（バイト）。既定 10MB */
  maxBytes?: number
  /** 受け付ける種類（Content-Type → 拡張子）。既定は JPEG・PNG・WebP */
  types?: Record<string, string>
  messages?: Partial<ServerMessages>
}

export const MAX_IMAGE_BYTES = 10 * 1024 * 1024
export const DEFAULT_TYPES: Record<string, string> = { 'image/webp': 'webp', 'image/jpeg': 'jpg', 'image/png': 'png' }
export const DEFAULT_UPLOAD_PATH = '/api/images'
export const DEFAULT_READ_PREFIX = '/images/'

function json(body: unknown, status: number): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store', 'x-content-type-options': 'nosniff' },
  })
}

async function sha256(text: string): Promise<string> {
  const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(text))
  return Array.from(new Uint8Array(digest), (b) => b.toString(16).padStart(2, '0')).join('')
}

/** 合言葉が合っているか（長さや中身で答えるまでの時間が変わらないよう、ハッシュどうしで比べる） */
export async function authorized(request: Request, token: string | undefined): Promise<boolean> {
  if (!token) return false
  const given = (request.headers.get('authorization') ?? '').replace(/^Bearer\s+/i, '')
  if (!given) return false
  return (await sha256(given)) === (await sha256(token))
}

/**
 * 本文を、決めた大きさ（バイト数）までだけ読む。大きすぎれば null。
 *
 * request.arrayBuffer() は、本文をぜんぶメモリに載せてからでないと大きさを見られない。Content-Length が無い送り方
 * （少しずつ送る）や、本当より小さい Content-Length だと、上限よりずっと大きい本文でも読み切ってしまう。
 * ここでは少しずつ読み、上限を超えたところで読むのをやめる（残りは受け取らない）
 */
export async function readBodyUpTo(request: Request, limit: number): Promise<ArrayBuffer | null> {
  // Content-Length が上限より大きければ、本文を読む前に断る
  if (Number(request.headers.get('content-length') ?? '0') > limit) return null
  if (!request.body) return new ArrayBuffer(0)
  const reader = request.body.getReader()
  const chunks: Uint8Array[] = []
  let size = 0
  for (;;) {
    const { done, value } = await reader.read()
    if (done) break
    size += value.byteLength
    if (size > limit) {
      await reader.cancel().catch(() => {})
      return null
    }
    chunks.push(value)
  }
  const out = new Uint8Array(size)
  let offset = 0
  for (const c of chunks) {
    out.set(c, offset)
    offset += c.byteLength
  }
  return out.buffer
}

const escapeRe = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')

/** この置き場の窓口（置く・読む）か。Worker の入口で振り分けるのに使う */
export function isImageRequestPath(pathname: string, options: Pick<ImageStoreOptions, 'uploadPath' | 'readPrefix'> = {}): boolean {
  return pathname === (options.uploadPath ?? DEFAULT_UPLOAD_PATH) || pathname.startsWith(options.readPrefix ?? DEFAULT_READ_PREFIX)
}

/** PUT（置く）と GET（読む）の入口 */
export async function handleImages(request: Request, options: ImageStoreOptions): Promise<Response> {
  const m = { ...DEFAULT_SERVER_MESSAGES, ...options.messages }
  const uploadPath = options.uploadPath ?? DEFAULT_UPLOAD_PATH
  const readPrefix = options.readPrefix ?? DEFAULT_READ_PREFIX
  const maxBytes = options.maxBytes ?? MAX_IMAGE_BYTES
  const types = options.types ?? DEFAULT_TYPES
  const { bucket, token } = options
  const { pathname } = new URL(request.url)

  if (!bucket || !token) return json({ error: m.notConfigured }, 503)
  if (!(await authorized(request, token))) return json({ error: m.unauthorized }, 401)

  if (pathname === uploadPath) {
    if (request.method !== 'PUT' && request.method !== 'POST') return json({ error: 'method not allowed' }, 405)
    const type = (request.headers.get('content-type') ?? '').split(';')[0].trim().toLowerCase()
    const ext = Object.hasOwn(types, type) ? types[type] : undefined
    if (!ext) return json({ error: m.unsupportedType }, 415)
    const body = await readBodyUpTo(request, maxBytes)
    if (!body) return json({ error: m.tooLarge(maxBytes) }, 413)
    if (body.byteLength === 0) return json({ error: m.empty }, 400)
    const key = `${crypto.randomUUID()}.${ext}`
    await bucket.put(key, body, { httpMetadata: { contentType: type } })
    return json({ url: `${readPrefix}${key}` }, 201)
  }

  if (pathname.startsWith(readPrefix)) {
    if (request.method !== 'GET') return json({ error: 'method not allowed' }, 405)
    const key = pathname.slice(readPrefix.length)
    const exts = [...new Set(Object.values(types))].map(escapeRe).join('|')
    const keyRe = new RegExp(`^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\\.(?:${exts})$`)
    if (!keyRe.test(key)) return json({ error: 'not found' }, 404)
    const object = await bucket.get(key)
    if (!object) return json({ error: 'not found' }, 404)
    return new Response(object.body, {
      headers: {
        'content-type': object.httpMetadata?.contentType ?? 'application/octet-stream',
        'content-length': String(object.size),
        'cache-control': 'private, no-store',
        'x-content-type-options': 'nosniff',
        'content-security-policy': "default-src 'none'; img-src 'self'; style-src 'unsafe-inline'",
      },
    })
  }
  return json({ error: 'not found' }, 404)
}
