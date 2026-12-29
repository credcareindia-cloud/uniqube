import { Plus, Trash2 } from 'lucide-react'
import type { ArchState } from '../lib/architecture/types'
import { openingRate, openingsKey } from '../lib/architecture/openings'
import type { OpeningList, OpeningRow } from '../lib/foundation/types'
import { openSettings } from '../lib/settingsDialog'
import { NumberCell } from './AddedLines'

const KINDS: Array<{ rate: string; kind: OpeningRow['kind']; label: string }> = [
  { rate: 'door-glazed', kind: 'door', label: 'Glazed door' },
  { rate: 'door-panelled', kind: 'door', label: 'Panelled door' },
  { rate: 'door-double', kind: 'door', label: 'Double door' },
  { rate: 'window-sliding', kind: 'window', label: 'Sliding window' },
  { rate: 'window-hinged', kind: 'window', label: 'Hinged window' },
  { rate: 'gap', kind: 'gap', label: 'Open way, no door' },
]

const plain = (text: string) => (text === text.toUpperCase() ? text.charAt(0) + text.slice(1).toLowerCase() : text)

/** The doors and windows of the plan. Every value can be corrected; Rerun then uses it everywhere. */
export function OpeningsList({ own, list, doorMm, windowMm, edit }: { own: OpeningList; list: OpeningList; doorMm: number; windowMm: number; edit: (patch: (state: ArchState) => ArchState) => void }) {
  const save = (rows: OpeningRow[] | null) => edit((state) => ({ ...state, settings: { ...state.settings, openings: rows ? { base: openingsKey(own), rows } : null } }))
  const patch = (id: string, change: Partial<OpeningRow>) => save(list.rows.map((row) => (row.id === id ? { ...row, ...change } : row)))
  const corrected = list.rows !== own.rows
  return (
    <>
      <p className="fe__muted">
        {own.from === 'schedule' ? `Read from the door and window schedule on sheet ${own.sheet}. Plan gaps are kept beside this list for reconciliation and are not added again.` : 'Counted from the gaps in the walls, because no door and window schedule was found. Check them against the drawing.'}
        {list.wholeBuilding ? ' Quantities are for the whole building.' : ''}{' '}
        {list.rows.some((row) => row.heightMm == null) ? (
          <>
            Where no height is given, doors are {doorMm} mm and windows {windowMm} mm.{' '}
            <button type="button" className="link-btn" onClick={() => openSettings('doorHeight')}>
              Change in Settings
            </button>
          </>
        ) : null}
      </p>
      {own.planRows?.length ? (
        <details className="openings-plan">
          <summary>Plan gaps kept for reconciliation ({own.planRows.length})</summary>
          <ul>
            {own.planRows.map((row) => (
              <li key={row.id}>{row.description} · {row.qty} nr · {row.widthMm} mm · {row.external ? 'outside' : 'inside'}</li>
            ))}
          </ul>
        </details>
      ) : null}
      <ul className="openings">
        {list.rows.map((row) => (
          <li key={row.id}>
            <header>
              <strong>{row.tag || (row.external ? 'Outside wall' : 'Partition')}</strong>
              <span>{plain(row.description)}</span>
              <button type="button" aria-label={`Remove ${row.tag || row.description}`} onClick={() => save(list.rows.filter((item) => item.id !== row.id))}>
                <Trash2 size={14} />
              </button>
            </header>
            <div>
              <label className="openings__wide">
                Type
                <select
                  value={row.kind === 'gap' ? 'gap' : openingRate(row)}
                  onChange={(event) => {
                    const next = KINDS.find((item) => item.rate === event.target.value)!
                    patch(row.id, { kind: next.kind, rate: next.kind === 'gap' ? undefined : next.rate, ...(row.tag ? {} : { description: next.label }) })
                  }}
                >
                  {KINDS.map((item) => (
                    <option key={item.rate} value={item.rate}>
                      {item.label}
                    </option>
                  ))}
                </select>
              </label>
              <label className="openings__wide">
                In
                <select value={row.external ? 'out' : 'in'} onChange={(event) => patch(row.id, { external: event.target.value === 'out' })}>
                  <option value="out">Outside wall</option>
                  <option value="in">Partition</option>
                </select>
              </label>
              <label>
                Width, mm
                <NumberCell value={row.widthMm} label={`Width of ${row.tag || row.description}, mm`} onCommit={(widthMm) => patch(row.id, { widthMm })} />
              </label>
              <label>
                Height, mm
                <NumberCell value={row.heightMm ?? (row.kind === 'window' ? windowMm : doorMm)} label={`Height of ${row.tag || row.description}, mm`} onCommit={(heightMm) => patch(row.id, { heightMm })} />
              </label>
              <label>
                Number
                <NumberCell value={row.qty} label={`Number of ${row.tag || row.description}`} onCommit={(qty) => patch(row.id, { qty: Math.round(qty) })} />
              </label>
            </div>
          </li>
        ))}
      </ul>
      <div className="openings__foot">
        <button
          type="button"
          className="os-btn"
          onClick={() => save([...list.rows, { id: `own-${Date.now().toString(36)}`, tag: '', kind: 'window', rate: 'window-sliding', description: 'Sliding window', widthMm: 1500, heightMm: windowMm, qty: 1, external: true, marks: [] }])}
        >
          <Plus size={14} /> Add a door or window
        </button>
        {corrected ? (
          <button type="button" className="link-btn" onClick={() => save(null)}>
            Use the drawing again
          </button>
        ) : null}
      </div>
    </>
  )
}
