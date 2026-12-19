import type { Rating } from './db'

/**
 * File d'une séance de révision (phase 1, sans planification).
 * Chaque carte est vue une fois ; « Encore » la remet en fin de file pour la revoir dans la séance.
 * La séance se termine quand chaque carte a reçu une note autre qu'« Encore ».
 */
export class ReviewQueue {
  private queue: string[]
  private readonly total: number
  private done = 0

  constructor(cardIds: string[]) {
    this.queue = [...cardIds]
    this.total = cardIds.length
  }

  get current(): string | undefined {
    return this.queue[0]
  }

  /** Cartes terminées / cartes de la séance. */
  get progress() {
    return { done: this.done, total: this.total }
  }

  get finished() {
    return this.queue.length === 0
  }

  answer(rating: Rating) {
    const id = this.queue.shift()
    if (id === undefined) return
    if (rating === 1) this.queue.push(id)
    else this.done++
  }
}

export function shuffle<T>(items: T[], random = Math.random): T[] {
  const a = [...items]
  for (let i = a.length - 1; i > 0; i--) {
    const j = Math.floor(random() * (i + 1))
    ;[a[i], a[j]] = [a[j], a[i]]
  }
  return a
}
