import { useCallback, useEffect, useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { OsShell, type AgentFocus, type OsScreen, type OsUser } from './components/OsChrome'
import { AgentsPage } from './components/AgentsPage'
import { BoqPage } from './components/BoqPage'
import { DryCostPage } from './components/DryCostPage'
import { PackageRegisterPage } from './components/PackageRegisterPage'
import { QuotationPage } from './components/QuotationPage'
import { openSettings } from './lib/settingsDialog'
import { DocumentsPanel } from './components/DocumentsPanel'
import { RulesPage } from './components/RulesPage'
import { ProjectMemoryPage } from './components/ProjectMemoryPage'
import { RevisionsPage } from './components/RevisionsPage'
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
import { cancelEstimatePublish, publishEstimateSoon } from './lib/estimateSnapshot'
import { estimateLocation, parseEstimateLocation } from './lib/routes'
import { useAppStore } from './store'
import { CubeLoader } from '@/components/ui/CubeLoader'
import { restoreMissingDrawings } from './lib/restoreDrawing'

/** The estimation studio, mounted inside a UniQube project at /projects/:id/estimate. */
export default function App({ embed }: { embed: { projectId: string; projectName: string; user: OsUser } }) {
  const projectId = useAppStore((s) => s.projectId)
  const projectName = useAppStore((s) => s.projectSetup.projectName)
  const stageView = useAppStore((s) => s.stageView)
  const start = parseEstimateLocation(window.location.pathname)
  const [screen, setScreen] = useState<OsScreen>(() => start?.screen ?? 'documents')
  const [agentFocus, setAgentFocus] = useState<AgentFocus>(() => start?.agent ?? 'foundation')
  const [documentsOpen, setDocumentsOpen] = useState(false)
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
    if (projectId === embedId) return
    let cancelled = false
    suspendWrites()
    ensureProject(embedId, embedName)
      .then(async (record) => {
        if (cancelled) return
        beginSession(record)
        useAppStore.getState().applyProject(record)
        resumeWrites()
        await restoreMissingDrawings(embedId)
      })
      .catch((error) => {
        if (!cancelled) setListError(error instanceof Error ? error.message : 'Could not open the estimate')
      })
      .finally(() => resumeWrites())
    return () => {
      cancelled = true
    }
  }, [embedId, embedName, projectId])

  useEffect(() => {
    const path = estimateLocation(embedId.replace(/^p/, ''), screen, agentFocus)
    if (window.location.pathname === path) return
    navigate(path, { replace: true })
  }, [embedId, screen, agentFocus, navigate])

  useEffect(() => {
    const onPop = () => {
      const here = parseEstimateLocation(window.location.pathname)
      if (!here) return
      const reading = useAppStore.getState().documents.some((doc) => doc.status === 'reading')
      if (reading && here.screen !== 'documents') {
        setScreen('documents')
        setDocumentsOpen(false)
        return
      }
      setAgentFocus(here.agent)
      setScreen(here.screen)
      if (here.screen === 'documents') setDocumentsOpen(false)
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
    const offRemote = onRemoteChange((by) => {
      setRemoteNotice(by ? `${by} changed this estimate. You are seeing the latest version.` : 'This estimate was changed elsewhere. You are seeing the latest version.')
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
    if (!projectId) return
    let wasReading = useAppStore.getState().documents.some((doc) => doc.status === 'reading')
    if (wasReading) {
      setDocumentsOpen(false)
      setScreen('documents')
    }
    return useAppStore.subscribe((state) => {
      const reading = state.documents.some((doc) => doc.status === 'reading')
      if (reading && !wasReading) {
        setDocumentsOpen(false)
        setScreen('documents')
      }
      wasReading = reading
    })
  }, [projectId])

  const go = useCallback((next: OsScreen, view?: 'takeoff' | 'pricing' | 'summary' | 'settings', agent?: AgentFocus) => {
    const reading = useAppStore.getState().documents.some((doc) => doc.status === 'reading')
    if (reading && next !== 'documents') return
    if (agent) setAgentFocus(agent)
    if (next === 'documents') setDocumentsOpen(false)
    if (view && view !== 'settings') useAppStore.getState().setStageView(view)
    setScreen(next)
  }, [])

  if (!projectId && !listError) {
    return (
      <div className="studio-boot">
        <CubeLoader text="OPENING ESTIMATE" />
      </div>
    )
  }

  const active = projectId ?? embedId
  const page =
    screen === 'agents' ? (
      <AgentsPage projectId={active} focus={agentFocus} />
    ) : screen === 'boq' ? (
      <BoqPage projectId={active} />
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
      projectName={projectName || embedName}
      onOpenProject={() => undefined}
      onNavigate={go}
      documentsOpen={documentsOpen}
      onToggleDocuments={() => setDocumentsOpen((open) => !open)}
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
      {projectId ? page : null}
    </OsShell>
  )
}
