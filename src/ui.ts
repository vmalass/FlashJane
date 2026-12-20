// Petits outils d'interface partagés par les écrans.

const ESC: Record<string, string> = { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }

/** Échappe un texte saisi par l'utilisateur avant de l'insérer dans du HTML. */
export const esc = (value: unknown) => String(value).replace(/[&<>"']/g, (c) => ESC[c])

export const app = () => document.querySelector<HTMLDivElement>('#app')!

export function plural(n: number, one: string, many: string) {
  return `${n} ${n <= 1 ? one : many}`
}

export function navigate(hash: string) {
  location.hash = hash
}

export function tabBar(active: 'decks' | 'stats' | 'settings') {
  const tab = (key: typeof active, href: string, label: string) =>
    `<a href="${href}" class="${active === key ? 'active' : ''}">${label}</a>`
  return `
    <nav class="tabs" aria-label="Navigation">
      ${tab('decks', '#/', 'Sets')}${tab('stats', '#/stats', 'Stats')}${tab('settings', '#/settings', 'Réglages')}
    </nav>`
}

/** Feuille de partage iOS (« Enregistrer dans Fichiers », AirDrop, Messages…), ou téléchargement ailleurs. Renvoie false si annulé. */
export async function shareFile(file: File): Promise<boolean> {
  if (navigator.canShare?.({ files: [file] })) {
    try {
      await navigator.share({ files: [file] })
    } catch (err) {
      if ((err as DOMException).name === 'AbortError') return false
      throw err
    }
  } else {
    const url = URL.createObjectURL(file)
    const a = Object.assign(document.createElement('a'), { href: url, download: file.name })
    a.click()
    setTimeout(() => URL.revokeObjectURL(url), 10_000)
  }
  return true
}

let toastTimer: number | undefined
export function toast(message: string) {
  let el = document.getElementById('toast')
  if (!el) {
    el = document.createElement('div')
    el.id = 'toast'
    el.className = 'toast'
    el.setAttribute('role', 'status')
    document.body.append(el)
  }
  el.textContent = message
  el.classList.add('show')
  clearTimeout(toastTimer)
  toastTimer = window.setTimeout(() => el!.classList.remove('show'), 2000)
}

/** Fenêtre modale avec un champ texte. Renvoie le texte saisi, ou null si annulé. */
export function askText(title: string, opts: { initial?: string; confirm: string; placeholder?: string }) {
  return openDialog<string>(
    `<form method="dialog">
       <h2>${esc(title)}</h2>
       <input name="value" required maxlength="100" autocomplete="off"
         value="${esc(opts.initial ?? '')}" placeholder="${esc(opts.placeholder ?? '')}" />
       <div class="dialog-actions">
         <button type="button" class="secondary" data-cancel>Annuler</button>
         <button type="submit">${esc(opts.confirm)}</button>
       </div>
     </form>`,
    (form) => {
      const v = (form.elements.namedItem('value') as HTMLInputElement).value.trim()
      return v || null
    },
  )
}

/** Fenêtre de confirmation. Renvoie true si l'utilisateur confirme. */
export async function confirmDialog(title: string, message: string, confirmLabel: string, danger = true) {
  const r = await openDialog<true>(
    `<form method="dialog">
       <h2>${esc(title)}</h2>
       <p>${esc(message)}</p>
       <div class="dialog-actions">
         <button type="button" class="secondary" data-cancel>Annuler</button>
         <button type="submit" class="${danger ? 'danger' : ''}">${esc(confirmLabel)}</button>
       </div>
     </form>`,
    () => true,
  )
  return r === true
}

export function openDialog<T>(
  inner: string,
  onSubmit: (form: HTMLFormElement, submitter: HTMLButtonElement | null) => T | null,
): Promise<T | null> {
  return new Promise((resolve) => {
    const dialog = document.createElement('dialog')
    dialog.className = 'dialog'
    dialog.innerHTML = inner
    document.body.append(dialog)
    const form = dialog.querySelector('form')!
    let result: T | null = null
    form.addEventListener('submit', (e) => {
      result = onSubmit(form, (e as SubmitEvent).submitter as HTMLButtonElement | null)
    })
    dialog.querySelector('[data-cancel]')!.addEventListener('click', () => dialog.close())
    dialog.addEventListener('close', () => {
      dialog.remove()
      resolve(result)
    })
    dialog.showModal()
    dialog.querySelector<HTMLInputElement>('input')?.select()
  })
}
