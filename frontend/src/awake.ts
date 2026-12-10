// Mode concentration sur téléphone : l'écran ne s'éteint pas pendant qu'on lit ou réfléchit (Screen Wake Lock).
// Rendu après `idleMs` sans toucher l'écran, pour qu'un téléphone oublié sur une leçon finisse par s'éteindre ;
// repris au toucher suivant et au retour dans l'appli (le navigateur le rend quand l'onglet est caché).
// Renvoie la fonction qui arrête tout. Navigateur sans Wake Lock : ne fait rien.
export function keepAwake(idleMs = 5 * 60_000): () => void {
  if (!('wakeLock' in navigator)) return () => {}
  let lock: WakeLockSentinel | null = null
  let asking = false // une seule demande à la fois
  let off = false
  let timer = 0
  const poke = () => {
    clearTimeout(timer)
    timer = window.setTimeout(() => { void lock?.release() }, idleMs)
    if (lock || asking || document.visibilityState !== 'visible') return
    asking = true
    navigator.wakeLock.request('screen').then((l) => {
      if (off) { void l.release(); return } // arrêté pendant la demande
      lock = l
      l.addEventListener('release', () => { if (lock === l) lock = null })
    }).catch(() => { /* refusé (batterie faible…) : l'écran suit son réglage habituel */ }).finally(() => { asking = false })
  }
  poke()
  document.addEventListener('pointerdown', poke)
  document.addEventListener('visibilitychange', poke)
  return () => {
    off = true
    clearTimeout(timer)
    document.removeEventListener('pointerdown', poke)
    document.removeEventListener('visibilitychange', poke)
    void lock?.release()
  }
}
