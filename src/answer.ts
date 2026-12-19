// Comparaison d'une réponse tapée avec la bonne réponse.

export type AnswerVerdict = 'exact' | 'accents' | 'close' | 'wrong'

const normalize = (s: string) =>
  s
    .toLowerCase()
    .replace(/[’`]/g, "'")
    .replace(/\s+/g, ' ')
    .replace(/^[\s.,;:!?]+|[\s.,;:!?]+$/g, '')
    .trim()

const stripAccents = (s: string) => s.normalize('NFD').replace(/\p{Diacritic}/gu, '')

/** Distance de Levenshtein (nombre minimal de lettres à ajouter, supprimer ou remplacer). */
export function levenshtein(a: string, b: string): number {
  const prev = Array.from({ length: b.length + 1 }, (_, j) => j)
  for (let i = 1; i <= a.length; i++) {
    let diag = prev[0]
    prev[0] = i
    for (let j = 1; j <= b.length; j++) {
      const tmp = prev[j]
      prev[j] = Math.min(prev[j] + 1, prev[j - 1] + 1, diag + (a[i - 1] === b[j - 1] ? 0 : 1))
      diag = tmp
    }
  }
  return prev[b.length]
}

/**
 * exact : identique (sans tenir compte des majuscules, espaces et ponctuation finale) ;
 * accents : identique si on ignore les accents ;
 * close : au plus une faute de frappe pour 5 lettres (≥ 80 % de lettres justes) ;
 * wrong : sinon.
 */
export function checkAnswer(typed: string, expected: string): AnswerVerdict {
  const t = normalize(typed)
  if (!t) return 'wrong'
  // Les précisions entre parenthèses sont facultatives : « Sucre » suffit pour « Sucre (siège… : La Paz) ».
  const short = normalize(expected.replace(/\s*\([^)]*\)/g, ''))
  if (short && short !== normalize(expected)) {
    const v = checkAnswer(typed, short)
    if (v !== 'wrong') return v
  }
  const e = normalize(expected)
  if (t === e) return 'exact'
  const ta = stripAccents(t)
  const ea = stripAccents(e)
  if (ta === ea) return 'accents'
  const dist = levenshtein(ta, ea)
  return dist / Math.max(ea.length, 1) <= 0.2 ? 'close' : 'wrong'
}

/** Recherche insensible aux majuscules et aux accents. */
export const searchKey = (s: string) => stripAccents(s.toLowerCase())
