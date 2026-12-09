// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { afterEach, beforeEach, expect, test, vi } from 'vitest'

vi.mock('../api', async (orig) => {
  const real = await orig<typeof import('../api')>()
  return { ...real, getReviews: vi.fn(), answerQcm: vi.fn(), explainQcm: vi.fn(() => Promise.resolve({ explanation: '' })) }
})
import * as api from '../api'
import Review from './Review'

const data = {
  due: ['q1', 'q2'],
  questions: [
    { id: 'q1', text: 'Quelle commande ?', options: ['ls', 'touch'], box: 0 },
    { id: 'q2', text: 'Autre question ?', options: ['a', 'b'], box: 2 },
  ],
  boxes: [1, 0, 1, 0, 0],
  intervals: [1, 2, 4, 7, 14],
}

beforeEach(() => {
  vi.mocked(api.getReviews).mockResolvedValue(data)
})
afterEach(() => { cleanup(); vi.clearAllMocks() })

test('liste les questions dues et les 5 boîtes', async () => {
  render(<Review onOpen={() => {}} />)
  expect(await screen.findByText('Quelle commande ?')).toBeTruthy()
  expect(screen.getByText(/2 à réviser/)).toBeTruthy()
  expect(screen.getAllByRole('listitem')).toHaveLength(5)
})

test('bonne réponse puis fin de séance avec score', async () => {
  vi.mocked(api.answerQcm).mockResolvedValue({ correct: true, explanation: 'Bien vu', remedial_lesson_id: null })
  render(<Review onOpen={() => {}} />)
  const scroll = vi.fn()
  Element.prototype.scrollIntoView = scroll // absent de jsdom
  fireEvent.click(await screen.findByText('touch'))
  expect(await screen.findByText(/Correct\. Bien vu/)).toBeTruthy()
  expect(scroll).toHaveBeenCalledOnce() // « Question suivante » amenée en vue, une fois
  expect(scroll.mock.contexts[0]).toBe(screen.getByText('Question suivante'))
  expect(screen.queryByText('Ouvrir la mini-leçon')).toBeNull()
  fireEvent.click(screen.getByText('Question suivante'))
  vi.mocked(api.answerQcm).mockResolvedValue({ correct: false, explanation: 'Non', remedial_lesson_id: 'l9' })
  fireEvent.click(await screen.findByText('a'))
  await screen.findByText(/Raté\. Non/)
  fireEvent.click(screen.getByText('Terminer'))
  expect(await screen.findByText('1 / 2 correctes')).toBeTruthy()
  expect(api.answerQcm).toHaveBeenCalledWith('q1', 1, null) // confiance non indiquée
})

test('mauvaise réponse : lien vers la leçon corrective', async () => {
  vi.mocked(api.answerQcm).mockResolvedValue({ correct: false, explanation: 'Faux', remedial_lesson_id: 'l7' })
  const onOpen = vi.fn()
  render(<Review onOpen={onOpen} />)
  fireEvent.click(await screen.findByText('ls'))
  fireEvent.click(await screen.findByText('Ouvrir la mini-leçon'))
  expect(onOpen).toHaveBeenCalledWith('l7')
})

test('rien à réviser', async () => {
  vi.mocked(api.getReviews).mockResolvedValue({ due: [], questions: [], boxes: [0, 0, 0, 0, 0], intervals: [1, 2, 4, 7, 14] })
  render(<Review onOpen={() => {}} />)
  expect(await screen.findByText("Rien à réviser aujourd'hui")).toBeTruthy()
})

test('erreur API : message et réessai', async () => {
  vi.mocked(api.getReviews).mockRejectedValueOnce(new Error('boom'))
  render(<Review onOpen={() => {}} />)
  expect((await screen.findByRole('alert')).textContent).toContain('boom')
  fireEvent.click(screen.getByText('Réessayer'))
  expect(await screen.findByText('Quelle commande ?')).toBeTruthy()
})

test('erreur : « Revoir le passage » rouvre la leçon d\'origine sur la bonne réponse', async () => {
  vi.mocked(api.answerQcm).mockResolvedValue({ correct: false, explanation: 'touch crée le fichier.', remedial_lesson_id: null, lesson_id: 'lx1', answer: 'touch' })
  const onOpen = vi.fn()
  render(<Review onOpen={onOpen} />)
  fireEvent.click(await screen.findByText('ls'))
  fireEvent.click(await screen.findByText('Revoir le passage dans la leçon lx1'))
  expect(onOpen).toHaveBeenCalledWith('lx1', 'Quelle commande ? touch')
})

test('rien de dû : 3 questions d\'avance, réponse au clavier (2) puis Entrée', async () => {
  vi.mocked(api.getReviews).mockResolvedValue({ ...data, due: [], questions: [], ahead: [data.questions[0]] })
  vi.mocked(api.answerQcm).mockResolvedValue({ correct: true, explanation: 'touch crée un fichier.', remedial_lesson_id: null })
  render(<Review onOpen={() => {}} />)
  fireEvent.click(await screen.findByText("Réviser 1 question d'avance"))
  expect(screen.getByText('Quelle commande ?')).toBeTruthy()
  fireEvent.keyDown(window, { key: '2' })
  expect(await screen.findByText(/touch crée un fichier/)).toBeTruthy()
  expect(api.answerQcm).toHaveBeenCalledWith('q1', 1, null)
  // Entrée est ignorée tant que la réponse est en cours d'envoi : on réessaie jusqu'à ce qu'elle passe
  await waitFor(() => { fireEvent.keyDown(window, { key: 'Enter' }); expect(screen.getByText('Séance terminée')).toBeTruthy() })
})

test('en séance, au plus `limit` questions avant de continuer', async () => {
  const q = (id: string) => ({ id, text: `Question ${id}`, options: ['a', 'b'], box: 0 })
  vi.mocked(api.getReviews).mockResolvedValue({ due: ['1', '2', '3'], questions: [q('1'), q('2'), q('3')], boxes: [], intervals: [] })
  render(<Review onOpen={() => {}} limit={2} />)
  expect(await screen.findByText(/question 1 \/ 2/)).toBeTruthy()
})

test('erreur : correction tout de suite, explication du modèle quand elle arrive', async () => {
  vi.mocked(api.answerQcm).mockResolvedValue({ correct: false, explanation: 'Écrite.', remedial_lesson_id: null, answer: 'touch' })
  let done: (v: { explanation: string }) => void = () => {}
  vi.mocked(api.explainQcm).mockReturnValue(new Promise((r) => { done = r }))
  render(<Review onOpen={() => {}} />)
  fireEvent.click(await screen.findByText('ls'))
  expect(await screen.findByText(/Raté\. Bonne réponse : touch\. Écrite\./)).toBeTruthy()
  done({ explanation: 'ls liste, il ne crée rien.' })
  expect(await screen.findByText(/ls liste, il ne crée rien\./)).toBeTruthy()
  expect(api.explainQcm).toHaveBeenCalledWith('q1', 0)
})

test('dans la séance, la fin des questions ne dit pas « Séance terminée » : la suite est annoncée', async () => {
  vi.mocked(api.getReviews).mockResolvedValue({ ...data, due: [], questions: [], ahead: [data.questions[0]] })
  vi.mocked(api.answerQcm).mockResolvedValue({ correct: true, explanation: 'touch crée un fichier.', remedial_lesson_id: null })
  const go = vi.fn()
  render(<Review onOpen={() => {}} onContinue={go} limit={5} />)
  fireEvent.click(await screen.findByText("Réviser 1 question d'avance"))
  fireEvent.keyDown(window, { key: '2' })
  expect(await screen.findByText(/touch crée un fichier/)).toBeTruthy()
  await waitFor(() => { fireEvent.keyDown(window, { key: 'Enter' }); expect(screen.getByText('Questions faites ✓')).toBeTruthy() })
  expect(screen.queryByText('Séance terminée')).toBeNull()
  fireEvent.click(screen.getByText('Continuer la séance : cartes →'))
  expect(go).toHaveBeenCalledWith(1) // une question faite sur 5 places : les 4 autres iront aux cartes
})
