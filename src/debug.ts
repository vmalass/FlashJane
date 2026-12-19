// Console Eruda pour déboguer sur iPhone sans Mac.
// Activation : ouvrir le site avec ?debug=1 (mémorisé), désactivation avec ?debug=0.
// En développement local (npm run dev), elle est toujours active.
const FLAG = 'flashjane:debug'

export function setupDebugConsole() {
  const param = new URLSearchParams(location.search).get('debug')
  if (param === '1') localStorage.setItem(FLAG, '1')
  if (param === '0') localStorage.removeItem(FLAG)

  if (import.meta.env.DEV || localStorage.getItem(FLAG) === '1') {
    import('eruda').then(({ default: eruda }) => eruda.init())
  }
}
