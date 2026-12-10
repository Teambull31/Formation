import { lazy, Suspense, useCallback, useEffect, useRef, useState } from 'react'
import {
  answerQcm, audioUrl, getGlossary, markUnclear, rephrase, type GlossEntry, checkTp, realTp, completeStep, getHint, getLesson, getFiche, getLessons, isForbidden, notePage, startTp,
  type Lesson as L, type LessonIndex, type QcmResult, type StepKind,
} from '../api'
import { renderLesson } from '../renderLesson'
import { bestPage, speakable, splitPages } from '../pages'
import { pause, say } from '../speech'
import { keepAwake } from '../awake'
import { download, ficheHtml } from '../fiche'
import Debug from './Debug'
import Feynman from './Feynman'
import Keys from './Keys'
import Parking from './Parking'
import Recall from './Recall'
import Tutor from './Tutor'
import { correction, explainLater, optClass } from '../qcm'
import Confidence, { sureWrongNote } from './Confidence'
// xterm (~300 ko) chargé seulement quand un TP ouvre le terminal : l'appli démarre plus vite sur téléphone
const Terminal = lazy(() => import('./Terminal'))

const RATES = [1, 1.5, 2]
// repère d'une page : sa première ligne de texte (titre de section le plus souvent), retrouvée ensuite par bestPage
const excerpt = (md: string) => (md.split('\n').find((l) => l.trim()) ?? '').replace(/^#+\s*/, '').trim().slice(0, 200)
const THINK_MS = 6000 // temps de réflexion après une question lue

function Audio({ id }: { id: string }) {
  const [rate, setRate] = useState(1)
  const el = useRef<HTMLAudioElement>(null)
  const pick = (r: number) => { setRate(r); if (el.current) el.current.playbackRate = r }
  return (
    <div className="card">
      <audio controls preload="none" src={audioUrl(id)} ref={el} />
      <div className="row">
        {RATES.map((r) => (
          <button key={r} className="chip" aria-pressed={rate === r} onClick={() => pick(r)}>{r}x</button>
        ))}
      </div>
    </div>
  )
}

function Qcm({ q, onOpen, onAnswered }: { q: L['qcm'][number]; onOpen: (id: string) => void; onAnswered: () => void }) {
  const [res, setRes] = useState<{ chosen: number; r: QcmResult } | null>(null)
  const [err, setErr] = useState('')
  const [sure, setSure] = useState<boolean | null>(null)
  const pick = (i: number) =>
    answerQcm(q.id, i, sure).then((r) => {
      setRes({ chosen: i, r }); setErr(''); onAnswered()
      explainLater(q.id, i, r, (r2) => setRes((x) => (x?.r === r ? { chosen: i, r: r2 } : x)))
    }).catch((e: Error) => setErr(e.message))
  return (
    <div className="card">
      <p>{q.text}</p>
      {!res && <Confidence value={sure} onChange={setSure} />}
      {q.options.map((o, i) => (
        <button key={i} className={optClass(res, i, o)} disabled={!!res} onClick={() => pick(i)}>{o}</button>
      ))}
      {res && (
        <div className={'fb' + (res.r.correct ? ' ok' : '')} role="status">
          <p>{res.r.correct ? 'Correct.' : 'Raté.'}{correction(res.r)} {res.r.explanation}</p>
          {res.r.sure_wrong && <p><strong>{sureWrongNote}</strong></p>}
          {res.r.remedial_lesson_id && (
            <button className="btn ghost" onClick={() => onOpen(res.r.remedial_lesson_id!)}>Ouvrir la mini-leçon</button>
          )}
        </div>
      )}
      {err && <p className="note" role="alert">{err}</p>}
    </div>
  )
}

// Questions avant la lecture : deviner, même faux, prépare le cerveau à repérer les réponses. Rien n'est noté.
function PreQuestions({ qs }: { qs: L['qcm'] }) {
  // une question à la fois (3 au plus) : trois blocs de 4 longues réponses faisaient un mur avant même de lire
  const shown = qs.slice(0, 3)
  const [i, setI] = useState(0)
  const q = shown[i]
  if (!q) return null
  return (
    <div className="card">
      <p className="tag">Avant de lire · pas noté · {i + 1} / {shown.length}</p>
      <p className="note">Devine, même au hasard : chercher la réponse pendant la lecture fait mieux retenir.</p>
      <p>{q.text}</p>
      {q.options.map((o, k) => <button key={k} className="opt" onClick={() => setI(i + 1)}>{o}</button>)}
      <button className="btn ghost" onClick={() => setI(shown.length)}>Passer, je lis la leçon</button>
    </div>
  )
}

function Catalog({ onOpen }: { onOpen: (id: string) => void }) {
  const [mods, setMods] = useState<LessonIndex[] | null>(null)
  const [err, setErr] = useState('')
  useEffect(() => { getLessons().then(setMods).catch((e: Error) => setErr(e.message)) }, [])
  const saveFiches = (ids: string[], name: string) =>
    Promise.all(ids.map(getFiche))
      .then((fs) => download(name, ficheHtml('Fiches de révision', fs)))
      .catch((e: Error) => setErr(e.message))
  if (err) return <section className="screen wrap"><p className="note" role="alert">{err}</p></section>
  if (!mods) return <section className="screen wrap"><p className="note">Chargement…</p></section>
  const nxt = mods.flatMap((m) => m.lessons).find((l) => l.next)
  return (
    <section className="screen wrap">
      <h1>Leçons</h1>
      {/* une seule suite proposée ; les modules hors de la leçon en cours restent repliés (pas un mur de 67 boutons) */}
      {nxt && <button className="btn term" onClick={() => onOpen(nxt.id)}>▶ Continuer : {nxt.title} · {nxt.read_min ? `lecture ≈ ${nxt.read_min} min` : `${nxt.minutes} min`}</button>}
      {mods.some((m) => m.fiche) && (
        <button className="btn" onClick={() => saveFiches(mods.filter((m) => m.fiche).map((m) => m.id), 'fiches-revision.html')}>
          Télécharger toutes les fiches de révision
        </button>
      )}
      {mods.map((m) => (
        <details className="card" key={m.id} open={m.lessons.some((l) => l.next)}>
          <summary><b>{m.title}</b> · {m.lessons.filter((l) => l.done).length}/{m.lessons.length} ✓</summary>
          {m.fiche && (
            <button className="btn ghost" onClick={() => saveFiches([m.id], `fiche-${m.id}.html`)}>Fiche de révision ⬇</button>
          )}
          {m.lessons.map((l) => (
            <button key={l.id} className="btn ghost" onClick={() => onOpen(l.id)}>{l.done ? '✓ ' : ''}{l.title} · {l.minutes} min</button>
          ))}
        </details>
      ))}
    </section>
  )
}

interface Props {
  id: string | null
  kind?: StepKind | null // step kind the lesson was opened from
  done?: boolean // server-side done state of that step
  focus?: string // ouverte depuis une erreur : aller à la page qui explique ceci
  onOpen: (id: string) => void
}

export default function Lesson({ id, kind, done: initiallyDone, focus, onOpen }: Props) {
  const [les, setLes] = useState<L | null>(null)
  const [loadErr, setLoadErr] = useState('')
  const [banner, setBanner] = useState('') // action errors: shown above content, content stays
  const [local, setLocal] = useState(true) // false once the API/terminal answers 403 (phone/remote)
  const [hint, setHint] = useState('')
  const [level, setLevel] = useState(1)
  const [check, setCheck] = useState<{ passed: boolean; output: string } | null>(null)
  const [real, setReal] = useState<{ passed: boolean; output: string } | null>(null)
  const [done, setDone] = useState<string[]>(initiallyDone && kind ? [kind] : [])
  const [answered, setAnswered] = useState(0)
  const [gained, setGained] = useState<Record<string, number>>({}) // XP de l'étape, montrée sur son bouton
  const answeredN = useRef(0) // compteur synchrone : deux réponses rapprochées n'en perdent pas une
  const [counted, setCounted] = useState(false) // cette page a fait compter la journée
  const [busy, setBusy] = useState(false)
  const denied = useCallback(() => setLocal(false), [])
  const [dir, setDir] = useState('.') // TP sub-directory of the workspace, from /start
  const tpId = les?.tp?.id
  // lecture par pages courtes, une question du QCM entre deux pages ; « tout sur une page » reste possible
  const [page, setPage] = useState<number | null>(null) // null : page sauvegardée de cette leçon
  const [whole, setWhole] = useState(() => { try { return localStorage.getItem('lecture-entiere') === '1' } catch { return false } })
  // mode concentration : pendant la lecture, plus d'onglets à l'écran (moins de tentations d'aller ailleurs) ; gardé d'une leçon à l'autre
  const [zen, setZen] = useState(() => { try { return localStorage.getItem('concentration') === '1' } catch { return false } })
  useEffect(() => {
    // seulement quand la leçon s'affiche : le catalogue, le chargement ou une erreur gardent les onglets
    const on = zen && !!les
    document.body.classList.toggle('concentration', on)
    const release = on ? keepAwake() : undefined // et l'écran du téléphone reste allumé pendant la lecture
    return () => { release?.(); document.body.classList.remove('concentration') }
  }, [zen, les])
  const mark = (k: StepKind) => les && completeStep(k, les.id)
    .then((r) => { setBanner(''); setDone((d) => (d.includes(k) ? d : [...d, k])); if (r.xp) setGained((g) => ({ ...g, [k]: r.xp! })) })
    .catch((e: Error) => setBanner(e.message))
  const showPage = (n: number) => {
    setPage(n)
    window.scrollTo(0, 0)
    try { if (les) localStorage.setItem(`page:${les.id}`, String(n)) } catch { /* facultatif */ }
    // une page de plus lue (ou écoutée) fait compter la journée, comme trois cartes ; hors ligne, tant pis
    if (les) notePage(les.id, n).then((r) => { if (r.counted) setCounted(true) }).catch(() => {})
    // dernière page atteinte = leçon lue : un « Terminer » oublié laissait ses cartes hors des révisions
    if (les && n > 0 && n === splitPages(les.body_md).length - 1 && !done.includes('lesson')) mark('lesson')
  }
  const goPage = (n: number) => {
    if (typeof speechSynthesis !== 'undefined') speechSynthesis.cancel()
    setReading(false)
    all.current = false
    setReadingAll(false)
    showPage(n)
  }
  const [reading, setReading] = useState(false)
  const [other, setOther] = useState<{ page: number; text: string } | null>(null) // « explique autrement »
  const [otherBusy, setOtherBusy] = useState(false)
  const [gloss, setGloss] = useState<Record<string, GlossEntry>>({})
  const [term, setTerm] = useState<{ page: number; e: GlossEntry } | null>(null) // terme en gras touché
  useEffect(() => { getGlossary().then(setGloss).catch(() => {}) }, [])
  const onTerm = (page: number, el: EventTarget) => {
    const t = (el as HTMLElement).closest?.('strong')?.textContent?.trim().toLowerCase()
    const e = t ? gloss[t] : undefined
    if (e) setTerm(term?.e === e ? null : { page, e })
  }
  const [flagged, setFlagged] = useState<Set<number>>(new Set()) // pages notées « pas claires »
  const [readingAll, setReadingAll] = useState(false)
  const all = useRef(false)
  const canSpeak = typeof speechSynthesis !== 'undefined'
  const readAloud = (md: string) => {
    speechSynthesis.cancel()
    if (reading) return setReading(false)
    const u = new SpeechSynthesisUtterance(speakable(md))
    u.lang = 'fr-FR'
    u.onend = () => setReading(false)
    u.onerror = () => setReading(false)
    setReading(true)
    speechSynthesis.speak(u)
  }
  // lecture continue : page, puis sa question (options lues, temps de réflexion), page suivante… mains libres
  const readAll = async (pages: string[], from: number) => {
    if (all.current) { all.current = false; setReadingAll(false); speechSynthesis.cancel(); return }
    all.current = true
    setReadingAll(true)
    for (let i = from; i < pages.length && all.current; i++) {
      showPage(i)
      await say(speakable(pages[i]))
      const q = les?.qcm[i]
      if (all.current && q && i < pages.length - 1) {
        await say(`Question : ${q.text} ${q.options.map((o, k) => `${'ABCDEF'[k]} : ${o}`).join('. ')}. Réfléchis.`)
        await pause(THINK_MS)
      }
    }
    if (all.current) await say('Fin de la leçon. Réponds au QCM pour la valider.')
    all.current = false
    setReadingAll(false)
  }
  const toggleZen = () => { setZen(!zen); try { localStorage.setItem('concentration', zen ? '0' : '1') } catch { /* facultatif */ } }
  const toggleWhole = () => { setWhole(!whole); try { localStorage.setItem('lecture-entiere', whole ? '0' : '1') } catch { /* facultatif */ } }
  useEffect(() => () => { all.current = false; if (typeof speechSynthesis !== 'undefined') speechSynthesis.cancel() }, []) // quitter la leçon coupe la lecture

  useEffect(() => {
    // once per TP; 403 means the terminal is hidden anyway
    if (tpId && local) startTp(tpId).then((r) => setDir(r.dir)).catch((e) => { if (isForbidden(e)) setLocal(false) })
  }, [tpId, local])

  useEffect(() => {
    // state reset per lesson comes from the parent's key
    if (id) getLesson(id).then((l) => { setLes(l); setDone((d) => [...new Set([...d, ...(l.done ?? [])])]) })
      .catch((e: Error) => setLoadErr(e.message))
  }, [id])

  useEffect(() => {
    // reprise de lecture : on revient à l'endroit où on s'était arrêté dans cette leçon
    if (!les) return
    const key = `scroll:${les.id}`
    // après une pause, la leçon repart une page plus tôt (voir `back`) : en haut de cette page, pas à la position de l'autre
    try { const y = Number(localStorage.getItem(key)); if (y > 0 && !les.away) window.scrollTo(0, y) } catch { /* stockage indisponible */ }
    let t = 0
    const onScroll = () => {
      clearTimeout(t)
      t = window.setTimeout(() => { try { localStorage.setItem(key, String(Math.round(window.scrollY))) } catch { /* idem */ } }, 300)
    }
    window.addEventListener('scroll', onScroll, { passive: true })
    return () => { clearTimeout(t); window.removeEventListener('scroll', onScroll) }
  }, [les])

  const [order, setOrder] = useState<{ id: string; title: string }[]>([]) // catalogue order, for prev/next
  useEffect(() => {
    if (id) getLessons().then((ms) => setOrder(ms.flatMap((m) => m.lessons))).catch(() => {}) // nav is optional
  }, [id])

  if (!id) return <Catalog onOpen={onOpen} />
  if (loadErr) return <section className="screen wrap"><p className="note" role="alert">{loadErr}</p></section>
  if (!les) return <section className="screen wrap"><p className="note">Chargement…</p></section>

  const guard = (e: unknown) => { if (isForbidden(e)) setLocal(false); else setBanner((e as Error).message) }
  const run = (p: () => Promise<unknown>) => { setBusy(true); p().finally(() => setBusy(false)) }
  const tp = les.tp
  const pages = splitPages(les.body_md)
  const last = pages.length - 1
  // reprise : la page de cet appareil, sinon la plus loin atteinte ailleurs (commencée sur le téléphone, finie sur le PC)
  const saved = () => { try { const v = localStorage.getItem(`page:${les.id}`); return v === null ? les.page ?? 0 : Number(v) || 0 } catch { return les.page ?? 0 } }
  // étape TP (séance, notification du samedi) : droit à la dernière page, où il se trouve (le QCM, lui, est réparti entre les pages)
  // après une pause (le serveur donne les jours, à partir de 3), on repart une page plus tôt : la relire vite et répondre
  // à sa question remet dans le sujet avant d'avancer
  const back = page === null && !focus && kind !== 'tp' && !!les.away && saved() > 0
  const cur = Math.max(0, Math.min(page ?? (focus ? bestPage(pages, focus) : kind === 'tp' ? last : saved() - (back ? 1 : 0)), last))
  // temps de lecture restant (≈ 180 mots/min) : voir la fin approcher aide à finir la leçon
  const left = Math.max(1, Math.round(pages.slice(cur + 1).join(' ').split(/\s+/).length / 180))
  const at = order.findIndex((l) => l.id === les.id) // -1 for remedial lessons outside the catalogue
  const prev = at > 0 ? order[at - 1] : null
  const next = at >= 0 && at < order.length - 1 ? order[at + 1] : null

  return (
    <section className="screen wrap">
      {banner && <p className="fb" role="alert">{banner}</p>}
      {counted && <p className="fb ok" role="status">Page lue : la journée compte ✓</p>}
      <h1>{les.title}</h1>
      <div className="row between">
        <p className="time">{les.read_min ? `lecture ≈ ${les.read_min} min` : `${les.minutes} min`}</p>
        <button className="chip" aria-pressed={zen} onClick={toggleZen}>🎯 Concentration</button>
      </div>
      {zen && <button className="chip zen-exit" onClick={toggleZen}>Afficher les onglets</button>}
      {/* un but concret avant de lire : la panne de fin de leçon, qu'on lit pour pouvoir la réparer */}
      {les.debug && !done.includes('lesson') && <p className="note">Objectif : à la fin, réparer « {les.debug.title} » ({les.debug.file}).</p>}
      {les.qcm.length > 0 && !done.includes('lesson') && (!kind || kind === 'lesson') && <PreQuestions qs={les.qcm} />}
      <Audio id={les.id} />
      <Parking />
      {pages.length > 1 && (
        <div className="row between toolbar">
          <span className="stat">{whole ? `${pages.length} parties` : `Page ${cur + 1} / ${pages.length}`}{!whole && cur < last && <span className="time"> · encore ≈ {left} min</span>}</span>
          <span className="row">
            {canSpeak && !whole && !readingAll && (
              <button className="chip" aria-pressed={reading} onClick={() => readAloud(pages[cur])}>{reading ? '■ Stop' : '🔊 Écouter'}</button>
            )}
            {canSpeak && !whole && !reading && (
              <button className="chip" aria-pressed={readingAll} onClick={() => readAll(pages, cur)}>{readingAll ? '■ Stop' : '▶ Tout lire'}</button>
            )}
            <button className="chip" onClick={toggleWhole}>{whole ? 'Lire par pages' : 'Tout sur une page'}</button>
          </span>
        </div>
      )}
      {back && <p className="note">Reprise après {les.away} jours : on repart de la page d'avant, pour te remettre dedans.</p>}
      {/* dangerouslySetInnerHTML only ever receives renderLesson output (escape-first) */}
      {pages.map((md, i) => (
        <div key={i} hidden={!whole && i !== cur}>
          {/* toucher un terme en gras : sa définition, même si elle vient d'une autre leçon */}
          <div className="card course" onClick={(e) => onTerm(i, e.target)} dangerouslySetInnerHTML={{ __html: renderLesson(md) }} />
          {term?.page === i && (
            <div className="fb ok" role="status">
              <p><b>{term.e.term}</b> : {term.e.sentence}</p>
              {term.e.lesson_id !== les.id
                ? <button className="chip" onClick={() => onOpen(term.e.lesson_id)}>Vu dans « {term.e.title} » →</button>
                : <p className="time">Défini dans cette leçon.</p>}
            </div>
          )}
          {!whole && i === cur && (
            other?.page === i ? <div className="fb ok" role="status"><p className="tag">Autrement dit</p><p style={{ whiteSpace: 'pre-line' }}>{other.text}</p></div> : (
              <button className="btn ghost" disabled={otherBusy} onClick={() => {
                setOtherBusy(true)
                // un seul bouton : la page est aussi notée « pas claire » (revient dans Semaine, signal pour le contenu)
                markUnclear(les.id, excerpt(md)).then(() => setFlagged(new Set([...flagged, i]))).catch(() => {})
                rephrase(les.id, md).then((r) => setOther({ page: i, text: r.text }))
                  .catch((e: Error) => setBanner(e.message)).finally(() => setOtherBusy(false))
              }}>{otherBusy ? 'Reformulation…' : 'Pas clair ? Explique autrement'}</button>
            ))}
          {!whole && i === cur && flagged.has(i) && <p className="time">Page notée : elle reviendra dans « Semaine ».</p>}
          {!whole && i < last && les.qcm[i] && <p className="tag">Vérifie avant de continuer</p>}
        </div>
      ))}
      {/* toutes les questions restent montées (réponses conservées) ; en lecture par pages, la question i suit la page i */}
      {les.qcm.map((q, i) => (
        <div key={q.id} hidden={!whole && (i < last ? i !== cur : cur !== last)}>
          <Qcm q={q} onOpen={onOpen} onAnswered={() => {
            setAnswered((n) => n + 1)
            // toutes les questions répondues = QCM fait : pas de « Valider » à ne pas oublier
            if (++answeredN.current === les.qcm.length && !done.includes('qcm')) mark('qcm')
          }} />
        </div>
      ))}
      {!whole && cur < last && (
        <div className="row">
          {cur > 0 && <button className="btn ghost" onClick={() => goPage(cur - 1)}>← Page précédente</button>}
          <button className="btn grow" onClick={() => goPage(cur + 1)}>Page suivante →</button>
        </div>
      )}
      {/* sous chaque page : une question au tuteur sans quitter la leçon */}
      <Tutor lessonId={les.id} pages={pages} cur={whole ? -1 : cur} />
      {(whole || cur === last) && (
        <>
          <Keys lessonId={les.id} />
          <Recall lessonId={les.id} />
          <Parking review />
          {!whole && cur > 0 && <button className="btn ghost" onClick={() => goPage(cur - 1)}>← Page précédente</button>}
          <button className="btn" disabled={done.includes('lesson')} onClick={() => mark('lesson')}>
            {done.includes('lesson') ? `Leçon terminée${gained.lesson ? ` · +${gained.lesson} XP` : ''}` : 'Terminer la leçon'}
          </button>
        </>
      )}
      {les.qcm.length > 0 && (whole || cur === last) && (
        <button className="btn ghost" disabled={done.includes('qcm') || answered < les.qcm.length} onClick={() => mark('qcm')}>
          {done.includes('qcm') ? `QCM validé${gained.qcm ? ` · +${gained.qcm} XP` : ''}` : 'Valider le QCM'}
        </button>
      )}
      {les.debug && (whole || cur === last) && (
        <Debug lessonId={les.id} ex={les.debug} onSeen={() => goPage(bestPage(pages, les.debug!.seen_in))} />
      )}
      {tp && (whole || cur === last) && (
        <>
          <h2>TP : {tp.title}</h2>
          <div className="card course" dangerouslySetInnerHTML={{ __html: renderLesson(tp.instructions_md) }} />
          {local ? (
            <>
              {dir !== '.' && <p className="note">Dans le terminal : cd {dir}</p>}
              <Suspense fallback={<p className="note">Chargement du terminal…</p>}><Terminal onDenied={denied} /></Suspense>
              <div className="row wrapf">
                <button className="btn term" disabled={busy} onClick={() => run(() =>
                  checkTp(tp.id).then((r) => { setCheck(r); if (r.passed) return mark('tp') }).catch(guard))}>Vérifier</button>
                <button className="btn ghost" disabled={busy} onClick={() => run(() =>
                  getHint(tp.id, level).then((h) => { setHint(h.hint); setLevel(level + 1) }).catch(guard))}>Indice (-10 XP)</button>
                {tp.real && <button className="btn ghost" disabled={busy} onClick={() => run(() =>
                  realTp(tp.id).then(setReal).catch(guard))}>Vrais outils</button>}
              </div>
            </>
          ) : <p className="note">Le terminal et la vérification sont réservés à l'ordinateur.</p>}
          {hint && <p className="out" role="status">{hint}</p>}
          {check && <><p>{check.passed ? 'TP validé.' : 'TP non validé.'}</p><pre className="out">{check.output}</pre></>}
          {real && <><p>{real.passed ? 'Les vrais outils acceptent votre travail.' : 'Labo réel : à corriger (ou outil absent).'}</p><pre className="out">{real.output}</pre></>}
        </>
      )}
      {(whole || cur === last) && <Feynman lessonId={les.id} title={les.title} />}
      {kind === 'bonus' && (
        <button className="btn" disabled={done.includes('bonus')} onClick={() => mark('bonus')}>
          {done.includes('bonus') ? 'Bonus terminé' : 'Terminer le bonus'}
        </button>
      )}
      {/* changer de leçon seulement à la fin : au milieu, « Leçon suivante » invitait à sauter celle-ci */}
      {(prev || next) && (whole || cur === last) && (
        <nav className="row wrapf" aria-label="Navigation entre leçons">
          {prev && <button className="btn ghost" onClick={() => onOpen(prev.id)}>← {prev.title}</button>}
          {next && <button className="btn" onClick={() => onOpen(next.id)}>Leçon suivante : {next.title} →</button>}
        </nav>
      )}
    </section>
  )
}
