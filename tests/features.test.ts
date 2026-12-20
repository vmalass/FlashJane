import 'fake-indexeddb/auto'
import { describe, expect, it } from 'vitest'
import { csvToCards, decodeText, detectDelimiter, parseCsv } from '../src/csv'
import { type Card, FlashDB, createCard, createDeck, deleteCard, findReverse, logReview, saveSettings, updateCard } from '../src/db'
import { scheduleLegacyReviews } from '../src/migrations'
import { formatInterval, previewDue, schedule } from '../src/scheduler'
import { computeStats } from '../src/stats'
import { startOfDay, studyForDeck } from '../src/study'

let n = 0
const fresh = () => new FlashDB(`feat-${n++}`)
const DAY = 86_400_000
const card = (over: Partial<Card> = {}): Card => ({
  id: 'x', deckId: 'd', front: 'a', back: 'b', tags: [], createdAt: 0,
  due: null, stability: null, difficulty: null, reps: 0, lapses: 0, state: null, lastReview: null, ...over,
})

describe('FSRS', () => {
  it('une carte notée « Facile » revient plus tard qu\'une carte notée « Difficile » (test de la phase 2)', () => {
    const now = Date.UTC(2026, 11, 20, 9)
    const easy = schedule(card(), 4, now)
    const hard = schedule(card(), 2, now)
    expect(easy.due!).toBeGreaterThan(hard.due!)
  })

  it('les délais affichés sont croissants d\'« Encore » à « Facile »', () => {
    const now = Date.UTC(2026, 11, 20, 9)
    const p = previewDue(card(), now)
    expect(p[1]).toBeLessThanOrEqual(p[2])
    expect(p[2]).toBeLessThanOrEqual(p[3])
    expect(p[3]).toBeLessThan(p[4])
  })

  it('formatInterval', () => {
    expect(formatInterval(30_000)).toBe('<1 min')
    expect(formatInterval(6 * 60_000)).toBe('6 min')
    expect(formatInterval(3 * 3_600_000)).toBe('3 h')
    expect(formatInterval(4 * DAY)).toBe('4 j')
    expect(formatInterval(60 * DAY)).toBe('2 mois')
    expect(formatInterval(365 * DAY)).toBe('1 an')
  })

  it('les révisions faites avant FSRS sont rejouées pour planifier la carte', async () => {
    const db = fresh()
    const d = await createDeck('A', db)
    const c = await createCard({ deckId: d.id, front: 'q', back: 'r', tags: [] }, db)
    // ancien format : une note dans le journal, carte sans état
    await db.reviewLogs.add({ id: 'l1', cardId: c.id, rating: 4, reviewedAt: Date.now() - DAY, durationMs: 1 })
    await scheduleLegacyReviews(db)
    const after = await db.cards.get(c.id)
    expect(after?.state).not.toBeNull()
    expect(after?.due).toBeGreaterThan(Date.now() - DAY)
  })
})

describe('cartes du jour', () => {
  it('seules les cartes dues et les nouvelles dans la limite apparaissent', async () => {
    const db = fresh()
    await saveSettings({ newPerDay: 2 }, db)
    const d = await createDeck('A', db)
    for (let i = 0; i < 5; i++) await createCard({ deckId: d.id, front: `q${i}`, back: 'r', tags: [] }, db)
    let s = await studyForDeck(d.id, Date.now(), db)
    expect(s.fresh).toHaveLength(2)
    expect(s.due).toHaveLength(0)

    // On apprend une nouvelle carte avec « Facile » : elle part à plusieurs jours, et le quota baisse.
    await logReview(s.fresh[0].id, 4, 1, db)
    s = await studyForDeck(d.id, Date.now(), db)
    expect(s.fresh).toHaveLength(1)
    expect(s.due).toHaveLength(0)

    // Quelques semaines plus tard, elle est due.
    s = await studyForDeck(d.id, Date.now() + 60 * DAY, db)
    expect(s.due).toHaveLength(1)
  })
})

describe('cartes inverses', () => {
  it('création, synchronisation des modifications, et détachement à la suppression', async () => {
    const db = fresh()
    const d = await createDeck('A', db)
    const c = await createCard({ deckId: d.id, front: 'dog', back: 'chien', tags: ['animaux'] }, db, { reverse: true })
    const rev = await findReverse(c, db)
    expect(rev).toMatchObject({ front: 'chien', back: 'dog', reverseOf: c.id })
    await updateCard(c.id, { deckId: d.id, front: 'the dog', back: 'le chien', tags: [] }, db)
    expect(await db.cards.get(rev!.id)).toMatchObject({ front: 'le chien', back: 'the dog' })
    await deleteCard(c.id, db)
    expect((await db.cards.get(rev!.id))?.reverseOf).toBeUndefined()
  })
})

describe('CSV', () => {
  it('test de la phase 3 : 200 lignes avec accents, virgules et guillemets dans les champs', () => {
    const lines = ['recto;verso;tags']
    for (let i = 0; i < 200; i++) lines.push(`"Été, à ${i}";"Réponse ""citée"", n° ${i}";voc fr`)
    const { cards, hadHeader, skipped } = csvToCards(lines.join('\r\n') + '\r\n')
    expect(hadHeader).toBe(true)
    expect(skipped).toBe(0)
    expect(cards).toHaveLength(200)
    expect(cards[199]).toEqual({ front: 'Été, à 199', back: 'Réponse "citée", n° 199', tags: ['voc', 'fr'] })
  })

  it('détecte le séparateur et gère les retours à la ligne dans un champ', () => {
    expect(detectDelimiter('a,b\n')).toBe(',')
    expect(detectDelimiter('a;b\n')).toBe(';')
    expect(detectDelimiter('a\tb\n')).toBe('\t')
    expect(parseCsv('"ligne 1\nligne 2",x\ny,z')).toEqual([['ligne 1\nligne 2', 'x'], ['y', 'z']])
  })

  it('lit un export Excel en Windows-1252 sans casser les accents', () => {
    const bytes = new Uint8Array([0x45, 0x74, 0xe9, 0x3b, 0xe0]) // « Eté;à » en Windows-1252
    expect(decodeText(bytes.buffer)).toBe('Eté;à')
    const utf8 = new TextEncoder().encode('\uFEFFÉté;à')
    expect(decodeText(utf8.buffer as ArrayBuffer)).toBe('Été;à')
  })

  it('ignore les lignes sans verso', () => {
    expect(csvToCards('a,b\nc,\n').skipped).toBe(1)
  })
})

describe('stats', () => {
  const log = (t: number, rating: 1 | 2 | 3 | 4 = 3) => ({ id: String(t), cardId: 'c', rating, reviewedAt: t, durationMs: 1 })
  const now = new Date(2026, 11, 20, 15).getTime()
  const today = startOfDay(now)

  it('série : jours consécutifs, conservée tant qu\'aujourd\'hui n\'est pas fini', () => {
    const logs = [log(today - 2 * DAY + 5000), log(today - DAY + 5000)]
    expect(computeStats(logs, [], now)).toMatchObject({ streak: 2, reviewedToday: false })
    expect(computeStats([...logs, log(today + 1000)], [], now).streak).toBe(3)
    expect(computeStats([log(today - 3 * DAY)], [], now).streak).toBe(0)
  })

  it('réussite et histogramme sur 7 jours', () => {
    const s = computeStats([log(today + 1, 1), log(today + 2, 3), log(today + 3, 4), log(today + 4, 2)], [], now)
    expect(s.successRate).toBe(0.75)
    expect(s.last7).toHaveLength(7)
    expect(s.last7[6].count).toBe(4)
  })
})

describe('réponse tapée', async () => {
  const { checkAnswer, levenshtein, searchKey } = await import('../src/answer')
  it('compare sans tenir compte des majuscules, espaces et ponctuation finale', () => {
    expect(checkAnswer('  Avoir hâte de. ', 'avoir hâte de')).toBe('exact')
    expect(checkAnswer('avoir hate de', 'avoir hâte de')).toBe('accents')
    expect(checkAnswer('avoir hâte dd', 'avoir hâte de')).toBe('close')
    expect(checkAnswer('renoncer', 'avoir hâte de')).toBe('wrong')
    expect(checkAnswer('', 'x')).toBe('wrong')
    expect(checkAnswer("l’été", "l'été")).toBe('exact')
  })
  it('levenshtein et clé de recherche', () => {
    expect(levenshtein('chat', 'chien')).toBe(3)
    expect(searchKey('Été À')).toBe('ete a')
  })
})

describe('annuler une note', () => {
  it('supprime la note et rétablit la planification, sans perdre une correction de texte', async () => {
    const { undoReview } = await import('../src/db')
    const db = fresh()
    const d = await createDeck('A', db)
    const c = await createCard({ deckId: d.id, front: 'q', back: 'r', tags: [] }, db)
    const r = await logReview(c.id, 3, 1, db)
    await updateCard(c.id, { deckId: d.id, front: 'q corrigé', back: 'r', tags: [] }, db)
    await undoReview(r!.logId, r!.before, db)
    const after = await db.cards.get(c.id)
    expect(after).toMatchObject({ state: null, due: null, reps: 0, front: 'q corrigé' })
    expect(await db.reviewLogs.count()).toBe(0)
  })
})

describe('pays et capitales', async () => {
  const { COUNTRIES_CAPITALS } = await import('../src/data/capitals')
  const { checkAnswer } = await import('../src/answer')
  it('195 pays, sans doublon, chacun avec une capitale et un continent', () => {
    expect(COUNTRIES_CAPITALS).toHaveLength(195)
    expect(new Set(COUNTRIES_CAPITALS.map((c) => c[0])).size).toBe(195)
    expect(COUNTRIES_CAPITALS.every(([p, c, k]) => p && c && ['afrique', 'amériques', 'asie', 'europe', 'océanie'].includes(k))).toBe(true)
    const get = (p: string) => COUNTRIES_CAPITALS.find((c) => c[0] === p)?.[1]
    expect(get('France')).toBe('Paris')
    expect(get('Royaume-Uni')).toBe('Londres')
    expect(get('Australie')).toBe('Canberra')
  })
  it('la réponse tapée accepte la capitale sans la précision entre parenthèses', () => {
    expect(checkAnswer('Sucre', 'Sucre (siège du gouvernement : La Paz)')).toBe('exact')
    expect(checkAnswer('amsterdam', 'Amsterdam (siège du gouvernement : La Haye)')).toBe('exact')
  })
})

describe('partage d\'un set', async () => {
  const { buildSharedSet, importSharedSet, parseSharedSet, isSharedSet, setFileName } = await import('../src/share')
  it('aller-retour : le set revient comme nouveau set, sans progression, cartes inverses recréées', async () => {
    const db = fresh()
    const d = await createDeck('Anglais', db)
    await createCard({ deckId: d.id, front: 'dog', back: 'chien', tags: ['animaux'] }, db, { reverse: true })
    const plain = await createCard({ deckId: d.id, front: 'cat', back: 'chat', tags: [] }, db)
    await logReview(plain.id, 3, 1, db)
    const cards = await db.cards.where('deckId').equals(d.id).toArray()
    const shared = JSON.parse(JSON.stringify(buildSharedSet(d, cards)))
    expect(isSharedSet(shared)).toBe(true)
    expect(shared.cards).toHaveLength(2) // l'inverse n'est pas dupliquée dans le fichier
    const r = await importSharedSet(parseSharedSet(shared), db)
    expect(r.name).toBe('Anglais (2)') // nom déjà pris
    expect(r.count).toBe(3)
    const imported = await db.cards.where('deckId').equals(r.id).toArray()
    expect(imported.every((c) => c.state === null)).toBe(true)
    expect(imported.filter((c) => c.reverseOf)).toHaveLength(1)
    expect(await db.decks.count()).toBe(2) // rien n'a été remplacé
    expect(setFileName('Pays et capitales')).toBe('flashjane-set-pays-et-capitales.json')
  })
})

describe('cartes mises de côté', () => {
  it('ne sont plus proposées en révision', async () => {
    const { setSuspended } = await import('../src/db')
    const db = fresh()
    const d = await createDeck('A', db)
    const a = await createCard({ deckId: d.id, front: 'a', back: 'a', tags: [] }, db)
    await createCard({ deckId: d.id, front: 'b', back: 'b', tags: [] }, db)
    await setSuspended(a.id, true, db)
    const s = await studyForDeck(d.id, Date.now(), db)
    expect(s.fresh.map((c) => c.front)).toEqual(['b'])
    await setSuspended(a.id, false, db)
    expect((await studyForDeck(d.id, Date.now(), db)).fresh).toHaveLength(2)
  })
})
