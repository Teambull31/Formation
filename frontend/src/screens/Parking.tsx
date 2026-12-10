import { useEffect, useState } from 'react'
import { clearParked, getParking, parkThought, type Parked } from '../api'

// Parking à pensées (TDAH) : une idée qui distrait se note en deux gestes, sans quitter la page ; la tête se libère
// et la lecture continue. En fin de leçon (`review`), les idées garées reviennent, à traiter une par une.
export default function Parking({ review = false }: { review?: boolean }) {
  const [items, setItems] = useState<Parked[]>([])
  const [open, setOpen] = useState(false)
  const [text, setText] = useState('')
  const [saved, setSaved] = useState(false)
  useEffect(() => {
    // le bouton du haut et la liste de fin de leçon se tiennent à jour (mode « tout sur une page » : les deux sont affichés)
    const load = () => { getParking().then(setItems).catch(() => {}) }
    load()
    window.addEventListener('parking', load)
    return () => window.removeEventListener('parking', load)
  }, [])
  const changed = () => window.dispatchEvent(new Event('parking'))
  const park = () => {
    const t = text.trim()
    if (!t) return
    parkThought(t).then((r) => {
      // hors réseau : pas encore d'identifiant, la note part au retour du réseau
      setItems((xs) => [...xs, { id: r.id ?? -Date.now(), text: t, at: '' }])
      setText('')
      setOpen(false)
      setSaved(true)
      if (r.id) changed()
    }).catch(() => {})
  }
  const done = (id: number) => (id < 0 ? Promise.resolve() : clearParked(id))
    .then(() => { setItems((xs) => xs.filter((x) => x.id !== id)); changed() }).catch(() => {})
  if (review) {
    if (!items.length) return null
    return (
      <div className="card">
        <p className="tag">Idées garées pendant la lecture · {items.length}</p>
        {items.map((p) => (
          <div key={p.id} className="row between">
            <span>{p.text}</span>
            <button className="chip" style={{ whiteSpace: 'nowrap' }} onClick={() => done(p.id)}>Fait ✓</button>
          </div>
        ))}
      </div>
    )
  }
  return (
    <div>
      {open ? (
        <div className="row">
          <input className="area" autoFocus maxLength={300} value={text} aria-label="Ta pensée" placeholder="Ex. : rappeler le garage"
            onChange={(e) => setText(e.target.value)} onKeyDown={(e) => { if (e.key === 'Enter') park() }} />
          <button className="chip" disabled={!text.trim()} onClick={park}>Noter</button>
        </div>
      ) : (
        <button className="chip" onClick={() => { setOpen(true); setSaved(false) }}>💭 Une idée te distrait ? Gare-la</button>
      )}
      {saved && <span className="time" role="status"> Notée ✓ : elle t'attend en fin de leçon.</span>}
      {items.length > 0 && <span className="time"> · {items.length} idée{items.length > 1 ? 's' : ''} garée{items.length > 1 ? 's' : ''}</span>}
    </div>
  )
}
