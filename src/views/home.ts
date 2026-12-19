import { createDeck, db } from '../db'
import { computeStats } from '../stats'
import { studyCount, studyForDeck } from '../study'
import { app, askText, esc, navigate, plural, tabBar } from '../ui'

export async function renderHome() {
  const decks = await db.decks.orderBy('createdAt').toArray()
  const rows = await Promise.all(
    decks.map(async (deck) => ({
      deck,
      count: await db.cards.where('deckId').equals(deck.id).count(),
      todo: studyCount(await studyForDeck(deck.id)),
    })),
  )
  const totalTodo = rows.reduce((n, r) => n + r.todo, 0)
  const totalCards = rows.reduce((n, r) => n + r.count, 0)
  const stats = computeStats(await db.reviewLogs.toArray(), [])

  app().innerHTML = `
    <main class="screen">
      <div class="home-head">
        <h1>Bonjour</h1>
        <span class="head-actions">
        ${stats.streak ? `<a href="#/stats" class="streak ${stats.reviewedToday ? '' : 'pending'}" title="Série de jours">🔥 ${stats.streak} j</a>` : ''}
          ${decks.length ? '<a href="#/search" class="icon-link" aria-label="Rechercher">🔍</a>' : ''}
        </span>
      </div>
      ${decks.length
        ? `<section class="today">
            <p class="muted">À revoir aujourd'hui</p>
            <p class="today-count">${plural(totalTodo, 'carte', 'cartes')}</p>
            ${totalTodo
              ? '<a class="button" href="#/review/all">Réviser</a>'
              : `<p class="muted">${totalCards ? 'Tout est à jour, reviens demain 🎉' : 'Ajoute des cartes avec le « + ».'}</p>`}
            ${stats.streak && !stats.reviewedToday && totalTodo ? '<p class="muted small-text">Révise aujourd\'hui pour garder ta série.</p>' : ''}
          </section>`
        : '<p class="muted">Crée ton premier set pour commencer.</p>'}
      <ul class="list">
        ${rows
          .map(
            ({ deck, count, todo }) => `
          <li><a class="row" href="#/deck/${esc(deck.id)}">
            <span class="row-title">${esc(deck.name)}<small class="muted">${plural(count, 'carte', 'cartes')}</small></span>
            ${todo ? `<span class="badge">${todo}</span>` : '<span class="muted">✓</span>'}
          </a></li>`,
          )
          .join('')}
      </ul>
      <button type="button" class="secondary" id="new-deck">Nouveau set</button>
    </main>
    ${decks.length ? '<a class="fab" href="#/card/new" aria-label="Nouvelle carte">+</a>' : ''}
    ${tabBar('decks')}
  `

  document.getElementById('new-deck')!.addEventListener('click', async () => {
    const name = await askText('Nouveau set', { confirm: 'Créer', placeholder: 'Ex. : Anglais' })
    if (!name) return
    const deck = await createDeck(name)
    navigate(`#/deck/${deck.id}`)
  })
}
