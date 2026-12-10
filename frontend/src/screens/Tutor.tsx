import { useEffect, useState } from 'react'
import { askTutor, getTutor, tutorCard, type TutorItem } from '../api'
import { bestPage } from '../pages'
import { renderLesson } from '../renderLesson'

// Tuteur de la leçon : une question libre, réponse du modèle local. La réponse se calcule sur le serveur
// (jusqu'à 1 à 2 min à froid) : on peut changer de page ou d'onglet, elle attend ici.
export default function Tutor({ lessonId, pages, cur, pollMs = 3000 }: { lessonId: string; pages: string[]; cur: number; pollMs?: number }) {
  const [items, setItems] = useState<TutorItem[]>([])
  const [q, setQ] = useState('')
  const [busy, setBusy] = useState(false)
  const [err, setErr] = useState('')
  const [secs, setSecs] = useState(0)
  const waiting = items.some((i) => i.answer === null)
  const load = () => getTutor(lessonId).then(setItems).catch(() => {})
  useEffect(() => { setItems([]); load() }, [lessonId])
  useEffect(() => {
    setSecs(0)
    if (!waiting) return
    const poll = setInterval(load, pollMs)
    const tick = setInterval(() => setSecs((s) => s + 1), 1000)
    return () => { clearInterval(poll); clearInterval(tick) }
  }, [waiting, lessonId, pollMs])
  const send = (question: string) => {
    const text = question.trim()
    if (text.length < 3 || waiting || busy) return
    // le cours envoyé au modèle : la page lue, plus celle qui parle le plus de la question (sans mot commun : l'introduction)
    const ctx = [...new Set([pages[cur], pages[bestPage(pages, text)]].filter(Boolean))].join('\n\n')
    setBusy(true)
    setErr('')
    askTutor(lessonId, text, ctx).then(() => { setQ(''); return load() })
      .catch((e: Error) => setErr(e.message)).finally(() => setBusy(false))
  }
  const keep = (id: number) => tutorCard(id)
    .then(() => setItems((xs) => xs.map((x) => (x.id === id ? { ...x, card: true } : x))))
    .catch((e: Error) => setErr(e.message))
  return (
    <div className="card">
      <p className="tag">Une question sur la leçon ?</p>
      <p className="time">Le modèle local répond en partant de la page lue. Il peut se tromper : le cours fait foi.</p>
      {items.map((i) => (
        <div key={i.id}>
          <p><b>Toi :</b> {i.question}</p>
          {i.answer === null
            ? <p className="time" role="status">Le tuteur réfléchit… {secs} s (jusqu'à 1 à 2 min). Continue à lire : la réponse t'attendra ici.</p>
            : (
              <div className={'fb' + (i.mode === 'ollama' ? ' ok' : '')} role="status">
                {/* le modèle répond en markdown (gras, listes, code) : même rendu que le cours, qui échappe tout HTML d'abord */}
                {i.mode === 'ollama'
                  ? <div className="course" dangerouslySetInnerHTML={{ __html: renderLesson(i.answer) }} />
                  : <p style={{ whiteSpace: 'pre-line' }}>{i.answer}</p>}
                {i.mode === 'ollama'
                  ? <button className="chip" disabled={i.card} onClick={() => keep(i.id)}>{i.card ? 'Carte ajoutée ✓' : 'Garder en carte'}</button>
                  : <button className="chip" disabled={waiting || busy} onClick={() => send(i.question)}>Réessayer</button>}
              </div>
            )}
        </div>
      ))}
      <textarea className="area" rows={2} maxLength={1000} value={q} aria-label="Ta question"
        placeholder="Ex. : à quoi sert un runner ?" onChange={(e) => setQ(e.target.value)} />
      <button className="btn" disabled={waiting || busy || q.trim().length < 3} onClick={() => send(q)}>Envoyer</button>
      {err && <p className="fb" role="alert">{err}</p>}
    </div>
  )
}
