import { type Card, type Deck, type Rating, db, logReview } from '../db'
import { ReviewQueue, shuffle } from '../review'
import { formatInterval, previewDue } from '../scheduler'
import { speak, speechSupported, stopSpeaking } from '../speech'
import { endOfDay, studyForAll, studyForDeck } from '../study'
import { app, esc, navigate, plural } from '../ui'

// Deux choix seulement (choix de Victor) : FSRS reçoit « Encore » (1) pour « Je ne savais pas » et « Bien » (3) pour « I'm queen ».
const BUTTONS: { rating: Rating; label: string; cls: string }[] = [
  { rating: 1, label: 'Je ne savais pas', cls: 'again' },
  { rating: 3, label: "I'm queen 👑", cls: 'good' },
]

const SWIPE_THRESHOLD = 90 // pixels

/**
 * deckId = id d'un set, ou « all » pour tous les sets.
 * mode « ahead » : réviser tout le set maintenant, même les cartes pas encore dues.
 */
export async function renderReview(deckId: string, mode: 'today' | 'ahead' = 'today') {
  const decks = await db.decks.toArray()
  const deckById = new Map<string, Deck>(decks.map((d) => [d.id, d]))
  const deck = deckId === 'all' ? null : deckById.get(deckId)
  if (deckId !== 'all' && !deck) return navigate('#/')
  const title = deck ? deck.name : 'Tous les sets'
  const backHash = deck ? `#/deck/${deckId}` : '#/'

  let cards: Card[]
  if (mode === 'ahead' && deck) {
    cards = shuffle(await db.cards.where('deckId').equals(deckId).toArray())
  } else {
    const s = deck ? await studyForDeck(deckId) : await studyForAll()
    cards = [...s.due, ...s.fresh]
  }
  if (!cards.length) return navigate(backHash)

  const byId = new Map<string, Card>(cards.map((c) => [c.id, c]))
  const total = cards.length
  const queue = new ReviewQueue(
    cards.map((c) => c.id),
    mode === 'ahead' ? Date.now() : endOfDay(Date.now()),
  )
  const counts: Record<Rating, number> = { 1: 0, 2: 0, 3: 0, 4: 0 }
  let hintShown = localStorage.getItem('flashjane:swipe-hint') === '1'
  let shownAt = 0
  let flipped = false
  let busy = false

  const close = () => {
    stopSpeaking()
    navigate(backHash)
  }

  function langs(card: Card) {
    const d = deckById.get(card.deckId)
    const front = d?.frontLang ?? 'fr-FR'
    const back = d?.backLang ?? 'fr-FR'
    // Sur une carte inverse, le recto affiché est le verso d'origine.
    return card.reverseOf ? { front: back, back: front } : { front, back }
  }

  function showCard() {
    if (queue.finished) return showEnd()
    const card = byId.get(queue.current(Date.now())!)!
    flipped = false
    shownAt = performance.now()
    const speakBtn = (side: 'front' | 'back') =>
      speechSupported() ? `<span class="speak" role="button" tabindex="0" data-speak="${side}" aria-label="Écouter">🔊</span>` : ''
    app().innerHTML = `
      <main class="review">
        <div class="review-head">
          <span class="review-title">${esc(title)} · ${plural(queue.remaining, 'restante', 'restantes')}</span>
          <button type="button" class="link" id="finish">Terminer</button>
        </div>
        <div class="card-stage">
          <div class="bristol" id="card" role="button" tabindex="0" aria-live="polite">
            <span class="swipe-hint swipe-good">I'm queen 👑</span>
            <span class="swipe-hint swipe-again">Je ne savais pas</span>
            <span class="front">${esc(card.front)}${speakBtn('front')}</span>
            <span class="back" hidden>${esc(card.back)}${speakBtn('back')}</span>
            <span class="hint muted">Touche la carte pour la retourner</span>
          </div>
        </div>
        <div class="review-foot" id="foot">
          <button type="button" id="flip">Afficher la réponse</button>
        </div>
      </main>`
    // Les notes déjà données sont enregistrées : on peut arrêter à tout moment.
    document.getElementById('finish')!.addEventListener('click', showEnd)
    const el = document.getElementById('card')!
    el.addEventListener('click', (e) => {
      const target = e.target as HTMLElement
      if (target.dataset.speak) {
        const l = langs(card)
        speak(target.dataset.speak === 'front' ? card.front : card.back, l[target.dataset.speak as 'front' | 'back'])
        return
      }
      if (!el.dataset.swiped) flip(card)
    })
    document.getElementById('flip')!.addEventListener('click', () => flip(card))
    setupSwipe(el)
  }

  function flip(card: Card) {
    if (flipped) return
    flipped = true
    const el = document.getElementById('card')!
    const reveal = () => {
      el.querySelector<HTMLElement>('.back')!.hidden = false
      el.querySelector<HTMLElement>('.hint')!.hidden = true
      el.classList.add('flipped')
    }
    if (matchMedia('(prefers-reduced-motion: reduce)').matches) reveal()
    else {
      el.classList.add('flipping')
      setTimeout(reveal, 150) // à mi-rotation, quand la carte est de profil
      el.addEventListener('animationend', () => el.classList.remove('flipping'), { once: true })
    }
    const now = Date.now()
    const next = previewDue(card, now)
    const foot = document.getElementById('foot')!
    foot.className = 'review-foot grades'
    foot.innerHTML = BUTTONS.map(
      (b) => `<button type="button" class="grade ${b.cls}" data-rating="${b.rating}">
        ${b.label}<small>${formatInterval(next[b.rating] - now)}</small></button>`,
    ).join('')
    if (!hintShown) {
      foot.insertAdjacentHTML('afterbegin', '<p class="swipe-tip muted">Astuce : glisse la carte à gauche (je ne savais pas) ou à droite (I\'m queen).</p>')
      localStorage.setItem('flashjane:swipe-hint', '1')
      hintShown = true
    }
    foot.querySelectorAll<HTMLButtonElement>('[data-rating]').forEach((btn) =>
      btn.addEventListener('click', () => grade(Number(btn.dataset.rating) as Rating)),
    )
  }

  /** Glisser la carte retournée : à droite = I'm queen, à gauche = Je ne savais pas. */
  function setupSwipe(el: HTMLElement) {
    let startX = 0
    let startY = 0
    let dx = 0
    let tracking = false
    el.addEventListener('pointerdown', (e) => {
      if (!flipped || busy) return
      tracking = true
      startX = e.clientX
      startY = e.clientY
      dx = 0
      el.style.transition = 'none'
    })
    el.addEventListener('pointermove', (e) => {
      if (!tracking) return
      dx = e.clientX - startX
      if (Math.abs(dx) < 8 || Math.abs(dx) < Math.abs(e.clientY - startY)) return
      el.setPointerCapture(e.pointerId)
      el.style.transform = `translateX(${dx}px) rotate(${dx / 20}deg)`
      el.dataset.dir = dx > 0 ? 'good' : 'again'
      el.style.setProperty('--swipe', String(Math.min(1, Math.abs(dx) / SWIPE_THRESHOLD)))
    })
    const end = () => {
      if (!tracking) return
      tracking = false
      el.style.transition = ''
      if (Math.abs(dx) >= SWIPE_THRESHOLD) {
        el.dataset.swiped = '1' // empêche le « clic » qui suit le geste
        el.style.transform = `translateX(${dx > 0 ? 120 : -120}vw) rotate(${dx > 0 ? 20 : -20}deg)`
        setTimeout(() => grade(dx > 0 ? 3 : 1), 180)
      } else {
        el.style.transform = ''
        el.style.removeProperty('--swipe')
        delete el.dataset.dir
        if (Math.abs(dx) > 8) {
          el.dataset.swiped = '1'
          setTimeout(() => delete el.dataset.swiped, 50)
        }
      }
    }
    el.addEventListener('pointerup', end)
    el.addEventListener('pointercancel', end)
  }

  async function grade(rating: Rating) {
    if (busy) return // la note est en cours d'enregistrement
    busy = true
    stopSpeaking()
    const cardId = queue.current(Date.now())!
    const updated = await logReview(cardId, rating, Math.round(performance.now() - shownAt))
    if (updated) byId.set(cardId, updated)
    counts[rating]++
    queue.answer(cardId, updated?.due ?? Infinity)
    busy = false
    showCard()
  }

  function showEnd() {
    stopSpeaking()
    const reviewed = counts[1] + counts[2] + counts[3] + counts[4]
    app().innerHTML = `
      <main class="screen end">
        <h1>${queue.finished ? 'Bravo, c\'est fini !' : 'Séance terminée'}</h1>
        <p>${queue.finished
          ? `${plural(total, 'carte révisée', 'cartes révisées')}, ${plural(reviewed, 'réponse', 'réponses')} au total. Reviens demain pour la suite.`
          : `Arrêtée en cours de route : ${plural(reviewed, 'réponse enregistrée', 'réponses enregistrées')}, ${plural(queue.remaining, 'carte reste', 'cartes restent')} pour aujourd'hui.`}</p>
        <ul class="tally">
          ${BUTTONS.map((b) => `<li><span class="dot ${b.cls}"></span>${b.label}<strong>${counts[b.rating]}</strong></li>`).join('')}
        </ul>
        <button type="button" id="done">${deck ? 'Retour au set' : 'Retour à l\'accueil'}</button>
      </main>`
    document.getElementById('done')!.addEventListener('click', close)
  }

  showCard()
}
