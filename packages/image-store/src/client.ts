/**
 * @shiodome47/image-store/client — 画像の置き場を、画面（ブラウザ）から使う。
 *
 * - shrinkImage: 大きな写真を、長い辺 2000px の WebP（使えなければ JPEG）に縮める
 * - uploadImage / loadImage: 合言葉を付けて置く・読む
 * - createImageClient: linkshelf の <LinkShelf uploadImage loadImage> にそのまま渡せる形にまとめる
 * - createImageUrlCache: 読んだ画像を表示用の URL（blob:）にして、開いている間は覚えておく
 *
 * 合言葉をどこに覚えておくか（端末ごとの設定など）は、使う側で決める。
 */

export interface ClientMessages {
  unauthorized: string
  tooMany: string
  notFound: string
  failed: (status: number) => string
  needToken: string
}

export const DEFAULT_CLIENT_MESSAGES: ClientMessages = {
  unauthorized: '合言葉が違います',
  tooMany: '画像を読む回数が多すぎます。1 分ほど待ってから、もう一度開いてください',
  notFound: '画像が見つかりません',
  failed: (status) => `画像を読めませんでした（HTTP ${status}）`,
  needToken: '画像を見るには、合言葉を入れてください',
}

export interface ShrinkOptions {
  /** 長い辺の上限（px）。既定 2000 */
  maxSide?: number
  /** 画質（0〜1）。既定 0.85 */
  quality?: number
  /** これより小さく、長い辺も上限以下なら、縮めずにそのまま。既定 1MB */
  keepUnderBytes?: number
}

/** 大きな写真は長い辺を縮め、WebP（使えなければ JPEG）にする。縮められなければそのまま */
export async function shrinkImage(file: Blob, options: ShrinkOptions = {}): Promise<Blob> {
  const maxSide = options.maxSide ?? 2000
  const quality = options.quality ?? 0.85
  const keepUnder = options.keepUnderBytes ?? 1024 * 1024
  if (typeof createImageBitmap !== 'function' || typeof document === 'undefined') return file
  try {
    const bitmap = await createImageBitmap(file)
    const scale = Math.min(1, maxSide / Math.max(bitmap.width, bitmap.height))
    if (scale === 1 && file.size < keepUnder) {
      bitmap.close()
      return file
    }
    const canvas = document.createElement('canvas')
    canvas.width = Math.max(1, Math.round(bitmap.width * scale))
    canvas.height = Math.max(1, Math.round(bitmap.height * scale))
    const ctx = canvas.getContext('2d')
    if (!ctx) {
      bitmap.close()
      return file
    }
    ctx.drawImage(bitmap, 0, 0, canvas.width, canvas.height)
    bitmap.close()
    const toBlob = (type: string) => new Promise<Blob | null>((r) => canvas.toBlob(r, type, quality))
    const webp = await toBlob('image/webp')
    if (webp && webp.type === 'image/webp') return webp
    return (await toBlob('image/jpeg')) ?? file
  } catch {
    return file
  }
}

export interface UploadOptions extends ShrinkOptions {
  /** 置く窓口。既定 '/api/images' */
  endpoint?: string
  /** false なら縮めずに置く。既定 true */
  shrink?: boolean
  fetch?: typeof fetch
}

/** 画像を（縮めてから）置いて、その URL を返す */
export async function uploadImage(file: Blob, token: string, options: UploadOptions = {}): Promise<{ url: string }> {
  const f = options.fetch ?? fetch
  const body = options.shrink === false ? file : await shrinkImage(file, options)
  const res = await f(options.endpoint ?? '/api/images', {
    method: 'PUT',
    headers: { authorization: `Bearer ${token}`, 'content-type': body.type || file.type },
    body,
  })
  const data = (await res.json().catch(() => ({}))) as { url?: unknown; error?: unknown }
  if (!res.ok || typeof data.url !== 'string') throw new Error(typeof data.error === 'string' ? data.error : `HTTP ${res.status}`)
  return { url: data.url }
}

export interface LoadOptions {
  messages?: Partial<ClientMessages>
  fetch?: typeof fetch
}

/** 画像を、合言葉を付けて読む */
export async function loadImage(url: string, token: string, options: LoadOptions = {}): Promise<Blob> {
  const m = { ...DEFAULT_CLIENT_MESSAGES, ...options.messages }
  const f = options.fetch ?? fetch
  const res = await f(url, { headers: { authorization: `Bearer ${token}` }, cache: 'no-store' })
  if (res.status === 401) throw new Error(m.unauthorized)
  if (res.status === 429) throw new Error(m.tooMany)
  if (!res.ok) throw new Error(res.status === 404 ? m.notFound : m.failed(res.status))
  return res.blob()
}

/** この置き場の画像の URL か（同じサイトの `${prefix}<名前>`）。ほかのサイトの画像は合言葉なしで読む */
export function isStoredImage(url: string, prefix = '/images/', base: string = globalThis.location?.href ?? 'http://localhost/'): boolean {
  try {
    const u = new URL(url, base)
    return u.origin === new URL(base).origin && u.pathname.startsWith(prefix)
  } catch {
    return false
  }
}

/** 置いた画像の名前（例: 画像（11/17 22:10）） */
export function pastedTitle(now = new Date(), label = '画像'): string {
  const hh = String(now.getHours()).padStart(2, '0')
  const mm = String(now.getMinutes()).padStart(2, '0')
  return `${label}（${now.getMonth() + 1}/${now.getDate()} ${hh}:${mm}）`
}

export interface ImageClientOptions extends UploadOptions {
  /** いまの合言葉（空なら、置くことも、この置き場の画像を読むこともできない） */
  token: string
  /** 読む窓口の頭。既定 '/images/' */
  prefix?: string
  messages?: Partial<ClientMessages>
  /** 置いた画像の名前。既定 pastedTitle()（例: 画像（11/17 22:10）） */
  titleOf?: (file: Blob) => string | undefined
}

export interface ImageClient {
  /** 合言葉が入っているか（false なら upload は使えない。linkshelf には uploadImage を渡さない） */
  ready: boolean
  /** 置く → { url, title }（linkshelf の uploadImage に渡せる） */
  upload: (file: Blob) => Promise<{ url: string; title?: string }>
  /** 読む → この置き場の画像なら Blob、ほかの画像は URL のまま（linkshelf の loadImage に渡せる） */
  load: (url: string) => Promise<Blob | string>
  /** この置き場の画像か */
  isOwn: (url: string) => boolean
}

/** 合言葉と窓口をまとめる。合言葉が変わったら作り直す（React なら useMemo で） */
export function createImageClient(options: ImageClientOptions): ImageClient {
  const { token, prefix = '/images/' } = options
  const m = { ...DEFAULT_CLIENT_MESSAGES, ...options.messages }
  const isOwn = (url: string) => isStoredImage(url, prefix)
  return {
    ready: Boolean(token),
    isOwn,
    async upload(file) {
      if (!token) throw new Error(m.needToken)
      const { url } = await uploadImage(file, token, options)
      return { url, title: options.titleOf ? options.titleOf(file) : pastedTitle() }
    },
    async load(url) {
      if (!isOwn(url)) return url
      if (!token) throw new Error(m.needToken)
      return loadImage(url, token, options)
    },
  }
}

/**
 * 読んだ画像を表示用の URL（blob:）にして覚えておく（同じ画像を何度も読まない）。
 * 失敗したものは覚えない（次にもう一度読む）。clear() で URL を片づける
 */
export function createImageUrlCache(load: (url: string, token: string) => Promise<Blob | string>) {
  const cache = new Map<string, Promise<string>>()
  return {
    get(url: string, token: string): Promise<string> {
      const key = `${token}\n${url}`
      let p = cache.get(key)
      if (!p) {
        p = load(url, token).then((b) => (typeof b === 'string' ? b : URL.createObjectURL(b)))
        p.catch(() => cache.delete(key))
        cache.set(key, p)
      }
      return p
    },
    clear(): void {
      for (const p of cache.values()) p.then((u) => u.startsWith('blob:') && URL.revokeObjectURL(u), () => {})
      cache.clear()
    },
  }
}
