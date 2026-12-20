import { checkAnswer } from '../answer'
import { type Card, type Deck, type Rating, db, logReview, parseTags, setSuspended, undoReview, updateCard } from '../db'
import { ReviewQueue, shuffle } from '../review'
import { isNew } from '../scheduler'
import { speak, speechSupported, stopSpeaking } from '../speech'
import { endOfDay, studyForAll, studyForDeck } from '../study'
import { app, esc, navigate, openDialog, plural, toast } from '../ui'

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
    cards = (await db.cards.where('deckId').equals(deckId).toArray()).filter((c) => !c.suspended)
  } else {
    const s = deck ? await studyForDeck(deckId) : await studyForAll()
    cards = [...s.due, ...s.fresh]
  }
  // Ordre de la séance : aléatoire par défaut, ou les cartes les moins maîtrisées d'abord.
  cards = deck?.order === 'weakest' ? weakestFirst(cards) : shuffle(cards)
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
  // Historique de la séance pour « Annuler » : état de la carte et de la file avant chaque note.
  const history: { logId: string; before: Card; queue: ReturnType<ReviewQueue['snapshot']>; rating: Rating }[] = []
  const typing = (card: Card) => deckById.get(card.deckId)?.typeAnswer === true

  const close = () => {
    stopSpeaking()
    navigate(backHash)
  }

  // Mode « les deux » : le côté posé est tiré au hasard pour chaque carte, puis gardé pendant la séance.
  const drawnSide = new Map<string, boolean>()
  const backFirst = (id: string) => {
    if (!drawnSide.has(id)) drawnSide.set(id, Math.random() < 0.5)
    return drawnSide.get(id)!
  }

  /** Question et réponse affichées, selon le côté choisi pour le set (recto ou verso en question). */
  function sides(card: Card) {
    const d = deckById.get(card.deckId)
    let frontLang = d?.frontLang ?? 'fr-FR'
    let backLang = d?.backLang ?? 'fr-FR'
    // Sur une carte inverse, le recto affiché est le verso d'origine.
    if (card.reverseOf) [frontLang, backLang] = [backLang, frontLang]
    const askBack = d?.askSide === 'both' ? backFirst(card.id) : d?.askSide === 'back'
    return askBack
      ? { q: card.back, a: card.front, qLang: backLang, aLang: frontLang }
      : { q: card.front, a: card.back, qLang: frontLang, aLang: backLang }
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
          <button type="button" class="icon" id="undo" aria-label="Annuler la dernière note" ${history.length ? '' : 'disabled'}>↶</button>
          <span class="review-title">${esc(title)} · ${plural(queue.remaining, 'restante', 'restantes')}</span>
          <button type="button" class="icon" id="edit" aria-label="Corriger la carte">✎</button>
          <button type="button" class="link" id="finish">Terminer</button>
        </div>
        <div class="card-stage">
          <div class="bristol" id="card" role="button" tabindex="0" aria-live="polite">
            <span class="swipe-hint swipe-good">I'm queen 👑</span>
            <span class="swipe-hint swipe-again">Je ne savais pas</span>
            <span class="front">${esc(sides(card).q)}${speakBtn('front')}</span>
            <span class="back" hidden>${esc(sides(card).a)}${speakBtn('back')}</span>
            <span class="verdict" hidden></span>
            <span class="hint muted">${typing(card) ? 'Tape ta réponse ci-dessous' : 'Touche la carte pour la retourner'}</span>
          </div>
        </div>
        <div class="review-foot" id="foot">
          ${typing(card)
            ? `<form id="type-form" class="type-form">
                 <input id="typed" autocomplete="off" autocorrect="off" autocapitalize="off" spellcheck="false" placeholder="Ta réponse" enterkeyhint="done" />
                 <button type="submit">Vérifier</button>
               </form>
               <button type="button" class="link small-link" id="flip">Je ne sais pas, voir la réponse</button>`
            : '<button type="button" id="flip">Afficher la réponse</button>'}
        </div>
      </main>`
    // Les notes déjà données sont enregistrées : on peut arrêter à tout moment.
    document.getElementById('finish')!.addEventListener('click', showEnd)
    document.getElementById('undo')!.addEventListener('click', undo)
    document.getElementById('edit')!.addEventListener('click', () => editCard(card))
    document.getElementById('type-form')?.addEventListener('submit', (e) => {
      e.preventDefault()
      flip(card, (document.getElementById('typed') as HTMLInputElement).value)
    })
    const el = document.getElementById('card')!
    el.addEventListener('click', (e) => {
      const target = e.target as HTMLElement
      if (target.dataset.speak) {
        const l = sides(card)
        speak(target.dataset.speak === 'front' ? l.q : l.a, target.dataset.speak === 'front' ? l.qLang : l.aLang)
        return
      }
      if (!el.dataset.swiped && !typing(card)) flip(card)
    })
    document.getElementById('flip')!.addEventListener('click', () => flip(card))
    setupSwipe(el)
  }

  function flip(card: Card, typed?: string) {
    if (flipped) return
    flipped = true
    const el = document.getElementById('card')!
    if (typed !== undefined) showVerdict(el, typed, sides(card).a)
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
    const foot = document.getElementById('foot')!
    foot.className = 'review-foot grades'
    foot.innerHTML = BUTTONS.map(
      (b) => `<button type="button" class="grade ${b.cls}" data-rating="${b.rating}">
        ${b.label}</button>`,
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
    const snap = queue.snapshot()
    const result = await logReview(cardId, rating, Math.round(performance.now() - shownAt))
    if (result) {
      byId.set(cardId, result.after)
      history.push({ logId: result.logId, before: result.before, queue: snap, rating })
    }
    counts[rating]++
    queue.answer(cardId, result?.after.due ?? Infinity)
    busy = false
    showCard()
  }

  /** Annule la dernière note : la carte revient à l'écran, dans son état d'avant. */
  async function undo() {
    const last = history.pop()
    if (!last || busy) return
    busy = true
    await undoReview(last.logId, last.before)
    const current = byId.get(last.before.id)!
    byId.set(last.before.id, { ...current, ...pickSchedule(last.before) })
    queue.restore(last.queue)
    queue.putFirst(last.before.id)
    counts[last.rating]--
    busy = false
    toast('Note annulée')
    showCard()
  }

  /** Correction rapide du texte sans quitter la séance. */
  async function editCard(card: Card) {
    const data = await openDialog<{ front: string; back: string; tags: string[] } | 'suspend'>(
      `<form method="dialog">
         <h2>Corriger la carte</h2>
         <label>Recto<textarea name="front" rows="3" required>${esc(card.front)}</textarea></label>
         <label>Verso<textarea name="back" rows="3" required>${esc(card.back)}</textarea></label>
         <label>Tags<input name="tags" autocomplete="off" autocapitalize="none" value="${esc(card.tags.join(' '))}" /></label>
         <button type="submit" class="secondary" value="suspend">⏸ Mettre de côté (ne plus réviser)</button>
         <div class="dialog-actions">
           <button type="button" class="secondary" data-cancel>Annuler</button>
           <button type="submit" value="save">Enregistrer</button>
         </div>
       </form>`,
      (form, submitter) => {
        if (submitter?.value === 'suspend') return 'suspend'
        const v = (n: string) => (form.elements.namedItem(n) as HTMLInputElement).value
        if (!v('front').trim() || !v('back').trim()) return null
        return { front: v('front').trim(), back: v('back').trim(), tags: parseTags(v('tags')) }
      },
    )
    if (!data) return
    if (data === 'suspend') {
      await setSuspended(card.id, true)
      queue.remove(card.id)
      toast('Carte mise de côté')
      return showCard()
    }
    await updateCard(card.id, { ...data, deckId: card.deckId })
    const updated = { ...card, ...data }
    byId.set(card.id, updated)
    toast('Carte corrigée')
    const wasFlipped = flipped
    showCard()
    if (wasFlipped) flip(updated)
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
        ${history.length ? '<button type="button" class="secondary" id="undo-end">↶ Annuler la dernière note</button>' : ''}
      </main>`
    document.getElementById('done')!.addEventListener('click', close)
    document.getElementById('undo-end')?.addEventListener('click', undo)
  }

  showCard()
}

/** Cartes déjà vues les moins stables d'abord (souvenir le plus fragile selon FSRS), puis les nouvelles. */
function weakestFirst(cards: Card[]) {
  const key = (c: Card) => (isNew(c) ? Number.POSITIVE_INFINITY : (c.stability ?? 0) - c.lapses)
  return [...cards].sort((a, b) => key(a) - key(b))
}

function pickSchedule(c: Card) {
  const { due, stability, difficulty, reps, lapses, state, lastReview, scheduledDays, learningSteps } = c
  return { due, stability, difficulty, reps, lapses, state, lastReview, scheduledDays, learningSteps }
}

const VERDICTS = {
  exact: { cls: 'ok', text: '✓ Exact !' },
  accents: { cls: 'ok', text: '✓ Juste, attention aux accents' },
  close: { cls: 'close', text: '≈ Presque : une petite faute' },
  wrong: { cls: 'ko', text: '✗ Pas tout à fait' },
} as const

function showVerdict(el: HTMLElement, typed: string, expected: string) {
  const v = VERDICTS[checkAnswer(typed, expected)]
  const box = el.querySelector<HTMLElement>('.verdict')!
  box.className = `verdict ${v.cls}`
  box.innerHTML = `<strong>${v.text}</strong>${typed.trim() ? `<span>Ta réponse : ${esc(typed.trim())}</span>` : ''}`
  box.hidden = false
}
