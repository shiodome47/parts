/**
 * @shiodome47/page-title — 貼り付けた URL のページ名（タイトル）を、サーバーで安全に取る。
 *
 * ブラウザからは、ほかのサイトのページを直接読めない（CORS という制限）。そのため、アプリのサーバー
 * （Cloudflare Workers・Vercel の関数など）に `GET /api/title?url=…` を置き、そこで代わりに読む。
 *
 * サーバーが任意の URL を読みに行くので、次のように絞っている:
 * - http / https の標準のポート（80・443）だけ。ユーザー名・パスワード付きの URL は読まない
 * - 内部向けのアドレス（localhost・10.x・192.168.x・169.254.169.254・[::1] など）は読まない
 * - リダイレクトは 1 回ずつ同じ検査をして最大 5 回まで
 * - 読む量（256KB）と時間（5 秒）に上限。HTML 以外は読まない。返すのはタイトルの文字列だけ
 * - YouTube は公式の oEmbed から取る（サーバーからだと確認画面が返ることが多いため）
 * - 外部の取得サービスは使わない（登録した URL を第三者に渡さない）
 *
 * この入口（'@shiodome47/page-title'）は、fetch があればどこでも動く（Node 専用のものを使わない）。
 * Cloudflare Workers は、Cloudflare のネットワークから読みに行くので、家や会社の中のネットワークには届かない。
 * Node（Vercel など）では、名前解決した IP も検査する '@shiodome47/page-title/node' を使う。
 */

export const MAX_BYTES = 256 * 1024
export const TIMEOUT_MS = 5000
export const MAX_REDIRECTS = 5
export const MAX_TITLE_LENGTH = 200
export const MAX_URL_LENGTH = 2048

// ─── 読みに行ってはいけないアドレス ─────────────────────────────

/** "a.b.c.d" を 4 つの数に。IPv4 でなければ null */
function parseIPv4(s: string): number[] | null {
  if (!/^\d{1,3}(\.\d{1,3}){3}$/.test(s)) return null
  const p = s.split('.').map(Number)
  return p.every((n) => n <= 255) ? p : null
}

/** IPv6 を 16 ビットずつ 8 つの数に。IPv6 でなければ null（%zone 付きも null） */
function parseIPv6(s: string): number[] | null {
  if (!s.includes(':') || s.includes('%')) return null
  let text = s.toLowerCase()
  // 終わりが IPv4 の形（::ffff:10.0.0.1 など）なら、16 ビット 2 つに直す
  const v4 = text.match(/^(.*:)(\d+\.\d+\.\d+\.\d+)$/)
  if (v4) {
    const p = parseIPv4(v4[2])
    if (!p) return null
    text = `${v4[1]}${((p[0] << 8) | p[1]).toString(16)}:${((p[2] << 8) | p[3]).toString(16)}`
  }
  const halves = text.split('::')
  if (halves.length > 2) return null
  const part = (h: string) => (h === '' ? [] : h.split(':'))
  const head = part(halves[0])
  const tail = halves.length === 2 ? part(halves[1]) : []
  const missing = 8 - head.length - tail.length
  if (halves.length === 2 ? missing < 1 : missing !== 0) return null
  const groups = [...head, ...Array<string>(halves.length === 2 ? missing : 0).fill('0'), ...tail]
  if (!groups.every((g) => /^[0-9a-f]{1,4}$/.test(g))) return null
  return groups.map((g) => parseInt(g, 16))
}

const V4_BLOCKED: [number[], number][] = [
  [[0, 0, 0, 0], 8], [[10, 0, 0, 0], 8], [[100, 64, 0, 0], 10], [[127, 0, 0, 0], 8],
  [[169, 254, 0, 0], 16], [[172, 16, 0, 0], 12], [[192, 0, 0, 0], 24], [[192, 0, 2, 0], 24],
  [[192, 168, 0, 0], 16], [[198, 18, 0, 0], 15], [[198, 51, 100, 0], 24], [[203, 0, 113, 0], 24],
  [[224, 0, 0, 0], 4], [[240, 0, 0, 0], 4],
]

const V6_BLOCKED: [number[], number][] = [
  [[0, 0, 0, 0, 0, 0, 0, 0], 96], // ::・::1・IPv4 互換（::a.b.c.d）
  [[0xfc00, 0, 0, 0, 0, 0, 0, 0], 7], // ユニークローカル
  [[0xfe80, 0, 0, 0, 0, 0, 0, 0], 10], // リンクローカル
  [[0x64, 0xff9b, 0, 0, 0, 0, 0, 0], 96], // NAT64（中に IPv4 を入れられる）
  [[0x64, 0xff9b, 1, 0, 0, 0, 0, 0], 48],
  [[0x100, 0, 0, 0, 0, 0, 0, 0], 64],
  [[0x2001, 0, 0, 0, 0, 0, 0, 0], 32], // Teredo（中に IPv4 を入れられる）
  [[0x2001, 0xdb8, 0, 0, 0, 0, 0, 0], 32],
  [[0x2002, 0, 0, 0, 0, 0, 0, 0], 16], // 6to4（中に IPv4 を入れられる）
  [[0xff00, 0, 0, 0, 0, 0, 0, 0], 8], // マルチキャスト
]

/** 先頭から bits ビットが同じか（parts は 1 つあたり size ビット） */
function inRange(addr: number[], net: number[], bits: number, size: number): boolean {
  for (let i = 0; bits > 0; i++, bits -= size) {
    const take = Math.min(size, bits)
    const mask = ((1 << take) - 1) << (size - take)
    if ((addr[i] & mask) !== (net[i] & mask)) return false
  }
  return true
}

/** 内部ネットワークなど、読みに行ってはいけない IP なら true（IP として読めないものも true） */
export function isBlockedAddress(address: string): boolean {
  const a = address.replace(/^\[|\]$/g, '')
  const v4 = parseIPv4(a)
  if (v4) return V4_BLOCKED.some(([net, bits]) => inRange(v4, net, bits, 8))
  const v6 = parseIPv6(a)
  if (!v6) return true
  // ::ffff:a.b.c.d（IPv4 射影）は、中の IPv4 で判断する
  if (v6.slice(0, 5).every((n) => n === 0) && v6[5] === 0xffff) {
    return isBlockedAddress([v6[6] >> 8, v6[6] & 255, v6[7] >> 8, v6[7] & 255].join('.'))
  }
  return V6_BLOCKED.some(([net, bits]) => inRange(v6, net, bits, 16))
}

/** IP を直接書いたホストか */
export function isIPLiteral(host: string): boolean {
  const h = host.replace(/^\[|\]$/g, '')
  return parseIPv4(h) !== null || parseIPv6(h) !== null
}

// ─── 読みに行ってよい URL か ──────────────────────────────────

/** 読みに行ってよい URL なら URL を、だめなら null */
export function checkTargetUrl(raw: string): URL | null {
  if (raw.length > MAX_URL_LENGTH) return null
  let url: URL
  try {
    url = new URL(raw)
  } catch {
    return null
  }
  if (url.protocol !== 'https:' && url.protocol !== 'http:') return null
  if (url.port && url.port !== '80' && url.port !== '443') return null
  if (url.username || url.password) return null
  // 終わりの点（localhost. / metadata.google.internal.）を外してから見る（付いていても同じ所を指すため）
  const host = url.hostname.toLowerCase().replace(/\.+$/, '')
  if (!host) return null
  if (isIPLiteral(host)) return isBlockedAddress(host) ? null : url
  if (host === 'localhost' || host.endsWith('.localhost') || host.endsWith('.local') || host.endsWith('.internal')) return null
  // 点の無い名前（intranet など）は、社内の名前のことが多いので読まない
  if (!host.includes('.')) return null
  return url
}

// ─── HTML からタイトルを取り出す ────────────────────────────────

const NAMED_ENTITIES: Record<string, string> = {
  amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: ' ',
  ndash: '–', mdash: '—', hellip: '…', laquo: '«', raquo: '»', middot: '·', copy: '©', reg: '®',
}

/** 文字の参照（&amp; &#12354; &#x3042; など）を戻す。知らないものはそのまま */
export function decodeEntities(text: string): string {
  return text.replace(/&(#x[0-9a-f]+|#\d+|[a-z]+);/gi, (whole, body: string) => {
    if (body[0] === '#') {
      const code = body[1].toLowerCase() === 'x' ? parseInt(body.slice(2), 16) : parseInt(body.slice(1), 10)
      return Number.isFinite(code) && code > 0 && code <= 0x10ffff ? String.fromCodePoint(code) : whole
    }
    return NAMED_ENTITIES[body.toLowerCase()] ?? whole
  })
}

/** 空白をまとめ、長すぎれば切る。空なら null */
export function cleanTitle(text: string): string | null {
  const t = decodeEntities(text).replace(/\s+/g, ' ').trim()
  if (!t) return null
  return t.length > MAX_TITLE_LENGTH ? `${t.slice(0, MAX_TITLE_LENGTH - 1)}…` : t
}

/** タグの名前のすぐ後ろか（「<title>」「<title lang=…>」は通し、「<titlebar>」は通さない） */
const tagEnd = (c: string | undefined) => c === undefined || c === '>' || c === '/' || /\s/.test(c)

/**
 * <title> を優先し、無ければ og:title / twitter:title。
 * 正規表現で HTML 全体をなめると、悪意のあるページ（「<title」が延々と続くなど）で時間がかかるので、
 * indexOf で前から順に一度だけ見る（正規表現は、1 つのタグの中だけに使う）
 */
export function extractTitle(html: string): string | null {
  const lower = html.toLowerCase()
  for (let i = lower.indexOf('<title'); i >= 0; i = lower.indexOf('<title', i + 6)) {
    if (!tagEnd(lower[i + 6])) continue
    const open = lower.indexOf('>', i)
    const close = open < 0 ? -1 : lower.indexOf('</title', open)
    if (close < 0) break
    const t = cleanTitle(html.slice(open + 1, close))
    if (t) return t
    break
  }
  for (let i = lower.indexOf('<meta'); i >= 0; i = lower.indexOf('<meta', i + 5)) {
    if (!tagEnd(lower[i + 5])) continue
    const end = lower.indexOf('>', i)
    if (end < 0) break
    const tag = html.slice(i, end + 1)
    if (/(?:property|name)\s*=\s*["']?(?:og:title|twitter:title)["'\s>]/i.test(tag)) {
      const content = tag.match(/content\s*=\s*"([^"]*)"|content\s*=\s*'([^']*)'/i)
      const t = content && cleanTitle(content[1] ?? content[2] ?? '')
      if (t) return t
    }
    i = end
  }
  return null
}

/** 文字コード: Content-Type → <meta charset> の順に見て、分からなければ UTF-8 */
export function detectCharset(contentType: string | null, head: Uint8Array): string {
  const fromHeader = contentType?.match(/charset\s*=\s*["']?([\w-]+)/i)?.[1]
  const ascii = new TextDecoder('latin1').decode(head.subarray(0, 4096))
  const fromMeta = ascii.match(/<meta[^>]+charset\s*=\s*["']?([\w-]+)/i)?.[1]
  for (const label of [fromHeader, fromMeta]) {
    if (!label) continue
    try {
      new TextDecoder(label)
      return label
    } catch {
      /* 知らない文字コード名は無視 */
    }
  }
  return 'utf-8'
}

// ─── 取得 ────────────────────────────────────────────────────

/** 先頭から </head> か </title> まで（最大 256KB）だけ読む */
async function readHead(body: ReadableStream<Uint8Array>): Promise<Uint8Array> {
  const reader = body.getReader()
  const chunks: Uint8Array[] = []
  let size = 0
  let prev = ''
  try {
    for (;;) {
      const { done, value } = await reader.read()
      if (done || !value) break
      chunks.push(value)
      size += value.byteLength
      // 前の切れ端の終わりも足して見る（「</he」「ad>」のように分かれて届くことがあるため）
      const text = new TextDecoder('latin1').decode(value).toLowerCase()
      const tail = prev + text
      prev = text.slice(-8)
      if (size >= MAX_BYTES || tail.includes('</head') || tail.includes('</title')) break
    }
  } finally {
    reader.cancel().catch(() => {})
  }
  const out = new Uint8Array(Math.min(size, MAX_BYTES))
  let offset = 0
  for (const c of chunks) {
    const part = c.subarray(0, out.length - offset)
    out.set(part, offset)
    offset += part.length
    if (offset >= out.length) break
  }
  return out
}

/** YouTube の URL なら、公式の oEmbed（題名などを JSON で返す窓口）の URL を。ほかは null */
export function youtubeOembedUrl(raw: string): string | null {
  let url: URL
  try {
    url = new URL(raw)
  } catch {
    return null
  }
  if (url.protocol !== 'https:' && url.protocol !== 'http:') return null
  const host = url.hostname.toLowerCase().replace(/\.+$/, '').replace(/^(www|m|music)\./, '')
  if (host !== 'youtube.com' && host !== 'youtu.be') return null
  return `https://www.youtube.com/oembed?format=json&url=${encodeURIComponent(url.toString())}`
}

export interface FetchTitleOptions {
  /** 読みに行くのに使う fetch。既定は、その場所の fetch。Node では '@shiodome47/page-title/node' の safeFetch を渡す */
  fetch?: typeof fetch
  /** 全体の時間の上限（ミリ秒）。既定 5000 */
  timeoutMs?: number
}

/** URL のページ名を取る。取れなければ null（読めない URL・HTML でない・題名が無い など） */
export async function fetchPageTitle(raw: string, options: FetchTitleOptions = {}): Promise<string | null> {
  const fetchImpl = options.fetch ?? fetch
  const signal = AbortSignal.timeout(options.timeoutMs ?? TIMEOUT_MS)
  const oembed = youtubeOembedUrl(raw)
  if (oembed) {
    try {
      const res = await fetchImpl(oembed, { redirect: 'manual', signal, headers: { accept: 'application/json' } })
      if (res.ok) {
        const data = (await res.json()) as { title?: unknown }
        const t = typeof data.title === 'string' ? cleanTitle(data.title) : null
        if (t) return t
      } else {
        await res.body?.cancel()
      }
    } catch {
      /* 取れなければ、ふつうに読みに行く */
    }
  }
  let url = checkTargetUrl(raw)
  for (let i = 0; url && i <= MAX_REDIRECTS; i++) {
    const res = await fetchImpl(url.toString(), {
      redirect: 'manual',
      signal,
      headers: {
        'user-agent': 'Mozilla/5.0 (compatible; LinkTitleFetcher/1.0)',
        accept: 'text/html,application/xhtml+xml;q=0.9,*/*;q=0.1',
        'accept-language': 'ja,en;q=0.8',
      },
    })
    if (res.status >= 300 && res.status < 400) {
      const location = res.headers.get('location')
      await res.body?.cancel()
      url = location ? checkTargetUrl(new URL(location, url).toString()) : null
      continue
    }
    const type = res.headers.get('content-type') ?? ''
    if (!res.ok || !res.body || !/text\/html|application\/xhtml\+xml/i.test(type)) {
      await res.body?.cancel()
      return null
    }
    const head = await readHead(res.body)
    return extractTitle(new TextDecoder(detectCharset(type, head)).decode(head))
  }
  return null
}

// ─── 入口（GET /api/title?url=…） ─────────────────────────────

export interface TitleHandlerOptions extends FetchTitleOptions {
  /**
   * Sec-Fetch-Site（ブラウザが付ける「どこから呼ばれたか」の印）が無い呼び出しも通すか。既定 false（断る）。
   * 古いブラウザにも対応したいときだけ true にする
   */
  allowMissingSiteHeader?: boolean
  /**
   * 答えを CDN に覚えさせるか（Vercel など）。既定 false（ブラウザの中だけに覚えさせる）。
   * true のときも、呼び出し元ごとに分けて覚えさせる（Vary: Sec-Fetch-Site）
   */
  sharedCache?: boolean
}

function json(body: unknown, status: number, cacheSeconds: number, shared: boolean): Response {
  const cache = cacheSeconds <= 0 ? 'no-store' : shared ? `public, max-age=0, s-maxage=${cacheSeconds}` : `private, max-age=${cacheSeconds}`
  return new Response(JSON.stringify(body), {
    status,
    headers: {
      'content-type': 'application/json; charset=utf-8',
      'cache-control': cache,
      vary: 'Sec-Fetch-Site',
      'x-content-type-options': 'nosniff',
    },
  })
}

/**
 * GET /api/title?url=… の入口。→ { title: "ページの名前" }（取れなければ { title: null }）
 *
 * ほかのサイトのページから呼ばれるのを断る（Sec-Fetch-Site が same-origin のときだけ通す）。この印は
 * ページのスクリプトからは書き換えられない。ただし、ブラウザを通さない呼び出し（プログラムや curl）は
 * 印を自分で付けられるので、ここでは止められない。回数の制限は、使う側で付ける（README を参照）
 */
export async function handleTitle(request: Request, options: TitleHandlerOptions = {}): Promise<Response> {
  const shared = options.sharedCache ?? false
  if (request.method !== 'GET') return json({ error: 'method not allowed' }, 405, 0, shared)
  const site = request.headers.get('sec-fetch-site')
  if (site !== 'same-origin' && !(site === null && options.allowMissingSiteHeader)) {
    return json({ error: 'forbidden' }, 403, 0, shared)
  }
  const target = new URL(request.url).searchParams.get('url') ?? ''
  if (!target || !checkTargetUrl(target)) return json({ error: 'invalid url' }, 400, 0, shared)
  try {
    const title = await fetchPageTitle(target, options)
    return json({ title }, 200, title ? 86400 : 600, shared)
  } catch {
    return json({ title: null }, 200, 60, shared)
  }
}
