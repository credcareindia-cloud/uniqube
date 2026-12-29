/** Bill amounts: whole dirhams, with fils only where the amount is small enough for them to matter. */
export function money(value: number | null | undefined): string {
  if (value == null || !Number.isFinite(value)) return '—'
  const digits = Math.abs(value) > 0 && Math.abs(value) < 100 ? 2 : 0
  return value.toLocaleString('en-AE', { minimumFractionDigits: digits, maximumFractionDigits: digits })
}
