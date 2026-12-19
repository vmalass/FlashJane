import { type Card, type Deck, type FlashDB, type ReviewLog, type Settings, db, getSettings } from './db'

export const BACKUP_FORMAT = 'flashjane-backup'
export const BACKUP_VERSION = 1

export interface Backup {
  format: typeof BACKUP_FORMAT
  version: number
  exportedAt: string
  decks: Deck[]
  cards: Card[]
  reviewLogs: ReviewLog[]
  settings: Settings
}

export async function buildBackup(database: FlashDB = db, now = new Date()): Promise<Backup> {
  const [decks, cards, reviewLogs, settings] = await Promise.all([
    database.decks.toArray(),
    database.cards.toArray(),
    database.reviewLogs.toArray(),
    getSettings(database),
  ])
  return { format: BACKUP_FORMAT, version: BACKUP_VERSION, exportedAt: now.toISOString(), decks, cards, reviewLogs, settings }
}

export function backupFileName(now = new Date()) {
  const pad = (n: number) => String(n).padStart(2, '0')
  return `flashjane-${now.getFullYear()}-${pad(now.getMonth() + 1)}-${pad(now.getDate())}.json`
}

export class BackupError extends Error {}

const isObj = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null && !Array.isArray(v)
const isStr = (v: unknown): v is string => typeof v === 'string'
const isNum = (v: unknown): v is number => typeof v === 'number' && Number.isFinite(v)
const isNumOrNull = (v: unknown) => v === null || isNum(v)

/** Vérifie un fichier de sauvegarde et renvoie son contenu typé, ou lève BackupError avec un message lisible. */
export function parseBackup(text: string): Backup {
  let data: unknown
  try {
    data = JSON.parse(text)
  } catch {
    throw new BackupError("Ce fichier n'est pas un JSON valide.")
  }
  if (!isObj(data) || data.format !== BACKUP_FORMAT) {
    throw new BackupError("Ce fichier n'est pas une sauvegarde FlashJane.")
  }
  if (!isNum(data.version) || data.version > BACKUP_VERSION) {
    throw new BackupError('Cette sauvegarde vient d\'une version plus récente de FlashJane. Mets l\'app à jour puis réessaie.')
  }
  const { decks, cards, reviewLogs } = data
  if (!Array.isArray(decks) || !Array.isArray(cards) || !Array.isArray(reviewLogs)) {
    throw new BackupError('Sauvegarde incomplète : sets, cartes ou historique manquants.')
  }

  decks.forEach((d, i) => {
    if (!isObj(d) || !isStr(d.id) || !isStr(d.name) || !isNum(d.createdAt) || !isNum(d.newPerDay)) {
      throw new BackupError(`Set n° ${i + 1} invalide.`)
    }
  })
  const deckIds = new Set(decks.map((d) => (d as Deck).id))

  cards.forEach((c, i) => {
    const ok =
      isObj(c) && isStr(c.id) && isStr(c.deckId) && isStr(c.front) && isStr(c.back) &&
      Array.isArray(c.tags) && c.tags.every(isStr) && isNum(c.createdAt) &&
      isNumOrNull(c.due) && isNumOrNull(c.stability) && isNumOrNull(c.difficulty) &&
      isNum(c.reps) && isNum(c.lapses) && isNumOrNull(c.state) && isNumOrNull(c.lastReview)
    if (!ok) throw new BackupError(`Carte n° ${i + 1} invalide.`)
    if (!deckIds.has(c.deckId as string)) throw new BackupError(`Carte n° ${i + 1} : set introuvable.`)
  })
  const cardIds = new Set(cards.map((c) => (c as Card).id))

  reviewLogs.forEach((r, i) => {
    const ok =
      isObj(r) && isStr(r.id) && isStr(r.cardId) && [1, 2, 3, 4].includes(r.rating as number) &&
      isNum(r.reviewedAt) && isNum(r.durationMs)
    if (!ok) throw new BackupError(`Révision n° ${i + 1} invalide.`)
    if (!cardIds.has(r.cardId as string)) throw new BackupError(`Révision n° ${i + 1} : carte introuvable.`)
  })

  const s = isObj(data.settings) ? data.settings : {}
  const settings: Settings = {
    id: 'settings',
    lastExportAt: isNum(s.lastExportAt) ? s.lastExportAt : null,
    theme: s.theme === 'light' || s.theme === 'dark' ? s.theme : 'system',
    persistGranted: typeof s.persistGranted === 'boolean' ? s.persistGranted : null,
    seededDefaults: true,
    seededCapitals: true,
    ...(isNum(s.newPerDay) ? { newPerDay: s.newPerDay } : {}),
  }

  return {
    format: BACKUP_FORMAT,
    version: data.version,
    exportedAt: isStr(data.exportedAt) ? data.exportedAt : '',
    decks: decks as Deck[],
    cards: cards as Card[],
    reviewLogs: reviewLogs as ReviewLog[],
    settings,
  }
}

/** Remplace tout le contenu de la base par la sauvegarde (en une seule transaction : tout ou rien). */
export async function restoreBackup(backup: Backup, database: FlashDB = db) {
  await database.transaction('rw', [database.decks, database.cards, database.reviewLogs, database.settings], async () => {
    await Promise.all([database.decks.clear(), database.cards.clear(), database.reviewLogs.clear()])
    await database.decks.bulkAdd(backup.decks)
    await database.cards.bulkAdd(backup.cards)
    await database.reviewLogs.bulkAdd(backup.reviewLogs)
    const current = await database.settings.get('settings')
    // On garde l'état local du stockage persistant : il dépend de l'appareil, pas de la sauvegarde.
    await database.settings.put({ ...backup.settings, persistGranted: current?.persistGranted ?? null, seededDefaults: true, seededCapitals: true })
  })
}
