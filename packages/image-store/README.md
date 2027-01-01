# @shiodome47/image-store

合言葉つきの、非公開の画像の置き場です。棚（linkshelf）に画像を貼る・日記や宝地図に写真を入れる、といったときに使います。

- **サーバーの側**（`'@shiodome47/image-store'`）: Cloudflare Workers と R2（Cloudflare のファイルの置き場）で、画像を置く・読む
- **画面の側**（`'@shiodome47/image-store/client'`）: 大きな写真を縮めてから置く・合言葉を付けて読む。linkshelf の `uploadImage`・`loadImage` にそのまま渡せる

## 安全のための決まり

- 置くのも読むのも「合言葉」が要ります。画像の URL を知られても、合言葉が無ければ開けません
- 合言葉は、サーバーでは Workers のシークレットに、画面では各端末の設定に入れます（同期しない）。比べるときは、答えるまでの時間で中身を探られないよう、ハッシュどうしで比べます
- 画像の名前は、推測できないもの（ランダムな UUID）にします
- 既定では JPEG・PNG・WebP だけ、1 枚 10MB まで。本文は少しずつ読み、上限を超えたところでやめます（大きな本文をぜんぶメモリに載せない）
- 読むときは、ブラウザやほかの場所にキャッシュさせません。画像の中でスクリプトが動かないよう、CSP も付けます

**回数の制限は、使う側で付けてください**（Workers の `[[ratelimits]]` など）。

## 入れる

```bash
npm install @shiodome47/image-store
```

## サーバー: Cloudflare Workers + R2

`wrangler.toml` に R2 のバケットをつなぎ、合言葉をシークレットに入れます。

```toml
[[r2_buckets]]
binding = "IMAGES"
bucket_name = "my-app-images"
```

```bash
npx wrangler secret put IMAGE_TOKEN
```

```ts
// worker/index.ts
import { handleImages, isImageRequestPath, type ImageBucket } from '@shiodome47/image-store'

interface Env {
  IMAGES?: ImageBucket
  IMAGE_TOKEN?: string
}

export default {
  async fetch(request: Request, env: Env): Promise<Response> {
    const { pathname } = new URL(request.url)
    if (isImageRequestPath(pathname)) return handleImages(request, { bucket: env.IMAGES, token: env.IMAGE_TOKEN })
    // …
  },
}
```

| 窓口 | 中身 |
|---|---|
| `PUT /api/images` | 画像を置く（本文が画像、`Authorization: Bearer <合言葉>`）→ `201 { url: "/images/<名前>" }` |
| `GET /images/<名前>` | 画像を読む（`Authorization: Bearer <合言葉>`） |

置き場か合言葉が設定されていなければ 503、合言葉が違えば 401、画像でなければ 415、大きすぎれば 413 です。

### 選べること（`handleImages(request, options)`）

| 名前 | 既定 | 中身 |
|---|---|---|
| `bucket` | （要る） | 画像の置き場。R2 のバケット（`put`・`get` があれば何でもよい） |
| `token` | （要る） | 合言葉 |
| `uploadPath` | `'/api/images'` | 置く窓口 |
| `readPrefix` | `'/images/'` | 読む窓口の頭 |
| `maxBytes` | 10MB | 1 枚の上限 |
| `types` | JPEG・PNG・WebP | 受け付ける種類（`{ 'image/gif': 'gif' }` のように Content-Type → 拡張子） |
| `messages` | 日本語 | 断るときの文言（`unauthorized` など）を差し替える |

## 画面: linkshelf の棚につなぐ

```tsx
import { useMemo } from 'react'
import { LinkShelf } from 'linkshelf'
import { createImageClient } from '@shiodome47/image-store/client'

function Shelf({ token }: { token: string }) {
  // 合言葉は、端末ごとの設定から（localStorage など。使う側で決める）
  const images = useMemo(() => createImageClient({ token, messages: { needToken: '設定 → 画像 で合言葉を入れてください' } }), [token])
  return (
    <LinkShelf
      storage={storage}
      uploadImage={images.ready ? images.upload : undefined}
      pasteImagesAnywhere
      viewImages
      loadImage={images.load}
    />
  )
}
```

- `upload(file)`: 縮めてから置き、`{ url, title }` を返す（名前の既定は「画像（11/17 22:10）」）
- `load(url)`: この置き場の画像なら合言葉を付けて読んで `Blob` を返す。ほかのサイトの画像は URL のまま返す
- `ready`: 合言葉が入っているか（無ければ `uploadImage` を渡さない、など）

## 画面: 自分の画面で使う

```ts
import { createImageUrlCache, loadImage, uploadImage, isStoredImage } from '@shiodome47/image-store/client'

const { url } = await uploadImage(file, token) // 長い辺 2000px の WebP（使えなければ JPEG）に縮めてから置く
const blob = await loadImage(url, token)

// <img> に出すときは、表示用の URL（blob:）にして覚えておく（同じ画像を何度も読まない）
const urls = createImageUrlCache((url, token) => (isStoredImage(url) ? loadImage(url, token) : Promise.resolve(url)))
img.src = await urls.get(url, token)
```

| 関数 | 中身 |
|---|---|
| `shrinkImage(file, { maxSide, quality })` | 長い辺を縮め、WebP（使えなければ JPEG）にする。小さい画像（長い辺が上限以下で 1MB 未満）はそのまま |
| `uploadImage(file, token, { endpoint, shrink })` | 置いて `{ url }` を返す。断られたら、サーバーの文言で Error |
| `loadImage(url, token, { messages })` | 読んで `Blob` を返す。401・429・404 は、わかる文言の Error |
| `isStoredImage(url, prefix)` | 同じサイトの `/images/…` か |
| `pastedTitle(now, label)` | 置いた画像の名前（「画像（11/17 22:10）」） |
| `createImageClient(options)` | 上をまとめて、linkshelf に渡せる形にする |
| `createImageUrlCache(load)` | 表示用の URL を覚えておく。`clear()` で片づける |

## Vercel など、ほかのサーバーで使うとき

画面の側（縮める・置く・読む）は、どこでも使えます。サーバーの側は、`put`・`get` のある置き場を `bucket` に渡せば、Workers 以外でも動きます（`Request` と `Response` を使う入口のため）。
ただし、Vercel には R2 のような置き場が付いていないので、別の置き場（Vercel Blob など）をつなぐ形を、そのとき考えます。

## 使っているアプリ

- まほうのランプ（`worker/images.ts`・`src/images.ts` から移す）

## License

MIT
