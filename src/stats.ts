import type { Card, ReviewLog } from './db'
import { startOfDay } from './study'

const DAY = 86_400_000

export interface Stats {
  streak: number // jours consécutifs avec au moins une révision
  reviewedToday: boolean
  last7: { day: number; count: number }[] // du plus ancien à aujourd'hui
  successRate: number | null // part des réponses autres qu'« Encore » sur 30 jours
  mastered: number // cartes dont la stabilité dépasse 21 jours
  dueTomorrow: number
  totalReviews: number
}

/** Décale d'un jour calendaire (robuste aux changements d'heure). */
function addDays(dayStart: number, n: number) {
  const d = new Date(dayStart)
  d.setDate(d.getDate() + n)
  return d.getTime()
}

export function computeStats(logs: ReviewLog[], cards: Card[], now = Date.now()): Stats {
  const today = startOfDay(now)
  const days = new Set(logs.map((l) => startOfDay(l.reviewedAt)))
  const reviewedToday = days.has(today)

  // La série reste valable tant que la journée n'est pas finie : on part d'hier si rien n'est fait aujourd'hui.
  let streak = 0
  let cursor = reviewedToday ? today : addDays(today, -1)
  while (days.has(cursor)) {
    streak++
    cursor = addDays(cursor, -1)
  }

  const last7 = Array.from({ length: 7 }, (_, i) => {
    const day = addDays(today, i - 6)
    const next = addDays(day, 1)
    return { day, count: logs.filter((l) => l.reviewedAt >= day && l.reviewedAt < next).length }
  })

  const recent = logs.filter((l) => l.reviewedAt >= now - 30 * DAY)
  const successRate = recent.length ? recent.filter((l) => l.rating > 1).length / recent.length : null

  const tomorrowEnd = addDays(today, 2) - 1
  const dueTomorrow = cards.filter((c) => !c.suspended && c.due !== null && c.state !== 0 && c.due <= tomorrowEnd && c.due >= addDays(today, 1)).length

  return {
    streak,
    reviewedToday,
    last7,
    successRate,
    mastered: cards.filter((c) => (c.stability ?? 0) >= 21).length,
    dueTomorrow,
    totalReviews: logs.length,
  }
}
