// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { afterEach, expect, test, vi } from 'vitest'

vi.mock('../api', async (orig) => {
  const real = await orig<typeof import('../api')>()
  return { ...real, getLesson: vi.fn(), getLessons: vi.fn(), notePage: vi.fn(() => Promise.resolve({ counted: false })),
    completeStep: vi.fn(() => Promise.resolve({ ok: true })) }
})
import * as api from '../api'
import Lesson from './Lesson'

afterEach(() => { cleanup(); vi.clearAllMocks() })

const lesson = (id: string) => ({ id, title: `Leçon ${id}`, minutes: 5, body_md: 'Texte', qcm: [], tp: null })
const index = [
  { id: 'm1', title: 'M1', fiche: false, lessons: [{ id: 'a', title: 'A', minutes: 5 }, { id: 'b', title: 'B', minutes: 5 }] },
  { id: 'm2', title: 'M2', fiche: false, lessons: [{ id: 'c', title: 'C', minutes: 5 }] },
]

test('boutons précédente et suivante, y compris vers le module suivant', async () => {
  vi.mocked(api.getLesson).mockImplementation((id) => Promise.resolve(lesson(id)))
  vi.mocked(api.getLessons).mockResolvedValue(index)
  const onOpen = vi.fn()
  render(<Lesson id="b" onOpen={onOpen} />)
  fireEvent.click(await screen.findByText('Leçon suivante : C →'))
  expect(onOpen).toHaveBeenCalledWith('c')
  fireEvent.click(screen.getByText('← A'))
  expect(onOpen).toHaveBeenCalledWith('a')
})

test('pas de suivante sur la dernière leçon, rien hors catalogue', async () => {
  vi.mocked(api.getLesson).mockImplementation((id) => Promise.resolve(lesson(id)))
  vi.mocked(api.getLessons).mockResolvedValue(index)
  render(<Lesson id="c" onOpen={() => {}} />)
  expect(await screen.findByText('← B')).toBeTruthy()
  expect(screen.queryByText(/Leçon suivante/)).toBeNull()
  cleanup()
  render(<Lesson id="remediation" onOpen={() => {}} />)
  expect(await screen.findByText('Leçon remediation')).toBeTruthy()
  expect(screen.queryByRole('navigation')).toBeNull()
})

test('questions avant lecture puis QCM avec la confiance envoyée', async () => {
  const qcm = [{ id: 'q1', text: 'Où vit un workflow ?', options: ['.github/workflows', '/etc'] }]
  vi.mocked(api.getLesson).mockResolvedValue({ ...lesson('a'), qcm })
  vi.mocked(api.getLessons).mockResolvedValue(index)
  const ans = vi.spyOn(api, 'answerQcm').mockResolvedValue({ correct: false, explanation: 'Dans .github/workflows.', remedial_lesson_id: null, sure_wrong: true })
  render(<Lesson id="a" onOpen={() => {}} />)
  expect(await screen.findByText(/Avant de lire/)).toBeTruthy()
  expect(screen.getByText(/1 \/ 1/)).toBeTruthy()
  fireEvent.click(screen.getAllByText('/etc')[0])  // deviner ferme le bloc après la dernière question
  expect(screen.queryByText(/Avant de lire/)).toBeNull()
  fireEvent.click(screen.getByText('Sûr'))
  fireEvent.click(screen.getByText('/etc'))
  expect(await screen.findByText(/en étant sûr de toi/)).toBeTruthy()
  expect(ans).toHaveBeenCalledWith('q1', 1, true)
})

test('lecture par pages : une question entre deux pages, la fin sur la dernière', async () => {
  localStorage.clear()
  const long = 'mot '.repeat(250)
  const qcm = [{ id: 'q1', text: 'Question un ?', options: ['a', 'b'] }, { id: 'q2', text: 'Question deux ?', options: ['a', 'b'] }]
  vi.mocked(api.getLesson).mockResolvedValue({ ...lesson('a'), body_md: `## Partie 1\n${long}\n## Partie 2\n${long}`, qcm })
  vi.mocked(api.getLessons).mockResolvedValue(index)
  render(<Lesson id="a" kind="qcm" onOpen={() => {}} />)
  expect(await screen.findByText('Page 1 / 2')).toBeTruthy()
  expect(screen.getByText('Question un ?').closest('[hidden]')).toBeNull()
  expect(screen.getByText('Question deux ?').closest('[hidden]')).not.toBeNull()
  expect(screen.queryByText('Terminer la leçon')).toBeNull()
  fireEvent.click(screen.getByText('Page suivante →'))
  expect(screen.getByText('Page 2 / 2')).toBeTruthy()
  expect(screen.getByText('Question deux ?').closest('[hidden]')).toBeNull()
  expect(screen.getByText('Terminer la leçon')).toBeTruthy()
  fireEvent.click(screen.getByText('Tout sur une page'))
  expect(screen.getByText('Question un ?').closest('[hidden]')).toBeNull()
})

test('étape TP : ouverte directement sur la dernière page', async () => {
  localStorage.clear()
  const long = 'mot '.repeat(250)
  vi.mocked(api.getLesson).mockResolvedValue({ ...lesson('a'), body_md: `## Partie 1\n${long}\n## Partie 2\n${long}` })
  vi.mocked(api.getLessons).mockResolvedValue(index)
  render(<Lesson id="a" kind="tp" onOpen={() => {}} />)
  expect(await screen.findByText('Page 2 / 2')).toBeTruthy()
})

test('ouverte depuis une erreur : va à la page qui explique la réponse', async () => {
  localStorage.clear()
  const long = 'mot '.repeat(250)
  vi.mocked(api.getLesson).mockResolvedValue({ ...lesson('a'), body_md: `## Cache\n${long}\n## Secrets\nUn secret se lit avec secrets.NOM. ${long}` })
  vi.mocked(api.getLessons).mockResolvedValue(index)
  render(<Lesson id="a" focus="Comment lire un secret ? secrets.NOM" onOpen={() => {}} />)
  expect(await screen.findByText('Page 2 / 2')).toBeTruthy()
})

test('« Écouter » lit la page affichée à voix haute', async () => {
  localStorage.clear()
  const said: string[] = []
  vi.stubGlobal('SpeechSynthesisUtterance', class { text: string; constructor(t: string) { this.text = t } })
  vi.stubGlobal('speechSynthesis', { speak: (u: { text: string }) => said.push(u.text), cancel: vi.fn() })
  const long = 'mot '.repeat(250)
  vi.mocked(api.getLesson).mockResolvedValue({ ...lesson('a'), body_md: `## Partie 1\n**Important** ${long}\n## Partie 2\n${long}` })
  vi.mocked(api.getLessons).mockResolvedValue(index)
  render(<Lesson id="a" onOpen={() => {}} />)
  fireEvent.click(await screen.findByText('🔊 Écouter'))
  expect(said[0].startsWith('Partie 1\nImportant')).toBe(true)
  expect(screen.getByText('■ Stop')).toBeTruthy()
  vi.unstubAllGlobals()
})

test('« Tout lire » enchaîne les pages à voix haute puis annonce la fin', async () => {
  localStorage.clear()
  const said: string[] = []
  vi.stubGlobal('SpeechSynthesisUtterance', class { text: string; onend?: () => void; constructor(t: string) { this.text = t } })
  vi.stubGlobal('speechSynthesis', { speak: (u: { text: string; onend?: () => void }) => { said.push(u.text); setTimeout(() => u.onend?.(), 0) }, cancel: vi.fn() })
  const long = 'mot '.repeat(250)
  vi.mocked(api.getLesson).mockResolvedValue({ ...lesson('a'), body_md: `## Partie 1\n${long}\n## Partie 2\n${long}` })
  vi.mocked(api.getLessons).mockResolvedValue(index)
  render(<Lesson id="a" onOpen={() => {}} />)
  fireEvent.click(await screen.findByText('▶ Tout lire'))
  expect(await screen.findByText('Page 2 / 2')).toBeTruthy()
  await waitFor(() => expect(said.at(-1)).toBe('Fin de la leçon. Réponds au QCM pour la valider.'))
  expect(said.filter((t) => t.startsWith('Partie')).length).toBe(2)
  vi.unstubAllGlobals()
})

test('« Explique autrement » affiche la reformulation de la page', async () => {
  localStorage.clear()
  const long = 'mot '.repeat(250)
  vi.mocked(api.getLesson).mockResolvedValue({ ...lesson('a'), body_md: `## Partie 1\n${long}\n## Partie 2\n${long}` })
  vi.mocked(api.getLessons).mockResolvedValue(index)
  const r = vi.spyOn(api, 'rephrase').mockResolvedValue({ text: 'Comme une recette de cuisine.' })
  const m = vi.spyOn(api, 'markUnclear').mockResolvedValue({ ok: true })
  render(<Lesson id="a" onOpen={() => {}} />)
  fireEvent.click(await screen.findByText('Pas clair ? Explique autrement'))
  expect(await screen.findByText('Comme une recette de cuisine.')).toBeTruthy()
  expect(m).toHaveBeenCalledWith('a', 'Partie 1')  // la page est aussi notée pour « Semaine »
  expect(screen.getByText(/reviendra dans « Semaine »/)).toBeTruthy()
  expect(r.mock.calls[0][1].startsWith('## Partie 1')).toBe(true)
})

test('toucher un terme en gras montre sa définition et la leçon d\'origine', async () => {
  localStorage.clear()
  vi.mocked(api.getLesson).mockResolvedValue({ ...lesson('a'), body_md: 'On relance le **runner** ici.' })
  vi.mocked(api.getLessons).mockResolvedValue(index)
  vi.spyOn(api, 'getGlossary').mockResolvedValue({ runner: { term: 'runner', sentence: 'Un runner exécute les jobs.', lesson_id: 'ci1', title: 'Premier workflow' } })
  const onOpen = vi.fn()
  render(<Lesson id="a" onOpen={onOpen} />)
  fireEvent.click((await screen.findAllByText('runner'))[0])
  expect(await screen.findByText(/Un runner exécute les jobs/)).toBeTruthy()
  fireEvent.click(screen.getByText('Vu dans « Premier workflow » →'))
  expect(onOpen).toHaveBeenCalledWith('ci1')
})

test('annonce la panne de fin de leçon comme objectif, avant de lire', async () => {
  const debug = { title: 'la CI qui ne démarre jamais', file: 'ci.yml', symptom: 's', seen_in: 'Texte', hints: ['h'], broken: 'a: 1\n' }
  vi.mocked(api.getLesson).mockResolvedValue({ ...lesson('a'), debug })
  vi.mocked(api.getLessons).mockResolvedValue(index)
  render(<Lesson id="a" onOpen={() => {}} />)
  expect(await screen.findByText('Objectif : à la fin, réparer « la CI qui ne démarre jamais » (ci.yml).')).toBeTruthy()
})

test('tourner une page fait compter la journée ; la reprise vient du serveur sur un autre appareil', async () => {
  localStorage.clear()
  const long = 'mot '.repeat(250)
  vi.mocked(api.notePage).mockResolvedValue({ counted: true })
  vi.mocked(api.getLesson).mockResolvedValue({ ...lesson('a'), body_md: `## Partie 1\n${long}\n## Partie 2\n${long}\n## Partie 3\n${long}`, page: 1 })
  vi.mocked(api.getLessons).mockResolvedValue(index)
  render(<Lesson id="a" onOpen={() => {}} />)
  expect(await screen.findByText('Page 2 / 3')).toBeTruthy() // rien sur cet appareil : la page lue ailleurs
  expect(screen.getByText('· encore ≈ 1 min')).toBeTruthy() // une page de 250 mots reste
  fireEvent.click(screen.getByText('Page suivante →'))
  expect(api.notePage).toHaveBeenCalledWith('a', 2)
  expect(await screen.findByText('Page lue : la journée compte ✓')).toBeTruthy()
})

test('catalogue : « Continuer » vers la suite, ✓ sur les leçons faites, autres modules repliés', async () => {
  vi.mocked(api.getLessons).mockResolvedValue([
    { id: 'm1', title: 'M1', fiche: false, lessons: [{ id: 'a', title: 'A', minutes: 5, done: true }, { id: 'b', title: 'B', minutes: 7, read_min: 2, next: true }] },
    { id: 'm2', title: 'M2', fiche: false, lessons: [{ id: 'c', title: 'C', minutes: 5 }] },
  ])
  const onOpen = vi.fn()
  render(<Lesson id={null} onOpen={onOpen} />)
  fireEvent.click(await screen.findByText('▶ Continuer : B · lecture ≈ 2 min')) // le temps de lire, pas 7 min de leçon+QCM+TP
  expect(onOpen).toHaveBeenCalledWith('b')
  expect(screen.getByText('✓ A · 5 min')).toBeTruthy()
  const [m1, m2] = Array.from(document.querySelectorAll('details'))
  expect([m1.open, m2.open]).toEqual([true, false])
  expect(m1.querySelector('summary')?.textContent).toBe('M1 · 1/2 ✓')
})

test('dernière page atteinte, toutes les questions répondues : leçon et QCM comptés sans bouton', async () => {
  localStorage.clear()
  const long = 'mot '.repeat(250)
  const qcm = [{ id: 'q1', text: 'Question un ?', options: ['a', 'b'] }, { id: 'q2', text: 'Question deux ?', options: ['a', 'b'] }]
  vi.mocked(api.getLesson).mockResolvedValue({ ...lesson('a'), body_md: `## Partie 1\n${long}\n## Partie 2\n${long}`, qcm })
  vi.spyOn(api, 'answerQcm').mockResolvedValue({ correct: true, explanation: '', remedial_lesson_id: null } as never)
  render(<Lesson id="a" onOpen={() => {}} />)
  fireEvent.click(await screen.findByText('Passer, je lis la leçon'))
  fireEvent.click(screen.getAllByText('a')[0]) // q1, sous la page 1
  fireEvent.click(screen.getByText('Page suivante →'))
  expect(await screen.findByText('Leçon terminée')).toBeTruthy() // pas de « Terminer » à ne pas oublier
  expect(api.completeStep).toHaveBeenCalledWith('lesson', 'a')
  expect(api.completeStep).not.toHaveBeenCalledWith('qcm', 'a') // une question sur deux : pas encore
  fireEvent.click(screen.getAllByText('a').at(-1)!) // q2, sur la dernière page
  expect(await screen.findByText('QCM validé')).toBeTruthy()
  expect(api.completeStep).toHaveBeenCalledWith('qcm', 'a')
})

test('leçon déjà faite : le serveur le dit, pas de « Terminer » à refaire', async () => {
  vi.mocked(api.getLesson).mockResolvedValue({ ...lesson('a'), done: ['lesson'] })
  render(<Lesson id="a" onOpen={() => {}} />)
  expect(await screen.findByText('Leçon terminée')).toBeTruthy()
})

test("l'XP gagnée s'affiche sur le bouton de l'étape finie", async () => {
  localStorage.clear()
  const long = 'mot '.repeat(250)
  vi.mocked(api.getLesson).mockResolvedValue({ ...lesson('a'), body_md: `## Partie 1\n${long}\n## Partie 2\n${long}` })
  vi.mocked(api.completeStep).mockResolvedValueOnce({ ok: true, xp: 20 })
  render(<Lesson id="a" onOpen={() => {}} />)
  fireEvent.click(await screen.findByText('Page suivante →'))
  expect(await screen.findByText('Leçon terminée · +20 XP')).toBeTruthy()
})

test('mode concentration : onglets cachés pendant la lecture, un bouton les rend ; le choix suit la leçon suivante', async () => {
  vi.mocked(api.getLesson).mockImplementation((id) => Promise.resolve(lesson(id)))
  vi.mocked(api.getLessons).mockResolvedValue(index)
  const zen = () => document.body.classList.contains('concentration')
  const release = vi.fn(async () => {})
  const request = vi.fn(async () => ({ release, addEventListener: () => {} }))
  Object.defineProperty(navigator, 'wakeLock', { value: { request }, configurable: true })
  render(<Lesson id="a" onOpen={() => {}} />)
  fireEvent.click(await screen.findByText('🎯 Concentration'))
  expect(zen()).toBe(true)
  await waitFor(() => expect(request).toHaveBeenCalledWith('screen')) // l'écran du téléphone reste allumé
  cleanup() // autre onglet : les onglets reviennent
  expect(zen()).toBe(false)
  render(<Lesson id={null} onOpen={() => {}} />) // le catalogue sert à naviguer : jamais caché
  await waitFor(() => expect(api.getLessons).toHaveBeenCalled())
  expect(zen()).toBe(false)
  cleanup()
  render(<Lesson id="b" onOpen={() => {}} />)
  await screen.findByText('Leçon b')
  expect(zen()).toBe(true)
  await waitFor(() => expect(request).toHaveBeenCalledTimes(2))
  const held = release.mock.calls.length
  fireEvent.click(screen.getByText('Afficher les onglets'))
  expect(zen()).toBe(false)
  expect(screen.queryByText('Afficher les onglets')).toBeNull()
  await waitFor(() => expect(release.mock.calls.length).toBeGreaterThan(held)) // et peut de nouveau s'éteindre
  delete (navigator as { wakeLock?: unknown }).wakeLock
})

test('reprise après une pause : la leçon repart une page plus tôt, sa question remet dans le sujet', async () => {
  localStorage.clear()
  const long = 'mot '.repeat(250)
  const body_md = `## Partie 1\n${long}\n## Partie 2\n${long}\n## Partie 3\n${long}`
  const qcm = ['un', 'deux', 'trois'].map((n) => ({ id: n, text: `Question ${n} ?`, options: ['a', 'b'] }))
  vi.mocked(api.getLesson).mockResolvedValue({ ...lesson('a'), body_md, qcm, page: 2, away: 12 })
  vi.mocked(api.getLessons).mockResolvedValue(index)
  render(<Lesson id="a" onOpen={() => {}} />)
  expect(await screen.findByText('Page 2 / 3')).toBeTruthy() // arrêtée page 3 il y a 12 jours
  expect(screen.getByText(/Reprise après 12 jours/)).toBeTruthy()
  expect(screen.getByText('Question deux ?').closest('[hidden]')).toBeNull() // la question de cette page attend en bas
  fireEvent.click(screen.getByText('Page suivante →'))
  expect(screen.getByText('Page 3 / 3')).toBeTruthy()
  expect(screen.queryByText(/Reprise après/)).toBeNull()
  cleanup()
  localStorage.clear()
  vi.mocked(api.getLesson).mockResolvedValue({ ...lesson('a'), body_md, qcm, page: 2, away: 0 }) // lue hier : on reprend où on en était
  render(<Lesson id="a" onOpen={() => {}} />)
  expect(await screen.findByText('Page 3 / 3')).toBeTruthy()
  expect(screen.queryByText(/Reprise après/)).toBeNull()
})
