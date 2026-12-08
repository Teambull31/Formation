import { useState } from 'react'
import { checkDebug, type DebugEx } from '../api'

// Débug : un fichier cassé, une panne déjà vue dans la leçon. Rien à installer : on répare ici, même sur téléphone.
export default function Debug({ lessonId, ex, onSeen, onPassed }: { lessonId: string; ex: DebugEx; onSeen: () => void; onPassed?: () => void }) {
  const key = `debug:${lessonId}`
  const [text, setText] = useState(() => { try { return localStorage.getItem(key) ?? ex.broken } catch { return ex.broken } })
  const [res, setRes] = useState<{ passed: boolean; output: string } | null>(null)
  const [hints, setHints] = useState(0)
  const [busy, setBusy] = useState(false)
  const lines = text.split('\n').length
  const edit = (v: string) => { setText(v); try { localStorage.setItem(key, v) } catch { /* facultatif */ } }
  const verify = () => {
    setBusy(true)
    checkDebug(lessonId, text)
      .then((r) => {
        setRes(r)
        if (!r.passed) return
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
      <p className="note">Vu dans la leçon : « {ex.seen_in} » <button className="btn ghost" onClick={onSeen}>Revoir</button></p>
      <label className="tag" htmlFor={`dbg-${lessonId}`}>{ex.file}</label>
      {/* numéros de ligne : le symptôme et la piste disent « ligne 7 » ; sur téléphone, on ne compte pas */}
      <div className="code-wrap">
        <pre className="gutter" aria-hidden>{Array.from({ length: lines }, (_, i) => i + 1).join('\n')}</pre>
        <textarea id={`dbg-${lessonId}`} className="area code-edit" rows={lines + 1}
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
      <div className="row wrapf">
        <button className="btn term" disabled={busy} onClick={verify}>Vérifier</button>
        {hints < ex.hints.length && <button className="btn ghost" onClick={() => setHints(hints + 1)}>Indice {hints + 1}/{ex.hints.length}</button>}
        <button className="btn ghost" onClick={() => { edit(ex.broken); setRes(null) }}>Recommencer</button>
      </div>
      {ex.hints.slice(0, hints).map((h, i) => <p key={i} className="note">Indice {i + 1} : {h}</p>)}
      {res && <><p role="status">{res.passed ? 'Réparé.' : 'Pas encore.'}</p><pre className="out">{res.output}</pre></>}
    </div>
  )
}
