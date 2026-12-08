// @vitest-environment jsdom
import { fireEvent, render, screen, waitFor } from '@testing-library/react'
import { beforeEach, expect, test, vi } from 'vitest'
import * as api from '../api'
import Debug from './Debug'

vi.mock('../api', async (orig) => {
  const real = await orig<typeof import('../api')>()
  return { ...real, checkDebug: vi.fn() }
})

const ex = { title: 'la CI', file: 'ci.yml', symptom: 'Invalid workflow file', seen_in: 'FAUX : with', hints: ['un', 'deux'], broken: 'a:\nb: 1\n' }

beforeEach(() => localStorage.clear())

test('édite le fichier cassé, vérifie, révèle les indices un par un', async () => {
  vi.mocked(api.checkDebug).mockResolvedValue({ passed: true, output: 'réparé', xp: 30 })
  const onPassed = vi.fn()
  render(<Debug lessonId="ci1" ex={ex} onSeen={() => {}} onPassed={onPassed} />)
  const area = screen.getByLabelText('ci.yml') as HTMLTextAreaElement
  expect(area.value).toBe(ex.broken)
  expect(document.querySelector('.gutter')?.textContent).toBe('1\n2\n3') // numéros de ligne, comme dans le symptôme
  fireEvent.change(area, { target: { value: 'a:\n  b: 1\n' } })
  expect(localStorage.getItem('debug:ci1')).toBe('a:\n  b: 1\n') // brouillon gardé tant que ce n'est pas réparé
  expect(screen.queryByText(/FAUX : with/)).toBeNull() // l'extrait (presque la réponse) attend qu'on ait cherché
  fireEvent.click(screen.getByText('Indice 1/3'))
  expect(screen.getByText(/Indice 1 : vu dans la leçon, « FAUX : with »/)).toBeTruthy()
  fireEvent.click(screen.getByText('Indice 2/3'))
  expect(screen.getByText('Indice 2 : un')).toBeTruthy()
  expect(screen.queryByText('Indice 3 : deux')).toBeNull()
  fireEvent.click(screen.getByText('Vérifier'))
  await waitFor(() => expect(onPassed).toHaveBeenCalled())
  expect(screen.getByText('Réparé. +30 XP · devenue une carte, elle reviendra dans tes révisions.')).toBeTruthy() // la récompense se voit tout de suite
  expect(api.checkDebug).toHaveBeenCalledWith('ci1', 'a:\n  b: 1\n')
  expect(localStorage.getItem('debug:ci1')).toBeNull() // réparé : on repartira du fichier cassé
})
