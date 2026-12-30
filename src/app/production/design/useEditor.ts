import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import {
  add, dist, duplicateIds, fitOpening, moveCorners, moveIds, newId, patchItem, patchOpening, polygonArea, project, removeIds, roomItems, same, sub, unit, wallsOn, wallThickness,
  type Beam, type Column, type Design, type Item, type Opening, type Pt, type Roof, type Wall, type WallType,
} from './model'
import { snap, type Snap } from './snap'

export type Tool = 'select' | 'wall' | 'room' | 'door' | 'window' | 'slab' | 'roof' | 'column' | 'beam' | 'measure'

export type Options = {
  grid: number
  wallType: WallType['id']
  roomFloor: boolean
  door: { width: number; height: number }
  window: { width: number; height: number; sill: number }
  slab: { thickness: number }
  roof: Pick<Roof, 'shape' | 'pitch' | 'ridge' | 'thickness'> & { overhang: number }
  column: Pick<Column, 'width' | 'depth' | 'material'>
  beam: Pick<Beam, 'width' | 'depth' | 'material'>
}

const START_OPTIONS: Options = {
  grid: 100,
  wallType: 'lgs-ext',
  roomFloor: true,
  door: { width: 900, height: 2100 },
  window: { width: 1200, height: 1200, sill: 900 },
  slab: { thickness: 200 },
  roof: { shape: 'gable', pitch: 12, ridge: 'x', thickness: 200, overhang: 400 },
  column: { width: 200, depth: 200, material: 'Steel' },
  beam: { width: 200, depth: 300, material: 'Steel' },
}

/** How many points a tool collects before it makes something. Null means it keeps going until finished. */
const POINTS: Record<Tool, number | null> = { select: 0, wall: 2, room: 2, door: 1, window: 1, slab: null, roof: 2, column: 1, beam: 2, measure: 2 }

type Drag =
  | { mode: 'move'; ids: ReadonlySet<string>; from: Pt; base: Design }
  | { mode: 'corner'; id: string; corner: Pt; base: Design }
  | { mode: 'vertex'; id: string; index: number; base: Design }
  | { mode: 'opening'; id: string; wall: string; grip: number; base: Design }

const LIMIT = 100

/** `group` names the run of changes the last step belongs to, so one AI request undoes in one go. */
type History = { past: Design[]; now: Design; future: Design[]; group?: string }

export function useEditor(initial: Design) {
  const [history, setHistory] = useState<History>({ past: [], now: initial, future: [] })
  const [preview, setPreview] = useState<Design | null>(null)
  const [level, setLevelState] = useState(initial.levels[0].id)
  const [tool, setToolState] = useState<Tool>('select')
  const [options, setOptions] = useState(START_OPTIONS)
  const [selection, setSelection] = useState<ReadonlySet<string>>(new Set())
  const [points, setPoints] = useState<Pt[]>([])
  const [cursor, setCursor] = useState<Snap | null>(null)
  const [hover, setHover] = useState<{ wall: Wall; opening: Opening } | null>(null)
  const [typed, setTyped] = useState('')
  const drag = useRef<Drag | null>(null)
  const chainStart = useRef<Pt | null>(null)

  const saved = history.now
  const design = preview ?? saved
  const levelRow = saved.levels.find((row) => row.id === level) ?? saved.levels[0]

  const commit = useCallback((change: Design | ((now: Design) => Design)) => {
    setHistory((state) => {
      const next = typeof change === 'function' ? change(state.now) : change
      if (next === state.now) return state
      return { past: [...state.past.slice(-LIMIT + 1), state.now], now: { ...next, updatedAt: Date.now() }, future: [] }
    })
  }, [])

  /** The committed design at this moment, also between renders, so several changes in a row build on each other. */
  const live = useRef(saved)
  live.current = saved
  const apply = useCallback((next: Design, group: string) => {
    if (next === live.current) return
    live.current = next
    setHistory((state) => ({
      past: state.group === group ? state.past : [...state.past.slice(-LIMIT + 1), state.now],
      now: { ...next, updatedAt: Date.now() },
      future: [],
      group,
    }))
  }, [])

  const clearDraft = useCallback(() => {
    setPoints([])
    setTyped('')
    setHover(null)
    chainStart.current = null
  }, [])

  const undo = useCallback(() => {
    clearDraft()
    setHistory((state) => (state.past.length ? { past: state.past.slice(0, -1), now: state.past[state.past.length - 1], future: [state.now, ...state.future] } : state))
  }, [clearDraft])
  const redo = useCallback(() => {
    clearDraft()
    setHistory((state) => (state.future.length ? { past: [...state.past, state.now], now: state.future[0], future: state.future.slice(1) } : state))
  }, [clearDraft])

  // Undo can remove the open level or selected elements.
  useEffect(() => {
    if (!saved.levels.some((row) => row.id === level)) setLevelState(saved.levels[0].id)
    setSelection((ids) => {
      if (!ids.size) return ids
      const alive = new Set(saved.items.flatMap((item) => (item.kind === 'wall' ? [item.id, ...item.openings.map((row) => row.id)] : [item.id])))
      const kept = [...ids].filter((id) => alive.has(id))
      return kept.length === ids.size ? ids : new Set(kept)
    })
  }, [level, saved])

  const setTool = useCallback((next: Tool) => {
    clearDraft()
    setCursor(null)
    setToolState(next)
    if (next !== 'select') setSelection(new Set())
  }, [clearDraft])

  const setLevel = useCallback((id: string) => {
    clearDraft()
    setSelection(new Set())
    setLevelState(id)
  }, [clearDraft])

  /** What the current tool would make from these points. */
  const make = useCallback((at: Pt[]): Item[] => {
    const last = at[at.length - 1]
    const height = levelRow.height
    if (tool === 'wall' && at.length === 2 && dist(at[0], at[1]) >= 50) return [{ kind: 'wall', id: newId(), level, type: options.wallType, a: at[0], b: at[1], height, openings: [] }]
    if (tool === 'beam' && at.length === 2 && dist(at[0], at[1]) >= 50) return [{ kind: 'beam', id: newId(), level, a: at[0], b: at[1], top: height, ...options.beam }]
    if (tool === 'column' && last) return [{ kind: 'column', id: newId(), level, at: last, height, ...options.column }]
    if (tool === 'slab' && at.length > 2 && polygonArea(at) > 10_000) return [{ kind: 'slab', id: newId(), level, points: at, ...options.slab }]
    if ((tool === 'room' || tool === 'roof') && at.length === 2) {
      const x0 = Math.min(at[0][0], at[1][0])
      const x1 = Math.max(at[0][0], at[1][0])
      const y0 = Math.min(at[0][1], at[1][1])
      const y1 = Math.max(at[0][1], at[1][1])
      if (x1 - x0 < 300 || y1 - y0 < 300) return []
      if (tool === 'roof') {
        const { overhang, ...roof } = options.roof
        return [{ kind: 'roof', id: newId(), level, a: [x0 - overhang, y0 - overhang], b: [x1 + overhang, y1 + overhang], base: height, ...roof }]
      }
      return roomItems(saved, level, at[0], at[1], { type: options.wallType, height }, options.roomFloor ? options.slab : undefined)
    }
    return []
  }, [level, levelRow.height, options, saved, tool])

  const ghosts = useMemo(() => (cursor && tool !== 'measure' ? make([...points, cursor.point]) : []), [cursor, make, points, tool])

  const place = useCallback((point: Pt) => {
    const needed = POINTS[tool]
    const next = [...points, point]
    setTyped('')
    if (needed === null) {
      if (points.length > 2 && same(point, points[0])) {
        const items = make(points)
        if (items.length) commit((now) => ({ ...now, items: [...now.items, ...items] }))
        clearDraft()
      } else if (!points.length || !same(point, points[points.length - 1])) setPoints(next)
      return
    }
    if (next.length < needed) {
      if (tool === 'wall') chainStart.current = point
      setPoints(next)
      return
    }
    if (tool === 'measure') {
      setPoints(next.length > 2 ? [point] : next)
      return
    }
    const items = make(next)
    if (!items.length) return
    const duplicate = items[0].kind === 'wall' && tool === 'wall' && wallsOn(saved, level).some((wall) => (same(wall.a, next[0]) && same(wall.b, point)) || (same(wall.b, next[0]) && same(wall.a, point)))
    if (!duplicate) commit((now) => ({ ...now, items: [...now.items, ...items] }))
    // Walls and beams chain from the last point until the loop closes.
    if (tool === 'wall' && !(chainStart.current && same(point, chainStart.current))) setPoints([point])
    else clearDraft()
  }, [clearDraft, commit, level, make, points, saved, tool])

  const finish = useCallback(() => {
    if (tool === 'slab' && points.length > 2) {
      const items = make(points)
      if (items.length) commit((now) => ({ ...now, items: [...now.items, ...items] }))
    }
    clearDraft()
  }, [clearDraft, commit, make, points, tool])

  const openingAt = useCallback((raw: Pt, reach: number) => {
    if (tool !== 'door' && tool !== 'window') return null
    let best: { wall: Wall; along: number; away: number } | null = null
    for (const wall of wallsOn(saved, level)) {
      const near = project(raw, wall.a, wall.b)
      if (near.away <= Math.max(reach * 1.5, wallThickness(wall)) && (!best || near.away < best.away)) best = { wall, along: near.along, away: near.away }
    }
    if (!best) return null
    const step = options.grid || 1
    const at = Math.round(best.along / step) * step
    const opening = fitOpening(best.wall, tool === 'door' ? { kind: 'door', at, sill: 0, ...options.door } : { kind: 'window', at, ...options.window })
    return opening ? { wall: best.wall, opening } : null
  }, [level, options, saved, tool])

  /** Pointer moved over the drawing. `reach` is the snap distance in millimetres. */
  const move = useCallback((raw: Pt, reach: number, straight = false) => {
    const held = drag.current
    if (held) {
      if (held.mode === 'move') {
        const step = options.grid || 1
        const by: Pt = [Math.round((raw[0] - held.from[0]) / step) * step, Math.round((raw[1] - held.from[1]) / step) * step]
        setPreview(by[0] || by[1] ? moveIds(held.base, held.ids, straight ? (Math.abs(by[0]) > Math.abs(by[1]) ? [by[0], 0] : [0, by[1]]) : by) : null)
      } else if (held.mode === 'corner') {
        const item = held.base.items.find((row) => row.id === held.id)
        if (!item || (item.kind !== 'wall' && item.kind !== 'beam' && item.kind !== 'roof')) return
        const far = same(item.a, held.corner) ? item.b : item.a
        const joined = new Set(held.base.items.filter((row) => row.id === item.id || (row.kind === 'wall' && (same(row.a, held.corner) || same(row.b, held.corner)))).map((row) => row.id))
        const hit = snap(raw, { design: held.base, level, from: item.kind === 'roof' ? undefined : far, reach, grid: options.grid, straight, ignore: joined })
        setCursor(hit)
        if (item.kind === 'wall') setPreview(moveCorners(held.base, level, [held.corner], sub(hit.point, held.corner)))
        else setPreview(patchItem(held.base, item.id, same(item.a, held.corner) ? { a: hit.point } : { b: hit.point }))
      } else if (held.mode === 'vertex') {
        const hit = snap(raw, { design: held.base, level, reach, grid: options.grid })
        setCursor(hit)
        const item = held.base.items.find((row) => row.id === held.id)
        if (item?.kind === 'slab') setPreview(patchItem(held.base, held.id, { points: item.points.map((p, i) => (i === held.index ? hit.point : p)) }))
      } else {
        const wall = held.base.items.find((row) => row.id === held.wall)
        if (wall?.kind !== 'wall') return
        const step = options.grid || 1
        setPreview(patchOpening(held.base, held.id, { at: Math.round((project(raw, wall.a, wall.b).along - held.grip) / step) * step }))
      }
      return
    }
    if (tool === 'select') return
    if (tool === 'door' || tool === 'window') {
      setHover(openingAt(raw, reach))
      return
    }
    const rectangle = tool === 'room' || tool === 'roof'
    setCursor(snap(raw, { design: saved, level, from: rectangle || tool === 'measure' && points.length !== 1 ? undefined : points[points.length - 1], points: tool === 'slab' ? points : [], reach, grid: options.grid, straight }))
  }, [level, openingAt, options.grid, points, saved, tool])

  /** Click with a drawing tool. */
  const press = useCallback((raw: Pt, reach: number, straight = false) => {
    if (tool === 'select') return
    if (tool === 'door' || tool === 'window') {
      const found = openingAt(raw, reach)
      if (!found) return
      commit((now) => patchItem(now, found.wall.id, { openings: [...found.wall.openings, found.opening] }))
      setHover(null)
      return
    }
    const rectangle = tool === 'room' || tool === 'roof'
    const start = tool === 'measure' && points.length === 2 ? [] : points
    if (start !== points) setPoints([])
    const hit = snap(raw, { design: saved, level, from: rectangle ? undefined : start[start.length - 1], points: tool === 'slab' ? points : [], reach, grid: options.grid, straight })
    setCursor(hit)
    if (start !== points) setPoints([hit.point])
    else place(hit.point)
  }, [commit, level, openingAt, options.grid, place, points, saved, tool])

  const select = useCallback((id: string | null, extend = false) => {
    setSelection((ids) => {
      if (!id) return extend ? ids : new Set()
      if (!extend) return new Set([id])
      const next = new Set(ids)
      if (!next.delete(id)) next.add(id)
      return next
    })
  }, [])

  /** Pointer pressed on an element, a corner handle or an opening in the plan. */
  const grab = useCallback((id: string, raw: Pt, handle: { corner?: Pt; index?: number } | null, extend: boolean) => {
    if (handle?.corner) {
      drag.current = { mode: 'corner', id, corner: handle.corner, base: saved }
      return
    }
    if (handle?.index !== undefined) {
      drag.current = { mode: 'vertex', id, index: handle.index, base: saved }
      return
    }
    const wall = saved.items.find((item): item is Wall => item.kind === 'wall' && item.openings.some((row) => row.id === id))
    if (extend) {
      select(id, true)
      return
    }
    if (!selection.has(id)) select(id)
    if (wall) {
      const opening = wall.openings.find((row) => row.id === id)!
      drag.current = { mode: 'opening', id, wall: wall.id, grip: project(raw, wall.a, wall.b).along - opening.at, base: saved }
    } else drag.current = { mode: 'move', ids: selection.has(id) ? selection : new Set([id]), from: raw, base: saved }
  }, [saved, select, selection])

  const release = useCallback(() => {
    const held = drag.current
    if (!held) return
    drag.current = null
    // Something else changed the design during the drag: keep that and let go of the drag.
    if (preview && held.base === saved) commit(preview)
    setPreview(null)
    setCursor(null)
  }, [commit, preview, saved])

  const remove = useCallback(() => {
    if (!selection.size) return
    commit((now) => removeIds(now, selection))
    setSelection(new Set())
  }, [commit, selection])

  const duplicate = useCallback(() => {
    const copy = duplicateIds(saved, selection, [500, -500])
    if (!copy.ids.length) return
    commit(copy.design)
    setSelection(new Set(copy.ids))
  }, [commit, saved, selection])

  /** Typed sizes: one number for a length, two for a rectangle. */
  const applyTyped = useCallback(() => {
    const numbers = typed.split(/[x,*\s]+/i).filter(Boolean).map(Number)
    const from = points[points.length - 1]
    if (!from || !cursor || !numbers.length || numbers.some((n) => !Number.isFinite(n) || n <= 0)) return
    const toward = sub(cursor.point, from)
    if (tool === 'room' || tool === 'roof') {
      if (numbers.length < 2) return
      place([from[0] + (toward[0] < 0 ? -1 : 1) * numbers[0], from[1] + (toward[1] < 0 ? -1 : 1) * numbers[1]])
    } else if (Math.hypot(...toward) > 0) {
      const p = add(from, unit(toward), numbers[0])
      place([Math.round(p[0] * 10) / 10, Math.round(p[1] * 10) / 10])
    }
  }, [cursor, place, points, tool, typed])

  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      const target = event.target as HTMLElement | null
      if (target?.closest('input, textarea, select, [contenteditable="true"], [role="dialog"]')) return
      const key = event.key
      const command = event.ctrlKey || event.metaKey
      if (command) {
        const letter = key.toLowerCase()
        if (letter === 'z') {
          event.preventDefault()
          if (event.shiftKey) redo()
          else undo()
        } else if (letter === 'y') {
          event.preventDefault()
          redo()
        } else if (letter === 'd' && selection.size) {
          event.preventDefault()
          duplicate()
        }
        return
      }
      if (event.altKey) return
      if (points.length && tool !== 'measure') {
        if (/^[0-9]$/.test(key) || (typed && /^[.x, ]$/i.test(key))) {
          event.preventDefault()
          setTyped((value) => value + key)
          return
        }
        if (key === 'Backspace') {
          event.preventDefault()
          if (typed) setTyped((value) => value.slice(0, -1))
          else setPoints((value) => value.slice(0, -1))
          return
        }
        if (key === 'Enter') {
          event.preventDefault()
          if (typed) applyTyped()
          else finish()
          return
        }
      }
      if (key === 'Escape') {
        if (drag.current) {
          drag.current = null
          setPreview(null)
        } else if (typed) setTyped('')
        else if (points.length) clearDraft()
        else if (tool !== 'select') setTool('select')
        else setSelection(new Set())
        return
      }
      if ((key === 'Delete' || key === 'Backspace') && selection.size) {
        event.preventDefault()
        remove()
        return
      }
      const nudge: Record<string, Pt> = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, 1], ArrowDown: [0, -1] }
      if (nudge[key] && selection.size) {
        event.preventDefault()
        const step = options.grid || 10
        commit((now) => moveIds(now, selection, [nudge[key][0] * step, nudge[key][1] * step]))
        return
      }
      const row = TOOLS.find((entry) => entry.key === key.toUpperCase())
      if (row) setTool(row.id)
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [applyTyped, clearDraft, commit, duplicate, finish, options.grid, points.length, redo, remove, selection, setTool, tool, typed, undo])

  return {
    design, saved, level, levelRow, tool, options, selection, points, cursor, hover, ghosts, typed,
    canUndo: history.past.length > 0, canRedo: history.future.length > 0,
    commit, apply, live, group: history.group, undo, redo, setTool, setSelection, setLevel, setOptions, select, move, press, finish, grab, release, remove, duplicate,
    leave: useCallback(() => {
      if (!drag.current) {
        setCursor(null)
        setHover(null)
      }
    }, []),
    dragging: () => drag.current !== null,
  }
}

export type Editor = ReturnType<typeof useEditor>

export const TOOLS: Array<{ id: Tool; name: string; key: string; hint: string }> = [
  { id: 'select', name: 'Select', key: 'V', hint: 'Click an element to select it, drag to move it. Shift-click adds more.' },
  { id: 'wall', name: 'Wall', key: 'W', hint: 'Click each corner. Type a length and press Enter for an exact size. Esc ends the run.' },
  { id: 'room', name: 'Room', key: 'R', hint: 'Click two opposite corners, or type a size such as 6000x4000 and press Enter.' },
  { id: 'door', name: 'Door', key: 'D', hint: 'Click a wall to place a door.' },
  { id: 'window', name: 'Window', key: 'N', hint: 'Click a wall to place a window.' },
  { id: 'slab', name: 'Floor', key: 'F', hint: 'Click each corner. Click the first corner again, or press Enter, to finish.' },
  { id: 'roof', name: 'Roof', key: 'O', hint: 'Click two opposite corners of the building.' },
  { id: 'column', name: 'Column', key: 'C', hint: 'Click to place a column.' },
  { id: 'beam', name: 'Beam', key: 'B', hint: 'Click where the beam starts and ends.' },
  { id: 'measure', name: 'Measure', key: 'M', hint: 'Click two points to read the distance.' },
]
