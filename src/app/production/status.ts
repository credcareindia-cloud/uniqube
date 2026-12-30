import { machinesOf, type Plant, type ShedId, type Status } from './plant'

export const STATUS: Record<Status, { label: string; pill: string }> = {
  running: { label: 'Running', pill: 'bg-emerald-50 text-emerald-800' },
  slow: { label: 'Running slow', pill: 'bg-amber-50 text-amber-900' },
  stopped: { label: 'Stopped', pill: 'bg-red-50 text-red-800' },
}

export function worstStatus(plant: Plant, shed: ShedId): Status {
  const states = machinesOf(shed).map((machine) => plant.machines[machine.id].status)
  if (states.includes('stopped')) return 'stopped'
  return states.includes('slow') ? 'slow' : 'running'
}
