import type { PriceSheetRow } from '../types'

function wordsMatch(text: string, query: string): boolean {
  const words = query.toLowerCase().split(/\s+/).filter(Boolean)
  const hay = text.toLowerCase()
  return words.every((word) => hay.includes(word))
}

function normUnit(unit: string): string {
  return unit.replace('m2', 'm²').replace('m3', 'm³').replace('nos', 'nr').replace('lm', 'm').replace('no', 'nr')
}

function queriesFor(description: string, unit: string): string[] {
  const t = description.toLowerCase()
  const u = normUnit(unit)
  const out: string[] = []
  if (/\blgs\b|light gauge/.test(t) && (u === 'kg' || /kg/.test(t))) out.push('light gauge steel')
  if (/\bhrs\b|hot[- ]rolled/.test(t) && (u === 'kg' || /kg/.test(t))) out.push('hot-rolled steel')
  if (/self[- ]drill|screw/.test(t)) out.push('self-drilling screw')
  if (/anchor/.test(t)) out.push('anchor bolt')
  if (/cement board/.test(t)) out.push('cement board 12')
  if (/gypsum/.test(t) && /mr|moist/.test(t)) out.push('gypsum 12 mm mr')
  if (/gypsum/.test(t) && /15/.test(t)) out.push('gypsum 15 mm fr')
  if (/gypsum/.test(t)) out.push('gypsum 12.5 mm fr')
  if (/rockwool|mineral wool/.test(t)) out.push('rockwool 150 45')
  if (/vapour|vapor/.test(t)) out.push('vapour barrier')
  if (/terraco|render/.test(t)) out.push('terraco render')
  if (/sandwich/.test(t)) out.push('sandwich panel 100')
  if (/tpo/.test(t)) out.push('tpo membrane')
  if (/metal deck/.test(t)) out.push('metal decking')
  if (/chequer|checker/.test(t)) out.push('chequer plate')
  if (/600\s*[x×]\s*600/.test(t) && /tile/.test(t)) out.push('tiles 600x600')
  if (/tile/.test(t)) out.push('tiles 600x600')
  if (/window/.test(t) && /slid/.test(t)) out.push('sliding window')
  if (/window/.test(t) && /fix/.test(t)) out.push('fixed window')
  if (/window/.test(t)) out.push('hinged window')
  if (/door/.test(t) && /panel/.test(t)) out.push('panelled door')
  if (/door/.test(t) && /double/.test(t)) out.push('double-leaf glazed door')
  if (/door/.test(t)) out.push('glazed door')
  if (/handrail|balustrade|railing/.test(t)) out.push('ms staircase railing')
  if (/c30|concrete/.test(t) && (u === 'm³' || /footing|beam/.test(t))) out.push('c30 concrete')
  if (/ground slab|ground floor slab/.test(t)) out.push('c30 slab 150')
  if (/ppr/.test(t)) out.push('ppr')
  if (/sprinkler/.test(t)) out.push('sprinkler')
  if (/duct/.test(t)) out.push('gi duct')
  if (/xlpe|cable/.test(t)) out.push('xlpe')
  if (/excavation|cut/.test(t)) out.push('excavation')
  if (description.trim()) out.push(description)
  return out
}

/** Best price-sheet row for a BOQ description, preferring the UNIQUBE library. */
export function matchScheduleRate(sheet: PriceSheetRow[], description: string, unit: string): PriceSheetRow | null {
  const u = normUnit(unit)
  const library = sheet.filter((row) => row.componentId.startsWith('uniqube-'))
  const rest = sheet.filter((row) => !row.componentId.startsWith('uniqube-'))
  for (const query of queriesFor(description, unit)) {
    for (const pool of [library, rest]) {
      const unitHits = pool.filter((row) => !u || normUnit(row.unit) === u || normUnit(row.unit) === 'nr' && u === 'nr')
      const search = unitHits.length ? unitHits : pool
      const hit = search.find((row) =>
        wordsMatch(`${row.componentLabel} ${row.materialLabel} ${row.variantLabel}`, query),
      )
      if (hit) return hit
    }
  }
  return null
}

export function pricedAmount(qty: number | null | undefined, rate: PriceSheetRow | null): number | null {
  if (!rate || qty == null || !Number.isFinite(qty) || !(rate.unitPrice > 0)) return null
  return Math.round(qty * rate.unitPrice * 100) / 100
}

export function money(value: number | null | undefined): string {
  if (value == null || !Number.isFinite(value)) return '—'
  return value.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })
}
