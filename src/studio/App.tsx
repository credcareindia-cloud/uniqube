import { useCallback, useEffect, useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { OsShell, type AgentFocus, type OsScreen, type OsUser } from './components/OsChrome'
import { AgentsPage } from './components/AgentsPage'
import { BoqPage } from './components/BoqPage'
import { DryCostPage } from './components/DryCostPage'
import { PackageRegisterPage } from './components/PackageRegisterPage'
import { QuotationPage } from './components/QuotationPage'
import { closeSettings, openSettings } from './lib/settingsDialog'
import { noteChange, useAiDock, type AiPage } from './lib/aiDock'
import { DocumentsPanel } from './components/DocumentsPanel'
import { MeasurePage } from './components/MeasurePage'
import { RulesPage } from './components/RulesPage'
import { ProjectMemoryPage } from './components/ProjectMemoryPage'
import { RevisionsPage } from './components/RevisionsPage'
import { FactoryProgrammePage } from './components/FactoryProgrammePage'
import {
  beginSession,
  ensureProject,
  flushPersist,
  onRemoteChange,
  onSaved,
  resumeWrites,
  schedulePersist,
  suspendWrites,
  watchRemoteChanges,
} from './lib/projectLibrary'
import { RunBar } from './components/RunBar'
import { useAutoRun, useAutoRunOnOpen } from './lib/autoRun'
import { cancelEstimatePublish, publishEstimateSoon } from './lib/estimateSnapshot'
import { estimateLocation, parseEstimateLocation } from './lib/routes'
import { useAppStore } from './store'
import { EstimateStudioSkeleton } from '@/components/ui/Skeletons'
import { restoreMissingDrawings } from './lib/restoreDrawing'
import { authenticatedFetch } from '@/utils/authenticatedFetch'
import { useEstimatorPrefill } from './lib/runEstimatorPrefill'

async function carryRequestClient(studioId: string) {
  const projectNumber = Number(/^p(\d+)$/.exec(studioId)?.[1])
  if (!projectNumber) return
  const store = useAppStore.getState()
  try {
    const response = await authenticatedFetch(`projects/${projectNumber}`)
    if (!response.ok) return
    const project = (await response.json()) as { metadata?: { client?: unknown; location?: unknown } }
    const client = typeof project.metadata?.client === 'string' ? project.metadata.client.trim() : ''
    const location = typeof project.metadata?.location === 'string' ? project.metadata.location.trim() : ''
    const patch: { client?: string; location?: string; inputSources?: typeof store.projectContext.inputSources } = {}
    const sources = { ...(store.projectContext.inputSources ?? {}) }
    if (client && !store.projectContext.client.trim()) {
      patch.client = client
      sources.client = { kind: 'request', label: 'Quote request client name' }
    }
    if (location && !store.projectContext.location.trim()) {
      patch.location = location
      sources.location = { kind: 'project', label: 'Project record' }
    }
    if (patch.client || patch.location) useAppStore.getState().setProjectContext({ ...patch, inputSources: sources })
  } catch {
    /* The request client is optional; Settings stays editable. */
  }
}

/** Pages that show the worked-out figures. */
const RUN_SCREENS = new Set<OsScreen>(['agents', 'boq', 'dry-cost', 'share'])

const AI_SCREEN: Partial<Record<AiPage, OsScreen>> = {
  documents: 'documents',
  boq: 'boq',
  dry_cost: 'dry-cost',
  offer: 'share',
  packages: 'packages',
  rules: 'rules',
  memory: 'memory',
  revisions: 'revisions',
}
const AI_AGENT: Partial<Record<AiPage, AgentFocus>> = { sub_structure: 'foundation', super_structure: 'structure', architecture: 'architecture', mep: 'mep' }

/** The estimation studio, mounted inside a UniQube project at /projects/:id/estimate. */
export default function App({ embed }: { embed: { projectId: string; projectName: string; user: OsUser } }) {
  const projectId = useAppStore((s) => s.projectId)
  const projectName = useAppStore((s) => s.projectSetup.projectName)
  const stageView = useAppStore((s) => s.stageView)
  const measureTarget = useAppStore((s) => s.measureTarget)
  const start = parseEstimateLocation(window.location.pathname)
  const [screen, setScreen] = useState<OsScreen>(() => start?.screen ?? 'documents')
  const [agentFocus, setAgentFocus] = useState<AgentFocus>(() => start?.agent ?? 'foundation')
  const [listError, setListError] = useState<string | null>(null)
  const [remoteNotice, setRemoteNotice] = useState<string | null>(null)
  const navigate = useNavigate()
  const embedId = embed.projectId
  const embedName = embed.projectName

  useEffect(() => {
    document.documentElement.classList.add('os-on')
    return () => document.documentElement.classList.remove('os-on')
  }, [])

  useEffect(() => {
    let cancelled = false
    let released = false
    const releaseWrites = () => {
      if (released) return
      released = true
      resumeWrites()
      schedulePersist()
    }
    setListError(null)
    suspendWrites()
    useAppStore.setState({ drawingsRestoring: true, drawingsRestoreError: null })
    ensureProject(embedId, embedName)
      .then(async (record) => {
        if (cancelled || record.id !== embedId) return
        beginSession(record)
        useAppStore.getState().applyProject(record)
        useAppStore.setState({ drawingsRestoring: true })
        await carryRequestClient(embedId)
        await restoreMissingDrawings(embedId)
        if (!cancelled) useAppStore.setState({ drawingsRestoring: false })
        releaseWrites()
      })
      .catch((error) => {
        if (!cancelled) setListError(error instanceof Error ? error.message : 'Could not open the estimate')
      })
      .finally(() => {
        if (!cancelled) useAppStore.setState({ drawingsRestoring: false })
        releaseWrites()
      })
    return () => {
      cancelled = true
    }
  }, [embedId, embedName])

  useEffect(() => {
    const here = parseEstimateLocation(window.location.pathname)
    if (!here) return
    setAgentFocus(here.agent)
    setScreen(here.screen)
  }, [embedId])

  useEffect(() => {
    if (projectId !== embedId) return
    const path = estimateLocation(embedId.replace(/^p/, ''), screen, agentFocus)
    const next = `${path}${window.location.search}`
    if (`${window.location.pathname}${window.location.search}` === next) return
    navigate(next, { replace: true })
  }, [embedId, projectId, screen, agentFocus, navigate])

  useEffect(() => {
    const onPop = () => {
      const here = parseEstimateLocation(window.location.pathname)
      if (!here) return
      const reading = useAppStore.getState().documents.some((doc) => doc.status === 'reading')
      if (reading && here.screen !== 'documents') {
        setScreen('documents')
        return
      }
      setAgentFocus(here.agent)
      setScreen(here.screen)
    }
    window.addEventListener('popstate', onPop)
    return () => window.removeEventListener('popstate', onPop)
  }, [])

  useEffect(() => {
    if (!projectId) return
    const unsub = useAppStore.subscribe(() => schedulePersist())
    const flush = () => {
      void flushPersist()
    }
    window.addEventListener('pagehide', flush)
    const offSaved = onSaved(() => publishEstimateSoon(projectId))
    const stopWatch = watchRemoteChanges(() => publishEstimateSoon(projectId))
    const offRemote = onRemoteChange((by, quiet) => {
      noteChange()
      // The chat already shows its own changes.
      if (!quiet && !useAiDock.getState().working) setRemoteNotice(by ? `${by} changed this estimate. You are seeing the latest version.` : 'This estimate was changed elsewhere. You are seeing the latest version.')
      publishEstimateSoon(projectId)
    })
    return () => {
      unsub()
      offSaved()
      stopWatch()
      offRemote()
      cancelEstimatePublish()
      window.removeEventListener('pagehide', flush)
      void flushPersist()
    }
  }, [projectId])

  useEffect(() => {
    if (!remoteNotice) return
    const t = window.setTimeout(() => setRemoteNotice(null), 9000)
    return () => window.clearTimeout(t)
  }, [remoteNotice])

  useEffect(() => {
    if (screen === 'setup') {
      openSettings()
      setScreen('documents')
    }
  }, [screen])

  useEffect(() => {
    if (projectId !== embedId) return
    if (measureTarget) setScreen('measure')
  }, [measureTarget, projectId, embedId])

  useEffect(() => {
    if (!projectId) return
    let wasReading = useAppStore.getState().documents.some((doc) => doc.status === 'reading')
    if (wasReading) {
      setScreen('documents')
    }
    return useAppStore.subscribe((state) => {
      const reading = state.documents.some((doc) => doc.status === 'reading')
      if (reading && !wasReading) {
        setScreen('documents')
      }
      wasReading = reading
    })
  }, [projectId])

  const go = useCallback((next: OsScreen, view?: 'takeoff' | 'pricing' | 'summary' | 'settings', agent?: AgentFocus) => {
    const reading = useAppStore.getState().documents.some((doc) => doc.status === 'reading')
    if (reading && next !== 'documents') return
    if (agent) setAgentFocus(agent)
    if (view && view !== 'settings') useAppStore.getState().setStageView(view)
    setScreen(next)
  }, [])

  useAutoRunOnOpen(projectId)
  useEstimatorPrefill(projectId)
  const running = useAutoRun((s) => s.status === 'running')

  const aiTarget = useAiDock((s) => s.target)
  useEffect(() => {
    if (!aiTarget) return
    if (aiTarget.page === 'settings') {
      openSettings(aiTarget.field)
      return
    }
    closeSettings()
    const agent = AI_AGENT[aiTarget.page]
    if (agent) go('agents', undefined, agent)
    else go(AI_SCREEN[aiTarget.page] ?? 'documents')
  }, [aiTarget, go])
  // The store outlives this page: do not replay the last change when the estimate is opened again.
  useEffect(() => () => useAiDock.setState({ target: null }), [])

  const switching = projectId !== embedId
  if ((switching || !projectId) && !listError) {
    return (
      <EstimateStudioSkeleton />
    )
  }
  if (switching && listError) {
    return (
      <div className="studio-boot">
        <p className="projects__error uq-banner">{listError}</p>
      </div>
    )
  }

  const active = embedId
  const page =
    screen === 'agents' ? (
      <AgentsPage projectId={active} focus={agentFocus} />
    ) : screen === 'boq' ? (
      <BoqPage />
    ) : screen === 'dry-cost' ? (
      <DryCostPage projectId={active} />
    ) : screen === 'packages' || screen === 'costing' ? (
      <PackageRegisterPage />
    ) : screen === 'share' ? (
      <QuotationPage projectId={active} onBack={() => setScreen('boq')} />
    ) : screen === 'rules' ? (
      <RulesPage />
    ) : screen === 'memory' ? (
      <ProjectMemoryPage projectId={active} />
    ) : screen === 'revisions' ? (
      <RevisionsPage projectId={active} />
    ) : screen === 'factory' ? (
      <FactoryProgrammePage projectId={active} />
    ) : screen === 'measure' || stageView === 'measure' ? (
      <MeasurePage onBack={() => { useAppStore.getState().setMeasureTarget(null); setScreen('documents') }} />
    ) : (
      <DocumentsPanel variant="page" />
    )

  return (
    <OsShell
      user={embed.user}
      active={screen}
      activeView={stageView}
      agentFocus={agentFocus}
      projectId={active}
      projectName={switching ? embedName : projectName || embedName}
      onOpenProject={() => undefined}
      onNavigate={(next, view, agent) => {
        // Moving to another page by hand during a run means: stop taking me along.
        if (useAiDock.getState().working) useAiDock.setState({ followed: false })
        go(next, view, agent)
      }}
      onSignOut={() => window.location.assign('/projects')}
    >
      {listError && <p className="projects__error uq-banner">{listError}</p>}
      {remoteNotice && (
        <p className="uq-banner uq-remote-notice" role="status">
          <span>{remoteNotice}</span>
          <button type="button" className="os-btn" onClick={() => setRemoteNotice(null)}>
            OK
          </button>
        </p>
      )}
      {projectId && (RUN_SCREENS.has(screen) || screen === 'documents') ? <RunBar projectId={projectId} /> : null}
      {projectId ? (
        <div className="uq-run-page" inert={running && RUN_SCREENS.has(screen)}>
          {page}
        </div>
      ) : null}
    </OsShell>
  )
}
