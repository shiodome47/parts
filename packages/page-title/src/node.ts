/**
 * Node（Vercel の関数など）で使う入口。
 *
 * Node のサーバーは、家や会社の中のネットワークにも届くことがある。URL の見た目（ホスト名）だけを検査しても、
 * 「名前解決すると内部の IP（10.x や 169.254.169.254）を返す」ように作った名前で、中を覗かれてしまう。
 * そこで、接続する直前に、名前解決した IP をすべて検査する（undici の Agent の lookup に差し込む）。
 *
 * 使う側で undici（npm install undici）を入れる。
 */
import { lookup as dnsLookup, type LookupAddress } from 'node:dns'
import { Agent, fetch as undiciFetch } from 'undici'
import { TIMEOUT_MS, fetchPageTitle as baseFetchPageTitle, handleTitle as baseHandleTitle, isBlockedAddress } from './index'
import type { FetchTitleOptions, TitleHandlerOptions } from './index'

export * from './index'

/** 名前解決の結果を検査してから接続する（内部の IP が 1 つでも混じっていれば断る） */
export function safeLookup(
  hostname: string,
  options: { all?: boolean; family?: number },
  callback: (err: NodeJS.ErrnoException | null, address: string | LookupAddress[], family?: number) => void,
): void {
  dnsLookup(hostname, { ...options, all: true }, (err, addresses) => {
    if (err) return callback(err, '')
    const list = addresses as LookupAddress[]
    if (list.length === 0 || list.some((a) => isBlockedAddress(a.address))) {
      const e: NodeJS.ErrnoException = new Error('blocked address')
      e.code = 'EBLOCKED'
      return callback(e, '')
    }
    if (options.all) return callback(null, list)
    callback(null, list[0].address, list[0].family)
  })
}

let agent: Agent | undefined

/** 名前解決した IP を検査する fetch（undici の fetch に、検査つきの Agent を付けたもの） */
export const safeFetch = ((input: string | URL, init?: RequestInit) => {
  agent ??= new Agent({
    connect: { lookup: safeLookup as never, timeout: TIMEOUT_MS },
    headersTimeout: TIMEOUT_MS,
    bodyTimeout: TIMEOUT_MS,
  })
  return undiciFetch(input, { ...(init as object), dispatcher: agent })
}) as unknown as typeof fetch

/** fetchPageTitle の Node 版（既定で safeFetch を使う） */
export function fetchPageTitle(raw: string, options: FetchTitleOptions = {}): Promise<string | null> {
  return baseFetchPageTitle(raw, { fetch: safeFetch, ...options })
}

/** handleTitle の Node 版（既定で safeFetch を使う） */
export function handleTitle(request: Request, options: TitleHandlerOptions = {}): Promise<Response> {
  return baseHandleTitle(request, { fetch: safeFetch, ...options })
}
