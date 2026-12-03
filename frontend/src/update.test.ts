import { expect, test } from 'vitest'
import { bundleOf, staleBundle } from './update'

test('détecte une nouvelle version, jamais hors réseau', async () => {
  const page = (h: string) => `<script type="module" crossorigin src="/assets/index-${h}.js"></script>`
  expect(bundleOf(page('Dt7VgO0E'))).toBe('index-Dt7VgO0E.js')
  expect(await staleBundle('index-old.js', async () => page('new'))).toBe(true)
  expect(await staleBundle('index-new.js', async () => page('new'))).toBe(false)
  expect(await staleBundle('index-old.js', () => Promise.reject(new Error('hors réseau')))).toBe(false)
  expect(await staleBundle(null, async () => page('new'))).toBe(false) // dev (vite) : pas de bundle haché
})
