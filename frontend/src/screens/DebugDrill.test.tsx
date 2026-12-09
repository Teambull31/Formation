// @vitest-environment jsdom
import { fireEvent, render, screen, waitFor } from '@testing-library/react'
import { beforeEach, expect, test, vi } from 'vitest'
import * as api from '../api'
import DebugDrill from './DebugDrill'

vi.mock('../api', async (orig) => {
  const real = await orig<typeof import('../api')>()
  return { ...real, getDebugs: vi.fn(), checkDebug: vi.fn() }
})

const item = (id: string, passed: boolean) => ({ lesson_id: id, lesson_title: `Leçon ${id}`, passed, title: `panne ${id}`,
  file: `${id}.yml`, symptom: 's', seen_in: `vu ${id}`, hints: ['h'], broken: 'a:\nb: 1\n' })

beforeEach(() => localStorage.clear())

test('propose d\'abord la panne pas réparée, renvoie à la leçon, passe à la suivante', async () => {
  vi.mocked(api.getDebugs).mockResolvedValue([item('ci1', true), item('ci2', false)])
  vi.mocked(api.checkDebug).mockResolvedValue({ passed: true, output: 'ok' })
  const onOpen = vi.fn()
  render(<DebugDrill onOpen={onOpen} />)
  expect(await screen.findByText('Débug : panne ci2')).toBeTruthy()
  expect(screen.getByText('1/2 panne(s) réparée(s)')).toBeTruthy()
  fireEvent.click(screen.getByText('Indice 1/2'))
  fireEvent.click(screen.getByText('Revoir'))
  expect(onOpen).toHaveBeenCalledWith('ci2', 'vu ci2')
  fireEvent.click(screen.getByText('Vérifier'))
  await waitFor(() => expect(screen.getByText(/^2\/2 panne\(s\) réparée\(s\) ✓/)).toBeTruthy())
  expect(screen.getByText('Débug : panne ci2')).toBeTruthy() // reste affichée : on voit « Réparé. »
  fireEvent.click(screen.getByText('Panne suivante →'))
  expect(screen.getByText('Débug : panne ci1')).toBeTruthy()
  expect(screen.queryByText(/Continuer la séance/)).toBeNull() // hors séance : pas de suite à proposer
})

test('dans la séance (lien du rappel) : la suite mène aux révisions, panne réparée ou pas', async () => {
  vi.mocked(api.getDebugs).mockResolvedValue([item('ci1', false)])
  const onContinue = vi.fn()
  render(<DebugDrill onOpen={() => {}} onContinue={onContinue} />)
  fireEvent.click(await screen.findByText('Continuer la séance : révisions →'))
  expect(onContinue).toHaveBeenCalledOnce()
})

test('rien de lu : dit comment débloquer les pannes', async () => {
  vi.mocked(api.getDebugs).mockResolvedValue([])
  render(<DebugDrill onOpen={() => {}} />)
  expect(await screen.findByText(/Termine une leçon/)).toBeTruthy()
})
