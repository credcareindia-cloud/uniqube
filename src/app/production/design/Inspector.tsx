import { useEffect, useId, useMemo, useState, type ReactNode } from 'react'
import { ArrowUpToLine, Copy, Plus, Trash2 } from 'lucide-react'
import { cn } from '@/lib/utils'
import { quantities } from './framing'
import {
  addLevelAbove, dist, KIND_NAME, marksOf, moveCorners, onWall, patchItem, patchOpening, polygonArea, removeLevel, setLevelHeight, sub, WALL_TYPES, wallLength, wallThickness, wallType,
  type Beam, type Column, type Design, type Item, type Opening, type Roof, type Slab, type Wall, type WallType,
} from './model'
import { TOOLS, type Editor, type Options } from './useEditor'

export const FOCUS = 'focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--uq-orange)]'
const INPUT = cn('h-9 w-full rounded-lg border border-black/20 bg-white px-2.5 text-[13.5px] text-[var(--uq-ink)] tabular-nums', FOCUS)
const BUTTON = cn('inline-flex h-9 items-center justify-center gap-1.5 rounded-lg border border-black/15 px-3 text-[13px] font-semibold text-[var(--uq-ink)] hover:bg-[#f4f5f8]', FOCUS)

export function Inspector({ editor }: { editor: Editor }) {
  const { saved, selection, tool } = editor
  const picked = useMemo(() => {
    if (selection.size !== 1) return null
    const [id] = selection
    for (const item of saved.items) {
      if (item.id === id) return { item, opening: null }
      if (item.kind === 'wall') {
        const opening = item.openings.find((row) => row.id === id)
        if (opening) return { item, opening }
      }
    }
    return null
  }, [saved, selection])

  if (tool !== 'select') return <ToolPanel editor={editor} />
  if (selection.size > 1) return <ManyPanel editor={editor} />
  if (picked) return <ElementPanel key={picked.opening?.id ?? picked.item.id} editor={editor} item={picked.item} opening={picked.opening} />
  return <DesignPanel editor={editor} />
}

/* ---------- fields ---------- */

function Field({ label, children, id }: { label: string; children: ReactNode; id: string }) {
  return (
    <div className="grid grid-cols-[minmax(0,1fr)_132px] items-center gap-3">
      <label htmlFor={id} className="text-[13px] text-[var(--uq-muted)]">{label}</label>
      {children}
    </div>
  )
}

function NumberField({ label, value, onChange, unit = 'mm', min = 1, max = 100_000 }: { label: string; value: number; onChange: (value: number) => void; unit?: string; min?: number; max?: number }) {
  const id = useId()
  const [text, setText] = useState(String(Math.round(value * 10) / 10))
  useEffect(() => setText(String(Math.round(value * 10) / 10)), [value])
  const apply = () => {
    const next = Number(text.replace(/,/g, ''))
    if (!text.trim() || !Number.isFinite(next)) setText(String(Math.round(value * 10) / 10))
    else {
      const kept = Math.min(max, Math.max(min, next))
      setText(String(kept))
      if (Math.abs(kept - value) > 0.05) onChange(kept)
    }
  }
  return (
    <Field label={label} id={id}>
      <span className="relative block">
        <input
          id={id}
          value={text}
          inputMode="decimal"
          onChange={(event) => setText(event.target.value)}
          onBlur={apply}
          onKeyDown={(event) => {
            if (event.key === 'Enter') apply()
            if (event.key === 'Escape') event.currentTarget.blur()
          }}
          className={cn(INPUT, 'pr-10 text-right')}
        />
        <span className="pointer-events-none absolute right-2.5 top-1/2 -translate-y-1/2 text-[12px] text-[var(--uq-muted)]">{unit}</span>
      </span>
    </Field>
  )
}

function SelectField<T extends string | number>({ label, value, options, onChange, wide }: { label: string; value: T; options: Array<[T, string]>; onChange: (value: T) => void; wide?: boolean }) {
  const id = useId()
  const select = (
    <select id={id} value={value} onChange={(event) => onChange(options.find(([key]) => String(key) === event.target.value)![0])} className={INPUT}>
      {options.map(([key, name]) => <option key={key} value={key}>{name}</option>)}
    </select>
  )
  if (!wide) return <Field label={label} id={id}>{select}</Field>
  return (
    <div>
      <label htmlFor={id} className="mb-1 block text-[13px] text-[var(--uq-muted)]">{label}</label>
      {select}
    </div>
  )
}

function Fact({ label, value }: { label: string; value: string }) {
  return (
    <div className="flex justify-between gap-3 text-[13px]">
      <dt className="text-[var(--uq-muted)]">{label}</dt>
      <dd className="font-semibold text-[var(--uq-ink)] tabular-nums">{value}</dd>
    </div>
  )
}

const Title = ({ children, note }: { children: ReactNode; note?: string }) => (
  <div>
    <h2 className="text-base font-semibold text-[var(--uq-ink)]">{children}</h2>
    {note && <p className="mt-0.5 text-[13px] leading-snug text-[var(--uq-muted)]">{note}</p>}
  </div>
)

const WALL_CHOICES = WALL_TYPES.map((row): [WallType['id'], string] => [row.id, row.name])
const MATERIALS: Array<['Steel' | 'Concrete', string]> = [['Steel', 'Steel'], ['Concrete', 'Concrete']]
const SHAPES: Array<[Roof['shape'], string]> = [['gable', 'Gable'], ['mono', 'Single slope'], ['flat', 'Flat']]
const RIDGES: Array<['x' | 'y', string]> = [['x', 'Left to right'], ['y', 'Front to back']]

/* ---------- drawing tool settings ---------- */

function ToolPanel({ editor }: { editor: Editor }) {
  const { tool, options, setOptions } = editor
  const row = TOOLS.find((entry) => entry.id === tool)!
  const set = <K extends keyof Options>(key: K, value: Options[K]) => setOptions((now) => ({ ...now, [key]: value }))
  return (
    <div className="space-y-3 p-4">
      <Title note={row.hint}>{row.name}</Title>
      {(tool === 'wall' || tool === 'room') && <SelectField label="Wall type" wide value={options.wallType} options={WALL_CHOICES} onChange={(value) => set('wallType', value)} />}
      {tool === 'room' && (
        <label className="flex items-center gap-2 text-[13.5px] text-[var(--uq-ink)]">
          <input type="checkbox" checked={options.roomFloor} onChange={(event) => set('roomFloor', event.target.checked)} className="h-4 w-4 accent-[#010127]" />
          Add a floor under it
        </label>
      )}
      {tool === 'door' && (
        <>
          <NumberField label="Width" value={options.door.width} min={400} max={6000} onChange={(width) => set('door', { ...options.door, width })} />
          <NumberField label="Height" value={options.door.height} min={1000} max={8000} onChange={(height) => set('door', { ...options.door, height })} />
        </>
      )}
      {tool === 'window' && (
        <>
          <NumberField label="Width" value={options.window.width} min={200} max={12000} onChange={(width) => set('window', { ...options.window, width })} />
          <NumberField label="Height" value={options.window.height} min={200} max={8000} onChange={(height) => set('window', { ...options.window, height })} />
          <NumberField label="Sill height" value={options.window.sill} min={10} max={8000} onChange={(sill) => set('window', { ...options.window, sill })} />
        </>
      )}
      {(tool === 'slab' || (tool === 'room' && options.roomFloor)) && <NumberField label="Floor thickness" value={options.slab.thickness} min={20} max={2000} onChange={(thickness) => set('slab', { thickness })} />}
      {tool === 'roof' && (
        <>
          <SelectField label="Shape" value={options.roof.shape} options={SHAPES} onChange={(shape) => set('roof', { ...options.roof, shape })} />
          {options.roof.shape !== 'flat' && (
            <>
              <NumberField label="Pitch" unit="°" value={options.roof.pitch} min={1} max={60} onChange={(pitch) => set('roof', { ...options.roof, pitch })} />
              <SelectField label="Ridge runs" value={options.roof.ridge} options={RIDGES} onChange={(ridge) => set('roof', { ...options.roof, ridge })} />
            </>
          )}
          <NumberField label="Overhang" value={options.roof.overhang} min={0} max={5000} onChange={(overhang) => set('roof', { ...options.roof, overhang })} />
          <NumberField label="Thickness" value={options.roof.thickness} min={20} max={2000} onChange={(thickness) => set('roof', { ...options.roof, thickness })} />
        </>
      )}
      {(tool === 'column' || tool === 'beam') && (
        <>
          <SelectField label="Material" value={options[tool].material} options={MATERIALS} onChange={(material) => set(tool, { ...options[tool], material })} />
          <NumberField label="Width" value={options[tool].width} min={20} max={5000} onChange={(width) => set(tool, { ...options[tool], width })} />
          <NumberField label="Depth" value={options[tool].depth} min={20} max={5000} onChange={(depth) => set(tool, { ...options[tool], depth })} />
        </>
      )}
      <SelectField label="Grid step" value={options.grid} options={[[10, '10 mm'], [50, '50 mm'], [100, '100 mm'], [300, '300 mm'], [600, '600 mm']]} onChange={(grid) => set('grid', grid)} />
      <p className="text-[12.5px] leading-snug text-[var(--uq-muted)]">Hold Shift for straight and 45° lines.</p>
    </div>
  )
}

/* ---------- selected element ---------- */

function Actions({ editor, copy = true }: { editor: Editor; copy?: boolean }) {
  return (
    <div className="flex gap-2 pt-1">
      {copy && <button type="button" className={cn(BUTTON, 'flex-1')} onClick={editor.duplicate} title="Ctrl+D"><Copy className="h-4 w-4" />Duplicate</button>}
      <button type="button" className={cn(BUTTON, 'flex-1 text-red-700')} onClick={editor.remove} title="Delete"><Trash2 className="h-4 w-4" />Delete</button>
    </div>
  )
}

function ManyPanel({ editor }: { editor: Editor }) {
  const { saved, selection, commit } = editor
  const items = saved.items.filter((item) => selection.has(item.id))
  const walls = items.filter((item): item is Wall => item.kind === 'wall')
  const types = new Set(walls.map((wall) => wall.type))
  return (
    <div className="space-y-3 p-4">
      <Title note="Drag any of them to move all together.">{selection.size} selected</Title>
      {walls.length > 1 && (
        <SelectField
          label="Wall type"
          wide
          value={types.size === 1 ? walls[0].type : ''}
          options={types.size === 1 ? WALL_CHOICES : [['', 'Mixed'], ...WALL_CHOICES]}
          onChange={(type) => type && commit((now) => ({ ...now, items: now.items.map((item) => (item.kind === 'wall' && selection.has(item.id) ? { ...item, type: type as WallType['id'], thickness: undefined } : item)) }))}
        />
      )}
      <Actions editor={editor} copy={items.length > 0} />
    </div>
  )
}

function ElementPanel({ editor, item, opening }: { editor: Editor; item: Item; opening: Opening | null }) {
  const { saved, commit } = editor
  const marks = useMemo(() => marksOf(saved), [saved])
  const patch = (change: Partial<Item>) => commit((now) => patchItem(now, item.id, change))
  if (opening && item.kind === 'wall') {
    const change = (next: Partial<Opening>) => commit((now) => patchOpening(now, opening.id, next))
    return (
      <div className="space-y-3 p-4">
        <Title note={`In wall ${marks.get(item.id)}. Drag it along the wall in the plan.`}>{KIND_NAME[opening.kind]} {marks.get(opening.id)}</Title>
        <NumberField label="Width" value={opening.width} min={200} max={12000} onChange={(width) => change({ width })} />
        <NumberField label="Height" value={opening.height} min={200} max={8000} onChange={(height) => change({ height })} />
        {opening.kind === 'window' && <NumberField label="Sill height" value={opening.sill} min={10} max={8000} onChange={(sill) => change({ sill })} />}
        {opening.kind === 'door' && (
          <>
            <SelectField label="Hinge" value={opening.hinge ?? 'a'} options={[['a', 'Wall start side'], ['b', 'Wall end side']]} onChange={(hinge) => change({ hinge })} />
            <SelectField label="Opens to" value={opening.side ?? 'left'} options={[['left', 'Left of wall'], ['right', 'Right of wall']]} onChange={(side) => change({ side })} />
          </>
        )}
        <NumberField label="From wall start" value={opening.at - opening.width / 2} min={0} onChange={(edge) => change({ at: edge + opening.width / 2 })} />
        <Actions editor={editor} copy={false} />
      </div>
    )
  }
  return (
    <div className="space-y-3 p-4">
      <Title>{KIND_NAME[item.kind]} {marks.get(item.id)}</Title>
      {item.kind === 'wall' && <WallFields wall={item} editor={editor} patch={patch} />}
      {item.kind === 'slab' && <SlabFields slab={item} patch={patch} />}
      {item.kind === 'roof' && <RoofFields roof={item} patch={patch} />}
      {(item.kind === 'column' || item.kind === 'beam') && <MemberFields item={item} patch={patch} />}
      <Actions editor={editor} />
    </div>
  )
}

function WallFields({ wall, editor, patch }: { wall: Wall; editor: Editor; patch: (change: Partial<Item>) => void }) {
  const cut = wall.openings.reduce((sum, row) => sum + row.width * row.height, 0)
  return (
    <>
      <SelectField label="Type" wide value={wall.type} options={WALL_CHOICES} onChange={(type) => patch({ type, thickness: undefined })} />
      <NumberField label="Thickness" value={wallThickness(wall)} min={50} max={1000} onChange={(thickness) => patch({ thickness: thickness === wallType(wall.type).thickness ? undefined : thickness })} />
      <NumberField
        label="Length"
        value={wallLength(wall)}
        min={100}
        onChange={(length) => editor.commit((now) => moveCorners(now, wall.level, [wall.b], sub(onWall(wall, length), wall.b)))}
      />
      <NumberField label="Height" value={wall.height} min={200} max={20000} onChange={(height) => patch({ height })} />
      <dl className="space-y-1.5 border-t border-black/10 pt-3">
        <Fact label="Material" value={wallType(wall.type).material} />
        <Fact label="Openings" value={String(wall.openings.length)} />
        <Fact label="Net area, one side" value={`${((wallLength(wall) * wall.height - cut) / 1e6).toFixed(2)} m²`} />
      </dl>
      <p className="text-[12.5px] leading-snug text-[var(--uq-muted)]">Length is between corner centre lines. Changing it moves the walls joined to the far end.</p>
    </>
  )
}

function SlabFields({ slab, patch }: { slab: Slab; patch: (change: Partial<Item>) => void }) {
  return (
    <>
      <NumberField label="Thickness" value={slab.thickness} min={20} max={2000} onChange={(thickness) => patch({ thickness })} />
      <dl className="space-y-1.5 border-t border-black/10 pt-3">
        <Fact label="Area" value={`${(polygonArea(slab.points) / 1e6).toFixed(2)} m²`} />
        <Fact label="Volume" value={`${((polygonArea(slab.points) * slab.thickness) / 1e9).toFixed(2)} m³`} />
      </dl>
      <p className="text-[12.5px] leading-snug text-[var(--uq-muted)]">Drag a corner in the plan to change its shape.</p>
    </>
  )
}

function RoofFields({ roof, patch }: { roof: Roof; patch: (change: Partial<Item>) => void }) {
  return (
    <>
      <SelectField label="Shape" value={roof.shape} options={SHAPES} onChange={(shape) => patch({ shape })} />
      {roof.shape !== 'flat' && (
        <>
          <NumberField label="Pitch" unit="°" value={roof.pitch} min={1} max={60} onChange={(pitch) => patch({ pitch })} />
          <SelectField label="Ridge runs" value={roof.ridge} options={RIDGES} onChange={(ridge) => patch({ ridge })} />
        </>
      )}
      <NumberField label="Height above level" value={roof.base} min={0} max={50000} onChange={(base) => patch({ base })} />
      <NumberField label="Thickness" value={roof.thickness} min={20} max={2000} onChange={(thickness) => patch({ thickness })} />
    </>
  )
}

function MemberFields({ item, patch }: { item: Column | Beam; patch: (change: Partial<Item>) => void }) {
  return (
    <>
      <SelectField label="Material" value={item.material} options={MATERIALS} onChange={(material) => patch({ material })} />
      <NumberField label="Width" value={item.width} min={20} max={5000} onChange={(width) => patch({ width })} />
      <NumberField label="Depth" value={item.depth} min={20} max={5000} onChange={(depth) => patch({ depth })} />
      {item.kind === 'column' ? (
        <NumberField label="Height" value={item.height} min={100} max={50000} onChange={(height) => patch({ height })} />
      ) : (
        <>
          <NumberField label="Top above level" value={item.top} min={0} max={50000} onChange={(top) => patch({ top })} />
          <dl className="border-t border-black/10 pt-3"><Fact label="Length" value={`${Math.round(dist(item.a, item.b)).toLocaleString('en-GB')} mm`} /></dl>
        </>
      )}
    </>
  )
}

/* ---------- nothing selected: levels and quantities ---------- */

function DesignPanel({ editor }: { editor: Editor }) {
  const { saved, level, levelRow, commit, setLevel } = editor
  const groups = useMemo(() => quantities(saved), [saved])
  const nameId = useId()
  const rename = (patch: Partial<Design['levels'][number]>) => commit((now) => ({ ...now, levels: now.levels.map((row) => (row.id === level ? { ...row, ...patch } : row)) }))
  const [name, setName] = useState(levelRow.name)
  useEffect(() => setName(levelRow.name), [levelRow.name, level])

  const addLevel = (copy: boolean) => {
    const added = addLevelAbove(saved, level, copy)
    commit(added.design)
    setLevel(added.id)
  }
  const dropLevel = () => {
    const at = saved.levels.findIndex((row) => row.id === level)
    commit((now) => removeLevel(now, level))
    setLevel(saved.levels[at === 0 ? 1 : at - 1].id)
  }
  const setHeight = (height: number) => commit((now) => setLevelHeight(now, level, height))

  return (
    <div className="p-4">
      <Title>Levels</Title>
      <ul className="mt-2 space-y-1">
        {[...saved.levels].reverse().map((row) => (
          <li key={row.id}>
            <button type="button" aria-current={row.id === level ? 'true' : undefined} onClick={() => setLevel(row.id)} className={cn('flex w-full items-center justify-between rounded-lg px-3 py-2 text-left text-[13.5px] font-semibold', row.id === level ? 'bg-[var(--uq-ink)] text-white' : 'text-[var(--uq-ink)] hover:bg-[#f4f5f8]', FOCUS)}>
              <span className="truncate">{row.name}</span>
              <span className={cn('shrink-0 font-normal tabular-nums', row.id === level ? 'text-white/75' : 'text-[var(--uq-muted)]')}>{(row.height / 1000).toFixed(2)} m</span>
            </button>
          </li>
        ))}
      </ul>
      <div className="mt-3 space-y-3">
        <Field label="Name" id={nameId}>
          <input id={nameId} value={name} maxLength={60} onChange={(event) => setName(event.target.value)} onBlur={() => (name.trim() && name.trim() !== levelRow.name ? rename({ name: name.trim() }) : setName(levelRow.name))} onKeyDown={(event) => event.key === 'Enter' && event.currentTarget.blur()} className={INPUT} />
        </Field>
        <NumberField label="Floor to floor" value={levelRow.height} min={1000} max={20000} onChange={setHeight} />
        <div className="grid grid-cols-2 gap-2">
          <button type="button" className={cn(BUTTON, 'px-2')} onClick={() => addLevel(false)}><Plus className="h-4 w-4" />Level above</button>
          <button type="button" className={cn(BUTTON, 'px-2')} onClick={() => addLevel(true)} title="New level above with the same walls, floors, columns and beams"><ArrowUpToLine className="h-4 w-4" />Copy up</button>
        </div>
        {saved.levels.length > 1 && <button type="button" className={cn(BUTTON, 'w-full text-red-700')} onClick={dropLevel}><Trash2 className="h-4 w-4" />Delete {levelRow.name}</button>}
      </div>

      <h2 className="mt-6 text-base font-semibold text-[var(--uq-ink)]">Quantities</h2>
      {groups.length === 0 && <p className="mt-1 text-[13px] text-[var(--uq-muted)]">Draw something and the quantities appear here.</p>}
      {groups.map((group) => (
        <section key={group.title} className="mt-3">
          <h3 className="text-[13px] font-semibold text-[var(--uq-ink)]">{group.title}</h3>
          <dl className="mt-1 divide-y divide-black/10">
            {group.rows.map((row) => (
              <div key={row.label} className="py-1.5">
                <Fact label={row.label} value={row.value} />
                {row.note && <p className="text-[12px] text-[var(--uq-muted)]">{row.note}</p>}
              </div>
            ))}
          </dl>
        </section>
      ))}
      {groups.some((group) => group.title.startsWith('Wall framing')) && (
        <div className="mt-3 space-y-2">
          <SelectField label="Stud spacing" value={saved.studSpacing} options={[[300, '300 mm'], [400, '400 mm'], [600, '600 mm']]} onChange={(studSpacing) => commit((now) => ({ ...now, studSpacing }))} />
          <p className="text-[12.5px] leading-snug text-[var(--uq-muted)]">Layout only, using the estimation engine&apos;s section weights. An engineer still needs to size the members.</p>
        </div>
      )}
    </div>
  )
}
