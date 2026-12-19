// Lecture à voix haute avec la synthèse vocale du navigateur (voix installées sur l'iPhone).

export const LANGS: { code: string; label: string }[] = [
  { code: 'fr-FR', label: 'Français' },
  { code: 'en-US', label: 'Anglais (US)' },
  { code: 'en-GB', label: 'Anglais (UK)' },
  { code: 'es-ES', label: 'Espagnol' },
  { code: 'de-DE', label: 'Allemand' },
  { code: 'it-IT', label: 'Italien' },
  { code: 'pt-PT', label: 'Portugais' },
  { code: 'nl-NL', label: 'Néerlandais' },
  { code: 'ja-JP', label: 'Japonais' },
  { code: 'zh-CN', label: 'Chinois' },
]

export const speechSupported = () => 'speechSynthesis' in window && 'SpeechSynthesisUtterance' in window

export function speak(text: string, lang = 'fr-FR') {
  if (!speechSupported()) return
  speechSynthesis.cancel()
  const u = new SpeechSynthesisUtterance(text)
  u.lang = lang
  const prefix = lang.split('-')[0]
  const voices = speechSynthesis.getVoices()
  const voice = voices.find((v) => v.lang.replace('_', '-') === lang) ?? voices.find((v) => v.lang.startsWith(prefix))
  if (voice) u.voice = voice
  u.rate = 0.95
  speechSynthesis.speak(u)
}

export function stopSpeaking() {
  if (speechSupported()) speechSynthesis.cancel()
}
