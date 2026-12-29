/**
 * Works the whole estimate out by itself: sub structure, super structure, architecture, MEP, then
 * the bill and the dry cost. It runs when a project first has a readable plan, and again when a
 * person presses Rerun after changing a value. Prices never need a rerun; they apply at once.
 */
import { useCallback, useEffect, useRef, useState } from 'react'
import { create } from 'zustand'
import { useAppStore } from '../store'
import type { JobInputs, ProjectContext } from '../types'
import { ASSUMED, fillAssumedInputs } from './estimatorPrefill'
import { runEstimatorPrefill } from './runEstimatorPrefill'
import { ARCH_VERSION, runArchitecture } from './architecture/engine'
import { loadArchState, saveArchState } from './architecture/run'
import { architectureSource } from './architecture/source'
import { syncDryCost } from './dryCost'
import { floorName } from './elements'
import { FOUNDATION_RUN_VERSION, foundationRunKey, loadEngineState, runEngineForProject, saveEngineState, type EngineState } from './foundation/run'
import { DEFAULT_LABOUR_DAY_RATE } from './labourNorms'
import { withOpenings } from './architecture/openings'
import { refreshMeasured } from './measured'
import { MEP_VERSION, runMep } from './mep/engine'
import { mepFromPlan, mergePlanTrades } from './mep/fromPlan'
import { loadMepState, saveMepState } from './mep/run'
import { loadSuperState, resizeLevels, runSuper, saveSuperState, SUPER_RUN_VERSION } from './superstructure/run'

/** Changes when any rule changes, so saved projects are worked out again when they are next opened. */
export const RULES_VERSION = `${FOUNDATION_RUN_VERSION}.${SUPER_RUN_VERSION}.${ARCH_VERSION}.${MEP_VERSION}`

export const RUN_STEPS = ['Sub structure', 'Super structure', 'Architecture', 'MEP', 'Bill and dry cost'] as const

export { ASSUMED }
const FLOOR_HEIGHT_MM = 3600

interface AutoRun {
  projectId: string | null
  status: 'idle' | 'running' | 'failed'
  step: number
  /** Why the last run stopped, in words for the estimator. */
  problem: string | null
  /** Counts finished runs. Open pages reload their figures when it changes. */
  epoch: number
}

export const useAutoRun = create<AutoRun>(() => ({ projectId: null, status: 'idle', step: 0, problem: null, epoch: 0 }))

/** The Settings values the engines read. */
export function settingsKey(ctx: ProjectContext): string {
  const input = ctx.jobInputs
  return JSON.stringify([ASSUMED.map(({ key }) => input?.[key] ?? null), ctx.floors.filter((floor) => floor.level >= 1).map((floor) => floor.heightMm)])
}

/** A value the engines use was changed since the last run. */
export function needsRerun(ctx: ProjectContext): boolean {
  const measured = ctx.measured
  if (!measured?.rulesVersion) return false
  return Boolean(ctx.rerun) || (measured.settingsKey != null && measured.settingsKey !== settingsKey(ctx))
}

export function markChanged() {
  const store = useAppStore.getState()
  if (store.projectContext.measured?.rulesVersion && !store.projectContext.rerun) store.setProjectContext({ rerun: true })
}

// ——— edits waiting to be saved ———

const waiting = new Map<string, { timer: number; save: () => Promise<void> }>()

async function flushEdits() {
  const all = [...waiting.values()]
  waiting.clear()
  for (const item of all) {
    window.clearTimeout(item.timer)
    await item.save()
  }
}

/**
 * One engine's saved inputs for a page. Edits show at once, save shortly after, and switch on the
 * Rerun button. The figures on the page stay from the last run until then.
 */
export function useEngineState<T>(name: string, projectId: string, load: (projectId: string) => Promise<T>, save: (projectId: string, state: T) => Promise<void>) {
  const epoch = useAutoRun((s) => s.epoch)
  const [state, setState] = useState<T | null>(null)
  const [error, setError] = useState<string | null>(null)
  const latest = useRef<T | null>(null)
  const calls = useRef({ load, save })
  calls.current = { load, save }

  useEffect(() => {
    latest.current = null
    setState(null)
  }, [projectId])

  useEffect(() => {
    let alive = true
    calls.current
      .load(projectId)
      .then((loaded) => {
        if (!alive || waiting.has(`${projectId}:${name}`)) return
        latest.current = loaded
        setState(loaded)
        setError(null)
      })
      .catch((err: unknown) => alive && setError(err instanceof Error ? err.message : 'This page could not be opened.'))
    return () => {
      alive = false
    }
  }, [projectId, epoch, name])

  const edit = useCallback(
    (patch: (current: T) => T) => {
      if (!latest.current || useAutoRun.getState().status === 'running') return
      const next = patch(latest.current)
      latest.current = next
      setState(next)
      markChanged()
      const key = `${projectId}:${name}`
      const before = waiting.get(key)
      if (before) window.clearTimeout(before.timer)
      const write = async () => {
        waiting.delete(key)
        try {
          await calls.current.save(projectId, next)
          setError(null)
        } catch (err) {
          setError(err instanceof Error ? err.message : 'Your change could not be saved.')
        }
      }
      waiting.set(key, { timer: window.setTimeout(() => void write(), 500), save: write })
    },
    [name, projectId],
  )

  return { state, error, edit }
}

// ——— the run ———

const readyDocs = () =>
  useAppStore
    .getState()
    .documents.filter((doc) => doc.status === 'ready' && doc.analysis)
    .map((doc) => doc.id)
    .sort()

/** Fill the empty Settings values, so every engine has what it needs and the team can see what was used. */
function fillSettings(typedHeights: Array<number | null>) {
  const store = useAppStore.getState()
  const ctx = store.projectContext
  const filled = fillAssumedInputs(ctx)
  const jobInputs = { ...(filled.ctx.jobInputs as JobInputs) }
  const above = filled.ctx.floors.filter((floor) => floor.level >= 1)
  const floors = (above.length ? above : [{ level: 1, name: floorName(1), heightMm: 0 }]).map((floor, i) => {
    // The first automatic run keeps heights already typed on the super structure page.
    const typed = ctx.measured?.rulesVersion ? null : typedHeights[i]
    const drawingHeight = ctx.inputSources?.floorHeight?.kind === 'drawing' ? floor.heightMm : null
    const heightMm = drawingHeight && drawingHeight >= 2000
      ? drawingHeight
      : typed && typed >= 2000 && typed <= 12000
        ? typed
        : floor.heightMm > 0
          ? floor.heightMm
          : FLOOR_HEIGHT_MM
    return { ...floor, heightMm }
  })
  store.setProjectContext({
    jobInputs,
    floors: [...filled.ctx.floors.filter((floor) => floor.level < 1), ...floors],
    inputSources: filled.ctx.inputSources,
    measured: ctx.measured ? { ...ctx.measured, assumed: filled.assumed } : ctx.measured,
  })
  return { jobInputs, floors, assumed: filled.assumed }
}

async function run(projectId: string) {
  const here = () => {
    if (useAppStore.getState().projectId !== projectId) throw new Error('left')
  }
  const at = (step: number) => {
    here()
    useAutoRun.setState({ step })
  }

  await flushEdits()
  at(0)
  const saved = await loadEngineState(projectId)
  const savedSuper = await loadSuperState(projectId, saved.inputs.storeyCount)
  here()
  const { jobInputs, floors, assumed } = fillSettings(savedSuper.inputs.levels.map((level) => level.ffhMm))
  const storeys = floors.length
  let engine: EngineState = {
    ...saved,
    inputs: { ...saved.inputs, storeyCount: storeys, plinthAboveNglMm: jobInputs.plinthAboveNglMm, soilBearingKpa: jobInputs.soilBearingKpa, lineLoadPerStoreyKnM: jobInputs.lineLoadKnM },
  }
  const runKey = foundationRunKey(engine)
  if (!engine.result || engine.runKey !== runKey) {
    try {
      const outcome = await runEngineForProject(engine)
      engine = { ...engine, result: outcome.result, runKey }
    } catch (error) {
      // The PDF may be gone while its measured plan is still good for the same inputs.
      const sameInputs = engine.result && !engine.runKey && engine.result.foundationType === engine.inputs.foundationType
      if (!sameInputs) throw error
    }
    here()
    await saveEngineState(projectId, engine)
  }
  if (engine.result!.blocked) throw new Error(engine.result!.flags.find((flag) => flag.severity === 'stop')?.message ?? 'The floor plan could not be measured.')

  // Corrections to the door and window list count for the frame, the boards and the switches alike.
  const arch = await loadArchState(projectId)
  const plan = withOpenings(engine.result!, arch.settings.openings)

  at(1)
  const levels = resizeLevels(savedSuper.inputs.levels, storeys).map((level, i) => ({ ...level, name: floors[i]?.name || level.name, ffhMm: floors[i]?.heightMm ?? level.ffhMm }))
  const structure = runSuper({ ...savedSuper, inputs: { ...savedSuper.inputs, levels } }, plan)
  await saveSuperState(projectId, structure)

  at(2)
  const settings = { ...arch.settings, doorHeightMm: jobInputs.doorHeightMm, windowHeightMm: jobInputs.windowHeightMm }
  const source = architectureSource(plan, structure)
  const architecture = { version: ARCH_VERSION, settings, result: runArchitecture(source, settings) }
  here()
  await saveArchState(projectId, architecture)

  at(3)
  const mep = await loadMepState(projectId)
  const mepSettings = { ...mep.inputs.settings, coolingWm2: jobInputs.coolingWm2 }
  const heightM = floors.reduce((sum, floor) => sum + floor.heightMm, 0) / Math.max(1, floors.length) / 1000
  const built = mepFromPlan({ footprint: plan.footprint.polygon, walls: plan.walls, rooms: plan.rooms }, mepSettings, { heightM, storeys })
  const inputs = { ...mep.inputs, ...mergePlanTrades(mep.inputs, built), settings: mepSettings }
  here()
  await saveMepState(projectId, { version: MEP_VERSION, inputs, result: runMep(inputs) })

  at(4)
  await refreshMeasured(projectId)
  here()
  const store = useAppStore.getState()
  const measured = store.projectContext.measured
  if (measured) {
    store.setProjectContext({
      rerun: false,
      measured: { ...measured, rulesVersion: RULES_VERSION, settingsKey: settingsKey(store.projectContext), planDocs: readyDocs(), assumed, ranAt: new Date().toISOString() },
    })
  }
  await syncDryCost(projectId, store.projectContext.commercials.labourDayRate ?? DEFAULT_LABOUR_DAY_RATE).catch(() => undefined)
}

/** The documents a failed run was tried with, so it is not repeated until something new arrives. */
let failedWith = ''

export async function runEstimate(projectId: string): Promise<boolean> {
  if (useAutoRun.getState().status === 'running') return false
  useAutoRun.setState({ projectId, status: 'running', step: 0, problem: null })
  try {
    await run(projectId)
    failedWith = ''
    useAutoRun.setState((s) => ({ status: 'idle', epoch: s.epoch + 1 }))
    return true
  } catch (error) {
    if (useAppStore.getState().projectId !== projectId) {
      useAutoRun.setState({ status: 'idle' })
      return false
    }
    failedWith = `${projectId}:${readyDocs().join()}`
    useAutoRun.setState((s) => ({ status: 'failed', problem: error instanceof Error ? error.message : 'The estimate could not be worked out.', epoch: s.epoch + 1 }))
    return false
  }
}

/** Runs by itself when the project has a plan and no current figures. */
export function useAutoRunOnOpen(projectId: string | null) {
  const documents = useAppStore((s) => s.documents)
  const rulesVersion = useAppStore((s) => s.projectContext.measured?.rulesVersion)
  const status = useAutoRun((s) => s.status)
  const ready = documents.filter((doc) => doc.status === 'ready' && doc.analysis).map((doc) => doc.id).sort().join()
  const reading = documents.some((doc) => doc.status === 'reading')

  useEffect(() => {
    useAutoRun.setState((s) => (s.projectId === projectId || s.status === 'running' ? s : { ...s, projectId, status: 'idle', problem: null }))
  }, [projectId])

  useEffect(() => {
    if (!projectId || !ready || reading || status === 'running') return
    if (rulesVersion === RULES_VERSION || failedWith === `${projectId}:${ready}`) return
    // Several PDFs often finish together: wait for the last one.
    const timer = window.setTimeout(() => {
      void runEstimatorPrefill(projectId).then(() => runEstimate(projectId))
    }, 1200)
    return () => window.clearTimeout(timer)
  }, [projectId, ready, reading, rulesVersion, status])

  // A drawing added after the run may be a better plan. That can move every number, so it is offered, not forced.
  const planDocs = useAppStore((s) => s.projectContext.measured?.planDocs)
  useEffect(() => {
    if (!projectId || !ready || reading || rulesVersion !== RULES_VERSION || !planDocs) return
    if (ready.split(',').some((id) => !planDocs.includes(id))) markChanged()
  }, [projectId, ready, reading, rulesVersion, planDocs])
}
