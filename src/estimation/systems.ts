export type EstimationSystemId = 'lgs' | 'precast' | 'hybrid' | 'pods'

export type EstimationSystemCard = {
  id: EstimationSystemId
  title: string
  summary: string
  image: string
  buildSystem?: 'LGS' | 'PRECAST' | 'HYBRID'
  estimatePath: (projectId: string) => string
}

export const ESTIMATION_SYSTEMS: EstimationSystemCard[] = [
  {
    id: 'lgs',
    title: 'LGS BUILDINGS',
    summary: 'Fast, lightweight and factory-precise.',
    image: '/estimation/lgs.jpg',
    buildSystem: 'LGS',
    estimatePath: (projectId) => `/projects/${projectId}/estimate`,
  },
  {
    id: 'precast',
    title: 'PRECAST BUILDINGS',
    summary: 'Robust, repeatable and high-capacity.',
    image: '/estimation/precast.jpg',
    buildSystem: 'PRECAST',
    estimatePath: (projectId) => `/projects/${projectId}/estimate/precast`,
  },
  {
    id: 'hybrid',
    title: 'SELECTIVE HYBRIDS',
    summary: 'The right system, exactly where it performs best.',
    image: '/estimation/hybrid.jpg',
    buildSystem: 'HYBRID',
    estimatePath: (projectId) => `/projects/${projectId}/estimate/hybrid`,
  },
  {
    id: 'pods',
    title: 'FACTORY-BUILT PODS',
    summary: 'Fully serviced, finished and ready to install.',
    image: '/estimation/pods.jpg',
    estimatePath: (projectId) => `/projects/${projectId}/estimate/pods`,
  },
]

export function estimationSystem(id: string | undefined): EstimationSystemCard | null {
  return ESTIMATION_SYSTEMS.find((system) => system.id === id) ?? null
}
