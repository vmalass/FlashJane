import { type Card, type FlashDB, db, getSettings } from './db'
import { isNew } from './scheduler'

export const DEFAULT_NEW_PER_DAY = 20

export function startOfDay(now: number) {
  const d = new Date(now)
  d.setHours(0, 0, 0, 0)
  return d.getTime()
}

export function endOfDay(now: number) {
  const d = new Date(now)
  d.setHours(23, 59, 59, 999)
  return d.getTime()
}

/** Nombre de nouvelles cartes de ce set vues pour la première fois aujourd'hui. */
async function newIntroducedToday(cards: Card[], now: number, database: FlashDB) {
  const start = startOfDay(now)
  const ids = new Set(cards.map((c) => c.id))
  const todayLogs = await database.reviewLogs.where('reviewedAt').aboveOrEqual(start).toArray()
  const seenToday = new Set(todayLogs.filter((l) => ids.has(l.cardId)).map((l) => l.cardId))
  let count = 0
  for (const id of seenToday) {
    const before = await database.reviewLogs.where('cardId').equals(id).filter((l) => l.reviewedAt < start).count()
    if (before === 0) count++
  }
  return count
}

export interface DeckStudy {
  due: Card[] // déjà vues, à revoir aujourd'hui (triées par date)
  fresh: Card[] // nouvelles cartes autorisées aujourd'hui
}

/** Cartes à étudier aujourd'hui pour un set. */
export async function studyForDeck(deckId: string, now = Date.now(), database: FlashDB = db): Promise<DeckStudy> {
  const settings = await getSettings(database)
  const limit = settings.newPerDay ?? DEFAULT_NEW_PER_DAY
  const cards = (await database.cards.where('deckId').equals(deckId).toArray()).filter((c) => !c.suspended)
  const end = endOfDay(now)
  const due = cards.filter((c) => !isNew(c) && (c.due ?? 0) <= end).sort((a, b) => (a.due ?? 0) - (b.due ?? 0))
  const allowed = Math.max(0, limit - (await newIntroducedToday(cards, now, database)))
  const fresh = cards
    .filter(isNew)
    .sort((a, b) => a.createdAt - b.createdAt)
    .slice(0, allowed)
  return { due, fresh }
}

export async function studyForAll(now = Date.now(), database: FlashDB = db): Promise<DeckStudy> {
  const decks = await database.decks.orderBy('createdAt').toArray()
  const parts = await Promise.all(decks.map((d) => studyForDeck(d.id, now, database)))
  return {
    due: parts.flatMap((p) => p.due).sort((a, b) => (a.due ?? 0) - (b.due ?? 0)),
    fresh: parts.flatMap((p) => p.fresh),
  }
}

export const studyCount = (s: DeckStudy) => s.due.length + s.fresh.length
