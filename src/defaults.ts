import { type FlashDB, bulkCreateCards, createDeck, db, deleteDeck, getSettings, saveSettings } from './db'

export const DEFAULT_DECK_NAME = 'Expressions françaises'
export const CAPITALS_DECK_NAME = 'Pays et capitales'

/** Set offert au premier lancement : expression au recto, définition courte au verso. */
export const FRENCH_EXPRESSIONS: [string, string][] = [
  ['Coûter les yeux de la tête', 'Coûter très cher.'],
  ['Avoir le cafard', 'Être triste, avoir le moral à zéro.'],
  ['Poser un lapin', 'Ne pas venir à un rendez-vous, sans prévenir.'],
  ['Tomber dans les pommes', "S'évanouir."],
  ['Avoir un poil dans la main', 'Être très paresseux.'],
  ['Mettre son grain de sel', 'Donner son avis sans y avoir été invité.'],
  ['Raconter des salades', 'Dire des mensonges, inventer des histoires.'],
  ['Casser les pieds', 'Ennuyer, agacer quelqu\'un.'],
  ['Avoir la tête dans les nuages', 'Être distrait, rêveur.'],
  ['Appeler un chat un chat', 'Dire les choses franchement, sans détour.'],
  ['Mettre la main à la pâte', 'Participer soi-même au travail.'],
  ['Avoir le coup de foudre', 'Tomber amoureux au premier regard.'],
  ['Donner sa langue au chat', 'Renoncer à trouver la réponse.'],
  ['Être au bout du rouleau', 'Être épuisé, à bout de forces.'],
  ['Faire la grasse matinée', 'Rester au lit tard le matin.'],
  ['Avoir la pêche', 'Être en pleine forme.'],
  ['Revenir à ses moutons', 'Revenir au sujet dont on parlait.'],
  ['Les doigts dans le nez', 'Très facilement, sans effort.'],
  ['Il pleut des cordes', 'Il pleut très fort.'],
  ['Prendre ses jambes à son cou', "S'enfuir en courant."],
]

type SeedFlag = 'seededDefaults' | 'seededCapitals'

const DEFAULT_SETS: { flag: SeedFlag; name: string; cards: () => Promise<{ front: string; back: string; tags: string[] }[]> }[] = [
  {
    flag: 'seededDefaults',
    name: DEFAULT_DECK_NAME,
    cards: async () => FRENCH_EXPRESSIONS.map(([front, back]) => ({ front, back, tags: ['expressions'] })),
  },
  {
    flag: 'seededCapitals',
    name: CAPITALS_DECK_NAME,
    cards: async () => {
      const { COUNTRIES_CAPITALS } = await import('./data/capitals')
      return COUNTRIES_CAPITALS.map(([front, back, continent]) => ({ front, back, tags: ['capitales', continent] }))
    },
  },
]

/** Ajoute chaque set par défaut une seule fois par appareil : s'il est supprimé, il ne revient pas. */
export async function seedDefaults(database: FlashDB = db) {
  for (const set of DEFAULT_SETS) {
    if ((await getSettings(database))[set.flag]) continue
    const cards = await set.cards() // chargé hors transaction (import dynamique)
    await database.transaction('rw', database.decks, database.cards, database.settings, async () => {
      // Vérifié dans la transaction : deux ouvertures simultanées n'ajoutent pas le set deux fois.
      if ((await getSettings(database))[set.flag]) return
      const deck = await createDeck(set.name, database)
      await bulkCreateCards(cards.map((c) => ({ ...c, deckId: deck.id })), database)
      await saveSettings({ [set.flag]: true }, database)
    })
  }
}

/**
 * Répare les appareils touchés par l'ancien bug : s'il existe plusieurs sets par défaut
 * dont les cartes n'ont pas été modifiées, on garde celui qui a le plus de révisions
 * (le plus ancien en cas d'égalité) et on supprime les autres.
 * Un set renommé, ou dont les cartes ont été ajoutées ou modifiées, n'est jamais touché.
 */
export async function removeDuplicateDefaults(database: FlashDB = db): Promise<number> {
  const expected = new Set(FRENCH_EXPRESSIONS.map(([f, b]) => `${f}\u0000${b}`))
  const decks = await database.decks.where('name').equals(DEFAULT_DECK_NAME).sortBy('createdAt')
  const untouched: { id: string; reviews: number }[] = []
  for (const deck of decks) {
    const cards = await database.cards.where('deckId').equals(deck.id).toArray()
    const same = cards.length === expected.size && cards.every((c) => expected.has(`${c.front}\u0000${c.back}`))
    if (!same) continue
    const reviews = await database.reviewLogs.where('cardId').anyOf(cards.map((c) => c.id)).count()
    untouched.push({ id: deck.id, reviews })
  }
  if (untouched.length < 2) return 0
  const keep = untouched.reduce((best, d) => (d.reviews > best.reviews ? d : best))
  const remove = untouched.filter((d) => d !== keep)
  for (const d of remove) await deleteDeck(d.id, database)
  return remove.length
}
