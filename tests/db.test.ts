import 'fake-indexeddb/auto'
import { beforeEach, describe, expect, it } from 'vitest'
import { BackupError, buildBackup, parseBackup, restoreBackup } from '../src/backup'
import {
  FlashDB, createCard, createDeck, deleteCard, deleteDeck, listDecksWithCounts, logReview, parseTags, saveSettings,
} from '../src/db'
import { esc } from '../src/ui'

let db: FlashDB
let n = 0
beforeEach(() => {
  db = new FlashDB(`test-${n++}`)
})

async function seed(database = db) {
  const deck = await createDeck('  Anglais ', database)
  const c1 = await createCard({ deckId: deck.id, front: 'to give up', back: 'abandonner, renoncer', tags: ['verbes'] }, database)
  const c2 = await createCard({ deckId: deck.id, front: 'l\'été « chaud »\nligne 2', back: 'summer', tags: [] }, database)
  await logReview(c1.id, 1, 1200, database)
  await logReview(c1.id, 3, 800, database)
  return { deck, c1, c2 }
}

describe('base de données', () => {
  it('crée un set et des cartes, et compte les cartes', async () => {
    const { deck } = await seed()
    expect(deck.name).toBe('Anglais')
    const list = await listDecksWithCounts(db)
    expect(list).toHaveLength(1)
    expect(list[0].count).toBe(2)
  })

  it('journalise chaque révision et met à jour reps et lapses', async () => {
    const { c1 } = await seed()
    const logs = await db.reviewLogs.where('cardId').equals(c1.id).toArray()
    expect(logs.map((l) => l.rating).sort()).toEqual([1, 3])
    const card = await db.cards.get(c1.id)
    expect(card?.reps).toBe(2)
    expect(card?.state).not.toBeNull() // planifiée par FSRS
    expect(card?.due).toBeTypeOf('number')
    expect(card?.lastReview).toBeTypeOf('number')
  })

  it('supprimer un set supprime ses cartes et leur historique', async () => {
    const { deck } = await seed()
    const other = await createDeck('Capitales', db)
    await createCard({ deckId: other.id, front: 'France', back: 'Paris', tags: [] }, db)
    await deleteDeck(deck.id, db)
    expect(await db.decks.count()).toBe(1)
    expect(await db.cards.count()).toBe(1)
    expect(await db.reviewLogs.count()).toBe(0)
  })

  it('supprimer une carte supprime son historique', async () => {
    const { c1 } = await seed()
    await deleteCard(c1.id, db)
    expect(await db.reviewLogs.count()).toBe(0)
    expect(await db.cards.count()).toBe(1)
  })
})

describe('sauvegarde JSON', () => {
  it('aller-retour : export puis import dans une base vide redonne tout à l\'identique', async () => {
    await seed()
    await saveSettings({ lastExportAt: 123 }, db)
    const backup = await buildBackup(db)
    const text = JSON.stringify(backup)

    const target = new FlashDB(`restore-${n++}`)
    await restoreBackup(parseBackup(text), target)
    const again = await buildBackup(target, new Date(backup.exportedAt))
    expect(again.decks).toEqual(backup.decks)
    expect(again.cards.sort((a, b) => a.id.localeCompare(b.id))).toEqual(backup.cards.sort((a, b) => a.id.localeCompare(b.id)))
    expect(again.reviewLogs.length).toBe(2)
    expect(again.settings.lastExportAt).toBe(123)
    // accents, guillemets et retours à la ligne conservés
    expect(again.cards.some((c) => c.front === 'l\'été « chaud »\nligne 2')).toBe(true)
  })

  it('l\'import remplace le contenu existant', async () => {
    await seed()
    const backup = await buildBackup(db)
    const target = new FlashDB(`restore-${n++}`)
    await createDeck('À effacer', target)
    await restoreBackup(backup, target)
    expect((await target.decks.toArray()).map((d) => d.name)).toEqual(['Anglais'])
  })

  it('refuse les fichiers invalides avec un message clair', async () => {
    expect(() => parseBackup('pas du json')).toThrow(BackupError)
    expect(() => parseBackup('{"format":"autre"}')).toThrow("n'est pas une sauvegarde FlashJane")
    const backup = await (async () => { await seed(); return buildBackup(db) })()
    expect(() => parseBackup(JSON.stringify({ ...backup, version: 99 }))).toThrow('plus récente')
    const orphan = { ...backup, cards: [{ ...backup.cards[0], deckId: 'inconnu' }] }
    expect(() => parseBackup(JSON.stringify(orphan))).toThrow('set introuvable')
  })

  it('un import invalide en cours de route ne modifie rien (transaction)', async () => {
    await seed()
    const backup = await buildBackup(db)
    const broken = { ...backup, cards: [backup.cards[0], backup.cards[0]] } // même id deux fois
    await expect(restoreBackup(broken, db)).rejects.toThrow()
    expect(await db.cards.count()).toBe(2)
  })
})

describe('outils', () => {
  it('parseTags découpe, nettoie et dédoublonne', () => {
    expect(parseTags(' verbes, phrasal  verbes ')).toEqual(['verbes', 'phrasal'])
    expect(parseTags('')).toEqual([])
  })
  it('esc neutralise le HTML saisi', () => {
    expect(esc('<img src=x onerror="a">')).toBe('&lt;img src=x onerror=&quot;a&quot;&gt;')
  })
})

describe('set par défaut', () => {
  it('ajoute les sets par défaut une seule fois, même après suppression', async () => {
    const { seedDefaults, DEFAULT_DECK_NAME } = await import('../src/defaults')
    await seedDefaults(db)
    await seedDefaults(db)
    const decks = (await db.decks.toArray()).sort((a, b) => a.name.localeCompare(b.name))
    expect(decks.map((d) => d.name)).toEqual([DEFAULT_DECK_NAME, 'Pays et capitales'])
    expect(await db.cards.where('deckId').equals(decks[0].id).count()).toBe(20)
    expect(await db.cards.where('deckId').equals(decks[1].id).count()).toBe(195)
    await deleteDeck(decks[0].id, db)
    await deleteDeck(decks[1].id, db)
    await seedDefaults(db)
    expect(await db.decks.count()).toBe(0)
  })

  it('après un import, le set par défaut ne revient pas', async () => {
    const { seedDefaults } = await import('../src/defaults')
    const source = new FlashDB(`src-${n++}`)
    await createDeck('Perso', source)
    await restoreBackup(await buildBackup(source), db)
    await seedDefaults(db)
    expect((await db.decks.toArray()).map((d) => d.name)).toEqual(['Perso'])
  })
})

describe('régression : duplication du set par défaut', () => {
  it('une écriture de réglage en parallèle ne fait pas perdre le drapeau « déjà ajouté »', async () => {
    const { seedDefaults } = await import('../src/defaults')
    // Au démarrage de l'app installée, seedDefaults et la demande de stockage persistant tournent en même temps.
    await Promise.all([seedDefaults(db), saveSettings({ persistGranted: true }, db)])
    await seedDefaults(db)
    expect(await db.decks.count()).toBe(2)
  })
})

describe('réparation des doublons', () => {
  it('garde le set par défaut le plus révisé et ne touche pas aux sets modifiés', async () => {
    const { removeDuplicateDefaults, FRENCH_EXPRESSIONS, DEFAULT_DECK_NAME } = await import('../src/defaults')
    const make = async () => {
      const d = await createDeck(DEFAULT_DECK_NAME, db)
      const ids = []
      for (const [front, back] of FRENCH_EXPRESSIONS) ids.push((await createCard({ deckId: d.id, front, back, tags: [] }, db)).id)
      return { d, ids }
    }
    const a = await make()
    const b = await make()
    const c = await make()
    await logReview(b.ids[0], 3, 500, db) // b est le plus révisé
    const edited = await make()
    await createCard({ deckId: edited.d.id, front: 'perso', back: 'perso', tags: [] }, db) // modifié : intouchable
    expect(await removeDuplicateDefaults(db)).toBe(2)
    const left = (await db.decks.toArray()).map((d) => d.id).sort()
    expect(left).toEqual([b.d.id, edited.d.id].sort())
    expect(await db.reviewLogs.count()).toBe(1)
    void a; void c
  })
})
