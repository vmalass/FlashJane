import { saveSettings } from './db'

export type PersistStatus = 'granted' | 'denied' | 'unsupported'

/** Demande le stockage persistant (WebKit l'accorde notamment aux apps de l'écran d'accueil) et mémorise le résultat. */
export async function ensurePersistentStorage(): Promise<PersistStatus> {
  if (!navigator.storage?.persist) return 'unsupported'
  const granted = (await navigator.storage.persisted()) || (await navigator.storage.persist())
  await saveSettings({ persistGranted: granted })
  return granted ? 'granted' : 'denied'
}

export const isStandalone = () =>
  window.matchMedia('(display-mode: standalone)').matches ||
  (navigator as Navigator & { standalone?: boolean }).standalone === true
