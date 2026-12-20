import { type Card, type Deck, type FlashDB, bulkCreateCards, createDeck, db } from './db'
import { BackupError } from './backup'

export const SET_FORMAT = 'flashjane-set'
export const SET_VERSION = 1

/** Fichier de partage d'un set : le contenu des cartes, sans la progression (chacun repart de zéro). */
export interface SharedSet {
  format: typeof SET_FORMAT
  version: number
  name: string
  frontLang?: string
  backLang?: string
  cards: { front: string; back: string; tags: string[]; reverse?: boolean }[]
}

export function buildSharedSet(deck: Deck, cards: Card[]): SharedSet {
  // Une carte inverse est recréée à l'import à partir de sa carte d'origine.
  const reversed = new Set(cards.filter((c) => c.reverseOf).map((c) => c.reverseOf!))
  return {
    format: SET_FORMAT,
    version: SET_VERSION,
    name: deck.name,
    frontLang: deck.frontLang,
    backLang: deck.backLang,
    cards: cards
      .filter((c) => !c.reverseOf || !cards.some((o) => o.id === c.reverseOf))
      .map((c) => ({ front: c.front, back: c.back, tags: c.tags, ...(reversed.has(c.id) ? { reverse: true } : {}) })),
  }
}

export function setFileName(name: string) {
  const slug = name.normalize('NFD').replace(/\p{Diacritic}/gu, '').replace(/[^a-z0-9]+/gi, '-').replace(/^-|-$/g, '').toLowerCase()
  return `flashjane-set-${slug || 'set'}.json`
}

export function isSharedSet(data: unknown): boolean {
  return typeof data === 'object' && data !== null && (data as { format?: unknown }).format === SET_FORMAT
}

export function parseSharedSet(data: unknown): SharedSet {
  const d = data as Record<string, unknown>
  if (typeof d.version !== 'number' || d.version > SET_VERSION) throw new BackupError("Ce set vient d'une version plus récente de FlashJane.")
  if (typeof d.name !== 'string' || !Array.isArray(d.cards)) throw new BackupError('Fichier de set invalide.')
  d.cards.forEach((c, i) => {
    const ok = typeof c === 'object' && c && typeof c.front === 'string' && typeof c.back === 'string' && Array.isArray(c.tags)
    if (!ok) throw new BackupError(`Carte n° ${i + 1} invalide.`)
  })
  return d as unknown as SharedSet
}

/** Ajoute le set comme nouveau set (sans toucher aux autres). Renvoie l'id du set créé. */
export async function importSharedSet(set: SharedSet, database: FlashDB = db) {
  const names = new Set((await database.decks.toArray()).map((d) => d.name))
  let name = set.name.trim() || 'Set importé'
  for (let i = 2; names.has(name); i++) name = `${set.name} (${i})`
  return database.transaction('rw', database.decks, database.cards, async () => {
    const deck = await createDeck(name, database)
    await database.decks.update(deck.id, { frontLang: set.frontLang, backLang: set.backLang })
    const plain = set.cards.filter((c) => !c.reverse).map((c) => ({ deckId: deck.id, front: c.front, back: c.back, tags: c.tags }))
    const withRev = set.cards.filter((c) => c.reverse).map((c) => ({ deckId: deck.id, front: c.front, back: c.back, tags: c.tags }))
    let count = await bulkCreateCards(plain, database)
    count += await bulkCreateCards(withRev, database, { reverse: true })
    return { id: deck.id, name, count }
  })
}
