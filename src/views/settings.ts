import { BackupError, backupFileName, buildBackup, parseBackup, restoreBackup } from '../backup'
import { type Settings, bulkCreateCards, createDeck, db, getSettings, saveSettings } from '../db'
import { csvToCards, decodeText } from '../csv'
import { DEFAULT_NEW_PER_DAY } from '../study'
import { applyTheme } from '../theme'
import { ensurePersistentStorage, isStandalone } from '../storage'
import { app, confirmDialog, esc, navigate, openDialog, plural, shareFile, tabBar, toast } from '../ui'
import { importSharedSet, isSharedSet, parseSharedSet } from '../share'

function formatAgo(ts: number | null) {
  if (!ts) return 'jamais'
  const days = Math.floor((Date.now() - ts) / 86_400_000)
  if (days === 0) return "aujourd'hui"
  if (days === 1) return 'hier'
  return `il y a ${days} jours`
}

export async function renderSettings() {
  const settings = await getSettings()
  const persist = await ensurePersistentStorage()
  const persistLabel = { granted: 'Accordé', denied: 'Refusé', unsupported: 'Non disponible' }[persist]

  app().innerHTML = `
    <main class="screen">
      <h1>Réglages</h1>
      <section class="panel">
        <div class="kv"><span>Stockage persistant</span><strong class="${persist === 'granted' ? 'ok' : 'warn'}">${persistLabel}</strong></div>
        ${persist === 'granted' ? '' : `<p class="muted small-text">${isStandalone() ? "iOS peut effacer les données de l'app s'il manque de place : exporte régulièrement." : "Ouvre FlashJane depuis son icône sur l'écran d'accueil pour obtenir le stockage persistant."}</p>`}
        <div class="kv"><span>Dernière sauvegarde</span><strong>${esc(formatAgo(settings.lastExportAt))}</strong></div>
      </section>
      <section class="panel">
        <div class="kv"><span>Apparence</span></div>
        <div class="segmented" role="radiogroup" aria-label="Apparence">
          ${(['system', 'light', 'dark'] as const)
            .map((t) => `<button type="button" role="radio" data-theme-choice="${t}" aria-checked="${settings.theme === t}">${{ system: 'Auto', light: 'Clair', dark: 'Sombre' }[t]}</button>`)
            .join('')}
        </div>
        <p class="muted small-text">Auto suit le réglage de l'iPhone.</p>
      </section>
      <section class="panel">
        <label class="kv inline">Nouvelles cartes par jour et par set
          <input type="number" id="new-per-day" min="0" max="999" inputmode="numeric" value="${settings.newPerDay ?? DEFAULT_NEW_PER_DAY}" />
        </label>
      </section>
      <div class="actions">
        <button type="button" id="export">Exporter mes cartes (JSON)</button>
        <button type="button" class="secondary" id="import">Importer une sauvegarde ou un set</button>
        <input type="file" id="import-file" accept="application/json,.json" hidden />
        <button type="button" class="secondary" id="import-csv">Importer un CSV</button>
        <input type="file" id="csv-file" accept=".csv,text/csv,text/plain" hidden />
        <p class="muted small-text">CSV : une carte par ligne, colonnes recto, verso, puis tags (facultatif). Séparateur « ; » ou « , ». Les fichiers enregistrés depuis Excel ou Google Sheets conviennent.</p>
      </div>
      <p class="muted small-text">Version ${esc(__APP_VERSION__)}</p>
    </main>
    ${tabBar('settings')}
  `

  document.querySelectorAll<HTMLButtonElement>('[data-theme-choice]').forEach((btn) =>
    btn.addEventListener('click', async () => {
      const theme = btn.dataset.themeChoice as Settings['theme']
      applyTheme(theme)
      await saveSettings({ theme })
      document.querySelectorAll('[data-theme-choice]').forEach((b) => b.setAttribute('aria-checked', String(b === btn)))
    }),
  )
  const perDay = document.getElementById('new-per-day') as HTMLInputElement
  perDay.addEventListener('change', async () => {
    const n = Math.max(0, Math.min(999, Math.round(Number(perDay.value) || 0)))
    perDay.value = String(n)
    await saveSettings({ newPerDay: n })
    toast('Enregistré')
  })
  const csvInput = document.getElementById('csv-file') as HTMLInputElement
  document.getElementById('import-csv')!.addEventListener('click', () => csvInput.click())
  csvInput.addEventListener('change', async () => {
    const file = csvInput.files?.[0]
    csvInput.value = ''
    if (file) await importCsv(file)
  })
  document.getElementById('export')!.addEventListener('click', exportBackup)
  const input = document.getElementById('import-file') as HTMLInputElement
  document.getElementById('import')!.addEventListener('click', () => input.click())
  input.addEventListener('change', async () => {
    const file = input.files?.[0]
    input.value = ''
    if (file) await importBackup(file)
  })
}

async function exportBackup() {
  const now = new Date()
  const backup = await buildBackup(undefined, now)
  const file = new File([JSON.stringify(backup, null, 2)], backupFileName(now), { type: 'application/json' })

  // Sur iPhone, la feuille de partage permet « Enregistrer dans Fichiers » (iCloud Drive inclus).
  if (!(await shareFile(file))) return // partage annulé : rien n'est enregistré
  await saveSettings({ lastExportAt: now.getTime() })
  toast('Sauvegarde exportée')
  renderSettings()
}

async function importBackup(file: File) {
  const text = await file.text()
  // Un fichier « set partagé » s'ajoute comme nouveau set, sans rien remplacer.
  let data: unknown = null
  try {
    data = JSON.parse(text)
  } catch {
    /* parseBackup donnera le message d'erreur */
  }
  if (isSharedSet(data)) {
    try {
      const set = parseSharedSet(data)
      const r = await importSharedSet(set)
      toast(`Set « ${r.name} » ajouté : ${plural(r.count, 'carte', 'cartes')}`)
      return navigate(`#/deck/${r.id}`)
    } catch (err) {
      if (err instanceof BackupError) return void toast(err.message)
      throw err
    }
  }
  let backup
  try {
    backup = parseBackup(text)
  } catch (err) {
    if (err instanceof BackupError) return void toast(err.message)
    throw err
  }
  const ok = await confirmDialog(
    'Remplacer toutes tes cartes ?',
    `La sauvegarde contient ${plural(backup.decks.length, 'set', 'sets')} et ${plural(backup.cards.length, 'carte', 'cartes')}. Tout le contenu actuel de l'app sera remplacé.`,
    'Remplacer',
  )
  if (!ok) return
  await restoreBackup(backup)
  applyTheme((await getSettings()).theme)
  toast('Sauvegarde importée')
  renderSettings()
}

async function importCsv(file: File) {
  const { cards, skipped } = csvToCards(decodeText(await file.arrayBuffer()))
  if (!cards.length) return void toast('Aucune carte trouvée dans ce fichier.')
  const decks = await db.decks.orderBy('createdAt').toArray()
  const suggested = file.name.replace(/\.[^.]+$/, '')
  const sample = cards[0]
  const choice = await openDialog<{ deck: string; reverse: boolean }>(
    `<form method="dialog">
       <h2>Importer ${plural(cards.length, 'carte', 'cartes')}</h2>
       <p class="muted small-text">Exemple : « ${esc(sample.front)} » → « ${esc(sample.back)} »${skipped ? `<br>${plural(skipped, 'ligne ignorée', 'lignes ignorées')} (recto ou verso vide).` : ''}</p>
       <label>Dans le set
         <select name="deck">
           <option value="__new__">Nouveau set : ${esc(suggested)}</option>
           ${decks.map((d) => `<option value="${esc(d.id)}">${esc(d.name)}</option>`).join('')}
         </select>
       </label>
       <label class="check"><input type="checkbox" name="reverse" /> Créer aussi les cartes inverses</label>
       <div class="dialog-actions">
         <button type="button" class="secondary" data-cancel>Annuler</button>
         <button type="submit">Importer</button>
       </div>
     </form>`,
    (form) => ({
      deck: (form.elements.namedItem('deck') as HTMLSelectElement).value,
      reverse: (form.elements.namedItem('reverse') as HTMLInputElement).checked,
    }),
  )
  if (!choice) return
  const deckId = choice.deck === '__new__' ? (await createDeck(suggested || 'Import CSV')).id : choice.deck
  const added = await bulkCreateCards(cards.map((c) => ({ ...c, deckId })), undefined, { reverse: choice.reverse })
  toast(`${plural(added, 'carte importée', 'cartes importées')}`)
  navigate(`#/deck/${deckId}`)
}
