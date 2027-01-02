import { expect, it } from 'vitest'
import { selectReports, reviewText, periods } from '../src/index.js'
const day = {
  day: '2027-01-02',
  total: '1コマ',
  star: true,
  fields: [
    ['原文', 'a\nb'],
    ['まとめ', 'c'],
  ] as const,
  items: ['私のメモ'],
  secret: 'secret',
  images: [
    { src: 'https://invalid', alt: 'external' },
    { src: 'data:image/jpeg;base64,UQ==', alt: 'photo' },
  ],
}
it('filters by period and star, without mutating the original', () => {
  const data = selectReports([day, { ...day, star: false }], {
    exclude: ['原文'],
    details: false,
    stars: true,
  })
  expect(data).toHaveLength(1)
  expect(data[0]).toMatchObject({ items: [], fields: [['まとめ', 'c']], images: [] })
  expect(data[0]).not.toHaveProperty('secret')
  expect(reviewText('t', 'r', data, true)).not.toContain('原文')
  expect(reviewText('t', 'r', [day])).toContain('a\nb')
  expect(selectReports([day], { start: '2027-01-03' })).toHaveLength(0)
})
it('accepts only explicit local print images and never embeds them in text', () => {
  const data = selectReports([day], { images: true })
  expect(data[0].images).toHaveLength(1)
  expect(reviewText('t', 'r', data, true)).not.toMatch(/secret|base64|https:/)
})
it('crosses year boundaries and leap days', () => {
  expect(periods(day.day)[1]).toEqual(['今週', '2026-12-28', '2027-01-03'])
  expect(periods('2028-02-01')[3][2]).toBe('2028-02-29')
})
