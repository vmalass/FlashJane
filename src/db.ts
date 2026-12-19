import Dexie, { type EntityTable } from 'dexie'

// Toutes les dates sont des horodatages en millisecondes (Date.now()).

export interface Deck {
  id: string
  name: string
  createdAt: number
  newPerDay: number // utilisé à partir de la phase 2 (FSRS)
}

/** 1 Encore · 2 Difficile · 3 Bien · 4 Facile (même codage que FSRS). */
export type Rating = 1 | 2 | 3 | 4

export interface Card {
  id: string
  deckId: string
  front: string
  back: string
  tags: string[]
  createdAt: number
  // État de planification FSRS : vide en phase 1, rempli en phase 2.
  due: number | null
  stability: number | null
  difficulty: number | null
  reps: number
  lapses: number
  state: number | null
  lastReview: number | null
}

export interface ReviewLog {
  id: string
  cardId: string
  rating: Rating
  reviewedAt: number
  durationMs: number
}

export interface Settings {
  id: 'settings'
  lastExportAt: number | null
  theme: 'system' | 'light' | 'dark'
  persistGranted: boolean | null
  seededDefaults?: boolean // set par défaut déjà ajouté sur cet appareil
}

export class FlashDB extends Dexie {
  decks!: EntityTable<Deck, 'id'>
  cards!: EntityTable<Card, 'id'>
  reviewLogs!: EntityTable<ReviewLog, 'id'>
  settings!: EntityTable<Settings, 'id'>

  constructor(name = 'flashjane') {
    super(name)
    this.version(1).stores({
      decks: 'id, name, createdAt',
      cards: 'id, deckId, createdAt, due',
      reviewLogs: 'id, cardId, reviewedAt',
      settings: 'id',
    })
  }
}

export const db = new FlashDB()

export const DEFAULT_SETTINGS: Settings = {
  id: 'settings',
  lastExportAt: null,
  theme: 'system',
  persistGranted: null,
}

export const newId = () => crypto.randomUUID()

// ---------- Sets ----------

export async function createDeck(name: string, database = db): Promise<Deck> {
  const deck: Deck = { id: newId(), name: name.trim(), createdAt: Date.now(), newPerDay: 20 }
  await database.decks.add(deck)
  return deck
}

export async function renameDeck(id: string, name: string, database = db) {
  await database.decks.update(id, { name: name.trim() })
}

/** Supprime le set, ses cartes et leur historique de révision. */
export async function deleteDeck(id: string, database = db) {
  await database.transaction('rw', database.decks, database.cards, database.reviewLogs, async () => {
    const cardIds = await database.cards.where('deckId').equals(id).primaryKeys()
    await database.reviewLogs.where('cardId').anyOf(cardIds).delete()
    await database.cards.bulkDelete(cardIds)
    await database.decks.delete(id)
  })
}

export async function listDecksWithCounts(database = db) {
  const decks = await database.decks.orderBy('createdAt').toArray()
  return Promise.all(
    decks.map(async (deck) => ({ deck, count: await database.cards.where('deckId').equals(deck.id).count() })),
  )
}

// ---------- Cartes ----------

export function parseTags(input: string): string[] {
  return [...new Set(input.split(/[\s,]+/).map((t) => t.trim()).filter(Boolean))]
}

export async function createCard(
  data: { deckId: string; front: string; back: string; tags: string[] },
  database = db,
): Promise<Card> {
  const card: Card = {
    id: newId(),
    deckId: data.deckId,
    front: data.front.trim(),
    back: data.back.trim(),
    tags: data.tags,
    createdAt: Date.now(),
    due: null,
    stability: null,
    difficulty: null,
    reps: 0,
    lapses: 0,
    state: null,
    lastReview: null,
  }
  await database.cards.add(card)
  return card
}

export async function updateCard(
  id: string,
  data: { deckId: string; front: string; back: string; tags: string[] },
  database = db,
) {
  await database.cards.update(id, { ...data, front: data.front.trim(), back: data.back.trim() })
}

export async function deleteCard(id: string, database = db) {
  await database.transaction('rw', database.cards, database.reviewLogs, async () => {
    await database.reviewLogs.where('cardId').equals(id).delete()
    await database.cards.delete(id)
  })
}

export async function logReview(cardId: string, rating: Rating, durationMs: number, database = db) {
  const now = Date.now()
  await database.transaction('rw', database.cards, database.reviewLogs, async () => {
    await database.reviewLogs.add({ id: newId(), cardId, rating, reviewedAt: now, durationMs })
    const card = await database.cards.get(cardId)
    if (card) {
      await database.cards.update(cardId, {
        reps: card.reps + 1,
        lapses: card.lapses + (rating === 1 ? 1 : 0),
        lastReview: now,
      })
    }
  })
}

// ---------- Réglages ----------

export async function getSettings(database = db): Promise<Settings> {
  return (await database.settings.get('settings')) ?? { ...DEFAULT_SETTINGS }
}

/**
 * Lecture et écriture dans la même transaction : deux appels simultanés ne peuvent pas
 * s'écraser mutuellement (cause de la duplication du set par défaut en v0.2.1–0.3.1).
 */
export async function saveSettings(patch: Partial<Omit<Settings, 'id'>>, database = db) {
  await database.transaction('rw', database.settings, async () => {
    const current = await getSettings(database)
    await database.settings.put({ ...current, ...patch, id: 'settings' })
  })
}
