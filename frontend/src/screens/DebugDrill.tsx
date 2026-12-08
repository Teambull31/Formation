import { useEffect, useState } from 'react'
import { getDebugs, type DebugItem } from '../api'
import Debug from './Debug'

// Révisions « Débug » : les pannes des leçons déjà lues, une à la fois, celles pas encore réparées d'abord.
export default function DebugDrill({ onOpen }: { onOpen: (lessonId: string, focus: string) => void }) {
  const [items, setItems] = useState<DebugItem[] | null>(null)
  const [at, setAt] = useState<string | null>(null) // panne choisie ; sinon la première pas réparée
  const [err, setErr] = useState('')
  useEffect(() => { getDebugs().then(setItems).catch((e: Error) => setErr(e.message || 'Erreur')) }, [])

  if (err) return <section className="screen wrap"><p className="note" role="alert">Impossible de charger les pannes : {err}</p></section>
  if (!items) return <section className="screen wrap"><p className="note">Chargement…</p></section>
  if (!items.length) return <section className="screen wrap"><h1>Débug</h1><p className="card">Termine une leçon : sa panne arrive ici, à réparer.</p></section>
  const fixed = items.filter((d) => d.passed).length
  const cur = items.find((d) => d.lesson_id === at) ?? items.find((d) => !d.passed) ?? items[0]
  const next = () => {
    const i = items.indexOf(cur), rest = [...items.slice(i + 1), ...items.slice(0, i)]
    setAt((rest.find((d) => !d.passed) ?? rest[0]).lesson_id)
  }
  return (
    <section className="screen wrap">
      <h1>Débug</h1>
      <p className="stat">{fixed}/{items.length} panne(s) réparée(s){fixed === items.length ? ' ✓ Refais-les : la deuxième fois, ça ancre.' : ''}</p>
      <p className="tag">{cur.lesson_id} · {cur.lesson_title}</p>
      <Debug key={cur.lesson_id} lessonId={cur.lesson_id} ex={cur} onSeen={() => onOpen(cur.lesson_id, cur.seen_in)}
        onPassed={() => { setAt(cur.lesson_id); setItems((xs) => xs && xs.map((d) => (d.lesson_id === cur.lesson_id ? { ...d, passed: true } : d))) }} />
      {items.length > 1 && <button className="btn ghost" onClick={next}>Panne suivante →</button>}
    </section>
  )
}
