import type { EngineResult } from './foundation/types'
import type { SuperResult } from './superstructure/types'

export type GeometryStage = 'sub_structure' | 'super_structure'
export type GeometryKind = 'zone' | 'wall' | 'run' | 'line'

export interface GeometryBBox {
  x0: number
  y0: number
  x1: number
  y1: number
}

export interface GeometrySelection {
  projectId: string
  projectNumber: number
  stage: GeometryStage
  revision: {
    ranAt: string
    drawingNo: string | null
    sourcePage: number | null
    fileId: string | null
    scale: string | null
  }
  region: {
    kind: GeometryKind
    id: string
    label: string
    bbox: GeometryBBox | null
    relatedIds: string[]
  }
}

export type GeometryChange =
  | { type: 'zone_direction'; zoneId: string; direction: 'x' | 'y' | null }
  | { type: 'wall_class'; wallId: string; class: 'LB' | 'NLB' | null }
  | { type: 'wall_support'; wallId: string; promote: boolean }
  | { type: 'add_beam'; axis: 'h' | 'v'; pos: number; a: number; b: number }
  | { type: 'hrs_decision'; markupId: string; status: 'accepted' | 'deleted' | 'suggested'; section?: string | null }

export interface GeometryProposal {
  status: 'proposed'
  summary: string
  selectionKey: string
  revisionRanAt: string
  change: GeometryChange
  selection?: GeometrySelection
}

export interface GeometrySnapshot {
  foundation: EngineResult | null
  superstructure: SuperResult | null
}

const STAGE_LABEL: Record<GeometryStage, string> = {
  sub_structure: 'Sub structure',
  super_structure: 'Super structure',
}

export function selectionKey(selection: GeometrySelection): string {
  return [selection.projectId, selection.stage, selection.revision.ranAt, selection.region.kind, selection.region.id].join('|')
}

export function describeSelection(selection: GeometrySelection): string {
  const sheet = [selection.revision.drawingNo, selection.revision.sourcePage != null ? `page ${selection.revision.sourcePage}` : null]
    .filter(Boolean)
    .join(', ')
  return [
    `Project ${selection.projectNumber} (${selection.projectId}).`,
    `Stage: ${STAGE_LABEL[selection.stage]}.`,
    `Geometry revision: ${selection.revision.ranAt}${sheet ? `, ${sheet}` : ''}${selection.revision.scale ? `, scale ${selection.revision.scale}` : ''}.`,
    `Selected region: ${selection.region.label} [${selection.region.kind} ${selection.region.id}].`,
    selection.region.bbox
      ? `Bounds mm: x ${Math.round(selection.region.bbox.x0)}–${Math.round(selection.region.bbox.x1)}, y ${Math.round(selection.region.bbox.y0)}–${Math.round(selection.region.bbox.y1)}.`
      : '',
    selection.region.relatedIds.length ? `Related ids: ${selection.region.relatedIds.join(', ')}.` : '',
    'Change only this selected region. Do not change other zones, walls, beams or levels.',
  ]
    .filter(Boolean)
    .join(' ')
}

function zoneBox(zone: { bbox: GeometryBBox }): GeometryBBox {
  return { ...zone.bbox }
}

function wallBox(wall: { axis: 'h' | 'v'; pos: number; a: number; b: number; thickness: number }): GeometryBBox {
  const t = Math.max(wall.thickness, 1) / 2
  return wall.axis === 'h'
    ? { x0: wall.a, y0: wall.pos - t, x1: wall.b, y1: wall.pos + t }
    : { x0: wall.pos - t, y0: wall.a, x1: wall.pos + t, y1: wall.b }
}

function overlaps(a: GeometryBBox, b: GeometryBBox): boolean {
  return a.x0 <= b.x1 && a.x1 >= b.x0 && a.y0 <= b.y1 && a.y1 >= b.y0
}

function beamBox(beam: { axis: 'h' | 'v'; pos: number; a: number; b: number }): GeometryBBox {
  return beam.axis === 'h'
    ? { x0: Math.min(beam.a, beam.b), y0: beam.pos, x1: Math.max(beam.a, beam.b), y1: beam.pos }
    : { x0: beam.pos, y0: Math.min(beam.a, beam.b), x1: beam.pos, y1: Math.max(beam.a, beam.b) }
}

export function selectionFromFoundation(
  projectId: string,
  result: EngineResult,
  kind: 'zone' | 'wall',
  id: string,
): GeometrySelection | { error: string } {
  const projectNumber = Number(/^p(\d+)$/.exec(projectId)?.[1])
  if (!projectNumber) return { error: 'This estimate is not attached to a project.' }
  if (kind === 'zone') {
    const zone = result.zones.find((item) => item.id === id)
    if (!zone) return { error: `No floor area ${id} on this drawing.` }
    return {
      projectId,
      projectNumber,
      stage: 'sub_structure',
      revision: {
        ranAt: result.ranAt,
        drawingNo: result.level.drawingNo,
        sourcePage: result.level.sourcePage,
        fileId: result.level.fileId,
        scale: result.scale.label,
      },
      region: {
        kind: 'zone',
        id: zone.id,
        label: `Floor area ${(zone.Lx / 1000).toFixed(2)} × ${(zone.Ly / 1000).toFixed(2)} m`,
        bbox: zoneBox(zone),
        relatedIds: [...zone.boundingSupportIds, ...zone.roomIds],
      },
    }
  }
  const wall = result.walls.find((item) => item.id === id)
  if (!wall) return { error: `No wall ${id} on this drawing.` }
  return {
    projectId,
    projectNumber,
    stage: 'sub_structure',
    revision: {
      ranAt: result.ranAt,
      drawingNo: result.level.drawingNo,
      sourcePage: result.level.sourcePage,
      fileId: result.level.fileId,
      scale: result.scale.label,
    },
    region: {
      kind: 'wall',
      id: wall.id,
      label: `${wall.isExternal ? 'External' : 'Internal'} wall ${(wall.length / 1000).toFixed(2)} m`,
      bbox: wallBox(wall),
      relatedIds: wall.openings.map((opening) => opening.id),
    },
  }
}

export function selectionFromSuper(
  projectId: string,
  foundation: EngineResult,
  result: SuperResult,
  kind: GeometryKind,
  id: string,
  levelId?: string,
): GeometrySelection | { error: string } {
  const projectNumber = Number(/^p(\d+)$/.exec(projectId)?.[1])
  if (!projectNumber) return { error: 'This estimate is not attached to a project.' }
  const revision = {
    ranAt: result.ranAt,
    drawingNo: foundation.level.drawingNo,
    sourcePage: foundation.level.sourcePage,
    fileId: foundation.level.fileId,
    scale: foundation.scale.label,
  }
  if (kind === 'zone') {
    const zone = foundation.zones.find((item) => item.id === id)
    if (!zone) return { error: `No floor area ${id} on this drawing.` }
    const beams = result.hrsMarkups.filter((item) => item.entityIds.includes(zone.id)).map((item) => item.id)
    return {
      projectId,
      projectNumber,
      stage: 'super_structure',
      revision,
      region: {
        kind: 'zone',
        id: zone.id,
        label: `Floor area ${(zone.Lx / 1000).toFixed(2)} × ${(zone.Ly / 1000).toFixed(2)} m`,
        bbox: zoneBox(zone),
        relatedIds: [...zone.boundingSupportIds, ...beams],
      },
    }
  }
  if (kind === 'run') {
    const run = result.levels.flatMap((level) => level.wallRuns).find((item) => item.id === id)
    if (!run) return { error: `No wall ${id} on this drawing.` }
    if (levelId && run.levelId !== levelId) return { error: `Wall ${id} is not on the open level.` }
    const beams = result.hrsMarkups.filter((item) => item.entityIds.includes(run.id)).map((item) => item.id)
    return {
      projectId,
      projectNumber,
      stage: 'super_structure',
      revision,
      region: {
        kind: 'run',
        id: run.id,
        label: `${run.external ? 'External' : 'Internal'} wall ${(run.lengthMm / 1000).toFixed(2)} m`,
        bbox: wallBox({ axis: run.axis, pos: run.pos, a: run.a, b: run.b, thickness: 150 }),
        relatedIds: [...run.sourceWallIds, ...beams],
      },
    }
  }
  if (kind === 'line') {
    const line = [...result.levels.map((level) => level.floor), result.suspendedFloor]
      .flatMap((floor) => floor?.trussLines ?? [])
      .find((item) => item.id === id)
    if (!line) return { error: `No truss line ${id} on this drawing.` }
    const zones = foundation.zones.filter((zone) => line.zoneIds.includes(zone.id))
    const bbox = zones.length
      ? {
          x0: Math.min(...zones.map((zone) => zone.bbox.x0)),
          y0: Math.min(...zones.map((zone) => zone.bbox.y0)),
          x1: Math.max(...zones.map((zone) => zone.bbox.x1)),
          y1: Math.max(...zones.map((zone) => zone.bbox.y1)),
        }
      : null
    return {
      projectId,
      projectNumber,
      stage: 'super_structure',
      revision,
      region: {
        kind: 'line',
        id: line.id,
        label: `Truss line ${line.spansMm.map((span) => (span / 1000).toFixed(2)).join(' + ')} m`,
        bbox,
        relatedIds: [...line.zoneIds],
      },
    }
  }
  return selectionFromFoundation(projectId, foundation, 'wall', id)
}

export function currentRevision(selection: GeometrySelection, snapshot: GeometrySnapshot): string | null {
  if (selection.stage === 'sub_structure') return snapshot.foundation?.ranAt ?? null
  return snapshot.superstructure?.ranAt ?? null
}

export function selectionStillPresent(selection: GeometrySelection, snapshot: GeometrySnapshot): boolean {
  if (selection.region.kind === 'zone') return Boolean(snapshot.foundation?.zones.some((zone) => zone.id === selection.region.id))
  if (selection.region.kind === 'wall') return Boolean(snapshot.foundation?.walls.some((wall) => wall.id === selection.region.id))
  if (selection.region.kind === 'run') {
    return Boolean(snapshot.superstructure?.levels.some((level) => level.wallRuns.some((run) => run.id === selection.region.id)))
  }
  const floors = [...(snapshot.superstructure?.levels.map((level) => level.floor) ?? []), snapshot.superstructure?.suspendedFloor]
  return floors.some((floor) => floor?.trussLines.some((line) => line.id === selection.region.id))
}

function allowedIds(selection: GeometrySelection): Set<string> {
  return new Set([selection.region.id, ...selection.region.relatedIds])
}

export function validateProposal(
  selection: GeometrySelection | null,
  snapshot: GeometrySnapshot,
  raw: unknown,
): GeometryProposal | { error: string } {
  if (!selection) return { error: 'No area is attached to this chat. Select an area and press Add to chat.' }
  if (!raw || typeof raw !== 'object') return { error: 'The proposed change was empty.' }
  const row = raw as Record<string, unknown>
  const summary = typeof row.summary === 'string' ? row.summary.trim() : ''
  if (!summary) return { error: 'The proposed change needs a one-line summary.' }
  const current = currentRevision(selection, snapshot)
  if (!current) return { error: 'The drawing for this stage has not been worked out yet.' }
  if (selection.revision.ranAt !== current) {
    return { error: 'This selection is from an earlier drawing. Select the area again and add it to the chat.' }
  }
  if (!selectionStillPresent(selection, snapshot)) {
    return { error: 'The selected area is no longer on this drawing. Select it again.' }
  }
  const change = row.change && typeof row.change === 'object' ? (row.change as Record<string, unknown>) : row
  const type = String(change.type ?? '')
  const ids = allowedIds(selection)

  if (type === 'zone_direction') {
    const zoneId = String(change.zoneId ?? '')
    if (selection.region.kind !== 'zone' || zoneId !== selection.region.id) {
      return { error: 'A span change must stay on the selected floor area.' }
    }
    const direction = change.direction === 'x' || change.direction === 'y' ? change.direction : change.direction == null ? null : undefined
    if (direction === undefined) return { error: 'Span direction must be left to right, top to bottom, or automatic.' }
    return { status: 'proposed', summary: summary.slice(0, 240), selectionKey: selectionKey(selection), revisionRanAt: current, change: { type, zoneId, direction } }
  }

  if (type === 'wall_class') {
    const wallId = String(change.wallId ?? '')
    const wallOk = selection.region.kind === 'wall' ? wallId === selection.region.id : selection.region.kind === 'run' && ids.has(wallId)
    if (!wallOk) return { error: 'A wall-class change must stay on the selected wall.' }
    const cls = change.class === 'LB' || change.class === 'NLB' ? change.class : change.class == null ? null : undefined
    if (cls === undefined) return { error: 'Wall class must be carries load, light partition, or automatic.' }
    return { status: 'proposed', summary: summary.slice(0, 240), selectionKey: selectionKey(selection), revisionRanAt: current, change: { type, wallId, class: cls } }
  }

  if (type === 'wall_support') {
    const wallId = String(change.wallId ?? '')
    const wallOk = selection.region.kind === 'wall' ? wallId === selection.region.id : selection.region.kind === 'run' && ids.has(wallId)
    if (!wallOk) return { error: 'A support change must stay on the selected wall.' }
    if (typeof change.promote !== 'boolean') return { error: 'Say whether the floor rests on this wall.' }
    return { status: 'proposed', summary: summary.slice(0, 240), selectionKey: selectionKey(selection), revisionRanAt: current, change: { type, wallId, promote: change.promote } }
  }

  if (type === 'add_beam') {
    if (selection.region.kind !== 'zone' || !selection.region.bbox) return { error: 'A beam can be proposed only for a selected floor area.' }
    const axis = change.axis === 'h' || change.axis === 'v' ? change.axis : null
    const pos = Number(change.pos)
    const a = Number(change.a)
    const b = Number(change.b)
    if (!axis || ![pos, a, b].every(Number.isFinite) || a === b) return { error: 'A beam needs an axis, a position, and two different ends, in millimetres.' }
    if (!overlaps(selection.region.bbox, beamBox({ axis, pos, a, b }))) {
      return { error: 'The beam must sit inside the selected floor area.' }
    }
    return { status: 'proposed', summary: summary.slice(0, 240), selectionKey: selectionKey(selection), revisionRanAt: current, change: { type, axis, pos, a, b } }
  }

  if (type === 'hrs_decision') {
    if (selection.stage !== 'super_structure') return { error: 'Steel-beam decisions belong to Super structure.' }
    const markupId = String(change.markupId ?? '')
    const markup = snapshot.superstructure?.hrsMarkups.find((item) => item.id === markupId)
    if (!markup) return { error: `No steel beam ${markupId} on this drawing.` }
    if (!markup.entityIds.some((id) => ids.has(id))) return { error: 'That steel beam is outside the selected area.' }
    const status = change.status === 'accepted' || change.status === 'deleted' || change.status === 'suggested' ? change.status : null
    if (!status) return { error: 'A steel beam can be accepted, removed, or left as suggested.' }
    const section = change.section == null || change.section === '' ? null : String(change.section)
    return { status: 'proposed', summary: summary.slice(0, 240), selectionKey: selectionKey(selection), revisionRanAt: current, change: { type, markupId, status, section } }
  }

  return { error: 'That change is not one the engine can make on a selected area.' }
}

export function readAttachedSelection(raw: unknown): GeometrySelection | null {
  if (!raw || typeof raw !== 'object') return null
  const row = raw as GeometrySelection
  if (!row.projectId || !row.stage || !row.revision?.ranAt || !row.region?.id || !row.region?.kind) return null
  return row
}
