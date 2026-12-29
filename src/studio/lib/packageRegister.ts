import { apiJson } from './api'
import { asPackageRegister, PACKAGE_SEED, type PackageRegister } from './packageRegisterModel'

export * from './packageRegisterModel'

export async function loadPackageRegister(): Promise<PackageRegister> {
  const remote = await apiJson<unknown>('/api/package-register')
  return asPackageRegister(remote) ?? PACKAGE_SEED
}

export async function savePackageRegister(register: PackageRegister) {
  await apiJson('/api/package-register', { method: 'PUT', body: JSON.stringify(register) })
  const { bumpSidebarMarks } = await import('./sidebarMarks')
  bumpSidebarMarks()
}
