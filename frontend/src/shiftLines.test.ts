import { expect, test } from 'vitest'
import { shiftLines } from './shiftLines'

test('curseur seul : sa ligne gagne ou perd deux espaces, le curseur suit', () => {
  expect(shiftLines('a:\nb: 1', 4, 4, 1)).toEqual({ text: 'a:\n  b: 1', a: 6, b: 6 })
  expect(shiftLines('a:\n  b: 1', 4, 4, -1)).toEqual({ text: 'a:\nb: 1', a: 3, b: 3 }) // dans le retrait : début de ligne
  expect(shiftLines('\nx', 0, 0, 1)).toEqual({ text: '  \nx', a: 2, b: 2 })
})

test('sélection sur deux lignes : les deux bougent, la fin de ligne sélectionnée ne compte pas la suivante', () => {
  const t = 'on:\nwith:\n  python: 3\nend'
  const b = t.indexOf('end') // sélection jusqu'au début de « end » : « end » ne bouge pas
  expect(shiftLines(t, 4, b, 1).text).toBe('on:\n  with:\n    python: 3\nend')
  expect(shiftLines(' x', 0, 2, -1).text).toBe('x') // un seul espace : retiré sans erreur
})
