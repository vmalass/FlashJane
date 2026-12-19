import { searchKey } from '../answer'
import { db } from '../db'
import { app, esc, plural, tabBar } from '../ui'

/** Recherche dans le recto, le verso et les tags de toutes les cartes. « #tag » filtre par tag. */
export async function renderSearch(initial = '') {
  const [cards, decks] = await Promise.all([db.cards.toArray(), db.decks.toArray()])
  const deckName = new Map(decks.map((d) => [d.id, d.name]))
  const allTags = [...new Set(cards.flatMap((c) => c.tags))].sort((a, b) => a.localeCompare(b, 'fr'))
  const index = cards.map((c) => ({ card: c, key: searchKey(`${c.front}\n${c.back}`), tags: c.tags.map(searchKey) }))

  app().innerHTML = `
    <main class="screen">
      <a class="back" href="#/">‹ Sets</a>
      <h1>Rechercher</h1>
      <input type="search" id="q" placeholder="Mot, expression ou #tag" autocomplete="off" autocapitalize="none" value="${esc(initial)}" />
      ${allTags.length ? `<div class="chips">${allTags.map((t) => `<button type="button" class="chip" data-tag="${esc(t)}">#${esc(t)}</button>`).join('')}</div>` : ''}
      <p class="muted small-text" id="count"></p>
      <ul class="list" id="results"></ul>
    </main>
    ${tabBar('decks')}
  `
  const input = document.getElementById('q') as HTMLInputElement
  const results = document.getElementById('results')!
  const count = document.getElementById('count')!

  function run() {
    const raw = input.value.trim()
    history.replaceState(null, '', `#/search${raw ? `?q=${encodeURIComponent(raw)}` : ''}`)
    document.querySelectorAll<HTMLButtonElement>('.chip').forEach((c) => c.classList.toggle('active', raw === `#${c.dataset.tag}`))
    if (!raw) {
      results.innerHTML = ''
      count.textContent = plural(cards.length, 'carte', 'cartes') + ' au total'
      return
    }
    const terms = raw.split(/\s+/).map(searchKey)
    const found = index.filter(({ key, tags }) =>
      terms.every((t) => (t.startsWith('#') ? tags.includes(t.slice(1)) : key.includes(t) || tags.some((tag) => tag.includes(t)))),
    )
    count.textContent = plural(found.length, 'résultat', 'résultats')
    results.innerHTML = found
      .slice(0, 200)
      .map(
        ({ card }) => `<li><a class="row card-row" href="#/card/${esc(card.id)}">
          <span class="row-title">${esc(card.front)}</span>
          <span class="muted">${esc(card.back)}</span>
          <small class="muted">${esc(deckName.get(card.deckId) ?? '')}${card.tags.length ? ' · ' + card.tags.map((t) => `#${esc(t)}`).join(' ') : ''}</small>
        </a></li>`,
      )
      .join('')
  }

  input.addEventListener('input', run)
  document.querySelectorAll<HTMLButtonElement>('.chip').forEach((chip) =>
    chip.addEventListener('click', () => {
      input.value = input.value.trim() === `#${chip.dataset.tag}` ? '' : `#${chip.dataset.tag}`
      run()
    }),
  )
  run()
  if (!initial) input.focus()
}
