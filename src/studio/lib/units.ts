/** Canonical estimating units and conversions. Unknown units stay as written. */

export const SQFT_PER_M2 = 10.7639

const ALIASES: Record<string, string> = {
  m2: 'm²',
  'm^2': 'm²',
  sqm: 'm²',
  'sq.m': 'm²',
  sm: 'm²',
  m3: 'm³',
  'm^3': 'm³',
  cum: 'm³',
  lm: 'm',
  'lin.m': 'm',
  'lin m': 'm',
  rm: 'm',
  nr: 'nr',
  nos: 'nr',
  no: 'nr',
  'no.': 'nr',
  each: 'nr',
  ea: 'nr',
  item: 'nr',
  items: 'nr',
  kg: 'kg',
  t: 't',
  tonne: 't',
  ton: 't',
  ls: 'ls',
  'lump sum': 'ls',
  set: 'set',
  sqft: 'sqft',
  'sq.ft': 'sqft',
  sft: 'sqft',
  ft2: 'sqft',
}

export function canonicalUnit(unit: string | null | undefined): string {
  const raw = (unit ?? '').trim()
  if (!raw) return ''
  const key = raw.toLowerCase().replace(/\s+/g, ' ')
  return ALIASES[key] ?? raw
}

export function sameUnit(a: string, b: string): boolean {
  const left = canonicalUnit(a)
  const right = canonicalUnit(b)
  return Boolean(left) && left === right
}

/** Convert a quantity. Returns null when the units cannot be converted without a stated factor. */
export function convertQty(qty: number, from: string, to: string, factor?: number | null): number | null {
  if (!Number.isFinite(qty)) return null
  const source = canonicalUnit(from)
  const target = canonicalUnit(to)
  if (!source || !target) return null
  if (source === target) return qty
  if (factor != null && Number.isFinite(factor) && factor > 0) return qty * factor
  if (source === 'm²' && target === 'sqft') return qty * SQFT_PER_M2
  if (source === 'sqft' && target === 'm²') return qty / SQFT_PER_M2
  if (source === 'kg' && target === 't') return qty / 1000
  if (source === 't' && target === 'kg') return qty * 1000
  if (source === 'm' && target === 'mm') return qty * 1000
  if (source === 'mm' && target === 'm') return qty / 1000
  return null
}

export function roundQty(value: number, digits = 2): number {
  const f = 10 ** digits
  return Math.round(value * f) / f
}

export function roundMoney(value: number, digits = 2): number {
  return roundQty(value, digits)
}

/** Offer totals round to the nearest 10 of the currency, matching the current studio. */
export function roundSell(value: number): number {
  return Math.round(value / 10) * 10
}
