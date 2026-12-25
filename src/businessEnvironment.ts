import { canViewPsmConfig } from './psmIntake'
import { createGroup, initialEnvironment, members, type EnvFile } from './environment'
import type { DemoState, Template, User } from './types'
import { touchAssetActivity } from './assetActivity'

export type BusinessRequest = {
  submission: string
  name: string
  description: string
  owner: User
  psms: string[]
  copy?: { id: string; version: number }
  // Only set after reviewing matching service lists, including any pending analyses.
  reviewed?: string[]
}

export function sameServices(t: Template, psms: string[]) {
  const set = new Set(psms)
  const list = members(t)
  return list.length === set.size && list.every((p) => set.has(p))
}

export function similarEnvironments(state: DemoState, psms: string[]) {
  if (!psms.length || psms.some((p) => !canViewPsmConfig(state, p))) return []
  return state.templates
    .filter((t) => (t.visibility === 'Public' || t.owner === state.user) && sameServices(t, psms))
    .sort((a, b) => Number(!!(b.environment?.version ?? 1)) - Number(!!(a.environment?.version ?? 1)))
}

function validateName(name: string, description: string) {
  if (!name.trim()) throw Error('请输入环境名称。')
  if (name.trim().length > 64 || description.trim().length > 120) throw Error('请缩短环境名称或用途。')
}

// The service list only identifies candidates. A deliberate fork inherits the
// published definition, never a live instance, credentials, edits or prior usage.
export function submitBusiness(state: DemoState, req: BusinessRequest) {
  if (req.owner !== state.user) throw Error('当前身份已切换，请重新打开创建窗口。')
  if (!req.submission) throw Error('缺少提交标识，请重新打开创建窗口。')
  const previous = state.templates.find(
    (t) => t.owner === req.owner && t.environment?.submission === req.submission,
  )
  if (previous) return { id: previous.id } as const
  const { name, description } = req
  const psms = [...new Set(req.psms)]
  validateName(name, description)
  if (!psms.length) throw Error('请至少选择一个服务。')
  const blocked = psms.find((p) => !canViewPsmConfig(state, p))
  if (blocked) throw Error('请先申请 ' + blocked + ' 的权限，或将其移除。')
  const matches = similarEnvironments(state, psms)
  if (matches.some((t) => !req.reviewed?.includes(t.id))) return { review: matches.map((t) => t.id) } as const
  if (matches.some((t) => t.name === name.trim() && (t.definition?.description ?? '') === description.trim()))
    throw Error('已有同名、同用途的环境包含这些服务。请直接复用，或修改名称和用途。')
  let files: EnvFile[] | undefined
  const origin = matches.find((t) => t.id === req.copy?.id)
  if (req.copy) {
    if (!origin) throw Error('来源环境已变更，请重新选择。')
    const source = initialEnvironment(state, origin)
    if (!source.version || source.version !== req.copy.version) throw Error('来源配置已更新，请重新确认。')
    files = structuredClone(source.files)
  }
  let id: string
  do {
    id = 'env_' + crypto.randomUUID().replaceAll('-', '').slice(0, 12)
  } while (state.templates.some((t) => t.id === id))
  const services = Object.fromEntries(psms.map((p) => [p, { mode: 'online' as const, value: '' }]))
  createGroup(state, { id, name, services }, description, files)
  const created = state.templates.find((t) => t.id === id)!
  created.environment!.submission = req.submission
  if (origin && req.copy) {
    created.visibility = created.definition!.visibility = origin.visibility
    created.environment!.source = { id: origin.id, version: req.copy.version, name: origin.name }
  }
  return { id } as const
}

export function editBusinessInfo(
  state: DemoState,
  id: string,
  owner: User,
  name: string,
  description: string,
) {
  const t = state.templates.find((t) => t.id === id)
  if (!t?.definition || state.user !== owner || t.owner !== owner) throw Error('仅创建者可编辑环境信息。')
  validateName(name, description)
  t.definition.name = t.name = name.trim()
  t.definition.description = description.trim()
  touchAssetActivity(t)
}
