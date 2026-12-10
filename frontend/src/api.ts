// One typed function per backend route. Same-origin relative URLs only.
import { cacheable, enqueue, offlineReply, queueable, recall, remember } from './offline'
export class ApiError extends Error {
  status: number
  errors: string[] // 422 import validation errors
  constructor(status: number, message: string, errors: string[] = []) {
    super(message)
    this.status = status
    this.errors = errors
  }
  get forbidden() {
    return this.status === 403
  }
}
export const OFFLINE = 'Pas de réseau : réessaie dès que la connexion revient. Les cartes, les leçons déjà ouvertes et l\'audio téléchargé marchent hors ligne.'
export const isForbidden = (e: unknown) => e instanceof ApiError && e.status === 403

async function call<T>(method: string, url: string, body?: unknown): Promise<T> {
  let r: Response
  try {
    r = await fetch(url, {
      method,
      headers: body === undefined ? undefined : { 'Content-Type': 'application/json' },
      body: body === undefined ? undefined : JSON.stringify(body),
    })
  } catch (e) { // pas de réseau : dernière lecture connue, ou réponse mise en file
    if (method === 'GET' && cacheable(url)) { const hit = recall(url); if (hit !== undefined) return hit as T }
    if (queueable(method, url)) { enqueue({ method, url, body }); return offlineReply(url) as T }
    console.warn('réseau', e)
    throw new ApiError(0, OFFLINE) // pas « Failed to fetch » : dire quoi faire
  }
  if (!r.ok) {
    let msg = r.statusText
    let errors: string[] = []
    try {
      const j = await r.json()
      msg = typeof j.detail === 'string' ? j.detail : JSON.stringify(j.detail ?? j)
      if (Array.isArray(j.errors)) errors = j.errors.map(String)
    } catch {
      /* non-JSON error body */
    }
    throw new ApiError(r.status, msg, errors)
  }
  const data = await r.json()
  if (method === 'GET' && cacheable(url)) remember(url, data)
  return data as T
}

export type StepKind = 'lesson' | 'qcm' | 'tp' | 'bonus'
export interface Step { kind: StepKind; lesson_id: string; minutes: number; xp: number; done: boolean }
export interface Suggestion { kind: 'episode' | 'exam' | 'interview' | 'feynman' | 'mission' | 'article' | 'debug'; id: string; label: string }
export interface Quest {
  day: string; steps: Step[]; bonus: Step | null; imposed_topic: string | null
  pending_tp: string[]; review: { due: number; done: boolean } | null; suggestions: Suggestion[]
  pace?: 'normal' | 'fast' | 'consolidate'
  week?: { days: number; goal: number; dots: boolean[]; today: number }
  away?: number; plan_late?: number // retour après une pause
}
export interface Lesson {
  id: string; title: string; minutes: number; read_min?: number; body_md: string; done?: string[]
  page?: number // page la plus loin atteinte, tous appareils confondus
  away?: number // jours depuis la dernière page tournée dans cette leçon (0 sous 3 jours)
  qcm: { id: string; text: string; options: string[] }[]
  tp: { id: string; title: string; instructions_md: string; timeout_s: number; real?: boolean } | null
  debug?: DebugEx | null
}
export interface DebugEx { title: string; file: string; symptom: string; seen_in: string; hints: string[]; broken: string }
export interface QcmResult { correct: boolean; explanation: string; remedial_lesson_id: string | null; sure_wrong?: boolean; lesson_id?: string | null; answer?: string | null }
export interface Team {
  xp: number; level: number; rank: string; rank_capped?: boolean; skills: Record<string, number>; skill_levels: Record<string, number>; tokens: number; streak: number
  inventory: { item_id: string; name: string; type: string; rarity: string; obtained_at: string }[]
}
export interface BossInfo { id: string; bosses: { id: string; title: string }[]; title: string; phases: { label: string }[]; attempts: number }
export interface BossResult {
  won: boolean; phase_reached: number; failed_pattern: string | null; remedial_lesson_id: string | null; attempts: number; output: string
}
export interface Ok { ok: boolean }

export const getQuest = (minutes: 30 | 60 = 30) => call<Quest>('GET', `/api/quest?minutes=${minutes}`)
export const completeStep = (kind: StepKind, lesson_id: string) => call<Ok & { xp?: number }>('POST', '/api/quest/step', { kind, lesson_id })
export const announceRest = () => call<Ok>('POST', '/api/rest')
export const setTopic = (topic: string | null) => call<Ok>('POST', '/api/topic', { topic })
export interface LessonIndex { id: string; title: string; fiche: boolean; lessons: { id: string; title: string; minutes: number; read_min?: number; done?: boolean; next?: boolean }[] }
export const getLessons = () => call<LessonIndex[]>('GET', '/api/lessons')
export interface Fiche { id: string; title: string; body_md: string }
export const getFiche = (id: string) => call<Fiche>('GET', `/api/fiche/${encodeURIComponent(id)}`)
export const getLesson =(id: string) => call<Lesson>('GET', `/api/lesson/${encodeURIComponent(id)}`)
export const audioUrl = (id: string) => `/api/audio/${encodeURIComponent(id)}.mp3`
export const explainQcm = (question_id: string, chosen: number) =>
  call<{ explanation: string }>('POST', '/api/qcm/explain', { question_id, chosen })
export const answerQcm = (question_id: string, chosen: number, confident: boolean | null = null) =>
  call<QcmResult>('POST', '/api/qcm/answer', { question_id, chosen, confident })
export interface ReviewQuestion { id: string; text: string; options: string[]; box: number }
export interface Reviews { due: string[]; questions: ReviewQuestion[]; boxes: number[]; intervals: number[]; ahead?: ReviewQuestion[] }
export const getReviews = () => call<Reviews>('GET', '/api/reviews')
export const getHint = (tpId: string, level = 1) =>
  call<{ hint: string; cost: number }>('POST', `/api/tp/${encodeURIComponent(tpId)}/hint`, { level })
export const getPushKey = () => call<{ key: string; subscribed: boolean; hour: number; cue?: string }>('GET', '/api/push/key')
export const setPushCue = (cue: string) => call<Ok>('POST', '/api/push/cue', { cue })
export const setPushHour = (hour: number) => call<Ok>('POST', '/api/push/hour', { hour })
export const pushSubscribe = (sub: PushSubscriptionJSON) => call<Ok>('POST', '/api/push/subscribe', sub)
export const pushUnsubscribe = (endpoint: string) => call<Ok>('POST', '/api/push/unsubscribe', { endpoint })
export const pushTest = () => call<{ sent: number }>('POST', '/api/push/test')
export interface InterviewQuestion { id: string; role: string; question: string; time_limit: number; best: number | null }
export interface InterviewResult {
  score: number; xp: number; best: number; mode: string; feedback: string; missing: string[]; model_answer: string
}
export const getInterview = () => call<{ questions: InterviewQuestion[] }>('GET', '/api/interview')
export const answerInterview = (id: string, answer: string) =>
  call<InterviewResult>('POST', `/api/interview/${encodeURIComponent(id)}`, { answer })
export interface FeynmanResult { score: number; xp: number; best: number; feedback: string; missing: string[] }
export const gradeFeynman = (lessonId: string, explanation: string) =>
  call<FeynmanResult>('POST', `/api/feynman/${encodeURIComponent(lessonId)}`, { explanation })
export const startTp = (tpId: string) =>
  call<{ dir: string }>('POST', `/api/tp/${encodeURIComponent(tpId)}/start`)
export const checkTp =(tpId: string) =>
  call<{ passed: boolean; output: string }>('POST', `/api/tp/${encodeURIComponent(tpId)}/check`)
export const notePage = (lessonId: string, page: number) =>
  call<{ counted: boolean }>('POST', `/api/lesson/${encodeURIComponent(lessonId)}/page`, { page })
export const checkDebug = (lessonId: string, text: string) =>
  call<{ passed: boolean; output: string; xp?: number }>('POST', `/api/debug/${encodeURIComponent(lessonId)}`, { text })
export interface DebugItem extends DebugEx { lesson_id: string; lesson_title: string; passed: boolean }
export const getDebugs = () => call<DebugItem[]>('GET', '/api/debug')
export const realTp = (tpId: string) =>
  call<{ passed: boolean; output: string }>('POST', `/api/tp/${encodeURIComponent(tpId)}/real`)
export interface Card { id: string; lesson_id: string; kind: 'piege' | 'terme' | 'panne' | 'question'; front: string; back: string; box: number | null; choices?: string[] | null }
export interface Cards { cards: Card[]; boxes: number[]; total: number; unseen: number; per_day?: number; held?: number }
export const getCards = () => call<Cards>('GET', '/api/cards')
export const answerCard = (id: string, known: boolean) =>
  call<{ box: number; due: string; mastered: boolean }>('POST', `/api/cards/${encodeURIComponent(id)}`, { known })
export interface PlanDay { day: number; title: string; lessons: string[]; todo: string[]; done: boolean; manual: boolean }
export interface Plan { started: boolean; start: string | null; today: number | null; days: PlanDay[]; late: number }
export const getPlan = () => call<Plan>('GET', '/api/plan')
export const rebasePlan = () => call<Ok>('POST', '/api/plan/rebase')
export const startPlan = () => call<Ok>('POST', '/api/plan/start')
export const markPlanDay = (day: number, done: boolean) => call<Ok>('POST', `/api/plan/day/${day}`, { done })
export interface ExamSummary { id: string; title: string; questions: number; best: number | null }
export interface Exam {
  id: string; title: string; duration_s: number; pass_pct: number; best: number | null
  questions: { id: string; text: string; options: string[] }[]
}
export interface ExamResult {
  score: number; passed: boolean; pass_pct: number; best: number; xp: number
  detail: { id: string; text: string; chosen: number; answer: number; correct: boolean; explain: string; remedial_lesson_id: string | null; answer_text?: string }[]
  to_review?: { lesson_id: string; title: string; count: number; focus: string }[]
}
export const getExams = () => call<ExamSummary[]>('GET', '/api/exams')
export const getExam = (id: string) => call<Exam>('GET', `/api/exam/${encodeURIComponent(id)}`)
export const submitExam = (id: string, answers: Record<string, number>) =>
  call<ExamResult>('POST', `/api/exam/${encodeURIComponent(id)}`, { answers })
export const getTeam = () => call<Team>('GET', '/api/team')
export const pullGacha = () => call<Record<string, unknown>>('POST', '/api/gacha/pull')
const bossQ = (id?: string) => (id ? `?id=${encodeURIComponent(id)}` : '')
export const getBoss = (id?: string) => call<BossInfo>('GET', `/api/boss${bossQ(id)}`)
export const attemptBoss = (id?: string) => call<BossResult>('POST', `/api/boss/attempt${bossQ(id)}`)
export const weeklyBrief = (topic: string, format: string) =>
  call<{ brief: string }>('POST', '/api/weekly/brief', { topic, format })
export const weeklyImport = (path: string) => call<{ module_id: string }>('POST', '/api/weekly/import', { path })

export const terminalUrl = () => `${location.protocol === 'https:' ? 'wss' : 'ws'}://${location.host}/ws/terminal`
export interface Episode { file: string; title: string; minutes: number; listened?: number; module?: string }
export const getPodcast = () => call<Episode[]>('GET', '/api/podcast')
export const podcastUrl = (file: string) => `/api/podcast/${encodeURIComponent(file)}`
export const ficheAudioUrl = (moduleId: string) => `/api/fiche-audio/${encodeURIComponent(moduleId)}.mp3`
export interface Revision { items: number; key: string | null }
export const getRevision = () => call<Revision>('GET', '/api/revision')
export const revisionUrl = (key: string) => `/api/revision/${encodeURIComponent(key)}.mp3`
export const podcastDone = (file: string) => call<Ok>('POST', `/api/podcast/${encodeURIComponent(file)}/done`)
export const revisionDone = () => call<{ xp: number }>('POST', '/api/revision/done')
export interface Retention { answered7: number; rate7: number | null; solid: number; weak: number; summary?: string }
export const getRetention = () => call<Retention>('GET', '/api/retention')
export interface OralItem { kind: 'card' | 'qcm'; id: string; prompt: string }
export const getOral = () => call<{ items: OralItem[] }>('GET', '/api/oral')
export interface OralResult { correct: boolean; answer: string; explain: string }
export const answerOral = (kind: OralItem['kind'], id: string, transcript: string) =>
  call<OralResult>('POST', '/api/oral/answer', { kind, id, transcript })
export const addPanne = (symptom: string, cause: string, fix: string) => call<{ id: string }>('POST', '/api/cards/panne', { symptom, cause, fix })
export interface Mission { id: string; module: string; title: string; goal: string; steps: string[]; checkable: boolean; done: boolean; proof: string | null; ready: boolean }
export const getMissions = () => call<Mission[]>('GET', '/api/missions')
export const checkMission = (id: string) => call<{ passed: boolean; output: string; xp: number }>('POST', `/api/missions/${encodeURIComponent(id)}/check`)
export const proveMission = (id: string, proof: string) => call<{ xp: number }>('POST', `/api/missions/${encodeURIComponent(id)}/done`, { proof })
export interface Article { id: string; title: string; text: string; unlocked: boolean }
export const getArticles = () => call<Article[]>('GET', '/api/articles')
export const saveArticle = (id: string, text: string) => call<{ xp: number; words: number }>('PUT', `/api/articles/${encodeURIComponent(id)}`, { text })
export interface CertPace { left: number; per_week: number; recent: number; on_track: boolean; advice: string }
export interface Cert {
  key: string | null; date: string | null; title: string | null; days_left: number | null; options: { key: string; title: string }[]
  pace?: CertPace | null
}
export const getCert = () => call<Cert>('GET', '/api/cert')
export const setCert = (key: string | null, date: string | null) => call<Ok>('POST', '/api/cert', { key, date })
export interface LessonKey { id: string; kind: string; front: string; back: string; choices?: string[] | null }
export const getLessonKeys = (id: string) => call<LessonKey[]>('GET', `/api/lesson/${encodeURIComponent(id)}/keys`)
export interface Weak { lesson_id: string; title: string; module: string; count: number }
export const getWeak = () => call<Weak[]>('GET', '/api/weak')
export const setCardsPerDay = (per_day: number) => call<Ok>('POST', '/api/cards/per-day', { per_day })
export const rephrase = (lessonId: string, text: string) => call<{ text: string }>('POST', `/api/lesson/${encodeURIComponent(lessonId)}/rephrase`, { text })
export interface Unclear { id: number; lesson_id: string; title: string; excerpt: string; at: string }
// tuteur : answer null tant que le modèle calcule (côté serveur, jusqu'à 1 à 2 min à froid)
export interface TutorItem { id: number; question: string; answer: string | null; mode: 'ollama' | 'glossaire' | 'erreur' | null; card: boolean }
export const getTutor = (lessonId: string) => call<TutorItem[]>('GET', `/api/lesson/${encodeURIComponent(lessonId)}/tutor`)
export const askTutor = (lessonId: string, question: string, context: string) =>
  call<{ id: number }>('POST', `/api/lesson/${encodeURIComponent(lessonId)}/tutor`, { question, context })
export const tutorCard = (id: number) => call<{ id: string }>('POST', `/api/tutor/${id}/card`)
// parking à pensées : une idée qui distrait, notée sans quitter la leçon (hors réseau : envoyée au retour)
export interface Parked { id: number; text: string; at: string }
export const getParking = () => call<Parked[]>('GET', '/api/parking')
export const parkThought = (text: string) => call<{ ok: boolean; id?: number; offline?: boolean }>('POST', '/api/parking', { text })
export const clearParked = (id: number) => call<Ok>('DELETE', `/api/parking/${id}`)
export const markUnclear = (lesson_id: string, excerpt: string) => call<Ok>('POST', '/api/unclear', { lesson_id, excerpt })
export const getUnclear = () => call<Unclear[]>('GET', '/api/unclear')
export const clearUnclear = (id: number) => call<Ok>('DELETE', `/api/unclear/${id}`)
export interface Today { lessons: string[]; reviewed: number; correct: number; new_cards?: number; tomorrow: number }
export const getToday = () => call<Today>('GET', '/api/today')
export interface GlossEntry { term: string; sentence: string; lesson_id: string; title: string }
export const getGlossary = () => call<Record<string, GlossEntry>>('GET', '/api/glossary')
export interface RecallQ { id: string; text: string; options: string[]; lesson_id: string; title: string }
export const getRecall = (id: string) => call<RecallQ | null>('GET', `/api/lesson/${encodeURIComponent(id)}/recall`)
