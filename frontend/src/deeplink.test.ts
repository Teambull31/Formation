// @vitest-environment jsdom
import { expect, test } from 'vitest'
import { fromUrl, saveLast, startAt } from './deeplink'

test('lien direct vers un onglet et un sous-onglet, repli sur la quête', () => {
  expect(fromUrl('?tab=ecoute')).toEqual({ tab: 'Écoute', sub: 'qcm' })
  expect(fromUrl('?tab=revisions&sub=cartes')).toEqual({ tab: 'Révisions', sub: 'cartes' })
  expect(fromUrl('?tab=nope&sub=pirate')).toEqual({ tab: 'Quête', sub: 'qcm' })
  expect(fromUrl('')).toEqual({ tab: 'Quête', sub: 'qcm' })
})

test('reprise : dernier onglet et leçon si récents, le lien explicite gagne', () => {
  localStorage.clear()
  expect(startAt('', 1000)).toEqual({ tab: 'Quête', sub: 'qcm', lessonId: null, step: null, mini: false, seance: null })
  saveLast({ tab: 'Leçon', sub: 'qcm', lessonId: 'ci4' }, 1000)
  expect(startAt('', 1000 + 3600_000)).toEqual({ tab: 'Leçon', sub: 'qcm', lessonId: 'ci4', step: null, mini: false, seance: null })
  expect(startAt('?tab=lecon&lesson=ci3&step=tp', 1000)).toMatchObject({ tab: 'Leçon', lessonId: 'ci3', step: 'tp' })
  expect(startAt('?tab=lecon&lesson=../x y&step=rm', 1000)).toMatchObject({ lessonId: null, step: null })
  expect(startAt('?tab=revisions&sub=cartes&mini=1', 1000)).toMatchObject({ tab: 'Révisions', sub: 'cartes', mini: true })
  expect(startAt('?tab=revisions&seance=fast', 1000)).toMatchObject({ tab: 'Révisions', sub: 'qcm', seance: 'fast' })
  expect(startAt('?tab=revisions&seance=consolidate', 1000).seance).toBe('normal') // pas « fast » : séance normale
  expect(startAt('?tab=revisions', 1000).seance).toBeNull() // sans le paramètre : pas de séance, comme avant
  expect(startAt('', 1000 + 13 * 3600_000).tab).toBe('Quête') // plus de 12 h : retour à la quête
  expect(startAt('?tab=ecoute', 1000).tab).toBe('Écoute')
  localStorage.setItem('reprise', '{pas du json')
  expect(startAt('', 1000).tab).toBe('Quête')
})
