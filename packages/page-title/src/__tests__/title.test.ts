import { describe, expect, it } from 'vitest'
import {
  checkTargetUrl,
  decodeEntities,
  detectCharset,
  extractTitle,
  fetchPageTitle,
  handleTitle,
  isBlockedAddress,
  youtubeOembedUrl,
} from '../index'
import { createFetchTitle, fetchTitle } from '../client'

const enc = new TextEncoder()
const html = (body: string, type = 'text/html; charset=utf-8', status = 200) =>
  new Response(enc.encode(body), { status, headers: { 'content-type': type } })
const req = (url: string, site: string | null = 'same-origin') =>
  new Request(`https://app.example/api/title?url=${encodeURIComponent(url)}`, { headers: site ? { 'sec-fetch-site': site } : {} })
const fake = (fn: (url: string) => Response | Promise<Response>) => (async (url: string) => fn(String(url))) as unknown as typeof fetch

describe('読みに行ってよい URL', () => {
  it('ふつうのサイトはよい', () => {
    expect(checkTargetUrl('https://example.com/a?b=1')).not.toBeNull()
    expect(checkTargetUrl('http://www.nhk.or.jp/')).not.toBeNull()
    expect(checkTargetUrl('https://93.184.216.34/')).not.toBeNull()
    expect(checkTargetUrl('https://[2606:2800:220:1::]/')).not.toBeNull()
  })
  it('内部向けのアドレス・変わったポート・http(s) 以外は断る', () => {
    for (const bad of [
      'http://localhost/', 'http://127.0.0.1/', 'http://10.0.0.1/', 'http://192.168.1.1/', 'http://169.254.169.254/latest/meta-data',
      'http://[::1]/', 'http://[::ffff:127.0.0.1]/', 'http://[fd00::1]/', 'http://[fe80::1]/', 'http://foo.internal/',
      'https://example.com:8080/', 'ftp://example.com/', 'https://user:pw@example.com/', 'http://router.local/',
      'http://intranet/', 'javascript:alert(1)', 'file:///etc/passwd',
      // 終わりに点が付いていても同じ所
      'http://localhost./', 'http://foo.localhost./', 'http://metadata.google.internal./', 'http://127.0.0.1./', 'http://router.local./',
      // 変わった書き方の IP（URL が 127.0.0.1 などに直す）
      'http://2130706433/', 'http://0x7f.1/', 'http://017700000001/',
      `https://example.com/${'a'.repeat(2100)}`,
    ]) {
      expect(checkTargetUrl(bad), bad).toBeNull()
    }
  })
  it('名前解決の結果の IP も判定できる', () => {
    expect(isBlockedAddress('93.184.216.34')).toBe(false)
    expect(isBlockedAddress('2606:2800:220:1::')).toBe(false)
    expect(isBlockedAddress('2001:4860:4860::8888')).toBe(false)
    for (const bad of [
      '172.20.0.1', '100.64.0.1', '0.0.0.0', '255.255.255.255', '::', '::1', '::ffff:10.0.0.1', '::ffff:a00:1', 'fe80::1', 'fc00::1',
      // IPv4 互換・6to4・NAT64・Teredo（中に内部の IPv4 を入れられる）も通さない
      '::7f00:1', '2002:7f00:1::', '64:ff9b::a00:1', '2001:0:4136:e378::1',
      // IP として読めないもの
      'example.com', '1.2.3', '::1%eth0', '1:2:3:4:5:6:7:8:9',
    ]) {
      expect(isBlockedAddress(bad), bad).toBe(true)
    }
  })
})

describe('タイトルを取り出す', () => {
  it('<title> を優先し、空白をまとめて文字の参照を戻す', () => {
    expect(extractTitle('<html><head><title>\n 手話 &amp; 筆談 &#12459;&#x30D5;&#12455; &mdash; トップ\n</title>')).toBe('手話 & 筆談 カフェ — トップ')
  })
  it('悪意のあるページ（「<title」「<meta」が延々と続く）でも、すぐ終わる', () => {
    const t0 = performance.now()
    expect(extractTitle('<title'.repeat(40000))).toBeNull()
    expect(extractTitle('<meta '.repeat(40000))).toBeNull()
    expect(extractTitle(`<titlebar>x</titlebar><title lang="ja">本当の題名</title>`)).toBe('本当の題名')
    expect(performance.now() - t0).toBeLessThan(500)
  })
  it('<title> が無ければ og:title・twitter:title', () => {
    expect(extractTitle(`<meta property="og:title" content="まほうのランプ">`)).toBe('まほうのランプ')
    expect(extractTitle(`<meta content='動画ページ' name="twitter:title">`)).toBe('動画ページ')
  })
  it('どちらも無ければ null・長すぎれば切る', () => {
    expect(extractTitle('<html><body>no title</body></html>')).toBeNull()
    expect(extractTitle('<title>   </title>')).toBeNull()
    expect(extractTitle(`<title>${'あ'.repeat(500)}</title>`)!.length).toBe(200)
  })
  it('知らない文字の参照はそのまま', () => {
    expect(decodeEntities('a &unknown; b &#0; c')).toBe('a &unknown; b &#0; c')
  })
  it('文字コードは Content-Type → <meta charset> の順。Shift_JIS も読める', () => {
    expect(detectCharset('text/html; charset=Shift_JIS', enc.encode('<meta charset="utf-8">'))).toBe('Shift_JIS')
    expect(detectCharset('text/html', enc.encode('<meta http-equiv="Content-Type" content="text/html; charset=EUC-JP">'))).toBe('EUC-JP')
    expect(detectCharset('text/html; charset=nonsense', new Uint8Array())).toBe('utf-8')
    const sjis = new Uint8Array([0x3c, 0x74, 0x69, 0x74, 0x6c, 0x65, 0x3e, 0x8e, 0xe8, 0x98, 0x62, 0x3c, 0x2f, 0x74, 0x69, 0x74, 0x6c, 0x65, 0x3e])
    expect(extractTitle(new TextDecoder(detectCharset('text/html; charset=shift_jis', sjis)).decode(sjis))).toBe('手話')
  })
})

describe('YouTube', () => {
  it('YouTube のリンクは oEmbed の窓口を使う', () => {
    expect(youtubeOembedUrl('https://www.youtube.com/watch?v=abc')).toBe(
      'https://www.youtube.com/oembed?format=json&url=' + encodeURIComponent('https://www.youtube.com/watch?v=abc'),
    )
    expect(youtubeOembedUrl('https://youtu.be/abc')).not.toBeNull()
    expect(youtubeOembedUrl('https://m.youtube.com/watch?v=abc')).not.toBeNull()
    expect(youtubeOembedUrl('https://music.youtube.com/watch?v=abc')).not.toBeNull()
    expect(youtubeOembedUrl('https://example.com/youtube.com')).toBeNull()
    expect(youtubeOembedUrl('https://youtube.com.evil.example/')).toBeNull()
  })
  it('oEmbed の題名を使う。だめならページを読む', async () => {
    const seen: string[] = []
    const f = fake((url) => {
      seen.push(url)
      return url.includes('/oembed') ? new Response(JSON.stringify({ title: ' 手話の動画 ' }), { headers: { 'content-type': 'application/json' } }) : html('<title>x</title>')
    })
    expect(await fetchPageTitle('https://youtu.be/abc', { fetch: f })).toBe('手話の動画')
    expect(seen).toHaveLength(1)
    const f2 = fake((url) => (url.includes('/oembed') ? new Response('', { status: 404 }) : html('<title>ページの題名</title>')))
    expect(await fetchPageTitle('https://youtu.be/abc', { fetch: f2 })).toBe('ページの題名')
  })
})

describe('取得と入口（GET /api/title）', () => {
  it('このアプリの画面から呼ぶと、タイトルを返す（リダイレクトもたどる）', async () => {
    const f = fake((url) => (url === 'https://example.com/old' ? new Response(null, { status: 301, headers: { location: '/new' } }) : html('<title>新しいページ</title>')))
    const res = await handleTitle(req('https://example.com/old'), { fetch: f })
    expect(res.status).toBe(200)
    expect(await res.json()).toEqual({ title: '新しいページ' })
    expect(res.headers.get('cache-control')).toBe('private, max-age=86400')
    expect(res.headers.get('vary')).toBe('Sec-Fetch-Site')
  })
  it('CDN に覚えさせる形も選べる', async () => {
    const res = await handleTitle(req('https://example.com/'), { fetch: fake(() => html('<title>a</title>')), sharedCache: true })
    expect(res.headers.get('cache-control')).toBe('public, max-age=0, s-maxage=86400')
  })
  it('内部向けのアドレスへのリダイレクトはたどらない・6 回目のリダイレクトはたどらない', async () => {
    const f = fake(() => new Response(null, { status: 302, headers: { location: 'http://169.254.169.254/' } }))
    expect(await (await handleTitle(req('https://example.com/'), { fetch: f })).json()).toEqual({ title: null })
    let n = 0
    const loop = fake(() => new Response(null, { status: 302, headers: { location: `/r${++n}` } }))
    expect(await fetchPageTitle('https://example.com/', { fetch: loop })).toBeNull()
    expect(n).toBe(6)
  })
  it('HTML でなければ null', async () => {
    const f = fake(() => html('{}', 'application/json'))
    expect(await (await handleTitle(req('https://example.com/a.json'), { fetch: f })).json()).toEqual({ title: null })
  })
  it('</head> までで読むのをやめる（切れ目で分かれて届いても）', async () => {
    let pulled = 0
    const parts = ['<html><head><title>題名</title></he', 'ad><body>', 'x'.repeat(1000)]
    const body = new ReadableStream<Uint8Array>({
      pull(c) {
        if (pulled < parts.length) c.enqueue(enc.encode(parts[pulled++]))
        else c.close()
      },
    })
    const f = fake(() => new Response(body, { headers: { 'content-type': 'text/html' } }))
    expect(await fetchPageTitle('https://example.com/', { fetch: f })).toBe('題名')
    expect(pulled).toBeLessThanOrEqual(2)
  })
  it('通信の失敗は { title: null }', async () => {
    const f = fake(() => {
      throw new Error('network')
    })
    const res = await handleTitle(req('https://example.com/'), { fetch: f })
    expect(await res.json()).toEqual({ title: null })
    expect(res.headers.get('cache-control')).toBe('private, max-age=60')
  })
  it('ほかのサイトのページから・印（Sec-Fetch-Site）の無い呼び出しは断る', async () => {
    expect((await handleTitle(req('https://example.com/', 'cross-site'))).status).toBe(403)
    expect((await handleTitle(req('https://example.com/', 'same-site'))).status).toBe(403)
    expect((await handleTitle(req('https://example.com/', null))).status).toBe(403)
    const ok = await handleTitle(req('https://example.com/', null), { fetch: fake(() => html('<title>a</title>')), allowMissingSiteHeader: true })
    expect(ok.status).toBe(200)
    // 印を許しても、ほかのサイトからは断る
    expect((await handleTitle(req('https://example.com/', 'cross-site'), { allowMissingSiteHeader: true })).status).toBe(403)
  })
  it('読めない URL は 400・GET 以外は 405', async () => {
    expect((await handleTitle(req('http://localhost/'))).status).toBe(400)
    expect((await handleTitle(req(''))).status).toBe(400)
    expect((await handleTitle(new Request('https://app.example/api/title?url=https://example.com', { method: 'POST' }))).status).toBe(405)
  })
})

describe('ブラウザの窓口', () => {
  it('/api/title に頼み、題名を返す', async () => {
    const seen: string[] = []
    const f = fake((url) => {
      seen.push(url)
      return new Response(JSON.stringify({ title: ' 題名 ' }), { headers: { 'content-type': 'application/json' } })
    })
    expect(await fetchTitle('https://example.com/?a=1&b=2', { fetch: f })).toBe('題名')
    expect(seen[0]).toBe('/api/title?url=' + encodeURIComponent('https://example.com/?a=1&b=2'))
    await createFetchTitle('/x?v=1', { fetch: f })('https://e.com')
    expect(seen[1]).toBe('/x?v=1&url=' + encodeURIComponent('https://e.com'))
  })
  it('取れないとき（HTML が返る開発サーバー・通信の失敗・null）は null', async () => {
    expect(await fetchTitle('https://e.com', { fetch: fake(() => html('<!doctype html>')) })).toBeNull()
    expect(await fetchTitle('https://e.com', { fetch: fake(() => { throw new Error('x') }) })).toBeNull()
    expect(await fetchTitle('https://e.com', { fetch: fake(() => new Response('{"title":null}', { headers: { 'content-type': 'application/json' } })) })).toBeNull()
  })
})
