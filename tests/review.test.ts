import { describe, expect, it } from 'vitest'
import { ReviewQueue, shuffle } from '../src/review'

describe('ReviewQueue', () => {
  it('termine après une bonne note par carte', () => {
    const q = new ReviewQueue(['a', 'b', 'c'])
    expect(q.current).toBe('a')
    q.answer(3); q.answer(4); q.answer(2)
    expect(q.finished).toBe(true)
    expect(q.progress).toEqual({ done: 3, total: 3 })
  })

  it('« Encore » remet la carte en fin de file sans la compter comme terminée', () => {
    const q = new ReviewQueue(['a', 'b'])
    q.answer(1) // a → fin de file
    expect(q.current).toBe('b')
    expect(q.progress.done).toBe(0)
    q.answer(3)
    expect(q.current).toBe('a')
    q.answer(1)
    expect(q.current).toBe('a') // seule carte restante
    q.answer(3)
    expect(q.finished).toBe(true)
    expect(q.progress).toEqual({ done: 2, total: 2 })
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
