/**
 * The estimate is calculated here in the browser. After each save the open tab publishes the
 * figures and the offer gate, so AI agents and reports read exactly what the team sees.
 */
import { useAppStore } from '../store'
import { apiJson } from './api'
import { needsRerun } from './autoRun'
import { buildEstimate } from './estimate'
import { refreshMeasured } from './measured'
import { documentsReadyForOffer } from './documentReadiness'
import { evaluateOfferGate, loadStages } from './offerGate'
import { currentVersion } from './projectLibrary'

const QUIET_MS = 4000

let timer: number | null = null
let running: Promise<void> | null = null
let again = false

async function publish(projectId: string) {
  await refreshMeasured(projectId).catch(() => null)
  const s = useAppStore.getState()
  const version = currentVersion()
  if (s.projectId !== projectId || version == null) return
  const estimate = buildEstimate({ lines: s.lines, measurements: s.measurements, pageScales: s.pageScales, projectContext: s.projectContext, priceSheet: s.priceSheet })
  const stages = await loadStages(projectId).catch(() => null)
  const gate = stages ? evaluateOfferGate({ estimate, lines: s.lines, priceSheet: s.priceSheet, context: s.projectContext, documentsReady: documentsReadyForOffer(s.documents), ...stages }) : null
  if (useAppStore.getState().projectId !== projectId || currentVersion() !== version) return
  await apiJson(`/api/projects/${projectId}/snapshot`, {
    method: 'PUT',
    body: JSON.stringify({ version, data: { currency: s.projectContext.commercials.currency || 'AED', estimate, gate, rerunNeeded: needsRerun(s.projectContext) } }),
  }).catch(() => undefined)
}

/** Publish once the project has been quiet for a few seconds. */
export function publishEstimateSoon(projectId: string) {
  if (timer != null) window.clearTimeout(timer)
  timer = window.setTimeout(() => {
    timer = null
    if (running) {
      again = true
      return
    }
    running = publish(projectId).finally(() => {
      running = null
      if (again) {
        again = false
        publishEstimateSoon(projectId)
      }
    })
  }, QUIET_MS)
}

/** Publish right away, for example before a revision freezes the figures. */
export async function publishEstimateNow(projectId: string) {
  cancelEstimatePublish()
  if (running) await running
  running = publish(projectId).finally(() => {
    running = null
  })
  await running
}

export function cancelEstimatePublish() {
  if (timer != null) window.clearTimeout(timer)
  timer = null
}
