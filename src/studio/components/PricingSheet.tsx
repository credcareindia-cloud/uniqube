import { Fragment, useMemo, useState } from 'react'
import { Plus, RotateCcw, Trash2 } from 'lucide-react'
import { useAppStore } from '../store'
import { DISCIPLINES, type DisciplineId } from '../lib/projectCatalog'
import { checkRate } from '../lib/rateStatus'
import { isUnpriced, rateKind } from '../lib/rateCard'
import { canonicalUnit } from '../lib/units'
import { COST_CATEGORIES, inferPriceCategory, priceTrace, statusLabel, type CostCategory } from '../lib/pricingLibrary'

const UNITS = ['m²', 'm', 'lm', 'm³', 'nr', 'nos', 'kg', 'set', 'ls'] as const

export function PricingSheet({
  query,
  category = 'all',
  defaultCategory = 'materials',
  embedded = false,
}: {
  query?: string
  category?: CostCategory | 'all'
  defaultCategory?: CostCategory
  embedded?: boolean
}) {
  const priceSheet = useAppStore((s) => s.priceSheet)
  const updatePriceRow = useAppStore((s) => s.updatePriceRow)
  const addPriceRow = useAppStore((s) => s.addPriceRow)
  const removePriceRow = useAppStore((s) => s.removePriceRow)
  const resetPriceSheet = useAppStore((s) => s.resetPriceSheet)
  const verifyPriceRows = useAppStore((s) => s.verifyPriceRows)
  const [onlyToCheck, setOnlyToCheck] = useState(false)

  const [disciplineFilter, setDisciplineFilter] = useState<DisciplineId | 'all'>('all')
  const [search, setSearch] = useState('')
  const [dirtyFlash, setDirtyFlash] = useState(false)
  const activeSearch = query ?? search

  const filtered = useMemo(() => {
    const q = activeSearch.trim().toLowerCase()
    return priceSheet.filter((r) => {
      if (disciplineFilter !== 'all' && r.discipline !== disciplineFilter) return false
      if (category !== 'all' && inferPriceCategory(r) !== category) return false
      if (onlyToCheck && checkRate(r).ok) return false
      if (!q) return true
      return (
        r.componentLabel.toLowerCase().includes(q) ||
        r.materialLabel.toLowerCase().includes(q) ||
        r.variantLabel.toLowerCase().includes(q) ||
        r.notes.toLowerCase().includes(q) ||
        (r.rateSource ?? '').toLowerCase().includes(q) ||
        (r.scopeBasis ?? '').toLowerCase().includes(q) ||
        (r.currency ?? '').toLowerCase().includes(q)
      )
    })
  }, [priceSheet, disciplineFilter, activeSearch, onlyToCheck, category])
  const toCheck = useMemo(() => priceSheet.filter((r) => !checkRate(r).ok).length, [priceSheet])
  const unpriced = useMemo(() => priceSheet.filter((r) => isUnpriced(r)).length, [priceSheet])

  function markSaved() {
    setDirtyFlash(true)
    window.setTimeout(() => setDirtyFlash(false), 900)
  }

  function statusText(r: (typeof priceSheet)[number]) {
    const check = checkRate(r)
    const kind = rateKind(r)
    if (kind === 'unpriced') return 'Unpriced'
    if (check.label === 'free') return `Free · checked ${r.rateDate}`
    if (check.label === 'current') return `Reviewed ${r.rateDate}`
    if (check.label === 'seed') return 'Placeholder'
    if (check.label === 'stale') return `Stale: ${r.rateDate || r.validUntil}`
    return statusLabel(priceTrace(r).status, r.rateDate)
  }

  return (
    <div className="pricing">
      <div className="pricing__toolbar">
        <div className="pricing__title-block">
          {embedded ? <h2>Rate card</h2> : <h2>Pricing Library rate card</h2>}
          <p>
            {priceSheet.length} rates · {unpriced} unpriced · {toCheck} still need a check. Empty is unpriced.
            {dirtyFlash ? <span className="pricing__saved"> Saved</span> : null}
          </p>
        </div>
        <div className="pricing__filters">
          {query == null ? (
            <input
              type="search"
              className="pricing__search"
              placeholder="Search material, component, source…"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
            />
          ) : null}
          <select
            value={disciplineFilter}
            onChange={(e) =>
              setDisciplineFilter(e.target.value as DisciplineId | 'all')
            }
            aria-label="Filter by discipline"
          >
            <option value="all">All disciplines</option>
            {DISCIPLINES.map((d) => (
              <option key={d.id} value={d.id}>
                {d.label}
              </option>
            ))}
          </select>
          <label className="pricing__toggle">
            <input type="checkbox" checked={onlyToCheck} onChange={(e) => setOnlyToCheck(e.target.checked)} /> Only rates to check ({toCheck})
          </label>
          <button
            type="button"
            className="btn btn--ghost"
            title="Stamp the rows shown as checked today against the source you name"
            onClick={() => {
              const ids = filtered.filter((r) => !isUnpriced(r)).map((r) => r.id)
              if (!ids.length) return
              const source = window.prompt(`Mark ${ids.length} rate${ids.length === 1 ? '' : 's'} as checked today. Source (supplier quote no., price list, invoice):`)
              if (!source?.trim()) return
              verifyPriceRows(ids, source)
              markSaved()
            }}
          >
            Mark shown as checked
          </button>
          <button type="button" className="btn" onClick={() => { addPriceRow(category === 'all' ? defaultCategory : category); markSaved() }}>
            <Plus size={16} /> Add rate
          </button>
          <button
            type="button"
            className="btn btn--ghost"
            onClick={() => {
              if (
                window.confirm(
                  'Reset to the Hamriyah schedule? Edits on this sheet will be lost. Restored figures stay provisional until verified.',
                )
              ) {
                resetPriceSheet()
                markSaved()
              }
            }}
          >
            <RotateCcw size={16} /> Reset schedule
          </button>
        </div>
      </div>

      <div className="pricing__cards" aria-label="Rate card">
        {filtered.map((r) => {
          const check = checkRate(r)
          return (
            <article key={r.id} className="pricing__card">
              <header>
                <strong>{r.variantLabel || r.materialLabel}</strong>
                <span className={`pricing__status pricing__status--${check.label}`}>{statusText(r)}{r.version ? ` · v${r.version}` : ''}</span>
              </header>
              <p>{r.componentLabel} · {r.materialLabel} · {COST_CATEGORIES.find((item) => item.id === inferPriceCategory(r))?.label}</p>
              <label>
                Unit price
                <input
                  type="number"
                  min={0}
                  step={0.01}
                  value={isUnpriced(r) && !r.zeroRated ? '' : r.unitPrice}
                  placeholder="Unpriced"
                  onChange={(e) => {
                    const text = e.target.value
                    updatePriceRow(r.id, {
                      unitPrice: text.trim() === '' ? 0 : Number(text) || 0,
                      zeroRated: text.trim() === '0' ? r.zeroRated : false,
                    })
                    markSaved()
                  }}
                />
              </label>
              <label className="pricing__free">
                <input
                  type="checkbox"
                  checked={Boolean(r.zeroRated)}
                  onChange={(e) => {
                    updatePriceRow(r.id, { zeroRated: e.target.checked, unitPrice: e.target.checked ? 0 : r.unitPrice })
                    markSaved()
                  }}
                />
                Free of charge
              </label>
              <label>
                Unit
                <select
                  value={canonicalUnit(r.unit) || r.unit}
                  onChange={(e) => {
                    updatePriceRow(r.id, { unit: e.target.value })
                    markSaved()
                  }}
                >
                  {!UNITS.includes(r.unit as (typeof UNITS)[number]) && <option value={r.unit}>{r.unit}</option>}
                  {UNITS.map((u) => (
                    <option key={u} value={u}>{u}</option>
                  ))}
                </select>
              </label>
              <label>
                Currency
                <input
                  value={r.currency}
                  onChange={(e) => {
                    updatePriceRow(r.id, { currency: e.target.value })
                    markSaved()
                  }}
                />
              </label>
              <label>
                Category
                <select
                  value={inferPriceCategory(r)}
                  onChange={(e) => {
                    updatePriceRow(r.id, { costCategory: e.target.value as CostCategory })
                    markSaved()
                  }}
                >
                  {COST_CATEGORIES.map((item) => (
                    <option key={item.id} value={item.id}>{item.label}</option>
                  ))}
                </select>
              </label>
              <label>
                Supplier / source
                <input
                  value={r.rateSource ?? ''}
                  placeholder="Supplier / quote"
                  onChange={(e) => {
                    updatePriceRow(r.id, { rateSource: e.target.value, supplier: e.target.value })
                    markSaved()
                  }}
                />
              </label>
              <label>
                Rate date
                <input
                  type="date"
                  value={r.rateDate ?? ''}
                  onChange={(e) => {
                    updatePriceRow(r.id, { rateDate: e.target.value, status: r.status === 'verified' ? 'listed' : r.status })
                    markSaved()
                  }}
                />
              </label>
              <label>
                Valid until
                <input
                  type="date"
                  value={r.validUntil ?? ''}
                  onChange={(e) => {
                    updatePriceRow(r.id, { validUntil: e.target.value })
                    markSaved()
                  }}
                />
              </label>
              <label>
                Scope
                <input
                  value={r.scopeBasis ?? ''}
                  placeholder="Supply, install, supply and install…"
                  onChange={(e) => {
                    updatePriceRow(r.id, { scopeBasis: e.target.value })
                    markSaved()
                  }}
                />
              </label>
              <label>
                Specification
                <input
                  value={r.specification ?? ''}
                  onChange={(e) => {
                    updatePriceRow(r.id, { specification: e.target.value })
                    markSaved()
                  }}
                />
              </label>
              <p className="pricing__split">
                {[r.taxBasis, r.deliveryBasis, r.scopeBasis, r.qtyMin != null || r.qtyMax != null ? `qty ${r.qtyMin ?? '—'}–${r.qtyMax ?? '—'}` : '']
                  .filter(Boolean)
                  .join(' · ') || 'Tax, delivery, scope and quantity tier not stated'}
              </p>
              {r.history?.length ? <p className="pricing__split">History: {r.history.map((item) => `v${item.version} ${item.unitPrice}`).join(' · ')}</p> : null}
            </article>
          )
        })}
        {filtered.length === 0 ? <p className="pricing__empty">No rates match this filter.</p> : null}
      </div>

      <div className="table-wrap table-wrap--fill pricing__table-wrap">
        <table className="boq pricing-table">
          <thead>
            <tr>
              <th>Category</th>
              <th>Discipline</th>
              <th>Component</th>
              <th>Material</th>
              <th>Variant</th>
              <th>Unit</th>
              <th>Unit price</th>
              <th>Status</th>
              <th>Source / date / scope</th>
              <th>Currency</th>
              <th>Notes</th>
              <th />
            </tr>
          </thead>
          <tbody>
            {filtered.map((r, i) => (
              <Fragment key={r.id}>
                {r.componentLabel !== filtered[i - 1]?.componentLabel ? (
                  <tr className="pricing__group">
                    <td colSpan={12}>{r.componentLabel}</td>
                  </tr>
                ) : null}
              <tr>
                <td>
                  <select
                    value={inferPriceCategory(r)}
                    onChange={(e) => {
                      updatePriceRow(r.id, { costCategory: e.target.value as CostCategory })
                      markSaved()
                    }}
                  >
                    {COST_CATEGORIES.map((item) => (
                      <option key={item.id} value={item.id}>{item.label}</option>
                    ))}
                  </select>
                </td>
                <td>
                  <select
                    value={r.discipline}
                    onChange={(e) => {
                      updatePriceRow(r.id, {
                        discipline: e.target.value as DisciplineId,
                      })
                      markSaved()
                    }}
                  >
                    {DISCIPLINES.map((d) => (
                      <option key={d.id} value={d.id}>
                        {d.label}
                      </option>
                    ))}
                  </select>
                </td>
                <td>
                  <input
                    value={r.componentLabel}
                    onChange={(e) => {
                      updatePriceRow(r.id, { componentLabel: e.target.value })
                      markSaved()
                    }}
                  />
                </td>
                <td>
                  <input
                    value={r.materialLabel}
                    onChange={(e) => {
                      updatePriceRow(r.id, { materialLabel: e.target.value })
                      markSaved()
                    }}
                  />
                </td>
                <td>
                  <input
                    value={r.variantLabel}
                    onChange={(e) => {
                      updatePriceRow(r.id, { variantLabel: e.target.value })
                      markSaved()
                    }}
                  />
                </td>
                <td>
                  <select
                    value={canonicalUnit(r.unit) || r.unit}
                    onChange={(e) => {
                      updatePriceRow(r.id, { unit: e.target.value })
                      markSaved()
                    }}
                  >
                    {!UNITS.includes(r.unit as (typeof UNITS)[number]) && (
                      <option value={r.unit}>{r.unit}</option>
                    )}
                    {UNITS.map((u) => (
                      <option key={u} value={u}>
                        {u}
                      </option>
                    ))}
                  </select>
                </td>
                <td>
                  <input
                    type="number"
                    min={0}
                    step={0.01}
                    value={isUnpriced(r) && !r.zeroRated ? '' : r.unitPrice}
                    placeholder="Unpriced"
                    onChange={(e) => {
                      const text = e.target.value
                      updatePriceRow(r.id, {
                        unitPrice: text.trim() === '' ? 0 : Number(text) || 0,
                        zeroRated: text.trim() === '0' ? r.zeroRated : false,
                      })
                      markSaved()
                    }}
                  />
                  <label className="pricing__free">
                    <input
                      type="checkbox"
                      checked={Boolean(r.zeroRated)}
                      onChange={(e) => {
                        updatePriceRow(r.id, { zeroRated: e.target.checked, unitPrice: e.target.checked ? 0 : r.unitPrice })
                        markSaved()
                      }}
                    />
                    Free
                  </label>
                  {r.materialCost != null || r.fabCost != null || r.installCost != null || r.labourCost != null || r.procurementAllowance != null ? (
                    <span className="pricing__split">
                      M {r.materialCost ?? '—'} · F {r.fabCost ?? '—'} · I {r.installCost ?? '—'}
                      {r.labourCost != null ? ` · L ${r.labourCost}` : ''}
                      {r.procurementAllowance != null ? ` · P ${r.procurementAllowance}` : ''}
                    </span>
                  ) : null}
                </td>
                <td>
                  {(() => {
                    const check = checkRate(r)
                    return (
                      <span className={`pricing__status pricing__status--${check.label}`} title={check.reason ?? r.rateSource ?? ''}>
                        {statusText(r)}
                        {r.version ? ` · v${r.version}` : ''}
                      </span>
                    )
                  })()}
                </td>
                <td>
                  <input
                    value={r.rateSource ?? ''}
                    placeholder="Supplier / quote"
                    onChange={(e) => {
                      updatePriceRow(r.id, { rateSource: e.target.value, supplier: e.target.value })
                      markSaved()
                    }}
                  />
                  <input
                    type="date"
                    value={r.rateDate ?? ''}
                    aria-label={`Rate date for ${r.variantLabel}`}
                    onChange={(e) => {
                      updatePriceRow(r.id, { rateDate: e.target.value, status: r.status === 'verified' ? 'listed' : r.status })
                      markSaved()
                    }}
                  />
                  <details className="pricing__trace">
                    <summary>Trace</summary>
                    <input
                      type="date"
                      value={r.validUntil ?? ''}
                      aria-label={`Valid until for ${r.variantLabel}`}
                      onChange={(e) => {
                        updatePriceRow(r.id, { validUntil: e.target.value })
                        markSaved()
                      }}
                    />
                    <div className="pricing__basis">
                      <input
                        value={r.specification ?? ''}
                        placeholder="Specification"
                        aria-label={`Specification for ${r.variantLabel}`}
                        onChange={(e) => {
                          updatePriceRow(r.id, { specification: e.target.value })
                          markSaved()
                        }}
                      />
                      <input
                        value={r.taxBasis ?? ''}
                        placeholder="Tax basis"
                        aria-label={`Tax basis for ${r.variantLabel}`}
                        onChange={(e) => {
                          updatePriceRow(r.id, { taxBasis: e.target.value })
                          markSaved()
                        }}
                      />
                      <input
                        value={r.deliveryBasis ?? ''}
                        placeholder="Delivery basis"
                        aria-label={`Delivery basis for ${r.variantLabel}`}
                        onChange={(e) => {
                          updatePriceRow(r.id, { deliveryBasis: e.target.value })
                          markSaved()
                        }}
                      />
                      <input
                        value={r.scopeBasis ?? ''}
                        placeholder="Scope basis"
                        aria-label={`Scope basis for ${r.variantLabel}`}
                        onChange={(e) => {
                          updatePriceRow(r.id, { scopeBasis: e.target.value })
                          markSaved()
                        }}
                      />
                      <div className="pricing__tier">
                        <input
                          type="number"
                          value={r.qtyMin ?? ''}
                          placeholder="Qty min"
                          aria-label={`Minimum quantity for ${r.variantLabel}`}
                          onChange={(e) => {
                            updatePriceRow(r.id, { qtyMin: e.target.value.trim() === '' ? undefined : Number(e.target.value) })
                            markSaved()
                          }}
                        />
                        <input
                          type="number"
                          value={r.qtyMax ?? ''}
                          placeholder="Qty max"
                          aria-label={`Maximum quantity for ${r.variantLabel}`}
                          onChange={(e) => {
                            updatePriceRow(r.id, { qtyMax: e.target.value.trim() === '' ? undefined : Number(e.target.value) })
                            markSaved()
                          }}
                        />
                      </div>
                      <div className="pricing__tier">
                        <input
                          value={r.fromUnit ?? ''}
                          placeholder="From unit"
                          aria-label={`Conversion from unit for ${r.variantLabel}`}
                          onChange={(e) => {
                            updatePriceRow(r.id, { fromUnit: e.target.value })
                            markSaved()
                          }}
                        />
                        <input
                          type="number"
                          value={r.conversionFactor ?? ''}
                          placeholder="Factor"
                          aria-label={`Conversion factor for ${r.variantLabel}`}
                          onChange={(e) => {
                            updatePriceRow(r.id, { conversionFactor: e.target.value.trim() === '' ? undefined : Number(e.target.value) })
                            markSaved()
                          }}
                        />
                      </div>
                      <div className="pricing__tier">
                        <input
                          type="number"
                          value={r.labourCost ?? ''}
                          placeholder="Labour"
                          aria-label={`Labour cost for ${r.variantLabel}`}
                          onChange={(e) => {
                            updatePriceRow(r.id, { labourCost: e.target.value.trim() === '' ? undefined : Number(e.target.value) })
                            markSaved()
                          }}
                        />
                        <input
                          type="number"
                          value={r.procurementAllowance ?? ''}
                          placeholder="Procurement"
                          aria-label={`Procurement allowance for ${r.variantLabel}`}
                          onChange={(e) => {
                            updatePriceRow(r.id, { procurementAllowance: e.target.value.trim() === '' ? undefined : Number(e.target.value) })
                            markSaved()
                          }}
                        />
                      </div>
                      {r.history?.length ? (
                        <span className="pricing__split">
                          History: {r.history.map((item) => `v${item.version} ${item.unitPrice}`).join(' · ')}
                        </span>
                      ) : (
                        <span className="pricing__split">No earlier versions on this row</span>
                      )}
                    </div>
                  </details>
                </td>
                <td>
                  <input
                    value={r.currency}
                    onChange={(e) => {
                      updatePriceRow(r.id, { currency: e.target.value })
                      markSaved()
                    }}
                  />
                </td>
                <td>
                  <input
                    value={r.notes}
                    onChange={(e) => {
                      updatePriceRow(r.id, { notes: e.target.value })
                      markSaved()
                    }}
                    placeholder="Optional"
                  />
                </td>
                <td>
                  <button
                    type="button"
                    className="icon-btn icon-btn--danger"
                    title="Remove rate"
                    onClick={() => {
                      removePriceRow(r.id)
                      markSaved()
                    }}
                  >
                    <Trash2 size={14} />
                    </button>
                  </td>
                </tr>
              </Fragment>
            ))}
            {filtered.length === 0 && (
              <tr>
                <td colSpan={12} className="pricing__empty">
                  No rates match this filter.
                </td>
              </tr>
            )}
          </tbody>
        </table>
      </div>
    </div>
  )
}
