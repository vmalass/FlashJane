import { type Card, type Rating, db, logReview } from '../db'
import { ReviewQueue, shuffle } from '../review'
import { app, esc, navigate, plural } from '../ui'

const BUTTONS: { rating: Rating; label: string; cls: string }[] = [
  { rating: 1, label: 'Encore', cls: 'again' },
  { rating: 2, label: 'Difficile', cls: 'hard' },
  { rating: 3, label: 'Bien', cls: 'good' },
  { rating: 4, label: 'Facile', cls: 'easy' },
]

export async function renderReview(deckId: string) {
  const deck = await db.decks.get(deckId)
  if (!deck) return navigate('#/')
  const cards = await db.cards.where('deckId').equals(deckId).toArray()
  if (!cards.length) return navigate(`#/deck/${deckId}`)

  const byId = new Map<string, Card>(cards.map((c) => [c.id, c]))
  const queue = new ReviewQueue(shuffle(cards.map((c) => c.id)))
  const counts: Record<Rating, number> = { 1: 0, 2: 0, 3: 0, 4: 0 }
  let shownAt = 0
  let flipped = false
  let busy = false

  const close = () => navigate(`#/deck/${deckId}`)

  function showCard() {
    if (queue.finished) return showEnd()
    const card = byId.get(queue.current!)!
    const { done, total } = queue.progress
    flipped = false
    shownAt = performance.now()
    app().innerHTML = `
      <main class="review">
        <div class="review-head">
          <span class="review-title">${esc(deck!.name)} · ${done + 1} / ${total}</span>
          <button type="button" class="link" id="finish">Terminer</button>
        </div>
        <button type="button" class="bristol" id="card" aria-live="polite">
          <span class="front">${esc(card.front)}</span>
          <span class="back" hidden>${esc(card.back)}</span>
          <span class="hint muted">Touche la carte pour la retourner</span>
        </button>
        <div class="review-foot" id="foot">
          <button type="button" id="flip">Afficher la réponse</button>
        </div>
      </main>`
    // Les notes déjà données sont enregistrées : on peut arrêter à tout moment.
    document.getElementById('finish')!.addEventListener('click', showEnd)
    document.getElementById('card')!.addEventListener('click', flip)
    document.getElementById('flip')!.addEventListener('click', flip)
  }

  function flip() {
    if (flipped) return
    flipped = true
    document.querySelector<HTMLElement>('#card .back')!.hidden = false
    document.querySelector<HTMLElement>('#card .hint')!.hidden = true
    document.getElementById('card')!.classList.add('flipped')
    const foot = document.getElementById('foot')!
    foot.className = 'review-foot grades'
    foot.innerHTML = BUTTONS.map(
      (b) => `<button type="button" class="grade ${b.cls}" data-rating="${b.rating}">${b.label}</button>`,
    ).join('')
    foot.querySelectorAll<HTMLButtonElement>('[data-rating]').forEach((btn) =>
      btn.addEventListener('click', () => grade(Number(btn.dataset.rating) as Rating)),
    )
  }

  async function grade(rating: Rating) {
    if (busy) return // la note est en cours d'enregistrement
    busy = true
    const cardId = queue.current!
    await logReview(cardId, rating, Math.round(performance.now() - shownAt))
    counts[rating]++
    queue.answer(rating)
    busy = false
    showCard()
  }

  function showEnd() {
    const reviewed = counts[1] + counts[2] + counts[3] + counts[4]
    const { done, total } = queue.progress
    app().innerHTML = `
      <main class="screen end">
        <h1>Séance terminée</h1>
        <p>${queue.finished
          ? `${plural(total, 'carte revue', 'cartes revues')}, ${plural(reviewed, 'réponse', 'réponses')} au total.`
          : `Arrêtée en cours de route : ${done} / ${total} ${total <= 1 ? 'carte terminée' : 'cartes terminées'}, ${plural(reviewed, 'réponse enregistrée', 'réponses enregistrées')}.`}</p>
        <ul class="tally">
          ${BUTTONS.map((b) => `<li><span class="dot ${b.cls}"></span>${b.label}<strong>${counts[b.rating]}</strong></li>`).join('')}
        </ul>
        <button type="button" id="again">Recommencer</button>
        <button type="button" class="secondary" id="done">Retour au set</button>
      </main>`
    document.getElementById('again')!.addEventListener('click', () => renderReview(deckId))
    document.getElementById('done')!.addEventListener('click', close)
  }

  showCard()
}
