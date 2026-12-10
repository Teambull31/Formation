// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from '@testing-library/react'
import { afterEach, expect, test, vi } from 'vitest'

vi.mock('../api', async (orig) => ({ ...(await orig<typeof import('../api')>()), getTutor: vi.fn(), askTutor: vi.fn(), tutorCard: vi.fn() }))
import * as api from '../api'
import Tutor from './Tutor'

afterEach(() => { cleanup(); vi.resetAllMocks() })

const pages = ['Page un sur les jobs', 'Page deux : un runner exécute les jobs']

test('question envoyée avec la page lue et celle qui en parle, attente visible, réponse gardée en carte', async () => {
  const q = { id: 7, question: 'À quoi sert un runner ?', card: false }
  vi.mocked(api.getTutor)
    .mockResolvedValueOnce([])
    .mockResolvedValueOnce([{ ...q, answer: null, mode: null }])
    .mockResolvedValue([{ ...q, answer: 'Un **runner** exécute les jobs. <img src=x onerror=alert(1)>', mode: 'ollama' }])
  vi.mocked(api.askTutor).mockResolvedValue({ id: 7 })
  vi.mocked(api.tutorCard).mockResolvedValue({ id: 'panne-1' })
  render(<Tutor lessonId="ci4" pages={pages} cur={0} pollMs={5} />)
  fireEvent.change(screen.getByLabelText('Ta question'), { target: { value: '  À quoi sert un runner ?  ' } })
  fireEvent.click(screen.getByText('Envoyer'))
  expect(await screen.findByText(/Le tuteur réfléchit/)).toBeTruthy()
  expect(api.askTutor).toHaveBeenCalledWith('ci4', 'À quoi sert un runner ?', `${pages[0]}\n\n${pages[1]}`)
  expect((await screen.findByText('runner')).tagName).toBe('STRONG') // relevée sans recharger la page, markdown rendu
  expect(document.querySelector('img')).toBeNull() // le HTML venu du modèle reste du texte
  fireEvent.click(screen.getByText('Garder en carte'))
  expect(await screen.findByText('Carte ajoutée ✓')).toBeTruthy()
  expect(api.tutorCard).toHaveBeenCalledWith(7)
})

test('sans réponse du modèle : le message, et « Réessayer » renvoie la même question', async () => {
  vi.mocked(api.getTutor).mockResolvedValue([{ id: 3, question: 'Pourquoi un cache ?', answer: 'Ollama ne répond pas (PC éteint ?) : réessaie plus tard.', mode: 'erreur', card: false }])
  vi.mocked(api.askTutor).mockResolvedValue({ id: 4 })
  render(<Tutor lessonId="ci4" pages={pages} cur={1} pollMs={5} />)
  fireEvent.click(await screen.findByText('Réessayer'))
  expect(api.askTutor).toHaveBeenCalledWith('ci4', 'Pourquoi un cache ?', `${pages[1]}\n\n${pages[0]}`) // aucun mot commun : l'introduction
  expect(screen.queryByText('Garder en carte')).toBeNull() // pas de carte sans vraie réponse
})
