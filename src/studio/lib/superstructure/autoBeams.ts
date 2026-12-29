/**
 * Picks a hot rolled section for every beam the structure asks for, so the estimate is complete
 * without anyone filling a form. These are estimating sizes from span and load, not a design: each
 * one is marked `auto`, shown as such, and replaced for good as soon as a person changes it.
 */
import type { EngineResult } from '../foundation/types'
import { runSuperstructure } from './engine'
import { isRoofFraming, P } from './rules'
import type { HrsDecision, HrsManual, HrsMarkupResult, SuperInputs, SuperOverrides } from './types'

/** Universal beams: designation, kg/m, plastic modulus cm³, second moment cm⁴. */
const BEAMS: Array<[name: string, kgPerM: number, zx: number, ix: number]> = [
  ['UB 152x89x16', 16, 123, 834],
  ['UB 178x102x19', 19, 171, 1360],
  ['UB 203x102x23', 23.1, 234, 2100],
  ['UB 254x102x25', 25.2, 306, 3410],
  ['UB 254x146x31', 31.1, 393, 4410],
  ['UB 305x165x40', 40.3, 623, 8500],
  ['UB 356x171x45', 45, 775, 12100],
  ['UB 356x171x51', 51, 896, 14100],
  ['UB 406x178x60', 60.1, 1200, 21600],
  ['UB 457x191x74', 74.3, 1650, 33300],
  ['UB 533x210x92', 92.1, 2360, 55200],
  ['UB 610x229x113', 113, 3280, 87300],
]
const POST = { section: 'SHS 100x100x5', kgPerM: 14.7 }

/** Working loads, kN/m²: self weight plus imposed. */
const FLOOR_LOAD = 4.5
const ROOF_LOAD = 1.75
/** Longest beam between posts. */
const POST_SPACING_MM = 6000
const YIELD = 275
const YOUNG = 205_000

export function pickBeam(spanMm: number, tributaryMm: number, loadKnM2: number) {
  const service = (loadKnM2 * tributaryMm) / 1000 // kN/m, the same number in N/mm
  const zx = (service * 1.5 * spanMm ** 2) / 8 / YIELD / 1000
  const ix = (5 * service * spanMm ** 4) / (384 * YOUNG * (spanMm / 360)) / 10_000
  return BEAMS.find(([, , z, i]) => z >= zx && i >= ix) ?? BEAMS[BEAMS.length - 1]
}

function decide(markup: HrsMarkupResult, foundation: EngineResult, inputs: SuperInputs): { decision: HrsDecision; posts: HrsManual | null } | null {
  const lengthMm = markup.lengthMm ?? markup.suggestedLengthMm
  if (!lengthMm || lengthMm <= 0) return null
  const index = inputs.levels.findIndex((level) => level.id === markup.levelId)
  const level = inputs.levels[index]
  const load = level && isRoofFraming(level.framingType) ? ROOF_LOAD : FLOOR_LOAD
  const quantity = Math.max(1, Math.round(markup.quantity ?? markup.suggestedQuantity ?? 1))
  const zone = foundation.zones.find((item) => markup.entityIds.includes(item.id))
  const choice = zone ? foundation.decisions.find((item) => item.zoneId === zone.id) : null
  const zoneSpan = choice?.spanMm ?? (zone ? Math.min(zone.Lx, zone.Ly) : 0)
  const tributary = markup.trigger === 'F-SPAN' && zoneSpan > 0 ? zoneSpan / (quantity + 1) : P('max_span_mm', inputs.parameterOverrides) / 2
  const bays = Math.max(1, Math.ceil(lengthMm / POST_SPACING_MM - 1e-9))
  const [section, kgPerM] = pickBeam(lengthMm / bays, tributary, load)
  const height = level?.ffhMm ?? 0
  const posts = (bays - 1) * quantity
  return {
    decision: { status: 'accepted', section, kgPerM, lengthMm, quantity, auto: true },
    posts:
      posts > 0 && height > 0 && index >= 0
        ? { id: `auto-post-${markup.id}`, description: `Posts under the ${markup.memberType}, every ${POST_SPACING_MM / 1000} m`, levelId: markup.levelId, section: POST.section, kgPerM: POST.kgPerM, lengthMm: height, quantity: posts * (index + 1), directKg: null, auto: true }
        : null,
  }
}

/** Overrides with every open beam filled in. Choices a person made are never touched. */
export function withAutoBeams(foundation: EngineResult, inputs: SuperInputs, overrides: SuperOverrides): SuperOverrides {
  let next: SuperOverrides = {
    ...overrides,
    hrsDecisions: Object.fromEntries(Object.entries(overrides.hrsDecisions).filter(([, item]) => !item.auto && item.status !== 'suggested')),
    hrsManual: overrides.hrsManual.filter((item) => !item.auto),
  }
  // A beam can create the need for another one, so look again until nothing is open.
  for (let round = 0; round < 4; round += 1) {
    const open = runSuperstructure({ foundation, inputs, overrides: next }).hrsMarkups.filter((item) => item.status === 'suggested')
    if (!open.length) break
    const decisions = { ...next.hrsDecisions }
    const manual = [...next.hrsManual]
    let changed = false
    for (const markup of open) {
      const chosen = decide(markup, foundation, inputs)
      if (!chosen) continue
      decisions[markup.id] = chosen.decision
      if (chosen.posts) manual.push(chosen.posts)
      changed = true
    }
    next = { ...next, hrsDecisions: decisions, hrsManual: manual }
    if (!changed) break
  }
  return next
}
