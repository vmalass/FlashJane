import { BackupError, backupFileName, buildBackup, parseBackup, restoreBackup } from '../backup'
import { type Settings, getSettings, saveSettings } from '../db'
import { applyTheme } from '../theme'
import { ensurePersistentStorage, isStandalone } from '../storage'
import { app, confirmDialog, esc, plural, tabBar, toast } from '../ui'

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
      <div class="actions">
        <button type="button" id="export">Exporter mes cartes (JSON)</button>
        <button type="button" class="secondary" id="import">Importer une sauvegarde</button>
        <input type="file" id="import-file" accept="application/json,.json" hidden />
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
  if (navigator.canShare?.({ files: [file] })) {
    try {
      await navigator.share({ files: [file] })
    } catch (err) {
      if ((err as DOMException).name === 'AbortError') return // partage annulé : rien n'est enregistré
      throw err
    }
  } else {
    const url = URL.createObjectURL(file)
    const a = Object.assign(document.createElement('a'), { href: url, download: file.name })
    a.click()
    setTimeout(() => URL.revokeObjectURL(url), 10_000)
  }
  await saveSettings({ lastExportAt: now.getTime() })
  toast('Sauvegarde exportée')
  renderSettings()
}

async function importBackup(file: File) {
  let backup
  try {
    backup = parseBackup(await file.text())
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
