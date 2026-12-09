// Lien direct (raccourcis de l'appli installée, notification) : /?tab=ecoute, /?tab=revisions&sub=cartes, /?tab=lecon&lesson=ci3&step=tp
export const TABS = ['Quête', 'Leçon', 'Équipe', 'Boss', 'Révisions', 'Écoute', 'Semaine'] as const
export type Tab = (typeof TABS)[number]
const SLUG: Record<string, Tab> = { quete: 'Quête', lecon: 'Leçon', equipe: 'Équipe', boss: 'Boss', revisions: 'Révisions', ecoute: 'Écoute', semaine: 'Semaine' }
const SUBS = ['qcm', 'cartes', 'debug', 'examen', 'entretien', 'glossaire'] as const
export type Sub = (typeof SUBS)[number]
export type Seance = 'fast' | 'normal' | null

export function fromUrl(search = typeof window === 'undefined' ? '' : window.location.search): { tab: Tab; sub: Sub } {
  const q = new URLSearchParams(search)
  const sub = q.get('sub') as Sub | null
  return { tab: SLUG[q.get('tab') ?? ''] ?? 'Quête', sub: sub && SUBS.includes(sub) ? sub : 'qcm' }
}

// Reprise : l'appli rouvre l'onglet (et la leçon) quittés il y a moins de RESUME_H heures. Stockage facultatif.
const KEY = 'reprise'
const RESUME_H = 12
export interface Last { tab: Tab; sub: Sub; lessonId: string | null; at: number }

export function saveLast(l: Omit<Last, 'at'>, now = Date.now()) {
  try { localStorage.setItem(KEY, JSON.stringify({ ...l, at: now })) } catch { /* navigation privée */ }
}

export function loadLast(now = Date.now()): Last | null {
  try {
    const l = JSON.parse(localStorage.getItem(KEY) ?? 'null') as Last | null
    return l && TABS.includes(l.tab) && now - l.at < RESUME_H * 3600_000 ? l : null
  } catch { return null }
}

/** Où démarrer : un lien explicite (?tab=) gagne, sinon la reprise, sinon la quête. */
export function startAt(search = typeof window === 'undefined' ? '' : window.location.search, now = Date.now()) {
  const q = new URLSearchParams(search)
  const lesson = q.get('lesson'), step = q.get('step')
  if (q.has('tab')) return { ...fromUrl(search), lessonId: lesson && /^[\w.-]{1,40}$/.test(lesson) ? lesson : null,
    step: (step === 'lesson' || step === 'qcm' || step === 'tp' ? step : null) as 'lesson' | 'qcm' | 'tp' | null, mini: q.get('mini') === '1',
    // ?seance= (rappel) : la séance plafonnée, comme « Ma séance du jour », qui finit sur la leçon
    seance: (q.has('seance') ? (q.get('seance') === 'fast' ? 'fast' : 'normal') : null) as Seance }
  const l = loadLast(now)
  return l ? { tab: l.tab, sub: l.sub, lessonId: l.lessonId, step: null as 'lesson' | 'qcm' | 'tp' | null, mini: false, seance: null as Seance }
    : { tab: 'Quête' as Tab, sub: 'qcm' as Sub, lessonId: null, step: null, mini: false, seance: null as Seance }
}
