/**
 * File d'une séance de révision.
 * - « pending » : cartes à voir dans l'ordre (révisions dues, puis nouvelles cartes).
 * - « learning » : cartes notées dont la prochaine date tombe aujourd'hui (étapes de 1 ou 10 min de FSRS).
 *   Elles reviennent dès que leur heure est passée, ou plus tôt s'il ne reste rien d'autre.
 */
export class ReviewQueue {
  private pending: string[]
  private learning: { id: string; due: number }[] = []
  private graduated = 0
  private last: string | undefined
  private readonly endOfDay: number

  constructor(cardIds: string[], endOfDay: number) {
    this.pending = [...cardIds]
    this.endOfDay = endOfDay
  }

  current(now: number): string | undefined {
    // On évite de remontrer tout de suite la carte qui vient d'être notée, sauf si c'est la seule restante.
    const others = this.learning.filter((l) => l.id !== this.last)
    const ready = others.find((l) => l.due <= now)
    if (ready) return ready.id
    if (this.pending.length) return this.pending[0]
    return (others[0] ?? this.learning[0])?.id
  }

  /** Copie de l'état, pour annuler une note. */
  snapshot() {
    return { pending: [...this.pending], learning: this.learning.map((l) => ({ ...l })), graduated: this.graduated, last: this.last }
  }

  restore(snap: ReturnType<ReviewQueue['snapshot']>) {
    this.pending = [...snap.pending]
    this.learning = snap.learning.map((l) => ({ ...l }))
    this.graduated = snap.graduated
    this.last = snap.last
  }

  /** Retire une carte de la séance sans la noter (mise de côté). */
  remove(id: string) {
    this.pending = this.pending.filter((x) => x !== id)
    this.learning = this.learning.filter((l) => l.id !== id)
  }

  /** Remet une carte en tête de file (après annulation de sa note). */
  putFirst(id: string) {
    if (this.last === id) this.last = undefined
    this.pending = [id, ...this.pending.filter((x) => x !== id)]
    this.learning = this.learning.filter((l) => l.id !== id)
  }

  get remaining() {
    return this.pending.length + this.learning.length
  }

  get done() {
    return this.graduated
  }

  get finished() {
    return this.remaining === 0
  }

  /** Retire la carte notée ; elle revient dans la séance si sa prochaine date est aujourd'hui. */
  answer(id: string, nextDue: number) {
    this.last = id
    this.pending = this.pending.filter((x) => x !== id)
    this.learning = this.learning.filter((l) => l.id !== id)
    if (nextDue <= this.endOfDay) {
      this.learning.push({ id, due: nextDue })
      this.learning.sort((a, b) => a.due - b.due)
    } else {
      this.graduated++
    }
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
