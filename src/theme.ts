import type { Settings } from './db'

// Copie du choix dans localStorage pour l'appliquer dès le démarrage, avant la lecture de la base.
const KEY = 'flashjane:theme'
const dark = window.matchMedia('(prefers-color-scheme: dark)')

export function applyTheme(theme: Settings['theme']) {
  localStorage.setItem(KEY, theme)
  const isDark = theme === 'dark' || (theme === 'system' && dark.matches)
  document.documentElement.dataset.theme = isDark ? 'dark' : 'light'
  document.querySelector('meta[name="theme-color"]')?.setAttribute('content', isDark ? '#161A24' : '#2F6FDE')
}

export function initTheme() {
  const saved = localStorage.getItem(KEY) as Settings['theme'] | null
  applyTheme(saved ?? 'system')
  dark.addEventListener('change', () => applyTheme((localStorage.getItem(KEY) as Settings['theme']) ?? 'system'))
}
