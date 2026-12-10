// @vitest-environment jsdom
import { afterEach, expect, test, vi } from 'vitest'
import { keepAwake } from './awake'

afterEach(() => { vi.useRealTimers(); delete (navigator as { wakeLock?: unknown }).wakeLock })

// faux Screen Wake Lock : chaque verrou prévient ses écouteurs « release » quand on le rend
function fakeWakeLock() {
  const locks: { release: ReturnType<typeof vi.fn> }[] = []
  const request = vi.fn(async () => {
    const ends: (() => void)[] = []
    const lock = { release: vi.fn(async () => { ends.forEach((f) => f()) }), addEventListener: (_: string, f: () => void) => { ends.push(f) } }
    locks.push(lock)
    return lock
  })
  Object.defineProperty(navigator, 'wakeLock', { value: { request }, configurable: true })
  return { request, locks }
}

test('écran gardé allumé, rendu après un temps sans toucher, repris au toucher, rendu à l\'arrêt', async () => {
  vi.useFakeTimers()
  const { request, locks } = fakeWakeLock()
  const stop = keepAwake(60_000)
  await vi.advanceTimersByTimeAsync(0)
  expect(request).toHaveBeenCalledWith('screen')
  await vi.advanceTimersByTimeAsync(30_000)
  document.dispatchEvent(new Event('pointerdown')) // toucher repousse l'échéance, sans redemander de verrou
  await vi.advanceTimersByTimeAsync(59_000)
  expect(locks[0].release).not.toHaveBeenCalled()
  expect(request).toHaveBeenCalledTimes(1)
  await vi.advanceTimersByTimeAsync(1_000) // téléphone oublié : l'écran peut s'éteindre
  expect(locks[0].release).toHaveBeenCalled()
  document.dispatchEvent(new Event('pointerdown'))
  await vi.advanceTimersByTimeAsync(0)
  expect(request).toHaveBeenCalledTimes(2)
  stop()
  expect(locks[1].release).toHaveBeenCalled()
  document.dispatchEvent(new Event('pointerdown')) // arrêté : plus rien ne redemande
  await vi.advanceTimersByTimeAsync(0)
  expect(request).toHaveBeenCalledTimes(2)
})

test('navigateur sans Wake Lock : rien ne casse', () => {
  expect(() => keepAwake()()).not.toThrow()
})
