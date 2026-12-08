// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { afterEach, beforeEach, expect, test, vi } from 'vitest'
import * as api from '../api'
import Debug from './Debug'

vi.mock('../api', async (orig) => {
  const real = await orig<typeof import('../api')>()
  return { ...real, checkDebug: vi.fn() }
})

const ex = { title: 'la CI', file: 'ci.yml', symptom: 'Invalid workflow file', seen_in: 'FAUX : with', hints: ['un', 'deux'], broken: 'a:\nb: 1\n' }

beforeEach(() => localStorage.clear())
afterEach(cleanup)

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
  expect(screen.getByText('À retenir : deux')).toBeTruthy() // le pourquoi, dit juste après la réussite
  expect(api.checkDebug).toHaveBeenCalledWith('ci1', 'a:\n  b: 1\n')
  expect(localStorage.getItem('debug:ci1')).toBeNull() // réparé : on repartira du fichier cassé
})

test('deux essais ratés : l\'indice suivant est proposé', async () => {
  vi.mocked(api.checkDebug).mockResolvedValue({ passed: false, output: 'pas encore' })
  render(<Debug lessonId="ci2" ex={ex} onSeen={() => {}} />)
  fireEvent.click(screen.getByText('Vérifier'))
  await screen.findByText('Pas encore.')
  expect(screen.queryByText(/Bloqué \?/)).toBeNull() // un seul essai : on laisse chercher
  fireEvent.click(screen.getByText('Vérifier'))
  expect(await screen.findByText("Bloqué ? L'indice 1 est fait pour ça.")).toBeTruthy()
})

test('téléphone sans touche Tab : ⇥ +2 décale la ligne du curseur', () => {
  render(<Debug lessonId="ci9" ex={{ ...ex, broken: 'a:\nb: 1' }} onSeen={() => {}} />)
  const t = screen.getByRole('textbox') as HTMLTextAreaElement
  t.setSelectionRange(4, 4)
  fireEvent.click(screen.getByLabelText('Ajouter deux espaces'))
  expect(t.value).toBe('a:\n  b: 1')
  fireEvent.click(screen.getByLabelText('Retirer deux espaces'))
  expect(t.value).toBe('a:\nb: 1')
})
