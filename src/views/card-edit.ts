import { type Card, createCard, db, deleteCard, findReverse, parseTags, setSuspended, updateCard } from '../db'

const REVERSE_KEY = 'flashjane:reverse'
import { app, confirmDialog, esc, navigate, toast } from '../ui'

/** Écran de saisie. cardId absent = nouvelle carte (saisie en rafale). */
export async function renderCardEdit(cardId: string | null, presetDeckId: string | null) {
  const decks = await db.decks.orderBy('createdAt').toArray()
  if (!decks.length) return navigate('#/')

  let card: Card | undefined
  if (cardId) {
    card = await db.cards.get(cardId)
    if (!card) return navigate('#/')
  }
  const deckId = card?.deckId ?? (presetDeckId && decks.some((d) => d.id === presetDeckId) ? presetDeckId : decks[0].id)
  const isNew = !card
  const sibling = card ? await findReverse(card) : undefined
  const reverseOn = localStorage.getItem(REVERSE_KEY) === '1'
  const backTo = () => history.length > 1 ? history.back() : navigate(`#/deck/${deckId}`)

  app().innerHTML = `
    <main class="screen editor">
      <div class="editor-head">
        <button type="button" class="link" id="cancel">${isNew ? 'Fermer' : 'Annuler'}</button>
        <h1 class="small">${isNew ? 'Nouvelle carte' : 'Modifier la carte'}</h1>
      </div>
      <form id="card-form">
        <label>Set
          <select name="deck">
            ${decks.map((d) => `<option value="${esc(d.id)}" ${d.id === deckId ? 'selected' : ''}>${esc(d.name)}</option>`).join('')}
          </select>
        </label>
        <label>Recto
          <textarea name="front" rows="3" required>${esc(card?.front ?? '')}</textarea>
        </label>
        <label>Verso
          <textarea name="back" rows="3" required>${esc(card?.back ?? '')}</textarea>
        </label>
        <label>Tags <span class="muted">(séparés par des espaces)</span>
          <input name="tags" autocomplete="off" autocapitalize="none" value="${esc(card?.tags.join(' ') ?? '')}" />
        </label>
        ${isNew
          ? `<label class="check"><input type="checkbox" name="reverse" ${reverseOn ? 'checked' : ''} /> Créer aussi la carte inverse (verso → recto)</label>`
          : sibling ? '<p class="muted small-text">Cette carte a une carte inverse : elle sera modifiée en même temps.</p>' : ''}
        <button type="submit">${isNew ? 'Enregistrer et suivante' : 'Enregistrer'}</button>
        ${isNew ? '' : `<button type="button" class="secondary" id="suspend">${card!.suspended ? '▶ Remettre en révision' : '⏸ Mettre de côté'}</button>
        <button type="button" class="secondary danger-text" id="delete">Supprimer la carte</button>`}
      </form>
    </main>
  `

  const form = document.getElementById('card-form') as HTMLFormElement
  const field = (name: string) => form.elements.namedItem(name) as HTMLInputElement
  if (isNew) field('front').focus()

  document.getElementById('cancel')!.addEventListener('click', backTo)

  form.addEventListener('submit', async (e) => {
    e.preventDefault()
    const data = {
      deckId: field('deck').value,
      front: field('front').value,
      back: field('back').value,
      tags: parseTags(field('tags').value),
    }
    if (!data.front.trim() || !data.back.trim()) return
    if (card) {
      await updateCard(card.id, data)
      toast('Carte enregistrée')
      backTo()
    } else {
      const reverse = (form.elements.namedItem('reverse') as HTMLInputElement).checked
      localStorage.setItem(REVERSE_KEY, reverse ? '1' : '0')
      await createCard(data, undefined, { reverse })
      toast(reverse ? 'Carte et carte inverse ajoutées' : 'Carte ajoutée')
      // Saisie en rafale : on garde le set et les tags, on vide recto et verso.
      field('front').value = ''
      field('back').value = ''
      field('front').focus()
    }
  })

  document.getElementById('suspend')?.addEventListener('click', async () => {
    if (!card) return
    await setSuspended(card.id, !card.suspended)
    toast(card.suspended ? 'Carte remise en révision' : 'Carte mise de côté')
    backTo()
  })

  document.getElementById('delete')?.addEventListener('click', async () => {
    if (!card) return
    const ok = await confirmDialog('Supprimer la carte ?', 'Elle sera supprimée définitivement, avec son historique.', 'Supprimer')
    if (!ok) return
    await deleteCard(card.id)
    toast('Carte supprimée')
    backTo()
  })
}
