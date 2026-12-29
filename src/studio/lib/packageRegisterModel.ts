import seed from '../data/packageRegister.json'

export type CostCategory =
  | 'materials'
  | 'fabrication-labour'
  | 'installation'
  | 'equipment'
  | 'logistics'
  | 'subcontract'
  | 'commercial-allowances'

export const SQFT_PER_M2 = 10.7639

export type RegisterStatus = 'provisional' | 'unreviewed' | 'verified'

export interface RegisterTraceFields {
  currency?: string
  scope?: string
  source?: string
  rateDate?: string
  status?: RegisterStatus
  category?: CostCategory
}

export interface WorkPackage extends RegisterTraceFields {
  id: string
  code: string
  name: string
  unit: string
  costAed: number | null
  offerAed: number | null
  description: string
}

export interface LibraryItem extends RegisterTraceFields {
  id: string
  group: string
  description: string
  unit: string
  rateAed: number | null
  labourPerSqft: number | null
  labourPerM2: number | null
  notes: string
}

export interface LabourRate extends RegisterTraceFields {
  id: string
  description: string
  unit: string
  rateAed: number | null
  perM2: number | null
  basis: string
}

export interface SubcontractRate extends RegisterTraceFields {
  id: string
  trade: string
  description: string
  unit: string
  rateAed: number | null
  qty: number | null
  basis: string
}

export interface AssemblyPart {
  name: string
  amountAed: number | null
}

export interface Assembly extends RegisterTraceFields {
  id: string
  code: string
  description: string
  system: string
  widthMm: number | null
  heightMm: number | null
  areaM2: number | null
  unit: string
  qty: number | null
  parts: AssemblyPart[]
  totalAed: number | null
}

export interface PackageRegister {
  source: string
  currency: string
  packages: WorkPackage[]
  library: LibraryItem[]
  labour: LabourRate[]
  subcontract: SubcontractRate[]
  assemblies: Assembly[]
  equipment: LibraryItem[]
  logistics: LibraryItem[]
  installation: LabourRate[]
  allowances: LibraryItem[]
}

export function assemblyTotal(parts: AssemblyPart[]): number | null {
  if (!parts.length) return null
  if (parts.some((part) => part.amountAed == null || !Number.isFinite(part.amountAed))) return null
  return Math.round(parts.reduce((sum, part) => sum + (part.amountAed as number), 0) * 100) / 100
}

export { displaySubcontractUnit, storeSubcontractUnit } from './subcontractUnit'

function asList<T>(value: unknown): T[] {
  return Array.isArray(value) ? (value as T[]) : []
}

function withAssemblyTotals(rows: Assembly[]): Assembly[] {
  return rows.map((row) => ({ ...row, totalAed: assemblyTotal(row.parts ?? []) }))
}

/** Keep saved records. Missing arrays become empty lists, not guessed prices. */
export function normalizeRegister(value: unknown): PackageRegister | null {
  if (!value || typeof value !== 'object') return null
  const body = value as Partial<PackageRegister>
  if (!Array.isArray(body.packages) || !Array.isArray(body.library) || !Array.isArray(body.labour)) return null
  return {
    source: typeof body.source === 'string' ? body.source : '',
    currency: typeof body.currency === 'string' && body.currency.trim() ? body.currency : 'AED',
    packages: body.packages as WorkPackage[],
    library: body.library as LibraryItem[],
    labour: body.labour as LabourRate[],
    subcontract: asList<SubcontractRate>(body.subcontract),
    assemblies: withAssemblyTotals(asList<Assembly>(body.assemblies)),
    equipment: asList<LibraryItem>(body.equipment),
    logistics: asList<LibraryItem>(body.logistics),
    installation: asList<LabourRate>(body.installation),
    allowances: asList<LibraryItem>(body.allowances),
  }
}

export function asPackageRegister(value: unknown): PackageRegister | null {
  return normalizeRegister(value)
}

const seedRegister = normalizeRegister(seed)
if (!seedRegister) throw new Error('Package register seed is incomplete.')
export const PACKAGE_SEED = seedRegister
