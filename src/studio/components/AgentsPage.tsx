import { useEffect, useMemo, useState } from 'react'
import clsx from 'clsx'
import { Layers } from 'lucide-react'
import { useAppStore } from '../store'
import { SCOPE_AGENTS, type ScopeAgentId } from '../lib/agentScopes'
import { DrawingPreview } from './DrawingPreview'
import { FoundationEnginePanel } from './FoundationEnginePanel'
import { SuperstructurePanel } from './SuperstructurePanel'
import { MepPanel } from './MepPanel'
import { ENGINE_RULES, type EngineRule } from '../lib/foundation/ruleText'
import { SUPER_RULES } from '../lib/superstructure/ruleText'
import { MEP_RULES } from '../lib/mep/rules'
import { ARCH_RULES } from '../lib/architecture/rules'
import { ArchitecturePanel } from './ArchitecturePanel'

function RulesView({ title, subtitle, rules }: { title: string; subtitle: string; rules: EngineRule[] }) {
  const groups: Array<{ module: string; rules: EngineRule[] }> = []
  for (const rule of rules) {
    const last = groups[groups.length - 1]
    if (last?.module === rule.module) last.rules.push(rule)
    else groups.push({ module: rule.module, rules: [rule] })
  }
  return (
    <div className="fe fe-rules">
      <header className="agents-chat__head">
        <div>
          <h2>{title}</h2>
          <span>{subtitle}</span>
        </div>
      </header>
      <div className="fe-rules__body">
        {groups.map((group) => (
          <section key={group.module}>
            <h3>{group.module}</h3>
            <ul className="os-list agents-rules__list">
              {group.rules.map((rule) => (
                <li key={rule.id}>
                  <div className="os-list__row">
                    <div className="os-list__main">
                      <span className="os-list__body">
                        <span className="os-list__title">{rule.name}</span>
                        <span className="os-list__meta">
                          <span className="os-list__chip os-list__chip--id">{rule.id}</span>
                        </span>
                        <span className="os-list__note">{rule.logic}</span>
                      </span>
                    </div>
                  </div>
                </li>
              ))}
            </ul>
          </section>
        ))}
      </div>
    </div>
  )
}

export function AgentsPage({ projectId, focus }: { projectId: string; focus?: 'foundation' | 'structure' | 'architecture' | 'mep' }) {
  const documents = useAppStore((s) => s.documents)
  const [agent, setAgent] = useState<ScopeAgentId>(focus ?? 'foundation')
  useEffect(() => {
    if (focus) setAgent(focus)
  }, [focus])
  const [view, setView] = useState<'engine' | 'rules'>('engine')
  const [previewId, setPreviewId] = useState<string | null>(null)
  const preview = useMemo(() => documents.find((doc) => doc.id === previewId) ?? null, [documents, previewId])

  useEffect(() => {
    if (previewId && !documents.some((doc) => doc.id === previewId)) setPreviewId(null)
  }, [documents, previewId])

  return (
    <div className="agents">
      <main className={clsx('agents-main', preview && 'has-drawing')}>
        <div className="agents-work">
          {agent === 'foundation' || agent === 'structure' || agent === 'architecture' || agent === 'mep' ? (
            <>
              <div className="agents-view">
                <button type="button" className={clsx(view === 'engine' && 'is-on')} onClick={() => setView('engine')}>
                  Quantities
                </button>
                <button type="button" className={clsx(view === 'rules' && 'is-on')} onClick={() => setView('rules')}>
                  How it is worked out
                </button>
              </div>
              {agent === 'foundation' ? (
                view === 'engine' ? (
                  <FoundationEnginePanel projectId={projectId} />
                ) : (
                  <RulesView title="Sub structure rules" subtitle="The rules behind the foundation quantities" rules={ENGINE_RULES} />
                )
              ) : agent === 'structure' ? (
                view === 'engine' ? (
                  <SuperstructurePanel projectId={projectId} />
                ) : (
                  <RulesView title="Super structure rules" subtitle="The rules behind the steel quantities" rules={SUPER_RULES} />
                )
              ) : agent === 'architecture' ? (
                view === 'engine' ? (
                  <ArchitecturePanel projectId={projectId} />
                ) : (
                  <RulesView title="Architecture rules" subtitle="The rules behind the wall, ceiling, roof and finish quantities" rules={ARCH_RULES} />
                )
              ) : view === 'engine' ? (
                <MepPanel projectId={projectId} />
              ) : (
                <RulesView title="MEP rules" subtitle="The rules behind the electrical, air conditioning and plumbing quantities" rules={MEP_RULES} />
              )}
            </>
          ) : (
            <div className="agents-chat agents-chat--soon">
              <Layers size={28} />
              <h2>{SCOPE_AGENTS.find((item) => item.id === agent)?.label}</h2>
              <p>This agent is not open yet.</p>
            </div>
          )}
        </div>
        {preview && <DrawingPreview doc={preview} onClose={() => setPreviewId(null)} />}
      </main>
    </div>
  )
}
