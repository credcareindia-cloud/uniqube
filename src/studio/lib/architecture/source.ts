import { openingsFromPlan } from './openings.ts'
import type { EngineResult } from '../foundation/types'
import type { SuperState } from '../superstructure/run'
import type { ArchLevel, ArchRoof, ArchSource } from './types'

/** Depth of floor framing between the ceiling and the floor above, when the structure has not run. */
const FLOOR_ZONE_MM = 600

/** Everything architecture measures, read from the floor plan and the structure. */
export function architectureSource(foundation: EngineResult | null, structure: SuperState | null): ArchSource {
  const inputs = structure?.inputs.levels ?? []
  const results = structure?.result?.levels ?? []
  // Every level row is a storey. Its framing is what it carries, so a roof row is still a floor to finish.
  const levels: ArchLevel[] = inputs
    .filter((row) => row.plan !== 'none')
    .map((row) => {
      const own = results.find((level) => level.levelId === row.id)
      const clear = own?.heightMm ?? (row.ffhMm ? row.ffhMm - (row.framingType === 'pitched_roof' ? 0 : FLOOR_ZONE_MM) : null)
      return { id: row.id, name: row.name, heightMm: row.ffhMm, clearMm: clear && clear > 0 ? clear : row.ffhMm }
    })
  const parapets = results.map((level) => level.parapet).filter((item) => item && item.heightMm > 0)
  const parapetMm = parapets.reduce((sum, item) => sum + item!.runs.reduce((run, wall) => run + wall.lengthMm, 0), 0)
  const pitched = results.map((level) => level.roof).find(Boolean) ?? null
  const footprintM2 = foundation?.footprint.areaM2 ?? 0
  const perimeterM = foundation?.footprint.perimeterM ?? 0
  const roof: ArchRoof | null =
    pitched && pitched.sections.some((item) => item.slopeAreaM2 > 0)
      ? {
          kind: 'pitched',
          areaM2: pitched.sections.reduce((sum, item) => sum + item.slopeAreaM2, 0),
          planM2: pitched.sections.reduce((sum, item) => sum + item.planAreaM2, 0),
          eavesM: pitched.sections.reduce((sum, item) => sum + item.eavesM, 0),
          flashingM: perimeterM + pitched.sections.reduce((sum, item) => sum + item.ridgeLengthMm / 1000, 0),
        }
      : footprintM2 > 0
        ? { kind: 'flat', areaM2: footprintM2, planM2: footprintM2, eavesM: perimeterM / 2, flashingM: perimeterM }
        : null
  return {
    foundationReady: Boolean(foundation),
    footprintM2,
    perimeterM,
    footprint: foundation?.footprint.polygon ?? [],
    walls: (foundation?.walls ?? []).map((wall) => ({
      id: wall.id,
      external: wall.isExternal,
      lengthMm: wall.length,
      axis: wall.axis,
      pos: wall.pos,
      a: wall.a,
      b: wall.b,
      thickness: wall.thickness,
      openings: wall.openings.map((opening) => ({ id: opening.id, type: opening.type, widthMm: opening.width, position: opening.position, heightMm: opening.height ?? null, tag: opening.tag ?? '', name: opening.name ?? '' })),
    })),
    rooms: (foundation?.rooms ?? []).map((room) => ({ id: room.id, label: room.label, category: room.category, areaM2: room.areaM2, bbox: room.bbox })),
    levels,
    parapet: parapetMm > 0 ? { lengthMm: parapetMm, heightMm: parapets[0]!.heightMm } : null,
    roof,
    openings: foundation?.openings ?? openingsFromPlan(foundation?.walls ?? []),
  }
}
