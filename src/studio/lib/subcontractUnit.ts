/** Display label for a stored unit. `nr` stays the counted-item unit in the register. */
export function displaySubcontractUnit(unit: string): string {
  return unit.trim().toLowerCase() === 'nr' ? 'Number of items' : unit
}

/** Keep `nr` as the stored unit when the displayed label is edited back to the counted-item name. */
export function storeSubcontractUnit(displayed: string): string {
  const trimmed = displayed.trim()
  if (!trimmed) return ''
  if (trimmed.toLowerCase() === 'nr' || trimmed.toLowerCase() === 'number of items') return 'nr'
  return displayed
}
