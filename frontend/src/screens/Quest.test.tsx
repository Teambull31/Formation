// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from '@testing-library/react'
import { afterEach, expect, test, vi } from 'vitest'

vi.mock('../api', async (orig) => {
  const real = await orig<typeof import('../api')>()
  return { ...real, getQuest: vi.fn(), getTeam: vi.fn(), getReviews: vi.fn(), getPushKey: vi.fn(), getPlan: vi.fn() }
})
import * as api from '../api'
import Quest, { SESSION, SESSION_FAST } from './Quest'

afterEach(() => { cleanup(); vi.clearAllMocks() })

test('révisions en tête, TP en attente, suggestions et bandeau de rappel', async () => {
  vi.mocked(api.getQuest).mockResolvedValue({
    day: '2026-11-25', imposed_topic: null, bonus: null,
    steps: [{ kind: 'lesson', lesson_id: 'ci4', minutes: 10, xp: 20, done: false }],
    pending_tp: ['ci3'], review: { due: 3, done: false },
    week: { days: 2, goal: 4, dots: [false, true, false, true, false, false, false], today: 3 },
    suggestions: [{ kind: 'debug', id: 'ci1', label: 'Répare la panne « la CI » (ci1, 2 min)' },
      { kind: 'episode', id: 'ep05.mp3', label: 'À écouter : Épisode 5' },
      { kind: 'feynman', id: 'ci1', label: 'Explique ci1 à un junior (Feynman)' }],
  })
  vi.mocked(api.getTeam).mockResolvedValue({ xp: 0, level: 1, rank: 'Recrue', rank_capped: false, skills: {}, skill_levels: {}, tokens: 0, streak: 0, inventory: [] } as never)
  vi.mocked(api.getReviews).mockResolvedValue({ due: ['q1'], questions: [{ id: 'q1', text: '?', options: [], box: 0 }], boxes: [], intervals: [] })
  vi.mocked(api.getPushKey).mockResolvedValue({ key: 'k', subscribed: false, hour: 19 })
  vi.mocked(api.getPlan).mockResolvedValue({ started: false, start: null, today: null, days: [], late: 0 })
  const onStart = vi.fn()
  const onGo = vi.fn()
  render(<Quest onStart={onStart} onGo={onGo} />)
  expect(await screen.findByText('Révisions du jour · 3 à revoir')).toBeTruthy()
  expect(screen.getByText('2 / 4 jours')).toBeTruthy()
  fireEvent.click(await screen.findByText('Réviser'))
  expect(onGo).toHaveBeenLastCalledWith('Révisions', 'qcm', SESSION) // même séance que le bouton du haut
  fireEvent.click(screen.getByText('Ouvrir'))
  expect(onStart).toHaveBeenLastCalledWith('ci3', 'tp', false)
  fireEvent.click(screen.getByText('Répare la panne « la CI » (ci1, 2 min)'))
  expect(onGo).toHaveBeenLastCalledWith('Révisions', 'debug')
  fireEvent.click(screen.getByText('À écouter : Épisode 5'))
  expect(onGo).toHaveBeenLastCalledWith('Écoute')
  fireEvent.click(screen.getByText('Explique ci1 à un junior (Feynman)'))
  expect(onStart).toHaveBeenLastCalledWith('ci1', 'lesson', true)
  expect(screen.getByText('Bien démarrer')).toBeTruthy() // rappel pas actif : le guide de démarrage s'affiche
  expect(screen.getByText('Activer le rappel quotidien')).toBeTruthy()
})

test('« Ma séance du jour » commence par les révisions, puis la première étape', async () => {
  const base = { day: '2026-11-25', imposed_topic: null, bonus: null, pending_tp: [], suggestions: [],
    steps: [{ kind: 'lesson' as const, lesson_id: 'ci4', minutes: 10, xp: 20, done: true }, { kind: 'qcm' as const, lesson_id: 'ci4', minutes: 5, xp: 40, done: false }] }
  vi.mocked(api.getQuest).mockResolvedValueOnce({ ...base, review: { due: 2, done: false } }).mockResolvedValue({ ...base, review: null })
  vi.mocked(api.getTeam).mockResolvedValue({ xp: 0, level: 1, rank: 'R', rank_capped: false, skills: {}, skill_levels: {}, tokens: 0, streak: 0, inventory: [] } as never)
  vi.mocked(api.getReviews).mockResolvedValue({ due: [], questions: [], boxes: [], intervals: [] })
  vi.mocked(api.getPushKey).mockResolvedValue({ key: 'k', subscribed: true, hour: 19 })
  vi.mocked(api.getPlan).mockResolvedValue({ started: false, start: null, today: null, days: [], late: 0 })
  const onStart = vi.fn()
  const onGo = vi.fn()
  const { unmount } = render(<Quest onStart={onStart} onGo={onGo} />)
  fireEvent.click(await screen.findByText(/Ma séance du jour · 2 révisions \(≈ 1 min\) puis ci4/))
  expect(onGo).toHaveBeenCalledWith('Révisions', 'cartes', SESSION)
  unmount()
  render(<Quest onStart={onStart} onGo={onGo} />)
  fireEvent.click(await screen.findByText(/Ma séance du jour · QCM ci4 \(≈ 5 min\)/))
  expect(onStart).toHaveBeenCalledWith('ci4', 'qcm', false)
})

test('révisions faites : la ligne dit la fin, le reste attend demain, la séance passe à la leçon', async () => {
  vi.mocked(api.getQuest).mockResolvedValue({ day: '2026-12-09', imposed_topic: null, bonus: null, pending_tp: [], suggestions: [], pace: 'fast',
    steps: [{ kind: 'lesson' as const, lesson_id: 'ci4', minutes: 6, xp: 20, done: false }], review: { due: 20, done: true } })
  vi.mocked(api.getTeam).mockResolvedValue({ xp: 0, level: 1, rank: 'R', rank_capped: false, skills: {}, skill_levels: {}, tokens: 0, streak: 0, inventory: [] } as never)
  vi.mocked(api.getReviews).mockResolvedValue({ due: ['q1'], questions: [{ id: 'q1' }], boxes: [], intervals: [] } as never)
  vi.mocked(api.getPushKey).mockResolvedValue({ key: 'k', subscribed: true, hour: 19 })
  vi.mocked(api.getPlan).mockResolvedValue({ started: false, start: null, today: null, days: [], late: 0 })
  render(<Quest onStart={() => {}} onGo={() => {}} />)
  expect(await screen.findByText('Révisions du jour · faites')).toBeTruthy() // pas « 20 à revoir … fait »
  expect(screen.getByText('+15 XP gagnés · les 20 autres attendent demain')).toBeTruthy()
  expect(screen.getByText('Réviser encore')).toBeTruthy()
  expect(screen.getByText(/Ma séance du jour · Leçon ci4 \(≈ 6 min\)/)).toBeTruthy()
})

test('objectif daté : affiché sur l\'accueil avec son rythme, hors du bloc replié', async () => {
  vi.mocked(api.getQuest).mockResolvedValue({ day: '2026-11-26', imposed_topic: null, bonus: null, pending_tp: [], suggestions: [], review: null,
    steps: [{ kind: 'lesson', lesson_id: 'tf1', minutes: 10, xp: 20, done: false }] })
  vi.mocked(api.getTeam).mockResolvedValue({ xp: 0, level: 1, rank: 'R', rank_capped: false, skills: {}, skill_levels: {}, tokens: 0, streak: 0, inventory: [] } as never)
  vi.mocked(api.getReviews).mockResolvedValue({ due: [], questions: [], boxes: [], intervals: [] })
  vi.mocked(api.getPushKey).mockResolvedValue({ key: 'k', subscribed: true, hour: 19 })
  vi.mocked(api.getPlan).mockResolvedValue({ started: false, start: null, today: null, days: [], late: 0 })
  vi.spyOn(api, 'getCert').mockResolvedValue({ key: 'terraform', date: '2027-01-10', title: 'HashiCorp Terraform Associate', days_left: 45,
    options: [], pace: { left: 9, per_week: 2, recent: 2, on_track: true, advice: 'Il reste 9 leçon(s) : vise 2 par semaine.' } })
  render(<Quest onStart={() => {}} onGo={() => {}} />)
  await screen.findByText('Plan, profil et réglages', { exact: false }) // l'objectif a quitté le bloc replié
  expect(await screen.findByText(/Dans le rythme ✓/)).toBeTruthy()
  const objective = screen.getByText(/J-45/)
  expect(objective.isConnected && !objective.closest('details')).toBe(true)
})

test('retour après une pause : accueil sans reproche, plan recalé en un toucher', async () => {
  const base = { day: '2026-11-26', imposed_topic: null, bonus: null, pending_tp: [], suggestions: [], review: { due: 4, done: false },
    steps: [{ kind: 'lesson' as const, lesson_id: 'ci3', minutes: 10, xp: 20, done: false }] }
  vi.mocked(api.getQuest).mockResolvedValueOnce({ ...base, away: 4, plan_late: 3 }).mockResolvedValue({ ...base, away: 4, plan_late: 0 })
  vi.mocked(api.getTeam).mockResolvedValue({ xp: 0, level: 1, rank: 'R', rank_capped: false, skills: {}, skill_levels: {}, tokens: 0, streak: 0, inventory: [] } as never)
  vi.mocked(api.getReviews).mockResolvedValue({ due: [], questions: [], boxes: [], intervals: [] })
  vi.mocked(api.getPushKey).mockResolvedValue({ key: 'k', subscribed: true, hour: 19 })
  vi.mocked(api.getPlan).mockResolvedValue({ started: true, start: '2026-11-21', today: 6, days: [], late: 3 })
  const rebase = vi.spyOn(api, 'rebasePlan').mockResolvedValue({ ok: true })
  render(<Quest onStart={() => {}} onGo={() => {}} />)
  expect(await screen.findByText(/4 jours sans séance : ça arrive/)).toBeTruthy()
  fireEvent.click(screen.getByText(/Recaler mon plan sur aujourd'hui \(3 j de retard effacés\)/))
  expect(rebase).toHaveBeenCalled()
  expect(await screen.findByText('Plan recalé : plus de retard.')).toBeTruthy()
  expect(screen.queryByText(/Recaler mon plan/)).toBeNull()
})

test('séance : un gros tas de révisions est plafonné à 15 avant la leçon', async () => {
  vi.mocked(api.getQuest).mockResolvedValue({ day: '2026-12-02', imposed_topic: null, bonus: null, pending_tp: [], suggestions: [],
    steps: [{ kind: 'lesson' as const, lesson_id: 'ci4', minutes: 10, xp: 20, done: false }], review: { due: 47, done: false } })
  vi.mocked(api.getTeam).mockResolvedValue({ xp: 0, level: 1, rank: 'R', rank_capped: false, skills: {}, skill_levels: {}, tokens: 0, streak: 0, inventory: [] } as never)
  vi.mocked(api.getReviews).mockResolvedValue({ due: ['q1'], questions: [], boxes: [], intervals: [] })
  vi.mocked(api.getPushKey).mockResolvedValue({ key: 'k', subscribed: true, hour: 19 })
  vi.mocked(api.getPlan).mockResolvedValue({ started: false, start: null, today: null, days: [], late: 0 })
  const onGo = vi.fn()
  render(<Quest onStart={() => {}} onGo={onGo} />)
  fireEvent.click(await screen.findByText(/Ma séance du jour · 15 révisions \(≈ 8 min\) puis ci4/))
  expect(onGo).toHaveBeenCalledWith('Révisions', 'cartes', SESSION) // aucune question due : les cartes d'abord
  // la ligne Révisions promet la même séance (elle est cochée au bout de ces 15) : pas « 47 à revoir · ≈ 24 min »
  expect(screen.getByText('Révisions du jour · 15 à revoir')).toBeTruthy()
  expect(screen.getByText(/^≈ 8 min · \+15 XP/)).toBeTruthy()
})

test('révisions à plus de 85 % : la séance passe plus vite à la leçon (8 au lieu de 15)', async () => {
  vi.mocked(api.getQuest).mockResolvedValue({ day: '2026-12-08', imposed_topic: null, bonus: null, pending_tp: [], suggestions: [], pace: 'fast',
    steps: [{ kind: 'lesson' as const, lesson_id: 'ci4', minutes: 10, xp: 20, done: false }], review: { due: 27, done: false } })
  vi.mocked(api.getTeam).mockResolvedValue({ xp: 0, level: 1, rank: 'R', rank_capped: false, skills: {}, skill_levels: {}, tokens: 0, streak: 0, inventory: [] } as never)
  vi.mocked(api.getReviews).mockResolvedValue({ due: ['q1'], questions: [{ id: 'q1' }], boxes: [], intervals: [] } as never)
  vi.mocked(api.getPushKey).mockResolvedValue({ key: 'k', subscribed: true, hour: 19 })
  vi.mocked(api.getPlan).mockResolvedValue({ started: false, start: null, today: null, days: [], late: 0 })
  const onGo = vi.fn()
  render(<Quest onStart={() => {}} onGo={onGo} />)
  fireEvent.click(await screen.findByText(/Ma séance du jour · 8 révisions \(≈ 4 min\) puis ci4/))
  expect(onGo).toHaveBeenCalledWith('Révisions', 'qcm', SESSION_FAST)
  // la ligne des révisions promet la même séance : pas « 27 à revoir · ≈ 14 min »
  expect(screen.getByText('Révisions du jour · 8 à revoir')).toBeTruthy()
  expect(screen.getByText(/^≈ 4 min · \+15 XP/)).toBeTruthy()
})
