import { describe, expect, it } from 'vitest'
import { ReviewQueue, shuffle } from '../src/review'

describe('ReviewQueue', () => {
  const END = 1_000_000
  it('termine quand chaque carte a une prochaine date après aujourd\'hui', () => {
    const q = new ReviewQueue(['a', 'b', 'c'], END)
    expect(q.current(0)).toBe('a')
    q.answer('a', END + 1); q.answer('b', END + 1); q.answer('c', END + 1)
    expect(q.finished).toBe(true)
    expect(q.done).toBe(3)
  })

  it('une carte due plus tard aujourd\'hui revient quand son heure passe, ou quand il ne reste qu\'elle', () => {
    const q = new ReviewQueue(['a', 'b', 'c'], END)
    q.answer('a', 600) // « Je ne savais pas » : revient à t = 600
    expect(q.current(100)).toBe('b') // pas encore l'heure
    q.answer('b', END + 1)
    expect(q.current(700)).toBe('a') // l'heure est passée : prioritaire sur c
    q.answer('c', END + 1)
    expect(q.current(100)).toBe('a') // il ne reste qu'elle : on la montre en avance
    expect(q.remaining).toBe(1)
    q.answer('a', END + 5)
    expect(q.finished).toBe(true)
  })
})

describe('shuffle', () => {
  it('garde les mêmes éléments sans modifier le tableau d\'origine', () => {
    const items = [1, 2, 3, 4, 5]
    const out = shuffle(items)
    expect([...out].sort()).toEqual(items)
    expect(items).toEqual([1, 2, 3, 4, 5])
  })
})

describe('régression : la même carte deux fois de suite', () => {
  it('ne remontre pas la carte qui vient d\'être notée s\'il en reste une autre', () => {
    const END = 1_000_000
    const q = new ReviewQueue(['a', 'b'], END)
    q.answer('a', 600) // a : « Je ne savais pas », revient dans 1 min
    q.answer('b', 700) // b : idem
    expect(q.current(100)).toBe('a') // plus rien en attente : on montre la plus proche
    q.answer('a', 160) // ratée encore : sa date reste la plus proche…
    expect(q.current(110)).toBe('b') // …mais on passe d'abord à l'autre carte
  })
})
