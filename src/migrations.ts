import { type FlashDB, db } from './db'
import { replay } from './scheduler'

/**
 * Les cartes révisées avant l'arrivée de FSRS n'ont pas d'état de planification.
 * On rejoue leur historique de notes pour leur en donner un (prévu par le plan dès le MVP).
 */
export async function scheduleLegacyReviews(database: FlashDB = db) {
  await database.transaction('rw', database.cards, database.reviewLogs, async () => {
    const cards = await database.cards.filter((c) => c.state === null).toArray()
    for (const card of cards) {
      const logs = await database.reviewLogs.where('cardId').equals(card.id).toArray()
      if (!logs.length) continue
      const patch = replay({ ...card, reps: 0, lapses: 0 }, logs)
      if (patch) await database.cards.update(card.id, patch)
    }
  })
}
