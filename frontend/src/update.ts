// Appli laissée ouverte en arrière-plan sur le téléphone : au retour, si une nouvelle version est en ligne,
// on recharge (onglet et leçon reviennent grâce à la reprise). Jamais en pleine activité : seulement après une absence.
const AWAY_MS = 10 * 60_000

/** Nom du bundle principal dans une page HTML (index-<hash>.js), ou null. */
export const bundleOf = (html: string) => /\/assets\/(index-[\w-]+\.js)/.exec(html)?.[1] ?? null

export async function staleBundle(current: string | null, fetchPage: () => Promise<string>): Promise<boolean> {
  if (!current) return false
  try {
    const next = bundleOf(await fetchPage())
    return !!next && next !== current
  } catch {
    return false // hors réseau : on garde la version en place
  }
}

export function watchUpdates() {
  let hiddenAt = 0
  document.addEventListener('visibilitychange', () => {
    if (document.hidden) { hiddenAt = Date.now(); return }
    if (!hiddenAt || Date.now() - hiddenAt < AWAY_MS) return
    const current = bundleOf(document.documentElement.innerHTML)
    staleBundle(current, () => fetch('/', { cache: 'no-store' }).then((r) => r.text()))
      .then((stale) => { if (stale) location.reload() })
  })
}
