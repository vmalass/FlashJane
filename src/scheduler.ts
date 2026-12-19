import { type Card as FsrsCard, type Grade, State, createEmptyCard, fsrs } from 'ts-fsrs'
import type { Card, Rating } from './db'

// Paramètres par défaut de FSRS : rappel visé de 90 %, étapes d'apprentissage 1 min et 10 min.
const f = fsrs({ enable_fuzz: true })

export type SchedulePatch = Pick<
  Card,
  'due' | 'stability' | 'difficulty' | 'reps' | 'lapses' | 'state' | 'lastReview' | 'scheduledDays' | 'learningSteps'
>

export const isNew = (card: Pick<Card, 'state'>) => card.state === null || card.state === State.New

function toFsrs(card: Card, now: number): FsrsCard {
  if (isNew(card)) return createEmptyCard(new Date(now))
  return {
    due: new Date(card.due ?? now),
    stability: card.stability ?? 0,
    difficulty: card.difficulty ?? 0,
    elapsed_days: 0,
    scheduled_days: card.scheduledDays ?? 0,
    learning_steps: card.learningSteps ?? 0,
    reps: card.reps,
    lapses: card.lapses,
    state: card.state as State,
    last_review: card.lastReview ? new Date(card.lastReview) : undefined,
  }
}

function fromFsrs(c: FsrsCard): SchedulePatch {
  return {
    due: c.due.getTime(),
    stability: c.stability,
    difficulty: c.difficulty,
    reps: c.reps,
    lapses: c.lapses,
    state: c.state,
    lastReview: c.last_review ? c.last_review.getTime() : null,
    scheduledDays: c.scheduled_days,
    learningSteps: c.learning_steps,
  }
}

/** Nouvel état de la carte après une note. */
export function schedule(card: Card, rating: Rating, now: number): SchedulePatch {
  return fromFsrs(f.next(toFsrs(card, now), new Date(now), rating as Grade).card)
}

/** Date prévue pour chacune des 4 notes, sans rien modifier. */
export function previewDue(card: Card, now: number): Record<Rating, number> {
  const p = f.repeat(toFsrs(card, now), new Date(now))
  return { 1: p[1].card.due.getTime(), 2: p[2].card.due.getTime(), 3: p[3].card.due.getTime(), 4: p[4].card.due.getTime() }
}

/** Rejoue un historique de notes (les révisions faites avant la planification). */
export function replay(card: Card, logs: { rating: Rating; reviewedAt: number }[]): SchedulePatch | null {
  let current = card
  let patch: SchedulePatch | null = null
  for (const log of [...logs].sort((a, b) => a.reviewedAt - b.reviewedAt)) {
    patch = schedule(current, log.rating, log.reviewedAt)
    current = { ...current, ...patch }
  }
  return patch
}

/** Délai lisible : « <1 min », « 6 min », « 3 h », « 4 j », « 2 mois », « 1,5 an ». */
export function formatInterval(ms: number): string {
  const min = ms / 60_000
  if (min < 1) return '<1 min'
  if (min < 60) return `${Math.round(min)} min`
  const h = min / 60
  if (h < 24) return `${Math.round(h)} h`
  const d = h / 24
  if (d < 30) return `${Math.round(d)} j`
  if (d < 365) return `${Math.round(d / 30)} mois`
  return `${(d / 365).toFixed(1).replace('.', ',').replace(',0', '')} an${d >= 730 ? 's' : ''}`
}
