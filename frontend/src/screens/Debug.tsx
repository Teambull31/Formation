import { useRef, useState } from 'react'
import { checkDebug, type DebugEx } from '../api'
import { shiftLines } from '../shiftLines'

// Débug : un fichier cassé, une panne déjà vue dans la leçon. Rien à installer : on répare ici, même sur téléphone.
export default function Debug({ lessonId, ex, onSeen, onPassed }: { lessonId: string; ex: DebugEx; onSeen: () => void; onPassed?: () => void }) {
  const key = `debug:${lessonId}`
  const [text, setText] = useState(() => { try { return localStorage.getItem(key) ?? ex.broken } catch { return ex.broken } })
  const [res, setRes] = useState<{ passed: boolean; output: string; xp?: number } | null>(null)
  const [hints, setHints] = useState(0)
  const [busy, setBusy] = useState(false)
  const [fails, setFails] = useState(0) // essais ratés : au 2e, on propose l'indice suivant plutôt que de s'acharner
  const lines = text.split('\n').length
  // chercher avant de voir la réponse fait retenir : l'extrait du cours est l'indice 1, puis du plus vague au plus précis
  const total = ex.hints.length + 1
  const edit = (v: string) => { setText(v); try { localStorage.setItem(key, v) } catch { /* facultatif */ } }
  const area = useRef<HTMLTextAreaElement>(null)
  const shift = (dir: 1 | -1) => {
    const t = area.current
    if (!t) return
    const r = shiftLines(text, t.selectionStart, t.selectionEnd, dir)
    edit(r.text)
    requestAnimationFrame(() => { t.focus(); t.setSelectionRange(r.a, r.b) })
  }
  const verify = () => {
    setBusy(true)
    checkDebug(lessonId, text)
      .then((r) => {
        setRes(r)
        if (!r.passed) { setFails((n) => n + 1); return }
        try { localStorage.removeItem(key) } catch { /* facultatif */ } // réparé : la prochaine fois, on repart du fichier cassé
        onPassed?.()
      })
      .catch((e: Error) => setRes({ passed: false, output: e.message }))
      .finally(() => setBusy(false))
  }
  return (
    <div className="card">
      <h2>Débug : {ex.title}</h2>
      <p className="tag">Symptôme</p>
      <pre className="out">{ex.symptom}</pre>
      <p className="note">Panne déjà vue dans la leçon. Cherche d'abord : l'extrait du cours est l'indice 1.</p>
      <label className="tag" htmlFor={`dbg-${lessonId}`}>{ex.file}</label>
      {/* numéros de ligne : le symptôme et la piste disent « ligne 7 » ; sur téléphone, on ne compte pas */}
      <div className="code-wrap">
        <pre className="gutter" aria-hidden>{Array.from({ length: lines }, (_, i) => i + 1).join('\n')}</pre>
        <textarea ref={area} id={`dbg-${lessonId}`} className="area code-edit" rows={lines + 1}
          spellCheck={false} autoCapitalize="off" autoCorrect="off" value={text}
          onChange={(e) => edit(e.target.value)}
          onKeyDown={(e) => {
            if (e.key !== 'Tab') return // Tab insère deux espaces : en YAML, l'indentation est le sens
            e.preventDefault()
            const t = e.currentTarget, a = t.selectionStart
            edit(text.slice(0, a) + '  ' + text.slice(t.selectionEnd))
            requestAnimationFrame(() => { t.selectionStart = t.selectionEnd = a + 2 })
          }} />
      </div>
      {/* pas de touche Tab sur téléphone : décaler la ligne du curseur (ou la sélection) de deux espaces */}
      <div className="row toolbar">
        <button className="chip" onMouseDown={(e) => e.preventDefault()} onClick={() => shift(-1)} aria-label="Retirer deux espaces">⇤ −2</button>
        <button className="chip" onMouseDown={(e) => e.preventDefault()} onClick={() => shift(1)} aria-label="Ajouter deux espaces">⇥ +2</button>
        <span className="time">décale la ligne du curseur</span>
      </div>
      <div className="row wrapf">
        <button className="btn term" disabled={busy} onClick={verify}>Vérifier</button>
        {hints < total && <button className="btn ghost" onClick={() => setHints(hints + 1)}>Indice {hints + 1}/{total}</button>}
        <button className="btn ghost" onClick={() => { edit(ex.broken); setRes(null) }}>Recommencer</button>
      </div>
      {hints > 0 && <p className="note">Indice 1 : vu dans la leçon, « {ex.seen_in} » <button className="btn ghost" onClick={onSeen}>Revoir</button></p>}
      {ex.hints.slice(0, Math.max(0, hints - 1)).map((h, i) => <p key={i} className="note">Indice {i + 2} : {h}</p>)}
      {fails >= 2 && hints < total && !res?.passed && <p className="note">Bloqué ? L'indice {hints + 1} est fait pour ça.</p>}
      {res && <><p role="status" className={res.passed ? 'fb ok' : undefined}>{res.passed ? `Réparé.${res.xp ? ` +${res.xp} XP · devenue une carte, elle reviendra dans tes révisions.` : ''}` : 'Pas encore.'}</p><pre className="out">{res.output}</pre>
        {/* réussi, même à tâtons : la règle dite tout de suite fixe le pourquoi (indice du milieu = la cause, comme la carte) */}
        {res.passed && <p className="note">À retenir : {ex.hints[Math.floor(ex.hints.length / 2)]}</p>}</>}
    </div>
  )
}
