import { type FlashDB, createCard, createDeck, db, getSettings, saveSettings } from './db'

export const DEFAULT_DECK_NAME = 'Expressions françaises'

/** Paquet offert au premier lancement : expression au recto, définition courte au verso. */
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

/** Ajoute le paquet par défaut une seule fois par appareil : s'il est supprimé, il ne revient pas. */
export async function seedDefaults(database: FlashDB = db) {
  await database.transaction('rw', database.decks, database.cards, database.settings, async () => {
    // Vérifié dans la transaction : deux ouvertures simultanées n'ajoutent pas le paquet deux fois.
    if ((await getSettings(database)).seededDefaults) return
    const deck = await createDeck(DEFAULT_DECK_NAME, database)
    for (const [front, back] of FRENCH_EXPRESSIONS) {
      await createCard({ deckId: deck.id, front, back, tags: ['expressions'] }, database)
    }
    await saveSettings({ seededDefaults: true }, database)
  })
}
