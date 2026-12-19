import './style.css'
import { registerSW } from 'virtual:pwa-register'
import { setupDebugConsole } from './debug'
import { getSettings } from './db'
import { applyTheme, initTheme } from './theme'
import { removeDuplicateDefaults, seedDefaults } from './defaults'
import { scheduleLegacyReviews } from './migrations'
import { renderStats } from './views/stats'
import { renderSearch } from './views/search'
import { ensurePersistentStorage, isStandalone } from './storage'
import { renderCardEdit } from './views/card-edit'
import { renderDeck } from './views/deck'
import { renderHome } from './views/home'
import { renderReview } from './views/review'
import { renderSettings } from './views/settings'

initTheme()
setupDebugConsole()

async function route() {
  const [path, query = ''] = location.hash.replace(/^#/, '').split('?')
  const params = new URLSearchParams(query)
  const parts = path.split('/').filter(Boolean)
  window.scrollTo(0, 0)

  if (parts[0] === 'deck' && parts[1]) return renderDeck(parts[1])
  if (parts[0] === 'card' && parts[1] === 'new') return renderCardEdit(null, params.get('deck'))
  if (parts[0] === 'card' && parts[1]) return renderCardEdit(parts[1], null)
  if (parts[0] === 'review' && parts[1]) return renderReview(parts[1], params.get('mode') === 'ahead' ? 'ahead' : 'today')
  if (parts[0] === 'stats') return renderStats()
  if (parts[0] === 'search') return renderSearch(params.get('q') ?? '')
  if (parts[0] === 'settings') return renderSettings()
  return renderHome()
}

window.addEventListener('hashchange', route)
seedDefaults()
  .then(() => removeDuplicateDefaults())
  .then(() => scheduleLegacyReviews())
  .catch((err) => console.error('Set par défaut non ajouté', err))
  .finally(route)

if (isStandalone()) ensurePersistentStorage()

// La base fait foi (le choix voyage avec les sauvegardes) ; localStorage ne sert qu'au démarrage rapide.
getSettings().then((s) => applyTheme(s.theme))

// Mise à jour : le nouveau service worker attend que l'utilisateur appuie sur le bouton.
const banner = document.createElement('div')
banner.className = 'update'
banner.hidden = true
banner.innerHTML = '<span>Nouvelle version disponible.</span><button type="button">Mettre à jour</button>'
document.body.append(banner)
const updateSW = registerSW({ onNeedRefresh: () => (banner.hidden = false) })
banner.querySelector('button')!.addEventListener('click', () => updateSW(true))
