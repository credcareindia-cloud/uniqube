import { lazy, Suspense, useEffect, useMemo, useRef, useState, type ComponentType } from 'react'
import { Link, useSearchParams } from 'react-router-dom'
import {
  AppWindow, ArrowLeft, Box, Columns2, DoorOpen, Download, FileText, FolderOpen, FolderPlus, Loader2, MessageSquarePlus, Minus, MousePointer2, Redo2, RectangleHorizontal, Ruler, Spline, Square, SquareDashed, Trash2, Triangle, Undo2,
} from 'lucide-react'
import { cn } from '@/lib/utils'
import { useRBAC } from '@/contexts/RBACContext'
import { Dialog, DialogContent, DialogDescription, DialogTitle } from '@/components/ui/dialog'
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from '@/components/ui/dropdown-menu'
import { PRODUCTS, productById, type ProductId } from '@/products'
import type { GeometryEngine } from '@thatopen/fragments'
import { askKey, DesignChat } from './ai/DesignChat'
import { buildSystemOf, createProject, downloadDesign, downloadFragments, downloadIfc, type CreatedProject } from './export'
import { loadEngine } from './geometry'
import { FOCUS, Inspector } from './Inspector'
import { exampleDesign, marksOf, newDesign, newId, readDesign, type Design } from './model'
import { ModelView, type Show } from './ModelView'
import { PlanView } from './PlanView'
import { deleteDesign, listDesigns, openDesign, saveDesign } from './store'
import { TOOLS, useEditor, type Tool } from './useEditor'

const ImportDialog = lazy(() => import('./pdf/ImportDialog').then((module) => ({ default: module.ImportDialog })))

const PRIMARY = cn('uq-btn inline-flex h-9 items-center justify-center gap-1.5 rounded-lg px-3.5 text-[13px] font-semibold disabled:opacity-50', FOCUS)
const SECONDARY = cn('inline-flex h-9 items-center justify-center gap-1.5 rounded-lg border border-black/15 bg-white px-3 text-[13px] font-semibold text-[var(--uq-ink)] hover:bg-[#f4f5f8] disabled:opacity-40 disabled:hover:bg-white', FOCUS)
const INPUT = cn('h-10 w-full rounded-lg border border-black/20 bg-white px-3 text-sm text-[var(--uq-ink)]', FOCUS)

const TOOL_ICONS: Record<Tool, ComponentType<{ className?: string }>> = {
  select: MousePointer2, wall: Spline, room: Square, door: DoorOpen, window: AppWindow, slab: RectangleHorizontal, roof: Triangle, column: SquareDashed, beam: Minus, measure: Ruler,
}

export default function DesigningPage() {
  const [params, setParams] = useSearchParams()
  const id = params.get('design')
  const design = useMemo(() => (id ? openDesign(id) : null), [id])
  const open = (next: Design) => {
    saveDesign(next)
    setParams({ design: next.id })
  }
  if (design) return <Workspace key={design.id} initial={design} onClose={() => setParams({})} />
  return <StartScreen missing={Boolean(id)} onOpen={open} />
}

/* ---------- start ---------- */

function StartScreen({ missing, onOpen }: { missing: boolean; onOpen: (design: Design) => void }) {
  const [rows, setRows] = useState(listDesigns)
  const [name, setName] = useState('')
  const [product, setProduct] = useState<ProductId>('lgs')
  const [error, setError] = useState(missing ? 'That design is not saved in this browser. Open its design file instead.' : '')
  const [removing, setRemoving] = useState<string | null>(null)
  const file = useRef<HTMLInputElement>(null)
  const [ask, setAsk] = useState('')
  const [pdf, setPdf] = useState<File | null>(null)
  const pdfInput = useRef<HTMLInputElement>(null)

  const openFile = async (chosen: File | undefined) => {
    if (!chosen) return
    let design: Design | null = null
    try {
      design = readDesign(JSON.parse(await chosen.text()))
    } catch {
      design = null
    }
    if (!design) {
      setError(`${chosen.name} is not a UNIQUBE design file.`)
      return
    }
    // Never write over a design that is already here.
    onOpen(openDesign(design.id) ? { ...design, id: newId(), name: `${design.name} (copy)`, updatedAt: Date.now() } : design)
  }

  return (
    <div className="mx-auto max-w-[1080px] px-2 py-4">
      <h1 className="text-xl font-semibold text-[var(--uq-ink)]">Designing</h1>
      <p className="mt-1 max-w-[62ch] text-sm text-[var(--uq-muted)]">Describe a building to UniQube AI, open a PDF drawing, or draw it yourself. See it in 3D as you go, then turn it into a project.</p>
      {error && <p role="alert" className="mt-4 rounded-lg bg-red-50 px-3 py-2 text-[13.5px] text-red-800">{error}</p>}

      <div className="mt-6 grid gap-8 lg:grid-cols-[340px_minmax(0,1fr)]">
        <form
          className="space-y-4 self-start rounded-2xl border border-black/10 p-5"
          onSubmit={(event) => {
            event.preventDefault()
            const design = newDesign(name.trim() || 'Untitled design', product)
            if (ask.trim()) sessionStorage.setItem(askKey(design.id), ask.trim())
            onOpen(design)
          }}
        >
          <h2 className="text-base font-semibold text-[var(--uq-ink)]">New design</h2>
          <div>
            <label htmlFor="design-name" className="mb-1 block text-[13px] text-[var(--uq-muted)]">Name</label>
            <input id="design-name" value={name} maxLength={120} onChange={(event) => setName(event.target.value)} placeholder="Untitled design" className={INPUT} />
          </div>
          <div>
            <label htmlFor="design-product" className="mb-1 block text-[13px] text-[var(--uq-muted)]">Product</label>
            <select id="design-product" value={product} onChange={(event) => setProduct(event.target.value as ProductId)} className={INPUT}>
              {PRODUCTS.map((row) => <option key={row.id} value={row.id}>{row.title}</option>)}
            </select>
          </div>
          <div>
            <label htmlFor="design-ask" className="mb-1 block text-[13px] text-[var(--uq-muted)]">What should UniQube AI build? (optional)</label>
            <textarea id="design-ask" value={ask} rows={3} maxLength={4000} onChange={(event) => setAsk(event.target.value)} placeholder="Two-bedroom apartment of about 90 m² with an open kitchen" className={cn(INPUT, 'h-auto resize-y py-2 leading-snug')} />
          </div>
          <button type="submit" className={cn(PRIMARY, 'h-10 w-full text-sm')}>{ask.trim() ? 'Start with UniQube AI' : 'Start drawing'}</button>
          <button type="button" className={cn(SECONDARY, 'h-10 w-full text-sm')} onClick={() => pdfInput.current?.click()}><FileText className="h-4 w-4" />Model from a PDF drawing</button>
          <input
            ref={pdfInput}
            type="file"
            accept=".pdf,application/pdf"
            className="hidden"
            aria-label="PDF drawing"
            onChange={(event) => {
              setPdf(event.target.files?.[0] ?? null)
              event.target.value = ''
            }}
          />
          <div className="flex gap-2 border-t border-black/10 pt-4">
            <button type="button" className={cn(SECONDARY, 'flex-1 px-2')} onClick={() => onOpen(exampleDesign())}><Box className="h-4 w-4" />Open example</button>
            <button type="button" className={cn(SECONDARY, 'flex-1 px-2')} onClick={() => file.current?.click()}><FolderOpen className="h-4 w-4" />Open file</button>
            <input
              ref={file}
              type="file"
              accept=".json,application/json"
              className="hidden"
              aria-label="Design file"
              onChange={(event) => {
                void openFile(event.target.files?.[0])
                event.target.value = ''
              }}
            />
          </div>
        </form>

        <section aria-label="Saved designs">
          <h2 className="text-base font-semibold text-[var(--uq-ink)]">Saved designs</h2>
          <p className="mt-0.5 text-[13px] text-[var(--uq-muted)]">Saved in this browser only. Download the design file to move one to another computer.</p>
          {rows.length === 0 ? (
            <p className="mt-4 rounded-xl bg-[#f4f5f8] px-4 py-6 text-[13.5px] text-[var(--uq-muted)]">Nothing saved yet. Start a new design, or open the example to try the tools.</p>
          ) : (
            <ul className="mt-3 divide-y divide-black/10 border-y border-black/10">
              {rows.map((row) => (
                <li key={row.id} className="flex items-center gap-3 py-1">
                  <button
                    type="button"
                    onClick={() => {
                      const design = openDesign(row.id)
                      if (design) onOpen(design)
                    }}
                    className={cn('min-w-0 flex-1 rounded-lg px-2 py-2.5 text-left hover:bg-[#f4f5f8]', FOCUS)}
                  >
                    <span className="block truncate text-sm font-semibold text-[var(--uq-ink)]">{row.name}</span>
                    <span className="block text-[12.5px] text-[var(--uq-muted)]">
                      {productById(row.product)?.title}, {row.items} {row.items === 1 ? 'element' : 'elements'}, {row.levels} {row.levels === 1 ? 'level' : 'levels'}. Changed {new Date(row.updatedAt).toLocaleString('en-GB', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' })}
                    </span>
                  </button>
                  {removing === row.id ? (
                    <span className="flex shrink-0 gap-1.5">
                      <button
                        type="button"
                        className={cn(SECONDARY, 'text-red-700')}
                        onClick={() => {
                          deleteDesign(row.id)
                          setRows(listDesigns())
                          setRemoving(null)
                        }}
                      >
                        Delete
                      </button>
                      <button type="button" className={SECONDARY} onClick={() => setRemoving(null)}>Keep</button>
                    </span>
                  ) : (
                    <button type="button" aria-label={`Delete ${row.name}`} title="Delete" className={cn('inline-flex h-9 w-9 shrink-0 items-center justify-center rounded-lg text-[var(--uq-muted)] hover:bg-[#f4f5f8]', FOCUS)} onClick={() => setRemoving(row.id)}>
                      <Trash2 className="h-4 w-4" />
                    </button>
                  )}
                </li>
              ))}
            </ul>
          )}
        </section>
      </div>
      {pdf && (
        <Suspense fallback={null}>
          <ImportDialog
            file={pdf}
            product={product}
            onClose={() => setPdf(null)}
            onDone={({ design, ask: check }) => {
              if (check) sessionStorage.setItem(askKey(design.id), check)
              onOpen(name.trim() ? { ...design, name: name.trim() } : design)
            }}
          />
        </Suspense>
      )}
    </div>
  )
}

/* ---------- editor ---------- */

type Layout = 'plan' | 'both' | 'model'

function Workspace({ initial, onClose }: { initial: Design; onClose: () => void }) {
  const { hasPermission } = useRBAC()
  const editor = useEditor(initial)
  const { saved, tool, commit } = editor
  const [layout, setLayout] = useState<Layout>('both')
  const [show, setShow] = useState<Show>({ framing: false, roofs: true, onlyLevel: false })
  const [dimensions, setDimensions] = useState(true)
  const [engine, setEngine] = useState<GeometryEngine | null>(null)
  const [failure, setFailure] = useState('')
  const [stored, setStored] = useState<'saved' | 'saving' | 'full'>('saved')
  const [creating, setCreating] = useState(false)
  const [busy, setBusy] = useState(false)
  const [name, setName] = useState(initial.name)
  useEffect(() => setName(saved.name), [saved.name])
  const [side, setSide] = useState<'ai' | 'properties'>('ai')
  const [attached, setAttached] = useState<string[]>([])
  const [underlay, setUnderlay] = useState(true)
  const [pdf, setPdf] = useState<File | null>(null)
  const pdfInput = useRef<HTMLInputElement>(null)
  const sheet = saved.drawings?.find((row) => row.level === editor.level)
  // A drawing tool has its sizes in Properties.
  useEffect(() => {
    if (tool !== 'select') setSide('properties')
  }, [tool])

  useEffect(() => {
    let live = true
    loadEngine().then((value) => live && setEngine(value), (error) => {
      console.error('Geometry engine failed to load', error)
      if (live) setFailure('The 3D engine did not load. You can keep drawing in the plan. Reload the page to try again.')
    })
    return () => {
      live = false
    }
  }, [])

  // Save shortly after each change, and at once when leaving.
  const latest = useRef(saved)
  const dirty = useRef(false)
  useEffect(() => {
    if (latest.current === saved) return
    latest.current = saved
    dirty.current = true
    setStored('saving')
    const timer = window.setTimeout(() => {
      dirty.current = false
      setStored(saveDesign(saved) ? 'saved' : 'full')
    }, 400)
    return () => window.clearTimeout(timer)
  }, [saved])
  useEffect(() => {
    const flush = () => {
      if (dirty.current) saveDesign(latest.current)
    }
    window.addEventListener('pagehide', flush)
    return () => {
      window.removeEventListener('pagehide', flush)
      flush()
    }
  }, [])

  const row = TOOLS.find((entry) => entry.id === tool)!
  const drawing = editor.points.length > 0
  const empty = saved.items.length === 0
  const rename = () => {
    const next = name.trim()
    if (!next) setName(saved.name)
    else if (next !== saved.name) commit((now) => ({ ...now, name: next }))
  }

  return (
    <div className="flex min-h-full flex-col gap-3 bg-white lg:h-full">
      <header className="flex flex-wrap items-center gap-x-3 gap-y-2">
        <button type="button" onClick={onClose} aria-label="All designs" title="All designs" className={cn(SECONDARY, 'w-9 px-0')}><ArrowLeft className="h-4 w-4" /></button>
        <input
          aria-label="Design name"
          value={name}
          maxLength={120}
          onChange={(event) => setName(event.target.value)}
          onBlur={rename}
          onKeyDown={(event) => event.key === 'Enter' && event.currentTarget.blur()}
          className={cn('h-9 w-[260px] min-w-0 rounded-lg border border-transparent bg-transparent px-2 text-lg font-semibold text-[var(--uq-ink)] hover:border-black/15', FOCUS)}
        />
        <span role="status" className={cn('text-[12.5px]', stored === 'full' ? 'font-semibold text-red-700' : 'text-[var(--uq-muted)]')}>
          {stored === 'saved' ? 'Saved in this browser' : stored === 'saving' ? 'Saving' : 'Browser storage is full. Download the design file.'}
        </span>
        <div className="ml-auto flex flex-wrap items-center gap-2">
          <button type="button" className={cn(SECONDARY, 'w-9 px-0')} disabled={!editor.canUndo} onClick={editor.undo} aria-label="Undo" title="Undo (Ctrl+Z)"><Undo2 className="h-4 w-4" /></button>
          <button type="button" className={cn(SECONDARY, 'w-9 px-0')} disabled={!editor.canRedo} onClick={editor.redo} aria-label="Redo" title="Redo (Ctrl+Y)"><Redo2 className="h-4 w-4" /></button>
          <div role="group" aria-label="View" className="flex gap-1 rounded-xl bg-[#eef0f4] p-1">
            {([['plan', 'Plan', Square], ['both', 'Both', Columns2], ['model', '3D', Box]] as const).map(([id, label, Icon]) => (
              <button key={id} type="button" aria-pressed={layout === id} onClick={() => setLayout(id)} className={cn('inline-flex h-7 items-center gap-1.5 rounded-lg px-2.5 text-[13px] font-semibold', layout === id ? 'bg-[var(--uq-ink)] text-white' : 'text-[var(--uq-ink)] hover:bg-white', FOCUS)}>
                <Icon className="h-3.5 w-3.5" />{label}
              </button>
            ))}
          </div>
          <button type="button" className={SECONDARY} onClick={() => pdfInput.current?.click()}><FileText className="h-4 w-4" />Open PDF</button>
          <DropdownMenu>
            <DropdownMenuTrigger asChild>
              <button type="button" className={SECONDARY} disabled={busy}>{busy ? <Loader2 className="h-4 w-4 animate-spin" /> : <Download className="h-4 w-4" />}Download</button>
            </DropdownMenuTrigger>
            <DropdownMenuContent align="end" className="w-[290px]">
              <DropdownMenuItem disabled={empty} onSelect={() => downloadIfc(saved)}><MenuText title="IFC" note="For Revit, Tekla and other BIM software" /></DropdownMenuItem>
              <DropdownMenuItem
                disabled={empty}
                onSelect={() => {
                  setBusy(true)
                  downloadFragments(saved)
                    .catch((error) => {
                      console.error('Fragments export failed', error)
                      setFailure('The Fragments file could not be made. Try the IFC download.')
                    })
                    .finally(() => setBusy(false))
                }}
              >
                <MenuText title="Fragments (.frag)" note="The format our project viewer opens" />
              </DropdownMenuItem>
              <DropdownMenuItem onSelect={() => downloadDesign(saved)}><MenuText title="Design file" note="Open it here again on any computer" /></DropdownMenuItem>
            </DropdownMenuContent>
          </DropdownMenu>
          {hasPermission('projects.edit') && <button type="button" className={PRIMARY} disabled={empty} onClick={() => setCreating(true)}><FolderPlus className="h-4 w-4" />Create project</button>}
        </div>
      </header>

      {failure && <p role="alert" className="rounded-lg bg-red-50 px-3 py-2 text-[13.5px] text-red-800">{failure}</p>}

      <div className="grid min-h-0 flex-1 gap-3 lg:grid-cols-[72px_minmax(0,1fr)_330px]">
        <div role="toolbar" aria-label="Drawing tools" className="flex gap-1 overflow-x-auto rounded-2xl border border-black/10 p-1.5 lg:flex-col lg:overflow-y-auto">
          {TOOLS.map((entry) => {
            const Icon = TOOL_ICONS[entry.id]
            return (
              <button
                key={entry.id}
                type="button"
                aria-pressed={tool === entry.id}
                title={`${entry.name} (${entry.key})`}
                onClick={() => editor.setTool(entry.id)}
                className={cn('flex w-[60px] shrink-0 flex-col items-center gap-0.5 rounded-xl py-1.5 text-[11.5px] font-semibold lg:w-full', tool === entry.id ? 'bg-[var(--uq-ink)] text-white' : 'text-[var(--uq-ink)] hover:bg-[#eef0f4]', FOCUS)}
              >
                <Icon className="h-[18px] w-[18px]" />
                {entry.name}
              </button>
            )
          })}
        </div>

        <div className="flex min-h-0 min-w-0 flex-col overflow-hidden rounded-2xl border border-black/10">
          <div className="flex flex-wrap items-center gap-x-4 gap-y-1.5 border-b border-black/10 px-3 py-2">
            <label className="flex items-center gap-2 text-[13px] text-[var(--uq-muted)]">
              Level
              <select value={editor.level} onChange={(event) => editor.setLevel(event.target.value)} className={cn('h-8 rounded-lg border border-black/20 bg-white px-2 text-[13px] font-semibold text-[var(--uq-ink)]', FOCUS)}>
                {saved.levels.map((entry) => <option key={entry.id} value={entry.id}>{entry.name}</option>)}
              </select>
            </label>
            {layout !== 'model' && <Toggle label="Sizes" on={dimensions} onChange={setDimensions} />}
            {layout !== 'model' && sheet && <Toggle label="Drawing" on={underlay} onChange={setUnderlay} />}
            {layout !== 'plan' && (
              <>
                <Toggle label="Framing" on={show.framing} onChange={(framing) => setShow((now) => ({ ...now, framing }))} />
                <Toggle label="Roofs" on={show.roofs} onChange={(roofs) => setShow((now) => ({ ...now, roofs }))} />
                {saved.levels.length > 1 && <Toggle label="This level only" on={show.onlyLevel} onChange={(onlyLevel) => setShow((now) => ({ ...now, onlyLevel }))} />}
              </>
            )}
          </div>
          <div className={cn('relative grid min-h-[60vh] flex-1 lg:min-h-0', layout === 'both' && 'grid-rows-2 xl:grid-cols-2 xl:grid-rows-1')}>
            {tool === 'select' && editor.selection.size > 0 && (
              <div className="absolute left-1/2 top-3 z-10 flex -translate-x-1/2 items-center gap-2 rounded-xl border border-black/10 bg-white py-1 pl-3 pr-1 shadow-md">
                <span className="whitespace-nowrap text-[13px] font-semibold text-[var(--uq-ink)]">{editor.selection.size === 1 ? marksOf(saved).get([...editor.selection][0]) : `${editor.selection.size} selected`}</span>
                <button
                  type="button"
                  disabled={[...editor.selection].every((id) => attached.includes(id))}
                  onClick={() => {
                    setAttached((ids) => [...new Set([...ids, ...editor.selection])])
                    setSide('ai')
                  }}
                  className={cn(PRIMARY, 'h-8 whitespace-nowrap px-3')}
                >
                  <MessageSquarePlus className="h-4 w-4" />Add to chat
                </button>
              </div>
            )}
            {layout !== 'model' && <div className="min-h-0 min-w-0"><PlanView editor={editor} dimensions={dimensions} drawing={underlay ? sheet : undefined} /></div>}
            {layout !== 'plan' && (
              <div className={cn('min-h-0 min-w-0', layout === 'both' && 'border-t border-black/10 xl:border-l xl:border-t-0')}>
                {engine ? <ModelView editor={editor} engine={engine} show={show} /> : <p role="status" className="p-4 text-[13.5px] text-[var(--uq-muted)]">{failure ? 'No 3D view.' : 'Loading the 3D engine…'}</p>}
              </div>
            )}
          </div>
          <p aria-live="polite" className="flex min-h-[36px] items-center gap-2 border-t border-black/10 px-3 py-1.5 text-[13px] text-[var(--uq-muted)]">
            {editor.typed ? (
              <>
                <span className="rounded-md bg-[var(--uq-ink)] px-2 py-0.5 font-semibold text-white tabular-nums">{editor.typed} mm</span>
                Press Enter to place it, Esc to clear.
              </>
            ) : empty && tool === 'select' ? (
              'Tell UniQube AI what to build, open a PDF drawing, or pick Room or Wall on the left.'
            ) : drawing && tool === 'wall' ? (
              'Click the next corner, or type a length and press Enter. Esc ends the run.'
            ) : (
              row.hint
            )}
          </p>
        </div>

        <aside className="flex h-[70vh] min-h-0 flex-col overflow-hidden rounded-2xl border border-black/10 lg:h-auto">
          <div role="tablist" aria-label="Side panel" className="flex shrink-0 gap-1 border-b border-black/10 p-1.5">
            {([['ai', 'UniQube AI'], ['properties', 'Properties']] as const).map(([id, label]) => (
              <button key={id} id={`side-${id}`} type="button" role="tab" aria-selected={side === id} aria-controls={`side-${id}-panel`} onClick={() => setSide(id)} className={cn('flex h-8 flex-1 items-center justify-center gap-1.5 rounded-lg text-[13px] font-semibold text-[var(--uq-ink)]', side === id ? 'bg-[#eef0f4]' : 'hover:bg-[#f4f5f8]', FOCUS)}>
                {id === 'ai' && <Cube />}{label}
              </button>
            ))}
          </div>
          {/* Both stay in place, so a reply keeps coming while Properties is open. */}
          <div id="side-ai-panel" role="tabpanel" aria-labelledby="side-ai" hidden={side !== 'ai'} className="min-h-0 flex-1"><DesignChat editor={editor} attached={attached} onAttached={setAttached} onOpenPdf={() => pdfInput.current?.click()} /></div>
          <div id="side-properties-panel" role="tabpanel" aria-labelledby="side-properties" hidden={side !== 'properties'} className="min-h-0 flex-1 overflow-y-auto"><Inspector editor={editor} /></div>
        </aside>
      </div>
      <input
        ref={pdfInput}
        type="file"
        accept=".pdf,application/pdf"
        className="hidden"
        aria-label="PDF drawing"
        onChange={(event) => {
          setPdf(event.target.files?.[0] ?? null)
          event.target.value = ''
        }}
      />
      {pdf && (
        <Suspense fallback={null}>
          <ImportDialog
            file={pdf}
            product={saved.product}
            into={{ design: saved, level: editor.level }}
            onClose={() => setPdf(null)}
            onDone={(result) => {
              setPdf(null)
              if (result.ask) {
                sessionStorage.setItem(askKey(saved.id), result.ask)
                setSide('ai')
              }
              editor.apply(result.design, `pdf-${Date.now()}`)
              editor.setLevel(result.level)
              if (!result.kept) setFailure('The model is here, but this browser has no room to keep the PDF. The drawing will be gone from under it after a reload.')
            }}
          />
        </Suspense>
      )}

      {creating && <CreateProjectDialog design={saved} onClose={() => setCreating(false)} />}
    </div>
  )
}

/** The UniQube cube that marks our AI everywhere. */
const Cube = () => (
  <svg width={15} height={15} viewBox="0 0 24 24" aria-hidden>
    <path fill="#fdaa48" d="M12 2 21 7 12 12 3 7Z" />
    <path fill="#010127" d="M3 8.6 11.2 13.2V22L3 17.4Z" />
    <path fill="#4b4b7c" d="M21 8.6 12.8 13.2V22L21 17.4Z" />
  </svg>
)

const MenuText = ({ title, note }: { title: string; note: string }) => (
  <span className="block py-0.5">
    <span className="block text-[13.5px] font-semibold text-[var(--uq-ink)]">{title}</span>
    <span className="block text-[12.5px] text-[var(--uq-muted)]">{note}</span>
  </span>
)

function Toggle({ label, on, onChange }: { label: string; on: boolean; onChange: (on: boolean) => void }) {
  return (
    <label className="flex cursor-pointer items-center gap-1.5 text-[13px] font-medium text-[var(--uq-ink)]">
      <input type="checkbox" checked={on} onChange={(event) => onChange(event.target.checked)} className="h-4 w-4 accent-[#010127]" />
      {label}
    </label>
  )
}

const SYSTEM_NAME = { LGS: 'light gauge steel', PRECAST: 'precast', HYBRID: 'hybrid' }

function CreateProjectDialog({ design, onClose }: { design: Design; onClose: () => void }) {
  const [name, setName] = useState(design.name)
  const [description, setDescription] = useState('')
  const [message, setMessage] = useState('')
  const [error, setError] = useState('')
  const [project, setProject] = useState<CreatedProject | null>(null)
  const request = useRef<AbortController | null>(null)
  useEffect(() => () => request.current?.abort(), [])
  const working = Boolean(message) && !project && !error

  const submit = async () => {
    setError('')
    setMessage('Preparing the model')
    const controller = new AbortController()
    request.current = controller
    try {
      setProject(await createProject(design, { name, description }, setMessage, controller.signal))
    } catch (problem) {
      if (!controller.signal.aborted) setError(problem instanceof Error ? problem.message : 'The project could not be created.')
    }
  }

  return (
    <Dialog open onOpenChange={(open) => !open && !working && onClose()}>
      <DialogContent className="max-w-[460px] bg-white">
        <DialogTitle className="text-lg font-semibold text-[var(--uq-ink)]">{project ? 'Project created' : 'Create project from this design'}</DialogTitle>
        <DialogDescription className="text-[13.5px] text-[var(--uq-muted)]">
          {project
            ? `${project.name} is ready with its 3D model and panel list. Later changes here do not update it.`
            : `Makes a ${productById(design.product)?.title.toLowerCase()} project (${SYSTEM_NAME[buildSystemOf(design)]}) with this model. Walls, floors, doors and windows become its panel list.`}
        </DialogDescription>
        {project ? (
          <div className="flex justify-end gap-2">
            <button type="button" className={SECONDARY} onClick={onClose}>Keep designing</button>
            <Link to={`/projects/${project.id}`} className={PRIMARY}>Open project</Link>
          </div>
        ) : (
          <form
            className="space-y-4"
            onSubmit={(event) => {
              event.preventDefault()
              void submit()
            }}
          >
            <div>
              <label htmlFor="project-name" className="mb-1 block text-[13px] text-[var(--uq-muted)]">Project name</label>
              <input id="project-name" value={name} required maxLength={120} disabled={working} onChange={(event) => setName(event.target.value)} className={INPUT} />
            </div>
            <div>
              <label htmlFor="project-description" className="mb-1 block text-[13px] text-[var(--uq-muted)]">Description (optional)</label>
              <textarea id="project-description" value={description} rows={2} maxLength={500} disabled={working} onChange={(event) => setDescription(event.target.value)} className={cn(INPUT, 'h-auto py-2')} />
            </div>
            {error && <p role="alert" className="rounded-lg bg-red-50 px-3 py-2 text-[13.5px] text-red-800">{error}</p>}
            <div className="flex items-center justify-end gap-2">
              {working && <span role="status" className="mr-auto flex items-center gap-2 text-[13px] text-[var(--uq-muted)]"><Loader2 className="h-4 w-4 animate-spin" />{message}</span>}
              <button type="button" className={SECONDARY} disabled={working} onClick={onClose}>Cancel</button>
              <button type="submit" className={PRIMARY} disabled={working || !name.trim()}>Create project</button>
            </div>
          </form>
        )}
      </DialogContent>
    </Dialog>
  )
}
