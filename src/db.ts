import Dexie, { type EntityTable } from 'dexie'
import { schedule } from './scheduler'

// Toutes les dates sont des horodatages en millisecondes (Date.now()).

export interface Deck {
  id: string
  name: string
  createdAt: number
  newPerDay: number // conservé pour compatibilité ; la limite vient des réglages
  /** Langue du recto pour la lecture à voix haute (ex. « en-US »). */
  frontLang?: string
  backLang?: string
  /** Réviser en tapant la réponse au clavier. */
  typeAnswer?: boolean
  /** Côté posé en question pendant la révision (recto par défaut). */
  askSide?: 'front' | 'back' | 'both'
  /** Ordre de la séance : aléatoire par défaut. */
  order?: 'random' | 'weakest'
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
  // État de planification FSRS (null tant que la carte n'a jamais été révisée).
  due: number | null
  stability: number | null
  difficulty: number | null
  reps: number
  lapses: number
  state: number | null
  lastReview: number | null
  scheduledDays?: number
  learningSteps?: number
  /** Carte inverse générée automatiquement : id de la carte d'origine. */
  reverseOf?: string
  /** Mise de côté : n'apparaît plus en révision, sans être supprimée. */
  suspended?: boolean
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
  seededCapitals?: boolean // set « Pays et capitales » déjà ajouté
  newPerDay?: number // nouvelles cartes par jour et par set (20 par défaut)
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

export type CardInput = { deckId: string; front: string; back: string; tags: string[] }

function blankCard(data: CardInput, extra: Partial<Card> = {}): Card {
  return {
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
    ...extra,
  }
}

/** Crée une carte, et sa carte inverse (verso → recto) si demandé. */
export async function createCard(data: CardInput, database = db, opts: { reverse?: boolean } = {}): Promise<Card> {
  const card = blankCard(data)
  if (!opts.reverse) {
    await database.cards.add(card)
    return card
  }
  const reverse = blankCard({ ...data, front: data.back, back: data.front }, { reverseOf: card.id, createdAt: card.createdAt + 1 })
  await database.cards.bulkAdd([card, reverse])
  return card
}

/** Ajoute plusieurs cartes d'un coup (import CSV). */
export async function bulkCreateCards(items: CardInput[], database = db, opts: { reverse?: boolean } = {}) {
  const now = Date.now()
  const cards: Card[] = []
  items.forEach((data, i) => {
    const card = blankCard(data, { createdAt: now + i * 2 })
    cards.push(card)
    if (opts.reverse) {
      cards.push(blankCard({ ...data, front: data.back, back: data.front }, { reverseOf: card.id, createdAt: now + i * 2 + 1 }))
    }
  })
  await database.cards.bulkAdd(cards)
  return cards.length
}

export async function findReverse(card: Card, database = db): Promise<Card | undefined> {
  if (card.reverseOf) return database.cards.get(card.reverseOf)
  return database.cards.filter((c) => c.reverseOf === card.id).first()
}

/** Modifie une carte ; sa carte inverse éventuelle suit (recto et verso échangés). */
export async function updateCard(id: string, data: CardInput, database = db) {
  await database.transaction('rw', database.cards, async () => {
    const card = await database.cards.get(id)
    if (!card) return
    const clean = { ...data, front: data.front.trim(), back: data.back.trim() }
    await database.cards.update(id, clean)
    const sibling = await findReverse(card, database)
    if (sibling) await database.cards.update(sibling.id, { ...clean, front: clean.back, back: clean.front })
  })
}

export async function setSuspended(id: string, suspended: boolean, database = db) {
  await database.cards.update(id, { suspended })
}

export async function deleteCard(id: string, database = db) {
  await database.transaction('rw', database.cards, database.reviewLogs, async () => {
    await database.reviewLogs.where('cardId').equals(id).delete()
    await database.cards.delete(id)
    // La carte inverse éventuelle devient une carte indépendante.
    const orphans = await database.cards.filter((c) => c.reverseOf === id).primaryKeys()
    for (const key of orphans) await database.cards.update(key, { reverseOf: undefined })
  })
}

/**
 * Enregistre la note dans le journal et applique la planification FSRS à la carte.
 * Renvoie la carte avant et après, et l'id de la note, pour pouvoir annuler.
 */
export async function logReview(cardId: string, rating: Rating, durationMs: number, database = db, now = Date.now()) {
  return database.transaction('rw', database.cards, database.reviewLogs, async () => {
    const card = await database.cards.get(cardId)
    if (!card) return undefined
    const logId = newId()
    await database.reviewLogs.add({ id: logId, cardId, rating, reviewedAt: now, durationMs })
    const patch = schedule(card, rating, now)
    await database.cards.update(cardId, patch)
    return { before: card, after: { ...card, ...patch }, logId }
  })
}

/** Annule une note : supprime l'entrée du journal et remet la carte dans son état d'avant. */
export async function undoReview(logId: string, before: Card, database = db) {
  await database.transaction('rw', database.cards, database.reviewLogs, async () => {
    await database.reviewLogs.delete(logId)
    const current = await database.cards.get(before.id)
    // On ne restaure que la planification : une correction de texte faite entre-temps est conservée.
    if (current) {
      const { due, stability, difficulty, reps, lapses, state, lastReview, scheduledDays, learningSteps } = before
      await database.cards.put({ ...current, due, stability, difficulty, reps, lapses, state, lastReview, scheduledDays, learningSteps })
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
