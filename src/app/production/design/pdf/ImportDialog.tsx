import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import { Loader2 } from 'lucide-react'
import { cn } from '@/lib/utils'
import { Dialog, DialogContent, DialogDescription, DialogTitle } from '@/components/ui/dialog'
import type { ProductId } from '@/products'
import { loadPdf } from '@/studio/lib/pdfAnalyze'
import { FOCUS } from '../Inspector'
import { addLevelAbove, newDesign, setLevelHeight, wallLength, WALL_TYPES, type Design, type Pt, type WallType } from '../model'
import { fileName } from '../store'
import { drawPage, keepFile, type PdfDoc } from './files'
import { buildPlan, DEFAULTS, outlineOnPage, ratioOf, readAt, readPage, typedScale, type BuildOptions, type ReadPage } from './importPdf'
import type { FoundPlan } from './readPlan'

const PRIMARY = cn('uq-btn inline-flex h-10 items-center justify-center gap-1.5 rounded-lg px-4 text-sm font-semibold disabled:opacity-50', FOCUS)
const SECONDARY = cn('inline-flex h-10 items-center justify-center gap-1.5 rounded-lg border border-black/15 bg-white px-4 text-sm font-semibold text-[var(--uq-ink)] hover:bg-[#f4f5f8] disabled:opacity-40', FOCUS)
const INPUT = cn('h-9 w-full rounded-lg border border-black/20 bg-white px-2.5 text-[13.5px] text-[var(--uq-ink)] tabular-nums', FOCUS)

const CHECK = 'Compare the model with the drawing, area by area. Add walls, doors and windows that are missing, remove what is not a wall, and correct room names.'
const TRACE = 'This page is a picture, so nothing was measured. Build the model from the drawing.'

export type Imported = { design: Design; level: string; ask?: string; kept: boolean }
/** `into` is the open design and level; without it a new design is made. */
export function ImportDialog({ file, product, into, onDone, onClose }: { file: File; product: ProductId; into?: { design: Design; level: string }; onDone: (result: Imported) => void; onClose: () => void }) {
  const [pdf, setPdf] = useState<PdfDoc | null>(null)
  const [pages, setPages] = useState<ReadPage[]>([])
  const [error, setError] = useState('')
  const [chosen, setChosen] = useState<number | null>(null)
  const [scaleAt, setScaleAt] = useState(0)
  const [ratio, setRatio] = useState('')
  const [planAt, setPlanAt] = useState(0)
  const [leftOut, setLeftOut] = useState<ReadonlySet<string>>(new Set())
  const [options, setOptions] = useState<BuildOptions>(() => ({ ...DEFAULTS, ...(product === 'precast-hybrid' ? { outside: 'precast' as const } : {}) }))
  const openLevel = into?.design.levels.find((row) => row.id === into.level)
  const [storey, setStorey] = useState(String(openLevel?.height ?? newDesign('', product).levels[0].height))
  const busyLevel = Boolean(into && (into.design.items.some((item) => item.level === into.level)))
  const [place, setPlace] = useState<'above' | 'replace'>('above')
  const [check, setCheck] = useState<boolean | null>(null)
  const [working, setWorking] = useState(false)

  useEffect(() => {
    let live = true
    void (async () => {
      try {
        const doc = await loadPdf(file)
        if (!live) return
        setPdf(doc)
        for (let number = 1; number <= doc.numPages && live; number++) {
          try {
            const page = await readPage(doc, number)
            if (live) setPages((rows) => [...rows, page])
          } catch (problem) {
            console.error(`Page ${number} could not be read`, problem)
          }
          // Let the browser draw between pages.
          await new Promise((resolve) => window.setTimeout(resolve))
        }
      } catch (problem) {
        console.error('PDF could not be opened', problem)
        if (live) setError(problem instanceof Error && /password/i.test(problem.message) ? 'This PDF has a password. Save a copy without one and open that.' : 'This file could not be opened as a PDF.')
      }
    })()
    return () => {
      live = false
    }
  }, [file])

  const reading = pdf !== null && pages.length < pdf.numPages
  const ranked = useMemo(() => [...pages].sort((x, y) => y.score - x.score || x.number - y.number), [pages])
  const page = pages.find((row) => row.number === chosen) ?? ranked[0] ?? null
  const typed = Number(ratio)
  const scale = useMemo(() => (page ? (ratio && typed > 0 && typed <= 5000 ? typedScale(page, typed) : page.scales[scaleAt] ?? null) : null), [page, ratio, scaleAt, typed])
  const plans = useMemo(() => (page && scale && !page.scan ? readAt(page, scale) : []), [page, scale])
  const plan = plans[Math.min(planAt, plans.length - 1)] ?? null
  // A schedule is often on another sheet of the set.
  const schedule = useMemo(() => page?.schedule.length ? page.schedule : [...pages].sort((x, y) => y.schedule.length - x.schedule.length)[0]?.schedule ?? [], [page, pages])
  const walls = plan?.walls.filter((wall) => !leftOut.has(wall.id)) ?? []
  const openings = walls.flatMap((wall) => wall.openings)
  const doors = openings.filter((row) => row.kind === 'door').length
  const listed = openings.filter((row) => row.tag && schedule.some((size) => size.tag === row.tag)).length
  const trace = !walls.length
  const weak = Boolean(plan && scale && (!plan.outlines.length || scale.agree < scale.total * 0.75 || openings.some((row) => !row.sure)))
  const ask = trace || (check ?? weak)
  const pick = (number: number) => {
    setChosen(number)
    setScaleAt(0)
    setRatio('')
    setPlanAt(0)
    setLeftOut(new Set())
    setCheck(null)
  }

  const build = async () => {
    if (!page) return
    setWorking(true)
    const height = Math.min(20000, Math.max(1000, Number(storey) || 3000))
    let design = into?.design ?? newDesign(fileName(file.name.replace(/\.pdf$/i, '')), product)
    let level = into?.level ?? design.levels[0].id
    if (into && busyLevel && place === 'above') {
      const added = addLevelAbove(design, level, false, { height })
      design = added.design
      level = added.id
    } else {
      if (busyLevel) design = { ...design, items: design.items.filter((item) => item.level !== level), labels: design.labels?.filter((row) => row.level !== level) }
      design = setLevelHeight(design, level, height)
    }
    const mmPerPt = scale?.mmPerPt ?? (25.4 / 72) * 100
    const built = buildPlan(design, level, trace ? null : plan, page, file.name, mmPerPt, { ...options, schedule }, leftOut)
    const kept = await keepFile(built.drawing.id, file)
    onDone({ design: built.design, level, ask: trace ? TRACE : ask ? CHECK : undefined, kept })
  }

  const set = <K extends keyof BuildOptions>(key: K, value: BuildOptions[K]) => setOptions((now) => ({ ...now, [key]: value }))
  return (
    <Dialog open onOpenChange={(open) => !open && !working && onClose()}>
      <DialogContent className="flex max-h-[94vh] w-[min(1180px,96vw)] max-w-none flex-col gap-3 overflow-y-auto bg-white">
        <DialogTitle className="pr-8 text-lg font-semibold text-[var(--uq-ink)]">Model from a drawing</DialogTitle>
        <DialogDescription className="text-[13.5px] text-[var(--uq-muted)]">
          {error ? file.name : !pdf ? `Opening ${file.name}` : reading ? `Reading page ${pages.length + 1} of ${pdf.numPages} in ${file.name}` : `${file.name}, ${pdf.numPages} ${pdf.numPages === 1 ? 'page' : 'pages'}`}
        </DialogDescription>
        {error && <p role="alert" className="rounded-lg bg-red-50 px-3 py-2 text-[13.5px] text-red-800">{error}</p>}
        {!error && !page && <p role="status" className="flex h-[320px] items-center justify-center gap-2 text-sm text-[var(--uq-muted)]"><Loader2 className="h-4 w-4 animate-spin" />Reading the drawing</p>}
        {page && pdf && (
          <div className="grid min-h-0 gap-4 lg:grid-cols-[minmax(0,1fr)_320px]">
            <div className="min-w-0">
              {pdf.numPages > 1 && (
                <div role="group" aria-label="Pages, most likely floor plans first" className="mb-2 flex gap-1.5 overflow-x-auto pb-1">
                  {ranked.map((row) => (
                    <button key={row.number} type="button" aria-pressed={row === page} onClick={() => pick(row.number)} className={cn('max-w-[210px] shrink-0 truncate rounded-lg border px-2.5 py-1.5 text-left text-[12.5px] font-semibold', row === page ? 'border-[var(--uq-ink)] bg-[var(--uq-ink)] text-white' : 'border-black/15 text-[var(--uq-ink)] hover:bg-[#f4f5f8]', FOCUS)}>
                      {row.number}. {row.title || (row.scan ? 'Picture' : 'Page')}
                    </button>
                  ))}
                </div>
              )}
              <Preview
                pdf={pdf}
                page={page}
                plan={plan}
                mmPerPt={scale?.mmPerPt ?? 1}
                leftOut={leftOut}
                onToggle={(id) => setLeftOut((now) => {
                  const next = new Set(now)
                  if (!next.delete(id)) next.add(id)
                  return next
                })}
              />
              <p className="mt-1.5 text-[12.5px] text-[var(--uq-muted)]">{plan ? 'Orange is what will be built. Click a wall to leave it out or put it back.' : 'Nothing measured on this page.'}</p>
            </div>

            <form
              className="space-y-3"
              onSubmit={(event) => {
                event.preventDefault()
                void build()
              }}
            >
              <div className="rounded-xl bg-[#f4f5f8] px-3.5 py-3 text-[13.5px] leading-snug text-[var(--uq-ink)]">
                {trace ? (
                  page.scan
                    ? 'This page is a picture, so it cannot be measured. UniQube AI will read it and draw the model. Check every size afterwards.'
                    : scale ? 'No walls were found here. Try another page or scale, or let UniQube AI draw it from the picture.' : 'No scale was found. Type the scale written on the drawing, or let UniQube AI read it.'
                ) : (
                  <>
                    <p className="font-semibold">{walls.length} walls, {doors} {doors === 1 ? 'door' : 'doors'}, {openings.length - doors} {openings.length - doors === 1 ? 'window' : 'windows'}</p>
                    {scale && <p className="mt-1">{scale.total ? `${scale.agree} of ${scale.total} written sizes match the lines${scale.agree ? `, within ${Math.max(1, Math.ceil(scale.worst))} mm` : ''}.` : 'No written sizes to check the scale against.'}</p>}
                    {weak && <p className="mt-1">Some of this drawing was unclear. Look over the preview.</p>}
                  </>
                )}
              </div>

              <Row label="Scale">
                <div className="flex gap-2">
                  {page.scales.length > 0 && (
                    <select aria-label="Scale found" value={ratio ? 'typed' : scaleAt} onChange={(event) => {
                      setRatio(event.target.value === 'typed' ? String(scale ? ratioOf(scale) : 100) : '')
                      if (event.target.value !== 'typed') setScaleAt(Number(event.target.value))
                      setLeftOut(new Set())
                    }} className={INPUT}>
                      {page.scales.map((row, i) => <option key={i} value={i}>{row.label}</option>)}
                      <option value="typed">Type it</option>
                    </select>
                  )}
                  {(ratio || !page.scales.length) && (
                    <label className="flex items-center gap-1 text-[13.5px] text-[var(--uq-ink)]">
                      1:<input aria-label="Scale ratio" inputMode="decimal" value={ratio} placeholder="100" onChange={(event) => setRatio(event.target.value.replace(/[^\d.]/g, ''))} className={cn(INPUT, 'w-[72px]')} />
                    </label>
                  )}
                </div>
              </Row>
              {plans.length > 1 && (
                <Row label="Plan on the page">
                  <select aria-label="Plan on the page" value={planAt} onChange={(event) => setPlanAt(Number(event.target.value))} className={INPUT}>
                    {plans.map((row, i) => <option key={i} value={i}>{i + 1}: {row.walls.length} walls</option>)}
                  </select>
                </Row>
              )}
              {busyLevel && (
                <Row label="Put it">
                  <select aria-label="Where to put it" value={place} onChange={(event) => setPlace(event.target.value as typeof place)} className={INPUT}>
                    <option value="above">Above {openLevel?.name}</option>
                    <option value="replace">In place of {openLevel?.name}</option>
                  </select>
                </Row>
              )}
              <Size label="Floor to floor" value={storey} onChange={setStorey} />
              {!trace && (
                <>
                  <Row label="Outside walls"><TypeSelect label="Outside walls" value={options.outside} onChange={(value) => set('outside', value)} /></Row>
                  <Row label="Inside walls"><TypeSelect label="Inside walls" value={options.inside} onChange={(value) => set('inside', value)} /></Row>
                  <Size label="Door height" value={String(options.doorHeight)} onChange={(value) => set('doorHeight', Number(value) || 0)} />
                  <Size label="Window height" value={String(options.windowHeight)} onChange={(value) => set('windowHeight', Number(value) || 0)} />
                  <Size label="Window sill" value={String(options.sill)} onChange={(value) => set('sill', Number(value) || 0)} />
                  <p className="text-[12.5px] leading-snug text-[var(--uq-muted)]">A plan does not show heights, so these are used{listed ? ` where the door and window schedule gives none. It gives ${listed} of ${openings.length}` : ''}. Wall thickness is measured.</p>
                  <div className="space-y-1.5">
                    <Tick label="Add the floor" on={options.floor} onChange={(on) => set('floor', on)} />
                    <Tick label="Add a gable roof" on={options.roof} onChange={(on) => set('roof', on)} />
                    <Tick label="Let UniQube AI compare it with the drawing" on={ask} onChange={setCheck} />
                  </div>
                </>
              )}
              <div className="flex justify-end gap-2 pt-1">
                <button type="button" className={SECONDARY} disabled={working} onClick={onClose}>Cancel</button>
                <button type="submit" className={PRIMARY} disabled={working || !page}>{working && <Loader2 className="h-4 w-4 animate-spin" />}{trace ? 'Build with UniQube AI' : 'Build 3D model'}</button>
              </div>
            </form>
          </div>
        )}
      </DialogContent>
    </Dialog>
  )
}

const Row = ({ label, children }: { label: string; children: ReactNode }) => (
  <div className="grid grid-cols-[minmax(0,1fr)_178px] items-center gap-3">
    <span className="text-[13px] text-[var(--uq-muted)]">{label}</span>
    {children}
  </div>
)

const Size = ({ label, value, onChange }: { label: string; value: string; onChange: (value: string) => void }) => (
  <Row label={label}>
    <span className="relative block">
      <input aria-label={label} inputMode="numeric" value={value} onChange={(event) => onChange(event.target.value.replace(/\D/g, ''))} className={cn(INPUT, 'pr-10 text-right')} />
      <span className="pointer-events-none absolute right-2.5 top-1/2 -translate-y-1/2 text-[12px] text-[var(--uq-muted)]">mm</span>
    </span>
  </Row>
)

const TypeSelect = ({ label, value, onChange }: { label: string; value: WallType['id']; onChange: (value: WallType['id']) => void }) => (
  <select aria-label={label} value={value} onChange={(event) => onChange(event.target.value as WallType['id'])} className={INPUT}>
    {WALL_TYPES.map((row) => <option key={row.id} value={row.id}>{row.name.replace(/,.*$/, '')}</option>)}
  </select>
)

const Tick = ({ label, on, onChange }: { label: string; on: boolean; onChange: (on: boolean) => void }) => (
  <label className="flex cursor-pointer items-center gap-2 text-[13.5px] text-[var(--uq-ink)]">
    <input type="checkbox" checked={on} onChange={(event) => onChange(event.target.checked)} className="h-4 w-4 accent-[#010127]" />
    {label}
  </label>
)

function Preview({ pdf, page, plan, mmPerPt, leftOut, onToggle }: { pdf: PdfDoc; page: ReadPage; plan: FoundPlan | null; mmPerPt: number; leftOut: ReadonlySet<string>; onToggle: (id: string) => void }) {
  const [image, setImage] = useState<{ page: number; url: string } | null>(null)
  const urls = useRef<string[]>([])
  useEffect(() => () => urls.current.forEach((url) => URL.revokeObjectURL(url)), [])
  useEffect(() => {
    let live = true
    drawPage(pdf, page.number, Math.min(4, 2800 / Math.max(page.lines.width, page.lines.height)))
      .then((canvas) => new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, 'image/png')))
      .then((blob) => {
        if (!blob || !live) return
        const url = URL.createObjectURL(blob)
        urls.current.push(url)
        setImage({ page: page.number, url })
      })
      .catch((problem) => console.error('Page preview failed', problem))
    return () => {
      live = false
    }
  }, [pdf, page])

  const { width, height } = page.lines
  const view = useMemo(() => {
    if (!plan) return `0 0 ${width} ${height}`
    const points = plan.walls.flatMap((wall) => outlineOnPage(plan, wall, mmPerPt))
    const x0 = Math.max(0, Math.min(...points.map((p) => p[0])) - 45)
    const y0 = Math.max(0, Math.min(...points.map((p) => p[1])) - 45)
    const x1 = Math.min(width, Math.max(...points.map((p) => p[0])) + 45)
    const y1 = Math.min(height, Math.max(...points.map((p) => p[1])) + 45)
    return `${x0} ${y0} ${x1 - x0} ${y1 - y0}`
  }, [height, mmPerPt, plan, width])
  const path = (points: Pt[]) => points.map((p) => p.join(',')).join(' ')

  return (
    <div className="relative overflow-hidden rounded-xl border border-black/10 bg-white">
      <svg viewBox={view} role="group" aria-label="Preview of what was found on the page" className="block h-[min(60vh,600px)] w-full">
        {image?.page === page.number && <image href={image.url} x={0} y={0} width={width} height={height} />}
        {plan?.walls.map((wall) => {
          const off = leftOut.has(wall.id)
          return (
            <g
              key={wall.id}
              role="button"
              tabIndex={0}
              aria-pressed={!off}
              aria-label={`${wall.external ? 'Outside' : 'Inside'} wall, ${Math.round(wallLength(wall))} mm`}
              className="cursor-pointer outline-none focus-visible:[&>polygon]:stroke-[#010127]"
              onClick={() => onToggle(wall.id)}
              onKeyDown={(event) => {
                if (event.key !== 'Enter' && event.key !== ' ') return
                event.preventDefault()
                onToggle(wall.id)
              }}
            >
              <polygon points={path(outlineOnPage(plan, wall, mmPerPt))} fill={off ? '#9aa1b2' : '#fdaa48'} fillOpacity={off ? 0.12 : 0.5} stroke={off ? '#6d7388' : '#c46a00'} strokeWidth={off ? 1 : 1.5} strokeDasharray={off ? '4 3' : undefined} vectorEffect="non-scaling-stroke" />
              {!off && wall.openings.map((row, i) => <polygon key={i} points={path(outlineOnPage(plan, wall, mmPerPt, row.at - row.width / 2, row.at + row.width / 2))} fill={row.kind === 'door' ? '#ffffff' : '#bfe0ff'} fillOpacity={0.9} stroke={row.kind === 'door' ? '#0a7a35' : '#0062b0'} strokeWidth={1.5} vectorEffect="non-scaling-stroke" />)}
            </g>
          )
        })}
      </svg>
      {image?.page !== page.number && <p role="status" className="absolute inset-0 flex items-center justify-center gap-2 text-sm text-[var(--uq-muted)]"><Loader2 className="h-4 w-4 animate-spin" />Drawing the page</p>}
    </div>
  )
}
