// Import CSV : recto ; verso ; tags (facultatif). Accepte les fichiers d'Excel (séparateur « ; »,
// encodage Windows-1252) comme ceux de Google Sheets (« , », UTF-8).

/** Décode le fichier en UTF-8, ou en Windows-1252 si ce n'est pas de l'UTF-8 valide (exports Excel). */
export function decodeText(bytes: ArrayBuffer): string {
  try {
    return new TextDecoder('utf-8', { fatal: true }).decode(bytes).replace(/^\uFEFF/, '')
  } catch {
    return new TextDecoder('windows-1252').decode(bytes)
  }
}

/** Devine le séparateur d'après la première ligne (hors guillemets). */
export function detectDelimiter(text: string): string {
  const firstLine = text.split(/\r?\n/, 1)[0].replace(/"[^"]*"/g, '')
  const counts = [';', ',', '\t'].map((d) => [d, firstLine.split(d).length - 1] as const)
  counts.sort((a, b) => b[1] - a[1])
  return counts[0][1] > 0 ? counts[0][0] : ','
}

/** Analyse un CSV (RFC 4180) : champs entre guillemets, "" pour un guillemet, retours à la ligne dans les champs. */
export function parseCsv(text: string, delimiter = detectDelimiter(text)): string[][] {
  const rows: string[][] = []
  let row: string[] = []
  let field = ''
  let quoted = false
  for (let i = 0; i < text.length; i++) {
    const ch = text[i]
    if (quoted) {
      if (ch === '"') {
        if (text[i + 1] === '"') {
          field += '"'
          i++
        } else quoted = false
      } else field += ch
    } else if (ch === '"' && field === '') quoted = true
    else if (ch === delimiter) {
      row.push(field)
      field = ''
    } else if (ch === '\n' || ch === '\r') {
      if (ch === '\r' && text[i + 1] === '\n') i++
      row.push(field)
      rows.push(row)
      row = []
      field = ''
    } else field += ch
  }
  if (field !== '' || row.length) {
    row.push(field)
    rows.push(row)
  }
  return rows.filter((r) => r.some((c) => c.trim() !== ''))
}

const HEADER_WORDS = /^(recto|verso|front|back|question|r[ée]ponse|answer|tags?|[ée]tiquettes?)$/i

export interface CsvCards {
  cards: { front: string; back: string; tags: string[] }[]
  skipped: number // lignes sans recto ou sans verso
  hadHeader: boolean
}

export function csvToCards(text: string): CsvCards {
  const rows = parseCsv(text)
  const hadHeader = rows.length > 0 && rows[0].slice(0, 2).every((c) => HEADER_WORDS.test(c.trim()))
  const body = hadHeader ? rows.slice(1) : rows
  const cards: CsvCards['cards'] = []
  let skipped = 0
  for (const r of body) {
    const front = (r[0] ?? '').trim()
    const back = (r[1] ?? '').trim()
    if (!front || !back) {
      skipped++
      continue
    }
    const tags = [...new Set((r[2] ?? '').split(/[\s,;]+/).map((t) => t.trim()).filter(Boolean))]
    cards.push({ front, back, tags })
  }
  return { cards, skipped, hadHeader }
}
