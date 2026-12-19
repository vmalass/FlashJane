import { db, deleteDeck, renameDeck } from '../db'
import { app, askText, confirmDialog, esc, navigate, plural, tabBar, toast } from '../ui'

export async function renderDeck(deckId: string) {
  const deck = await db.decks.get(deckId)
  if (!deck) return navigate('#/')
  const cards = await db.cards.where('deckId').equals(deckId).sortBy('createdAt')

  app().innerHTML = `
    <main class="screen">
      <a class="back" href="#/">‹ Paquets</a>
      <h1>${esc(deck.name)}</h1>
      <p class="muted">${plural(cards.length, 'carte', 'cartes')}</p>
      <div class="actions">
        <a class="button ${cards.length ? '' : 'disabled'}" href="${cards.length ? `#/review/${esc(deck.id)}` : '#'}"
          ${cards.length ? '' : 'aria-disabled="true"'}>Réviser</a>
        <a class="button secondary" href="#/card/new?deck=${esc(deck.id)}">Ajouter des cartes</a>
      </div>
      <ul class="list">
        ${cards
          .map(
            (c) => `
          <li><a class="row card-row" href="#/card/${esc(c.id)}">
            <span class="row-title">${esc(c.front)}</span>
            <span class="muted">${esc(c.back)}</span>
          </a></li>`,
          )
          .join('')}
      </ul>
      <div class="actions">
        <button type="button" class="secondary" id="rename">Renommer le paquet</button>
        <button type="button" class="secondary danger-text" id="delete">Supprimer le paquet</button>
      </div>
    </main>
    ${tabBar('decks')}
  `

  document.getElementById('rename')!.addEventListener('click', async () => {
    const name = await askText('Renommer le paquet', { initial: deck.name, confirm: 'Renommer' })
    if (!name) return
    await renameDeck(deck.id, name)
    renderDeck(deck.id)
  })

  document.getElementById('delete')!.addEventListener('click', async () => {
    const ok = await confirmDialog(
      'Supprimer le paquet ?',
      `« ${deck.name} » et ses ${plural(cards.length, 'carte', 'cartes')} seront supprimés définitivement, avec leur historique de révision.`,
      'Supprimer',
    )
    if (!ok) return
    await deleteDeck(deck.id)
    toast('Paquet supprimé')
    navigate('#/')
  })
}
