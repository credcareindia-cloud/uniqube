import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import { Plus } from 'lucide-react'
import { PricingSheet } from './PricingSheet'
import { filterSourcedRates, loadSourcedRates, type SourcedRate } from '../lib/sourcedLibrary'
import { fmtAed } from '../lib/estimate'
import { useAppStore } from '../store'
import {
  COST_CATEGORIES,
  inferLabourCategory,
  inferLibraryCategory,
  markRegisterEdited,
  matchesLibraryQuery,
  missingAmount,
  packageTrace,
  priceSheetOverview,
  registerOverview,
  registerTrace,
  statusLabel,
  verifyRegisterRows,
} from '../lib/pricingLibrary'
import {
  PACKAGE_SEED,
  SQFT_PER_M2,
  assemblyTotal,
  displaySubcontractUnit,
  loadPackageRegister,
  savePackageRegister,
  storeSubcontractUnit,
  type Assembly,
  type LabourRate,
  type LibraryItem,
  type PackageRegister,
  type SubcontractRate,
  type WorkPackage,
} from '../lib/packageRegister'

type Tab =
  | 'overview'
  | 'materials'
  | 'fabrication'
  | 'installation'
  | 'equipment'
  | 'logistics'
  | 'subcontract'
  | 'allowances'
  | 'packages'
  | 'assemblies'
  | 'rates'

const TABS: Array<{ id: Tab; label: string; add?: boolean }> = [
  { id: 'overview', label: 'Overview' },
  { id: 'materials', label: 'Materials', add: true },
  { id: 'fabrication', label: 'Fabrication & labour', add: true },
  { id: 'installation', label: 'Installation', add: true },
  { id: 'equipment', label: 'Equipment', add: true },
  { id: 'logistics', label: 'Logistics', add: true },
  { id: 'subcontract', label: 'Subcontract', add: true },
  { id: 'allowances', label: 'Commercial allowances', add: true },
  { id: 'packages', label: 'Packages', add: true },
  { id: 'assemblies', label: 'Assemblies', add: true },
  { id: 'rates', label: 'Rate card' },
]

function parseNum(value: string): number | null {
  const trimmed = value.trim()
  if (!trimmed) return null
  const parsed = Number(trimmed)
  return Number.isFinite(parsed) ? parsed : null
}

function showNum(value: number | null) {
  return value == null ? '' : String(value)
}

function emptyLibraryItem(group: string, category: LibraryItem['category']): LibraryItem {
  return {
    id: crypto.randomUUID(),
    group,
    description: '',
    unit: '',
    rateAed: null,
    labourPerSqft: null,
    labourPerM2: null,
    notes: '',
    status: 'provisional',
    category,
    currency: 'AED',
  }
}

export function PackageRegisterPage() {
  const priceSheet = useAppStore((s) => s.priceSheet)
  const commercials = useAppStore((s) => s.projectContext.commercials)
  const [register, setRegister] = useState<PackageRegister | null>(null)
  const [tab, setTab] = useState<Tab>('overview')
  const [query, setQuery] = useState('')
  const [notice, setNotice] = useState<string | null>(null)
  const [draft, setDraft] = useState<Record<string, string>>({})
  const [sourcedRates, setSourcedRates] = useState<SourcedRate[]>([])
  const [materialsView, setMaterialsView] = useState<'library' | 'rates'>('library')
  const readyRef = useRef(false)
  const dirtyRef = useRef(false)

  useEffect(() => {
    let alive = true
    readyRef.current = false
    loadPackageRegister()
      .then((loaded) => {
        if (!alive) return
        readyRef.current = true
        setRegister(loaded)
      })
      .catch((error: unknown) => {
        if (!alive) return
        readyRef.current = true
        setNotice(error instanceof Error ? error.message : 'Could not open the pricing library. Showing the saved seed as provisional figures.')
        setRegister(PACKAGE_SEED)
      })
    return () => {
      alive = false
    }
  }, [])

  useEffect(() => {
    let alive = true
    loadSourcedRates()
      .then((rows) => {
        if (alive) setSourcedRates(rows)
      })
      .catch(() => {
        if (alive) setSourcedRates([])
      })
    return () => {
      alive = false
    }
  }, [])

  useEffect(() => {
    if (!register || !readyRef.current || !dirtyRef.current) return
    const timer = window.setTimeout(() => {
      void savePackageRegister(register).catch((error: unknown) => {
        setNotice(error instanceof Error ? error.message : 'Could not save the pricing library.')
      })
    }, 400)
    return () => window.clearTimeout(timer)
  }, [register])

  function commit(next: PackageRegister | null | ((current: PackageRegister | null) => PackageRegister | null)) {
    dirtyRef.current = true
    setRegister(next)
  }

  function numberField(key: string, value: number | null, onCommit: (next: number | null) => void) {
    return (
      <input
        className="dry-cost__input dry-cost__input--num"
        inputMode="decimal"
        placeholder="Unpriced"
        value={draft[key] ?? showNum(value)}
        onChange={(e) => {
          const text = e.target.value
          setDraft((current) => ({ ...current, [key]: text }))
          if (text.trim() === '' || /^-?\d*\.?\d*$/.test(text.trim())) onCommit(parseNum(text))
        }}
        onBlur={() =>
          setDraft((current) => {
            const next = { ...current }
            delete next[key]
            return next
          })
        }
      />
    )
  }

  function textField(value: string, onCommit: (next: string) => void, wide = false) {
    return (
      <input
        className={wide ? 'dry-cost__input dry-cost__input--desc' : 'dry-cost__input'}
        value={value}
        onChange={(e) => onCommit(e.target.value)}
      />
    )
  }

  const sheetStats = useMemo(() => priceSheetOverview(priceSheet), [priceSheet])
  const registerStats = useMemo(() => (register ? registerOverview(register) : null), [register])

  const materials = register?.library.filter((row) => inferLibraryCategory(row) === 'materials' && matchesLibraryQuery(query, [row.group, row.description, row.notes, row.unit, row.source, row.scope])) ?? []
  const fabricationLabour = register?.labour.filter((row) => inferLabourCategory(row) === 'fabrication-labour' && matchesLibraryQuery(query, [row.description, row.basis, row.unit, row.source, row.scope])) ?? []
  const installationLabour = [
    ...(register?.installation ?? []),
    ...(register?.labour.filter((row) => inferLabourCategory(row) === 'installation') ?? []),
  ].filter((row) => matchesLibraryQuery(query, [row.description, row.basis, row.unit, row.source, row.scope]))
  const equipment = (register?.equipment ?? []).filter((row) => matchesLibraryQuery(query, [row.group, row.description, row.notes, row.unit, row.source]))
  const logistics = (register?.logistics ?? []).filter((row) => matchesLibraryQuery(query, [row.group, row.description, row.notes, row.unit, row.source]))
  const allowances = (register?.allowances ?? []).filter((row) => matchesLibraryQuery(query, [row.group, row.description, row.notes, row.unit, row.source]))
  const packages = register?.packages.filter((row) => matchesLibraryQuery(query, [row.code, row.name, row.description, row.source, row.scope])) ?? []
  const subcontract = register?.subcontract.filter((row) => matchesLibraryQuery(query, [row.trade, row.description, row.basis, row.unit, displaySubcontractUnit(row.unit), row.source])) ?? []
  const assemblies = register?.assemblies.filter((row) => matchesLibraryQuery(query, [row.code, row.description, row.system, row.source])) ?? []
  const sourcedMaterials = filterSourcedRates(sourcedRates, query)
  const currentTab = TABS.find((item) => item.id === tab)

  const addRow = (id: Tab) => {
    setTab(id)
    commit((current) => {
      if (!current) return current
      if (id === 'packages') {
        return {
          ...current,
          packages: [
            { id: crypto.randomUUID(), code: '', name: '', unit: 'LS', costAed: null, offerAed: null, description: '', status: 'provisional', currency: current.currency },
            ...current.packages,
          ],
        }
      }
      if (id === 'materials') {
        return { ...current, library: [emptyLibraryItem('Added', 'materials'), ...current.library] }
      }
      if (id === 'fabrication') {
        return {
          ...current,
          labour: [{ id: crypto.randomUUID(), description: '', unit: '', rateAed: null, perM2: null, basis: '', status: 'provisional', category: 'fabrication-labour', currency: current.currency }, ...current.labour],
        }
      }
      if (id === 'installation') {
        return {
          ...current,
          installation: [{ id: crypto.randomUUID(), description: '', unit: '', rateAed: null, perM2: null, basis: '', status: 'provisional', category: 'installation', currency: current.currency }, ...(current.installation ?? [])],
        }
      }
      if (id === 'equipment') {
        return { ...current, equipment: [emptyLibraryItem('Equipment', 'equipment'), ...(current.equipment ?? [])] }
      }
      if (id === 'logistics') {
        return { ...current, logistics: [emptyLibraryItem('Logistics', 'logistics'), ...(current.logistics ?? [])] }
      }
      if (id === 'allowances') {
        return { ...current, allowances: [emptyLibraryItem('Allowance', 'commercial-allowances'), ...(current.allowances ?? [])] }
      }
      if (id === 'subcontract') {
        return {
          ...current,
          subcontract: [
            { id: crypto.randomUUID(), trade: '', description: '', unit: '', rateAed: null, qty: null, basis: '', status: 'provisional', category: 'subcontract', currency: current.currency },
            ...current.subcontract,
          ],
        }
      }
      return {
        ...current,
        assemblies: [
          {
            id: crypto.randomUUID(),
            code: '',
            description: '',
            system: '',
            widthMm: null,
            heightMm: null,
            areaM2: null,
            unit: 'nr',
            qty: null,
            parts: ['Profiles', 'Paint', 'Accessories', 'Hardware', 'Glass', 'Panel', 'Fabrication', 'Installation'].map((name) => ({
              name,
              amountAed: null,
            })),
            totalAed: null,
            status: 'provisional',
            currency: current.currency,
          },
          ...current.assemblies,
        ],
      }
    })
  }

  function verifyShown() {
    if (!register) return
    const source = window.prompt('Mark the rows on this tab as checked today. Source (supplier quote no., price list, invoice):')
    if (!source?.trim()) return
    commit((current) => {
      if (!current) return current
      if (tab === 'packages') return { ...current, packages: verifyRegisterRows(current.packages, packages.filter((row) => !missingAmount(row.costAed)).map((row) => row.id), source) }
      if (tab === 'materials') return { ...current, library: verifyRegisterRows(current.library, materials.filter((row) => !missingAmount(row.rateAed)).map((row) => row.id), source) }
      if (tab === 'fabrication') return { ...current, labour: verifyRegisterRows(current.labour, fabricationLabour.filter((row) => !missingAmount(row.rateAed)).map((row) => row.id), source) }
      if (tab === 'installation') {
        const ids = installationLabour.filter((row) => !missingAmount(row.rateAed)).map((row) => row.id)
        return {
          ...current,
          installation: verifyRegisterRows(current.installation ?? [], ids, source),
          labour: verifyRegisterRows(current.labour, ids, source),
        }
      }
      if (tab === 'equipment') return { ...current, equipment: verifyRegisterRows(current.equipment ?? [], equipment.filter((row) => !missingAmount(row.rateAed)).map((row) => row.id), source) }
      if (tab === 'logistics') return { ...current, logistics: verifyRegisterRows(current.logistics ?? [], logistics.filter((row) => !missingAmount(row.rateAed)).map((row) => row.id), source) }
      if (tab === 'allowances') return { ...current, allowances: verifyRegisterRows(current.allowances ?? [], allowances.filter((row) => !missingAmount(row.rateAed)).map((row) => row.id), source) }
      if (tab === 'subcontract') return { ...current, subcontract: verifyRegisterRows(current.subcontract, subcontract.filter((row) => !missingAmount(row.rateAed)).map((row) => row.id), source) }
      if (tab === 'assemblies') return { ...current, assemblies: verifyRegisterRows(current.assemblies, assemblies.filter((row) => assemblyTotal(row.parts) != null).map((row) => row.id), source) }
      return current
    })
  }

  return (
    <div className="doc-page dry-cost pkg">
      <header className="pkg__head">
        <div>
          <h1>Pricing Library</h1>
          <p>Missing stays unpriced. Figures stay provisional until checked against a named source.</p>
        </div>
      </header>
      <div className="pkg__shell">
        <nav className="pkg__nav" aria-label="Pricing categories">
          <div className="pkg__tabs" role="tablist">
            {TABS.map((item) => (
              <button
                key={item.id}
                type="button"
                role="tab"
                aria-selected={tab === item.id}
                className={tab === item.id ? 'pkg__nav-item is-on' : 'pkg__nav-item'}
                onClick={() => setTab(item.id)}
              >
                {item.label}
              </button>
            ))}
          </div>
        </nav>
        <div className="pkg__main">
          <div className="pkg__bar">
            <input
              className="dry-cost__input pkg__search"
              placeholder="Search the pricing library"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              aria-label="Search the pricing library"
            />
            {currentTab?.add ? (
              <button type="button" className="btn" disabled={!register} onClick={() => addRow(tab)}>
                <Plus size={16} /> Add {currentTab.label.toLowerCase()}
              </button>
            ) : null}
            {tab !== 'overview' && tab !== 'rates' ? (
              <button type="button" className="btn btn--ghost" onClick={verifyShown} disabled={!register}>
                Mark shown as checked
              </button>
            ) : null}
          </div>
          {notice && <p className="doc-page__note">{notice}</p>}
          <div className="pkg__body">
      {tab === 'overview' ? (
        <OverviewPanel
          sheetStats={sheetStats}
          registerStats={registerStats}
          sourcedCount={sourcedRates.length}
          sourcedUnpriced={sourcedRates.filter((row) => row.amount == null).length}
          source={register?.source ?? ''}
          currency={register?.currency ?? 'AED'}
          commercialsReviewedAt={commercials.commercialsReviewedAt}
          ratesReviewedAt={commercials.ratesReviewedAt}
          loading={!register}
        />
      ) : tab === 'rates' ? (
        <PricingSheet query={query} embedded />
      ) : !register ? (
        <div className="dry-cost__skeleton" aria-hidden="true">
          {Array.from({ length: 6 }, (_, index) => (
            <span key={index} />
          ))}
        </div>
      ) : tab === 'packages' ? (
        <PackageTable
          rows={packages}
          register={register}
          numberField={numberField}
          textField={textField}
          onChange={(id, patch) =>
            commit((current) =>
              current ? { ...current, packages: current.packages.map((row) => (row.id === id ? markRegisterEdited({ ...row, ...patch }) : row)) } : current,
            )
          }
          onRemove={(id) => commit((current) => (current ? { ...current, packages: current.packages.filter((row) => row.id !== id) } : current))}
        />
      ) : tab === 'materials' ? (
        <>
          <div className="pkg__switch" role="tablist" aria-label="Materials views">
            <button type="button" role="tab" aria-selected={materialsView === 'library'} className={materialsView === 'library' ? 'is-on' : undefined} onClick={() => setMaterialsView('library')}>
              Library rows
            </button>
            <button type="button" role="tab" aria-selected={materialsView === 'rates'} className={materialsView === 'rates' ? 'is-on' : undefined} onClick={() => setMaterialsView('rates')}>
              Rate-card rows
            </button>
          </div>
          {materialsView === 'library' ? (
            <>
              <LibraryTable
                rows={materials}
                register={register}
                numberField={numberField}
                textField={textField}
                onChange={(id, patch) =>
                  commit((current) =>
                    current
                      ? {
                          ...current,
                          library: current.library.map((row) => {
                            if (row.id !== id) return row
                            const next = markRegisterEdited({ ...row, ...patch })
                            if ('labourPerSqft' in patch) next.labourPerM2 = next.labourPerSqft == null ? null : Math.round(next.labourPerSqft * SQFT_PER_M2 * 10000) / 10000
                            return next
                          }),
                        }
                      : current,
                  )
                }
                onRemove={(id) => commit((current) => (current ? { ...current, library: current.library.filter((row) => row.id !== id) } : current))}
              />
              <SourcedRatesTable rows={sourcedMaterials} />
            </>
          ) : (
            <PricingSheet query={query} category="materials" defaultCategory="materials" embedded />
          )}
        </>
      ) : tab === 'fabrication' ? (
        <>
          <LabourTable
            rows={fabricationLabour}
            register={register}
            numberField={numberField}
            textField={textField}
            onChange={(id, patch) =>
              commit((current) =>
                current ? { ...current, labour: current.labour.map((row) => (row.id === id ? markRegisterEdited({ ...row, ...patch }) : row)) } : current,
              )
            }
            onRemove={(id) => commit((current) => (current ? { ...current, labour: current.labour.filter((row) => row.id !== id) } : current))}
          />
          <PricingSheet query={query} category="fabrication-labour" defaultCategory="fabrication-labour" embedded />
        </>
      ) : tab === 'installation' ? (
        <>
          <LabourTable
            rows={installationLabour}
            register={register}
            numberField={numberField}
            textField={textField}
            onChange={(id, patch) =>
              commit((current) => {
                if (!current) return current
                const inInstallation = (current.installation ?? []).some((row) => row.id === id)
                if (inInstallation) {
                  return { ...current, installation: (current.installation ?? []).map((row) => (row.id === id ? markRegisterEdited({ ...row, ...patch }) : row)) }
                }
                return { ...current, labour: current.labour.map((row) => (row.id === id ? markRegisterEdited({ ...row, ...patch }) : row)) }
              })
            }
            onRemove={(id) =>
              commit((current) =>
                current
                  ? {
                      ...current,
                      installation: (current.installation ?? []).filter((row) => row.id !== id),
                      labour: current.labour.filter((row) => row.id !== id),
                    }
                  : current,
              )
            }
          />
          <p className="pkg__hint">Project installation allowance: {missingAmount(commercials.installPerM2) ? 'Unpriced' : `${fmtAed(commercials.installPerM2, 2)} / m²`} · {commercials.ratesReviewedAt ? `site rates reviewed ${commercials.ratesReviewedAt}` : 'site rates provisional / unreviewed'}.</p>
          <PricingSheet query={query} category="installation" defaultCategory="installation" embedded />
        </>
      ) : tab === 'equipment' ? (
        <LibraryTable
          rows={equipment}
          register={register}
          numberField={numberField}
          textField={textField}
          empty="No equipment rates recorded. Add a row; leave the rate blank until a sourced figure is available."
          onChange={(id, patch) =>
            commit((current) =>
              current ? { ...current, equipment: (current.equipment ?? []).map((row) => (row.id === id ? markRegisterEdited({ ...row, ...patch }) : row)) } : current,
            )
          }
          onRemove={(id) => commit((current) => (current ? { ...current, equipment: (current.equipment ?? []).filter((row) => row.id !== id) } : current))}
        />
      ) : tab === 'logistics' ? (
        <>
          <LibraryTable
            rows={logistics}
            register={register}
            numberField={numberField}
            textField={textField}
            empty="No logistics rates recorded. Add a row; leave the rate blank until a sourced figure is available."
            onChange={(id, patch) =>
              commit((current) =>
                current ? { ...current, logistics: (current.logistics ?? []).map((row) => (row.id === id ? markRegisterEdited({ ...row, ...patch }) : row)) } : current,
              )
            }
            onRemove={(id) => commit((current) => (current ? { ...current, logistics: (current.logistics ?? []).filter((row) => row.id !== id) } : current))}
          />
          <p className="pkg__hint">
            Project logistics inputs: {commercials.m2PerContainer} m² per container · trailer {fmtAed(commercials.trailerPerContainer, 2)} · pallet {fmtAed(commercials.palletPerContainer, 2)}.
            These remain provisional until steel, site and logistics rates are reviewed.
          </p>
        </>
      ) : tab === 'subcontract' ? (
        <SubcontractTable
          rows={subcontract}
          register={register}
          numberField={numberField}
          textField={textField}
          onChange={(id, patch) =>
            commit((current) =>
              current ? { ...current, subcontract: current.subcontract.map((row) => (row.id === id ? markRegisterEdited({ ...row, ...patch }) : row)) } : current,
            )
          }
          onRemove={(id) => commit((current) => (current ? { ...current, subcontract: current.subcontract.filter((row) => row.id !== id) } : current))}
        />
      ) : tab === 'allowances' ? (
        <>
          <AllowancePanel commercials={commercials} />
          <LibraryTable
            rows={allowances}
            register={register}
            numberField={numberField}
            textField={textField}
            empty="No extra commercial allowance rows. Project percentages below stay provisional until reviewed in Settings."
            onChange={(id, patch) =>
              commit((current) =>
                current ? { ...current, allowances: (current.allowances ?? []).map((row) => (row.id === id ? markRegisterEdited({ ...row, ...patch }) : row)) } : current,
              )
            }
            onRemove={(id) => commit((current) => (current ? { ...current, allowances: (current.allowances ?? []).filter((row) => row.id !== id) } : current))}
          />
        </>
      ) : (
        <AssemblyTable
          rows={assemblies}
          register={register}
          numberField={numberField}
          textField={textField}
          onChange={(id, patch) =>
            commit((current) =>
              current ? { ...current, assemblies: current.assemblies.map((row) => (row.id === id ? markRegisterEdited({ ...row, ...patch }) : row)) } : current,
            )
          }
          onPart={(id, index, amountAed) =>
            commit((current) => {
              if (!current) return current
              return {
                ...current,
                assemblies: current.assemblies.map((row) => {
                  if (row.id !== id) return row
                  const parts = row.parts.map((part, partIndex) => (partIndex === index ? { ...part, amountAed } : part))
                  return markRegisterEdited({ ...row, parts, totalAed: assemblyTotal(parts) })
                }),
              }
            })
          }
          onRemove={(id) => commit((current) => (current ? { ...current, assemblies: current.assemblies.filter((row) => row.id !== id) } : current))}
        />
      )}
          </div>
        </div>
      </div>
    </div>
  )
}

function OverviewPanel({
  sheetStats,
  registerStats,
  sourcedCount,
  sourcedUnpriced,
  source,
  currency,
  commercialsReviewedAt,
  ratesReviewedAt,
  loading,
}: {
  sheetStats: ReturnType<typeof priceSheetOverview>
  registerStats: ReturnType<typeof registerOverview> | null
  sourcedCount: number
  sourcedUnpriced: number
  source: string
  currency: string
  commercialsReviewedAt?: string
  ratesReviewedAt?: string
  loading: boolean
}) {
  if (loading || !registerStats) {
    return (
      <div className="dry-cost__skeleton" aria-hidden="true">
        {Array.from({ length: 6 }, (_, index) => (
          <span key={index} />
        ))}
      </div>
    )
  }
  const cards = [
    { label: 'Rate-card rows', value: sheetStats.records },
    { label: 'Unpriced rate-card rows', value: sheetStats.unpriced },
    { label: 'Provisional / unreviewed rates', value: sheetStats.provisional },
    { label: 'Reviewed rate-card rows', value: sheetStats.verified },
    { label: 'Register rows', value: registerStats.records },
    { label: 'Unpriced register rows', value: registerStats.unpriced },
    { label: 'Provisional register rows', value: registerStats.provisional },
    { label: 'Reviewed register rows', value: registerStats.verified },
    { label: 'Sourced unreviewed rates', value: sourcedCount },
    { label: 'Sourced unpriced rows', value: sourcedUnpriced },
  ]
  return (
    <div className="pkg__overview">
      <p className="pkg__banner">
        Register source: {source || 'not stated'} · currency {currency}. Historical package figures are kept for compatibility and stay provisional.
        Offer readiness still depends on verified rates, reviewed commercials, takeoff checks and opening-area reconciliation.
      </p>
      <div className="pkg__stats">
        {cards.map((card) => (
          <article key={card.label} className="pkg__stat">
            <strong>{card.value}</strong>
            <span>{card.label}</span>
          </article>
        ))}
      </div>
      <ul className="pkg__notes">
        <li>Commercial method: {commercialsReviewedAt ? `reviewed ${commercialsReviewedAt}` : 'provisional / unreviewed'}.</li>
        <li>Steel, site and logistics rates: {ratesReviewedAt ? `reviewed ${ratesReviewedAt}` : 'never reviewed'}.</li>
        <li>Search finds a row by description, unit, source, scope or category. Trace a used rate from the BOQ through the rate-card version.</li>
        <li>Sourced Logikal figures stay unreviewed until an estimator checks them. They are not copied into the live rate card.</li>
      </ul>
    </div>
  )
}

function AllowancePanel({ commercials }: { commercials: ReturnType<typeof useAppStore.getState>['projectContext']['commercials'] }) {
  const rows = [
    ['Overhead', `${commercials.overheadPct}%`],
    ['Margin', `${commercials.marginPct}% of selling price`],
    ['Finance', `${commercials.financePct}%`],
    ['Contingency', `${commercials.contingencyPct}%`],
    ['Design', `${commercials.designPct}%`],
    ['Commission', `${commercials.commissionPct}% of selling price`],
    ['Customs', `${commercials.customsPct}%`],
    ['Preliminaries', commercials.prelimsLumpSum > 0 ? fmtAed(commercials.prelimsLumpSum, 2) : `${commercials.prelimsPct}%`],
    ['Installation', `${fmtAed(commercials.installPerM2, 2)} / m²`],
    ['Logistics trailer', fmtAed(commercials.trailerPerContainer, 2)],
    ['Logistics pallet', fmtAed(commercials.palletPerContainer, 2)],
  ]
  return (
    <div className="pkg__allowances">
      <p className="pkg__banner">
        Project commercial allowances are shown for traceability. They are provisional until reviewed in Settings.
        {commercials.assumptionNote ? ` ${commercials.assumptionNote}` : ''}
      </p>
      <div className="dry-cost__scroll pkg__scroll">
        <table className="summary__table dry-cost__table os-data-table">
          <thead>
            <tr>
              <th>Allowance</th>
              <th>Value</th>
              <th>Status</th>
            </tr>
          </thead>
          <tbody>
            {rows.map(([label, value]) => (
              <tr key={label}>
                <td>{label}</td>
                <td className="num">{value}</td>
                <td>{commercials.commercialsReviewedAt ? `Reviewed ${commercials.commercialsReviewedAt}` : 'Provisional / unreviewed'}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  )
}

function PackageTable({
  rows,
  register,
  numberField,
  textField,
  onChange,
  onRemove,
}: {
  rows: WorkPackage[]
  register: PackageRegister
  numberField: (key: string, value: number | null, onCommit: (next: number | null) => void) => ReactNode
  textField: (value: string, onCommit: (next: string) => void, wide?: boolean) => ReactNode
  onChange: (id: string, patch: Partial<WorkPackage>) => void
  onRemove: (id: string) => void
}) {
  return (
    <div className="dry-cost__scroll pkg__scroll">
      <table className="summary__table dry-cost__table os-data-table">
        <thead>
          <tr>
            <th>Code</th>
            <th>Package</th>
            <th>Description</th>
            <th>Unit</th>
            <th className="num">Cost</th>
            <th className="num">Offer</th>
            <th>Currency</th>
            <th>Source / date</th>
            <th>Status</th>
            <th />
          </tr>
        </thead>
        <tbody>
          {rows.map((row) => {
            const trace = packageTrace(row, register)
            return (
              <tr key={row.id}>
                <td className="os-data-table__id">{textField(row.code, (code) => onChange(row.id, { code }))}</td>
                <td>{textField(row.name, (name) => onChange(row.id, { name }), true)}</td>
                <td>{textField(row.description, (description) => onChange(row.id, { description }), true)}</td>
                <td className="os-data-table__center">{textField(row.unit, (unit) => onChange(row.id, { unit }))}</td>
                <td className="num">{numberField(`${row.id}:cost`, row.costAed, (costAed) => onChange(row.id, { costAed }))}</td>
                <td className="num">{numberField(`${row.id}:offer`, row.offerAed, (offerAed) => onChange(row.id, { offerAed }))}</td>
                <td>{textField(row.currency || register.currency, (currency) => onChange(row.id, { currency }))}</td>
                <td>
                  {textField(row.source || '', (source) => onChange(row.id, { source }))}
                  {textField(row.rateDate || '', (rateDate) => onChange(row.id, { rateDate }))}
                </td>
                <td><span className={`pricing__status pricing__status--${trace.status === 'verified' ? 'current' : 'unreviewed'}`}>{statusLabel(trace.status, trace.rateDate)}</span></td>
                <td><button type="button" className="dry-cost__remove" onClick={() => onRemove(row.id)}>Remove</button></td>
              </tr>
            )
          })}
        </tbody>
      </table>
    </div>
  )
}

function SourcedRatesTable({ rows }: { rows: SourcedRate[] }) {
  return (
    <div className="pkg__sourced">
      <div className="pkg__sourced-head">
        <h2>Sourced, unreviewed</h2>
        <p>Extracted from a sampled Logikal material analysis. These figures are not verified and are not written into the live rate card.</p>
      </div>
      <div className="pkg__cards" aria-label="Sourced unreviewed rates">
        {rows.map((row) => (
          <article key={row.id} className="pkg__card">
            <header>
              <strong>{row.code || '—'}</strong>
              <span className="pricing__status pricing__status--unreviewed">Unreviewed</span>
            </header>
            <p>{row.description}</p>
            <dl>
              <div><dt>Unit</dt><dd>{row.unit}</dd></div>
              <div><dt>Rate</dt><dd>{row.amount == null ? 'Unpriced' : row.amount}</dd></div>
            </dl>
            <details className="pkg__trace">
              <summary>Source</summary>
              <div className="pkg__trace-grid">
                <span>{row.currency}</span>
                <span>{row.sourceDocument} · p.{row.sourcePage} · {row.sourceDate}</span>
                <span>{row.notes}</span>
              </div>
            </details>
          </article>
        ))}
        {rows.length === 0 ? <p className="pricing__empty">No sourced rates match this filter.</p> : null}
      </div>
      <div className="dry-cost__scroll pkg__scroll">
        <table className="summary__table dry-cost__table os-data-table pkg__sourced-table">
          <thead>
            <tr>
              <th>Code</th>
              <th>Description</th>
              <th>Unit</th>
              <th className="num">Rate</th>
              <th>Status</th>
              <th>Trace</th>
            </tr>
          </thead>
          <tbody>
            {rows.map((row) => (
              <tr key={row.id}>
                <td className="os-data-table__id">{row.code || '—'}</td>
                <td>{row.description}</td>
                <td className="os-data-table__center">{row.unit}</td>
                <td className="num">{row.amount == null ? 'Unpriced' : row.amount}</td>
                <td><span className="pricing__status pricing__status--unreviewed">Unreviewed</span></td>
                <td className="pkg__trace">
                  <details>
                    <summary>Source</summary>
                    <div className="pkg__trace-grid">
                      <span>{row.currency}</span>
                      <span>{row.sourceDocument} · p.{row.sourcePage} · {row.sourceDate}</span>
                      <span>{row.notes}</span>
                    </div>
                  </details>
                </td>
              </tr>
            ))}
            {rows.length === 0 ? (
              <tr>
                <td colSpan={6} className="pricing__empty">No sourced rates match this filter.</td>
              </tr>
            ) : null}
          </tbody>
        </table>
      </div>
    </div>
  )
}

function LibraryTable({
  rows,
  register,
  numberField,
  textField,
  empty,
  onChange,
  onRemove,
}: {
  rows: LibraryItem[]
  register: PackageRegister
  numberField: (key: string, value: number | null, onCommit: (next: number | null) => void) => ReactNode
  textField: (value: string, onCommit: (next: string) => void, wide?: boolean) => ReactNode
  empty?: string
  onChange: (id: string, patch: Partial<LibraryItem>) => void
  onRemove: (id: string) => void
}) {
  let group = ''
  return (
    <>
    <div className="pkg__cards" aria-label="Library rates">
      {rows.map((row) => {
        const trace = registerTrace({ unit: row.unit, currency: row.currency, scope: row.scope, source: row.source, rateDate: row.rateDate, status: row.status, amount: row.rateAed }, register.source, register.currency)
        return (
          <article key={row.id} className="pkg__card">
            <header>
              <strong>{row.group || 'Ungrouped'}</strong>
              <span className={`pricing__status pricing__status--${trace.status === 'verified' ? 'current' : 'unreviewed'}`}>{statusLabel(trace.status, trace.rateDate)}</span>
            </header>
            <label>Description{textField(row.description, (description) => onChange(row.id, { description }), true)}</label>
            <div className="pkg__card-grid">
              <label>Group{textField(row.group, (groupName) => onChange(row.id, { group: groupName }))}</label>
              <label>Unit{textField(row.unit, (unit) => onChange(row.id, { unit }))}</label>
              <label>Rate{numberField(`${row.id}:rate-card`, row.rateAed, (rateAed) => onChange(row.id, { rateAed }))}</label>
            </div>
            <details className="pkg__trace">
              <summary>Trace</summary>
              <div className="pkg__trace-grid">
                <label>Labour / sqft{numberField(`${row.id}:lab-card`, row.labourPerSqft, (labourPerSqft) => onChange(row.id, { labourPerSqft }))}</label>
                <label>Labour / m²<span>{row.labourPerM2 == null ? '—' : fmtAed(row.labourPerM2, 2)}</span></label>
                <label>Currency{textField(row.currency || register.currency, (currency) => onChange(row.id, { currency }))}</label>
                <label>Scope{textField(row.scope || '', (scope) => onChange(row.id, { scope }), true)}</label>
                <label>Source{textField(row.source || '', (source) => onChange(row.id, { source }))}</label>
                <label>Date{textField(row.rateDate || '', (rateDate) => onChange(row.id, { rateDate }))}</label>
                <label>Notes{textField(row.notes, (notes) => onChange(row.id, { notes }), true)}</label>
                <button type="button" className="dry-cost__remove" onClick={() => onRemove(row.id)}>Remove</button>
              </div>
            </details>
          </article>
        )
      })}
      {rows.length === 0 ? <p className="pricing__empty">{empty || 'No rates match this filter.'}</p> : null}
    </div>
    <div className="dry-cost__scroll pkg__scroll">
      <table className="summary__table dry-cost__table pkg__library os-data-table">
        <thead>
          <tr>
            <th>Group</th>
            <th>Description</th>
            <th>Unit</th>
            <th className="num">Rate</th>
            <th>Status</th>
            <th>Trace</th>
          </tr>
        </thead>
        <tbody>
          {rows.map((row) => {
            const heading = row.group !== group
            group = row.group
            const trace = registerTrace({ unit: row.unit, currency: row.currency, scope: row.scope, source: row.source, rateDate: row.rateDate, status: row.status, amount: row.rateAed }, register.source, register.currency)
            return (
              <tr key={row.id} className={heading ? 'is-group-start' : undefined}>
                <td className="os-data-table__id">{textField(row.group, (groupName) => onChange(row.id, { group: groupName }))}</td>
                <td>{textField(row.description, (description) => onChange(row.id, { description }), true)}</td>
                <td className="os-data-table__center">{textField(row.unit, (unit) => onChange(row.id, { unit }))}</td>
                <td className="num">{numberField(`${row.id}:rate`, row.rateAed, (rateAed) => onChange(row.id, { rateAed }))}</td>
                <td><span className={`pricing__status pricing__status--${trace.status === 'verified' ? 'current' : 'unreviewed'}`}>{statusLabel(trace.status, trace.rateDate)}</span></td>
                <td className="pkg__trace">
                  <details>
                    <summary>Trace</summary>
                    <div className="pkg__trace-grid">
                      <label>Labour / sqft{numberField(`${row.id}:lab`, row.labourPerSqft, (labourPerSqft) => onChange(row.id, { labourPerSqft }))}</label>
                      <label>Labour / m²<span>{row.labourPerM2 == null ? '—' : fmtAed(row.labourPerM2, 2)}</span></label>
                      <label>Currency{textField(row.currency || register.currency, (currency) => onChange(row.id, { currency }))}</label>
                      <label>Scope{textField(row.scope || '', (scope) => onChange(row.id, { scope }), true)}</label>
                      <label>Source{textField(row.source || '', (source) => onChange(row.id, { source }))}</label>
                      <label>Date{textField(row.rateDate || '', (rateDate) => onChange(row.id, { rateDate }))}</label>
                      <label>Notes{textField(row.notes, (notes) => onChange(row.id, { notes }), true)}</label>
                      <button type="button" className="dry-cost__remove" onClick={() => onRemove(row.id)}>Remove</button>
                    </div>
                  </details>
                </td>
              </tr>
            )
          })}
          {rows.length === 0 ? (
            <tr>
              <td colSpan={6} className="pricing__empty">{empty || 'No rates match this filter.'}</td>
            </tr>
          ) : null}
        </tbody>
      </table>
    </div>
    </>
  )
}

function LabourTable({
  rows,
  register,
  numberField,
  textField,
  onChange,
  onRemove,
}: {
  rows: LabourRate[]
  register: PackageRegister
  numberField: (key: string, value: number | null, onCommit: (next: number | null) => void) => ReactNode
  textField: (value: string, onCommit: (next: string) => void, wide?: boolean) => ReactNode
  onChange: (id: string, patch: Partial<LabourRate>) => void
  onRemove: (id: string) => void
}) {
  return (
    <div className="dry-cost__scroll pkg__scroll">
      <table className="summary__table dry-cost__table os-data-table">
        <thead>
          <tr>
            <th>Description</th>
            <th>Unit</th>
            <th className="num">Rate</th>
            <th className="num">AED / m²</th>
            <th>Basis / scope</th>
            <th>Source / date</th>
            <th>Status</th>
            <th />
          </tr>
        </thead>
        <tbody>
          {rows.map((row) => {
            const trace = registerTrace({ unit: row.unit, currency: row.currency, scope: row.scope || row.basis, source: row.source, rateDate: row.rateDate, status: row.status, amount: row.rateAed }, register.source, register.currency)
            return (
              <tr key={row.id}>
                <td>{textField(row.description, (description) => onChange(row.id, { description }), true)}</td>
                <td className="os-data-table__center">{textField(row.unit, (unit) => onChange(row.id, { unit }))}</td>
                <td className="num">{numberField(`${row.id}:rate`, row.rateAed, (rateAed) => onChange(row.id, { rateAed }))}</td>
                <td className="num">{row.perM2 == null ? '' : fmtAed(row.perM2, 2)}</td>
                <td>{textField(row.basis, (basis) => onChange(row.id, { basis, scope: basis }), true)}</td>
                <td>
                  {textField(row.source || '', (source) => onChange(row.id, { source }))}
                  {textField(row.rateDate || '', (rateDate) => onChange(row.id, { rateDate }))}
                </td>
                <td><span className={`pricing__status pricing__status--${trace.status === 'verified' ? 'current' : 'unreviewed'}`}>{statusLabel(trace.status, trace.rateDate)}</span></td>
                <td><button type="button" className="dry-cost__remove" onClick={() => onRemove(row.id)}>Remove</button></td>
              </tr>
            )
          })}
          {rows.length === 0 ? (
            <tr>
              <td colSpan={8} className="pricing__empty">No labour rates match this filter.</td>
            </tr>
          ) : null}
        </tbody>
      </table>
    </div>
  )
}

function SubcontractTable({
  rows,
  register,
  numberField,
  textField,
  onChange,
  onRemove,
}: {
  rows: SubcontractRate[]
  register: PackageRegister
  numberField: (key: string, value: number | null, onCommit: (next: number | null) => void) => ReactNode
  textField: (value: string, onCommit: (next: string) => void, wide?: boolean) => ReactNode
  onChange: (id: string, patch: Partial<SubcontractRate>) => void
  onRemove: (id: string) => void
}) {
  return (
    <div className="dry-cost__scroll pkg__scroll">
      <table className="summary__table dry-cost__table os-data-table">
        <thead>
          <tr>
            <th>Trade</th>
            <th>Description</th>
            <th>Unit</th>
            <th className="num">Qty</th>
            <th className="num">Rate</th>
            <th className="num">Amount</th>
            <th>Basis / scope</th>
            <th>Source / date</th>
            <th>Status</th>
            <th />
          </tr>
        </thead>
        <tbody>
          {rows.map((row) => {
            const amount = row.qty != null && row.rateAed != null ? Math.round(row.qty * row.rateAed * 100) / 100 : null
            const trace = registerTrace({ unit: row.unit, currency: row.currency, scope: row.scope || row.basis, source: row.source, rateDate: row.rateDate, status: row.status, amount: row.rateAed }, register.source, register.currency)
            return (
              <tr key={row.id}>
                <td className="os-data-table__id">{textField(row.trade, (trade) => onChange(row.id, { trade }))}</td>
                <td>{textField(row.description, (description) => onChange(row.id, { description }), true)}</td>
                <td className="os-data-table__center">{textField(displaySubcontractUnit(row.unit), (unit) => onChange(row.id, { unit: storeSubcontractUnit(unit) }))}</td>
                <td className="num">{numberField(`${row.id}:qty`, row.qty, (qty) => onChange(row.id, { qty }))}</td>
                <td className="num">{numberField(`${row.id}:rate`, row.rateAed, (rateAed) => onChange(row.id, { rateAed }))}</td>
                <td className="num">{amount == null ? 'Unpriced' : fmtAed(amount, 2)}</td>
                <td>{textField(row.basis, (basis) => onChange(row.id, { basis, scope: basis }), true)}</td>
                <td>
                  {textField(row.source || '', (source) => onChange(row.id, { source }))}
                  {textField(row.rateDate || '', (rateDate) => onChange(row.id, { rateDate }))}
                </td>
                <td><span className={`pricing__status pricing__status--${trace.status === 'verified' ? 'current' : 'unreviewed'}`}>{statusLabel(trace.status, trace.rateDate)}</span></td>
                <td><button type="button" className="dry-cost__remove" onClick={() => onRemove(row.id)}>Remove</button></td>
              </tr>
            )
          })}
        </tbody>
      </table>
    </div>
  )
}

function AssemblyTable({
  rows,
  register,
  numberField,
  textField,
  onChange,
  onPart,
  onRemove,
}: {
  rows: Assembly[]
  register: PackageRegister
  numberField: (key: string, value: number | null, onCommit: (next: number | null) => void) => ReactNode
  textField: (value: string, onCommit: (next: string) => void, wide?: boolean) => ReactNode
  onChange: (id: string, patch: Partial<Assembly>) => void
  onPart: (id: string, index: number, amountAed: number | null) => void
  onRemove: (id: string) => void
}) {
  const partNames = rows[0]?.parts.map((part) => part.name) ?? []
  return (
    <div className="dry-cost__scroll pkg__scroll">
      <table className="summary__table dry-cost__table pkg__assemblies os-data-table">
        <thead>
          <tr>
            <th>Code</th>
            <th>Description</th>
            <th>System</th>
            <th className="num">W</th>
            <th className="num">H</th>
            <th className="num">m²</th>
            <th className="num">Qty</th>
            {partNames.map((name) => (
              <th key={name} className="num">{name}</th>
            ))}
            <th className="num">Total</th>
            <th>Status</th>
            <th />
          </tr>
        </thead>
        <tbody>
          {rows.map((row) => {
            const total = assemblyTotal(row.parts)
            const trace = registerTrace({ unit: row.unit, currency: row.currency, scope: row.scope || row.system, source: row.source, rateDate: row.rateDate, status: row.status, amount: total }, register.source, register.currency)
            return (
              <tr key={row.id}>
                <td className="os-data-table__id">{textField(row.code, (code) => onChange(row.id, { code }))}</td>
                <td>{textField(row.description, (description) => onChange(row.id, { description }), true)}</td>
                <td>{textField(row.system, (system) => onChange(row.id, { system }))}</td>
                <td className="num">{numberField(`${row.id}:w`, row.widthMm, (widthMm) => onChange(row.id, { widthMm }))}</td>
                <td className="num">{numberField(`${row.id}:h`, row.heightMm, (heightMm) => onChange(row.id, { heightMm }))}</td>
                <td className="num">{numberField(`${row.id}:a`, row.areaM2, (areaM2) => onChange(row.id, { areaM2 }))}</td>
                <td className="num">{numberField(`${row.id}:q`, row.qty, (qty) => onChange(row.id, { qty }))}</td>
                {row.parts.map((part, index) => (
                  <td key={part.name} className="num">{numberField(`${row.id}:p${index}`, part.amountAed, (amountAed) => onPart(row.id, index, amountAed))}</td>
                ))}
                <td className="num">{total == null ? 'Unpriced' : fmtAed(total, 2)}</td>
                <td><span className={`pricing__status pricing__status--${trace.status === 'verified' ? 'current' : 'unreviewed'}`}>{statusLabel(trace.status, trace.rateDate)}</span></td>
                <td><button type="button" className="dry-cost__remove" onClick={() => onRemove(row.id)}>Remove</button></td>
              </tr>
            )
          })}
        </tbody>
      </table>
    </div>
  )
}
