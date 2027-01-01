# @shiodome47/page-title

貼り付けた URL のページ名（タイトル）を取ります。リンクを貼ったときに、名前を自動で付けるために使います。

- **YouTube** は、公式の oEmbed（題名を JSON で返す窓口）から取ります。サーバーからふつうに読むと、確認の画面が返ることが多いためです
- **ほかのページ**は、HTML の `<title>`（無ければ `og:title`・`twitter:title`）を取ります。Shift_JIS・EUC-JP のページも読めます
- ブラウザからは、ほかのサイトのページを直接読めません（CORS という制限）。そのため、アプリのサーバーに `GET /api/title?url=…` を置き、そこで代わりに読みます。画面からは `fetchTitle(url)` で頼みます

## 安全のための決まり

サーバーが、頼まれた URL を読みに行きます。悪い使い方をされないように、次のように絞っています。

- http / https の標準のポート（80・443）だけ。ユーザー名やパスワードの付いた URL は読みません
- 内部向けのアドレス（`localhost`・`10.x`・`192.168.x`・`169.254.169.254`・`[::1]`・`*.local`・`*.internal`、点の無い名前など）は読みません。`http://2130706433/` のような変わった書き方の IP も同じです
- リダイレクトは、1 回ずつ同じ検査をして、最大 5 回まで
- 読む量（256KB）と時間（5 秒）に上限があります。HTML 以外は読みません。返すのは題名の文字列だけです
- ほかのサイトのページから呼ばれるのを断ります（ブラウザが付ける `Sec-Fetch-Site` が `same-origin` のときだけ通す）
- 外部の取得サービスは使いません（登録した URL を第三者に渡さないため）
- **Node（Vercel など）では**、名前解決した IP も検査します（`/node` の入口）。「名前を引くと内部の IP を返す」ように作ったドメインで、中を覗かれないためです

**回数の制限は、使う側で付けてください。** ブラウザを通さない呼び出し（プログラムや curl）は `Sec-Fetch-Site` を自分で付けられるので、この部品だけでは止められません。Cloudflare Workers なら `[[ratelimits]]`、Vercel なら Firewall のルールなどで、1 分に 30 回ほどに抑えます。

## 入れる

```bash
npm install @shiodome47/page-title
```

Node（Vercel の関数など）で使うときは、`undici` も入れます。

```bash
npm install @shiodome47/page-title undici
```

## サーバー: Cloudflare Workers

```ts
// worker/index.ts
import { handleTitle } from '@shiodome47/page-title'

export default {
  async fetch(request: Request, env: Env): Promise<Response> {
    const { pathname } = new URL(request.url)
    if (pathname === '/api/title') return handleTitle(request)
    // …
  },
}
```

Workers は Cloudflare のネットワークから読みに行くので、家や会社の中のネットワークには届きません。そのため、名前解決の検査は要りません（`'@shiodome47/page-title'` のままで大丈夫です）。

## サーバー: Vercel（Node）

```ts
// api/title.ts
import { handleTitle } from '@shiodome47/page-title/node'

export function GET(request: Request): Promise<Response> {
  return handleTitle(request, { sharedCache: true })
}
```

`/node` の `handleTitle`・`fetchPageTitle` は、名前解決した IP を検査する `safeFetch` を使います。Node で `'@shiodome47/page-title'` の `handleTitle` をそのまま使うと、この検査が効きません。

## 画面（ブラウザ）

```tsx
import { fetchTitle } from '@shiodome47/page-title/client'

<LinkShelf fetchTitle={fetchTitle} /> // linkshelf にそのまま渡せる

const title = await fetchTitle('https://youtu.be/xxxx') // → '動画の題名'（取れなければ null）
```

頼む先を変えるときは `createFetchTitle('/api/page-title')` か `fetchTitle(url, { endpoint: '/api/page-title' })`。
開発サーバー（`vite`）では `/api/title` が無いので、null が返ります（名前は手で付ける）。

## 選べること（`handleTitle(request, options)`）

| 名前 | 既定 | 中身 |
|---|---|---|
| `fetch` | その場所の `fetch`（`/node` では `safeFetch`） | 読みに行くのに使う fetch。テストでにせものを渡すときにも使う |
| `timeoutMs` | `5000` | 全体の時間の上限（ミリ秒） |
| `sharedCache` | `false` | 答えを CDN に覚えさせる（`public, s-maxage`）。`false` ならブラウザの中だけ（`private, max-age`）。どちらも呼び出し元ごとに分ける（`Vary: Sec-Fetch-Site`） |
| `allowMissingSiteHeader` | `false` | `Sec-Fetch-Site` の無い呼び出し（とても古いブラウザ）も通す |

題名が取れたときは 1 日、取れなかったときは 10 分、覚えさせます。

## ほかに使える関数

- `fetchPageTitle(url, { fetch })` — 題名を取る（取れなければ null）。入口を自分で作るときに
- `checkTargetUrl(url)` — 読みに行ってよい URL なら `URL`、だめなら null
- `isBlockedAddress(ip)` — 内部向けなど、読みに行ってはいけない IP なら true（IPv4・IPv6）
- `extractTitle(html)`・`detectCharset(contentType, bytes)`・`decodeEntities(text)`・`youtubeOembedUrl(url)`
- `/node`: `safeFetch`（名前解決した IP を検査する fetch）・`safeLookup`

## 使っているアプリ

- まほうのランプ（Cloudflare Workers。`worker/title.ts` から移す）
- 手話学習アプリ（Vercel。`api/title.ts` から移す）

## License

MIT
