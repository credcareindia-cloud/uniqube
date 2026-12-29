/** How each agent tool reads in the chat, and which page it fills. */
import type { AiPage } from './aiDock'

type Row = Record<string, any>

const LABEL: Record<string, [doing: string, done: string]> = {
  get_project: ['Reading the project', 'Read the project'],
  get_estimate: ['Reading the estimate', 'Read the estimate'],
  get_engine_results: ['Reading engine quantities', 'Read engine quantities'],
  list_line_items: ['Checking the bill', 'Checked the bill'],
  find_duplicate_lines: ['Looking for duplicates', 'Looked for duplicates'],
  list_documents: ['Looking through the documents', 'Looked through the documents'],
  read_document: ['Reading a document', 'Read a document'],
  view_document_page: ['Looking at a drawing page', 'Looked at a drawing page'],
  search_documents: ['Searching the documents', 'Searched the documents'],
  search_prices: ['Checking the price library', 'Checked the price library'],
  review_estimate: ['Reviewing the estimate', 'Reviewed the estimate'],
  get_memory: ['Reading project memory', 'Read project memory'],
  get_activity: ['Reading the activity', 'Read the activity'],
  list_offers: ['Checking offers', 'Checked offers'],
  get_dry_cost: ['Reading the dry cost sheet', 'Read the dry cost sheet'],
  web_search: ['Searching the web', 'Searched the web'],
  update_project_info: ['Updating project details', 'Updated project details'],
  update_commercials: ['Updating mark-ups', 'Updated mark-ups'],
  set_price: ['Saving a rate', 'Saved a rate'],
  add_line_item: ['Adding a bill line', 'Added a bill line'],
  change_line_item: ['Changing a bill line', 'Changed a bill line'],
  remove_line_item: ['Removing a bill line', 'Removed a bill line'],
  set_dry_cost_rows: ['Filling dry cost', 'Filled dry cost'],
  remove_dry_cost_row: ['Removing a dry cost row', 'Removed a dry cost row'],
  remember: ['Saving to project memory', 'Saved to project memory'],
  ask_team: ['Asking the team', 'Asked the team'],
  upload_file: ['Storing a file', 'Stored a file'],
  create_offer_draft: ['Writing the offer', 'Wrote an offer draft'],
  update_offer_draft: ['Updating the offer', 'Updated the offer draft'],
  save_revision: ['Saving a revision', 'Saved a revision'],
  save_system_estimate: ['Saving the system estimate', 'Saved the system estimate'],
  open_page: ['Opening a page', 'Opened a page'],
  get_selected_geometry: ['Reading the selected area', 'Read the selected area'],
  propose_geometry_change: ['Preparing a change for review', 'Proposed a change for review'],
}

/** Tools that change something, and the page where the person sees it. */
const WRITES: Record<string, AiPage | null> = {
  upsert_line_item: 'boq',
  add_line_item: 'boq',
  change_line_item: 'boq',
  remove_line_item: 'boq',
  set_dry_cost_rows: 'dry_cost',
  remove_dry_cost_row: 'dry_cost',
  create_offer_draft: 'offer',
  update_offer_draft: 'offer',
  update_project_info: 'settings',
  update_commercials: 'settings',
  set_price: null,
  remember: null,
  ask_team: null,
  upload_file: null,
  save_revision: null,
  save_system_estimate: null,
}

export const isWrite = (name: string) => name in WRITES
export const pageOf = (name: string): AiPage | null => WRITES[name] ?? null

function lineName(input: Row): string {
  return String(input.type || input.tag || '').trim()
}

/** The thing a call is about, shown after its label. */
export function detailOf(name: string, input: unknown): string {
  const row = (input && typeof input === 'object' ? input : {}) as Row
  if (name.endsWith('line_item')) {
    const amount = row.quantity != null ? `${row.quantity} ${row.unit ?? ''}`.trim() : ''
    return [lineName(row), amount].filter(Boolean).join(', ')
  }
  if (name === 'set_dry_cost_rows') return Array.isArray(row.rows) ? `${row.rows.length} row${row.rows.length === 1 ? '' : 's'}` : ''
  if (name === 'web_search') return String(row.query ?? row.action?.query ?? '')
  if (name === 'search_documents' || name === 'search_prices') return String(row.query ?? '')
  if (name === 'view_document_page') return row.page ? `page ${row.page}` : ''
  if (name === 'read_document') return row.pages ? `pages ${row.pages}` : ''
  if (name === 'remember') return String(row.title ?? '')
  return ''
}

export function labelOf(name: string, input: unknown, done: boolean): string {
  const row = (input && typeof input === 'object' ? input : {}) as Row
  const key = name === 'upsert_line_item' ? (row.lineId ? 'change_line_item' : 'add_line_item') : name
  const pair = LABEL[key]
  return pair ? pair[done ? 1 : 0] : `${done ? 'Finished' : 'Running'} ${name.replace(/_/g, ' ')}`
}

/** Ids of the saved items in a result, to scroll to. */
export function changedIds(output: unknown): string[] {
  const row = (output && typeof output === 'object' ? output : {}) as Row
  if (Array.isArray(row.saved)) return row.saved.map((item: Row) => String(item.id ?? '')).filter(Boolean)
  const id = row.line?.id ?? row.offer?.id
  return id ? [String(id)] : []
}

const SETTING_FIELD: Record<string, string> = {
  doorHeightMm: 'doorHeight',
  windowHeightMm: 'windowHeight',
  plinthAboveNglMm: 'plinth',
  soilBearingKpa: 'soil',
  lineLoadKnM: 'lineLoad',
  coolingWm2: 'cooling',
  quoteValidUntil: 'validity',
}

/** Which Settings field shows this change. */
export function settingsField(name: string, input: unknown): string {
  if (name === 'update_commercials') return 'margin'
  const row = (input && typeof input === 'object' ? input : {}) as Row
  if (row.client) return 'client'
  if (row.location) return 'location'
  if (row.buildingType) return 'type'
  if (Array.isArray(row.floors) && row.floors.length) return 'levels'
  const setting = Object.keys(row.settings ?? {}).find((key) => SETTING_FIELD[key])
  return setting ? SETTING_FIELD[setting] : 'name'
}

/** Web results often repeat a page and carry tracking parameters. */
export function cleanSources(parts: Array<{ url: string; title?: string }>): Array<{ url: string; host: string; title: string }> {
  const seen = new Map<string, { url: string; host: string; title: string }>()
  for (const part of parts) {
    try {
      const url = new URL(part.url)
      if (!/^https?:$/.test(url.protocol)) continue
      for (const key of [...url.searchParams.keys()]) if (key.startsWith('utm_')) url.searchParams.delete(key)
      const host = url.hostname.replace(/^www\./, '')
      const key = `${host}${url.pathname.replace(/\/$/, '')}`
      if (!seen.has(key)) seen.set(key, { url: url.toString(), host, title: part.title?.trim() || host })
    } catch {
      /* not a web address */
    }
  }
  return [...seen.values()]
}
