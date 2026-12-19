import './style.css'
import { registerSW } from 'virtual:pwa-register'
import { setupDebugConsole } from './debug'

setupDebugConsole()

const standalone =
  window.matchMedia('(display-mode: standalone)').matches ||
  // Safari iOS expose aussi cette propriété non standard
  (navigator as Navigator & { standalone?: boolean }).standalone === true

const context = standalone ? "l'app installée" : 'le navigateur'
const MARK_KEY = 'flashjane:test-phase0'

const app = document.querySelector<HTMLDivElement>('#app')!
app.innerHTML = `
  <main class="card">
    <h1>Bonjour</h1>
    <p class="lead">FlashJane est installé correctement si ce texte s'affiche sans barre d'adresse.</p>
    <dl class="facts">
      <dt>Ouvert depuis</dt><dd id="context"></dd>
      <dt>Version</dt><dd>${__APP_VERSION__}</dd>
      <dt>Stockage persistant</dt><dd id="persist">vérification…</dd>
    </dl>
    <section class="test">
      <h2>Test : Safari et l'app partagent-ils leurs données ?</h2>
      <p>Appuie sur le bouton dans Safari, puis ouvre l'app depuis l'écran d'accueil et regarde la valeur lue.</p>
      <p>Valeur lue : <strong id="mark"></strong></p>
      <button id="write" type="button">Écrire une donnée ici</button>
    </section>
  </main>
  <div id="update" class="update" hidden>
    <span>Une nouvelle version est disponible.</span>
    <button id="update-btn" type="button">Mettre à jour</button>
  </div>
`

const $ = (id: string) => document.getElementById(id)!

$('context').textContent = context

function showMark() {
  $('mark').textContent = localStorage.getItem(MARK_KEY) ?? 'aucune'
}
showMark()

$('write').addEventListener('click', () => {
  localStorage.setItem(MARK_KEY, `écrite depuis ${context} le ${new Date().toLocaleString('fr-FR')}`)
  showMark()
})

async function checkPersistence() {
  if (!navigator.storage?.persist) {
    $('persist').textContent = 'non disponible'
    return
  }
  const already = await navigator.storage.persisted()
  const granted = already || (await navigator.storage.persist())
  $('persist').textContent = granted ? 'accordé' : 'refusé (mode « best effort »)'
}
checkPersistence()

const updateSW = registerSW({
  onNeedRefresh() {
    $('update').hidden = false
  },
})
$('update-btn').addEventListener('click', () => updateSW(true))
