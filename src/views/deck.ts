import { db, deleteDeck, renameDeck } from '../db'
import { formatInterval, isNew } from '../scheduler'
import { LANGS, speechSupported } from '../speech'
import { studyForDeck } from '../study'
import { app, askText, confirmDialog, esc, navigate, plural, tabBar, toast } from '../ui'

export async function renderDeck(deckId: string) {
  const deck = await db.decks.get(deckId)
  if (!deck) return navigate('#/')
  const cards = await db.cards.where('deckId').equals(deckId).sortBy('createdAt')
  const study = await studyForDeck(deckId)
  const todo = study.due.length + study.fresh.length
  const now = Date.now()
  const langSelect = (name: string, value: string) =>
    `<select name="${name}">${LANGS.map((l) => `<option value="${l.code}" ${l.code === value ? 'selected' : ''}>${l.label}</option>`).join('')}</select>`

  app().innerHTML = `
    <main class="screen">
      <a class="back" href="#/">‹ Sets</a>
      <h1>${esc(deck.name)}</h1>
      <p class="muted">${plural(cards.length, 'carte', 'cartes')} · ${study.due.length} à revoir · ${plural(study.fresh.length, 'nouvelle', 'nouvelles')} aujourd'hui</p>
      <div class="actions">
        ${todo
          ? `<a class="button" href="#/review/${esc(deck.id)}">Réviser (${todo})</a>`
          : cards.length
            ? `<p class="done-today">Rien à revoir aujourd'hui 🎉</p>
               <a class="button secondary" href="#/review/${esc(deck.id)}?mode=ahead">Réviser tout le set en avance</a>`
            : ''}
        <a class="button secondary" href="#/card/new?deck=${esc(deck.id)}">Ajouter des cartes</a>
      </div>
      <ul class="list">
        ${cards
          .map(
            (c) => `
          <li><a class="row card-row" href="#/card/${esc(c.id)}">
            <span class="row-title">${c.reverseOf ? '<span class="tag">inverse</span>' : ''}${esc(c.front)}</span>
            <span class="muted">${esc(c.back)}</span>
            <small class="muted">${isNew(c) ? 'Nouvelle' : c.due! <= now ? 'À revoir' : `Dans ${formatInterval(c.due! - now)}`}</small>
          </a></li>`,
          )
          .join('')}
      </ul>
      <section class="panel">
        <label class="check"><input type="checkbox" id="type-answer" ${deck.typeAnswer ? 'checked' : ''} /> Réponse tapée : écrire la réponse au clavier pendant la révision</label>
      </section>
      ${speechSupported()
        ? `<section class="panel">
            <p class="small-text muted">Lecture à voix haute (🔊 pendant la révision)</p>
            <label class="inline">Langue du recto ${langSelect('frontLang', deck.frontLang ?? 'fr-FR')}</label>
            <label class="inline">Langue du verso ${langSelect('backLang', deck.backLang ?? 'fr-FR')}</label>
          </section>`
        : ''}
      <div class="actions">
        <button type="button" class="secondary" id="rename">Renommer le set</button>
        <button type="button" class="secondary danger-text" id="delete">Supprimer le set</button>
      </div>
    </main>
    ${tabBar('decks')}
  `

  document.querySelectorAll<HTMLSelectElement>('select[name$="Lang"]').forEach((sel) =>
    sel.addEventListener('change', async () => {
      await db.decks.update(deck.id, { [sel.name]: sel.value })
      toast('Langue enregistrée')
    }),
  )

  document.getElementById('type-answer')!.addEventListener('change', async (e) => {
    await db.decks.update(deck.id, { typeAnswer: (e.target as HTMLInputElement).checked })
    toast('Enregistré')
  })

  document.getElementById('rename')!.addEventListener('click', async () => {
    const name = await askText('Renommer le set', { initial: deck.name, confirm: 'Renommer' })
    if (!name) return
    await renameDeck(deck.id, name)
    renderDeck(deck.id)
  })

  document.getElementById('delete')!.addEventListener('click', async () => {
    const ok = await confirmDialog(
      'Supprimer le set ?',
      `« ${deck.name} » et ses ${plural(cards.length, 'carte', 'cartes')} seront supprimés définitivement, avec leur historique de révision.`,
      'Supprimer',
    )
    if (!ok) return
    await deleteDeck(deck.id)
    toast('Set supprimé')
    navigate('#/')
  })
}
