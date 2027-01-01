/**
 * ブラウザで使う窓口。同じサイトの /api/title（handleTitle を置いたところ）にページ名を頼む。
 * linkshelf の <LinkShelf fetchTitle={fetchTitle} /> にそのまま渡せる。
 * 取れないとき（開発サーバーで /api/title が無い・通信できない など）は null。
 */

export interface ClientOptions {
  /** 頼む先。既定 '/api/title' */
  endpoint?: string
  /** 既定は、ブラウザの fetch */
  fetch?: typeof fetch
}

export async function fetchTitle(url: string, options: ClientOptions = {}): Promise<string | null> {
  const f = options.fetch ?? fetch
  const endpoint = options.endpoint ?? '/api/title'
  try {
    const sep = endpoint.includes('?') ? '&' : '?'
    const res = await f(`${endpoint}${sep}url=${encodeURIComponent(url)}`, { headers: { accept: 'application/json' } })
    if (!res.ok || !res.headers.get('content-type')?.includes('application/json')) return null
    const data = (await res.json()) as { title?: unknown }
    return typeof data.title === 'string' && data.title.trim() ? data.title.trim() : null
  } catch {
    return null
  }
}

/** 頼む先を決めた fetchTitle を作る（例: createFetchTitle('/api/page-title')） */
export function createFetchTitle(endpoint: string, options: Omit<ClientOptions, 'endpoint'> = {}): (url: string) => Promise<string | null> {
  return (url) => fetchTitle(url, { ...options, endpoint })
}
