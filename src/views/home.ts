import { createDeck, listDecksWithCounts } from '../db'
import { app, askText, esc, navigate, plural, tabBar } from '../ui'

export async function renderHome() {
  const decks = await listDecksWithCounts()
  const totalCards = decks.reduce((n, d) => n + d.count, 0)

  app().innerHTML = `
    <main class="screen">
      <h1>Bonjour</h1>
      <p class="muted">${decks.length ? `${plural(totalCards, 'carte', 'cartes')} dans ${plural(decks.length, 'paquet', 'paquets')}` : 'Crée ton premier paquet pour commencer.'}</p>
      <ul class="list">
        ${decks
          .map(
            ({ deck, count }) => `
          <li><a class="row" href="#/deck/${esc(deck.id)}">
            <span class="row-title">${esc(deck.name)}</span>
            <span class="muted">${plural(count, 'carte', 'cartes')}</span>
          </a></li>`,
          )
          .join('')}
      </ul>
      <button type="button" class="secondary" id="new-deck">Nouveau paquet</button>
    </main>
    ${decks.length ? '<a class="fab" href="#/card/new" aria-label="Nouvelle carte">+</a>' : ''}
    ${tabBar('decks')}
  `

  document.getElementById('new-deck')!.addEventListener('click', async () => {
    const name = await askText('Nouveau paquet', { confirm: 'Créer', placeholder: 'Ex. : Anglais' })
    if (!name) return
    const deck = await createDeck(name)
    navigate(`#/deck/${deck.id}`)
  })
}
