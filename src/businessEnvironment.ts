import { canViewPsmConfig } from './psmIntake'
import { createGroup, members } from './environment'
import type { DemoState, Template, User } from './types'

export type BusinessRequest = {
  submission: string
  name: string
  description: string
  owner: User
  psms: string[]
  acknowledgedIds?: string[]
}

function sameServices(t: Template, psms: string[]) {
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

// Only compare the visible environment's identity after matching its full service set.
export function sameDetails(t: Template, name: string, description: string) {
  return t.name.trim() === name.trim() && (t.definition?.description ?? '').trim() === description.trim()
}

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
  if (matches.some((t) => !req.acknowledgedIds?.includes(t.id)))
    return { review: matches.map((t) => t.id) } as const
  if (matches.some((t) => sameDetails(t, name, description)))
    throw Error('已有同名、同用途的环境包含这些服务。请直接使用已有环境。')
  let id: string
  do {
    id = 'env_' + crypto.randomUUID().replaceAll('-', '').slice(0, 12)
  } while (state.templates.some((t) => t.id === id))
  const services = Object.fromEntries(psms.map((p) => [p, { mode: 'online' as const, value: '' }]))
  createGroup(state, { id, name, services }, description)
  const created = state.templates.find((t) => t.id === id)!
  created.environment!.submission = req.submission
  return { id } as const
}
