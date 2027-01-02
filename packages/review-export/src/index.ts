export interface ReviewDay {
  day: string
  total: string
  star?: boolean
  items: readonly string[]
  fields: ReadonlyArray<readonly [string, string | null | undefined]>
  /** Only local raster data supplied explicitly by the host. No URL loading. */
  images?: ReadonlyArray<{ src: string; alt: string }>
}
export interface ReviewFilter {
  start?: string
  end?: string
  stars?: boolean
  exclude?: readonly string[]
  details?: boolean
  images?: boolean
}
/** Allow-list projection. Never spread a log, connection, note or backup into output. */
export function selectReports(days: readonly ReviewDay[], filter: ReviewFilter = {}): ReviewDay[] {
  const { start = '', end = '9999-12-31', stars, exclude = [], details = true, images = false } = filter
  return days
    .filter((d) => d.day >= start && d.day <= end && (!stars || d.star))
    .map((d) => ({
      day: d.day,
      total: d.total,
      star: !!d.star,
      items: details ? [...d.items] : [],
      fields: d.fields.filter(([key]) => !exclude.includes(key)).map(([key, value]) => [key, value] as const),
      images: images
        ? (d.images ?? [])
            .filter((img) => /^data:image\/(png|jpeg|webp);base64,[a-zA-Z0-9+/]+={0,2}$/.test(img.src))
            .map(({ src, alt }) => ({ src, alt }))
        : [],
    }))
    .sort((a, b) => a.day.localeCompare(b.day))
}
export function reviewText(title: string, range: string, days: readonly ReviewDay[], markdown = false) {
  const lines = [(markdown ? '# ' : '') + title, range, '']
  for (const d of days) {
    lines.push((markdown ? '## ' : '') + d.day + (d.star ? '　★ うまくいった日' : ''), d.total)
    for (const item of d.items) lines.push('- ' + item)
    for (const [key, value] of d.fields) if (value) lines.push('', (markdown ? '### ' : '') + key, value)
    lines.push('')
  }
  return lines.join('\n')
}
export function download(name: string, content: string, type = 'text/plain') {
  const url = URL.createObjectURL(new Blob([content], { type: type + ';charset=utf-8' }))
  const a = document.createElement('a')
  a.href = url
  a.download = name
  a.click()
  setTimeout(() => URL.revokeObjectURL(url), 15000)
}

export function periods(day: string): [string, string, string][] {
  const time = Date.parse(day + 'T00:00:00Z'),
    today = new Date(time)
  if (!Number.isFinite(time) || today.toISOString().slice(0, 10) !== day) throw Error('Invalid day')
  const offset = (today.getUTCDay() + 6) % 7
  const shift = (d: number) => new Date(time + d * 86400000).toISOString().slice(0, 10)
  const last = new Date(Date.UTC(today.getUTCFullYear(), today.getUTCMonth() + 1, 0))
    .toISOString()
    .slice(0, 10)
  return [
    ['今日', day, day],
    ['今週', shift(-offset), shift(6 - offset)],
    ['先週', shift(-offset - 7), shift(-1 - offset)],
    ['今月', day.slice(0, 7) + '-01', last],
    ['今年', day.slice(0, 4) + '-01-01', day.slice(0, 4) + '-12-31'],
    ['すべて', '2000-01-01', day],
  ]
}
