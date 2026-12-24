import { D, G, L, R } from './scenarios'
import type { DemoState } from './types'

export interface DirectoryEntry {
  psm: string
  name: string
  kind: 'service' | 'dependency'
  type: string
  nodeId: string
  configApproval?: boolean
  useApproval?: boolean
  tccReadApproval?: boolean
}

interface DirectoryNode {
  id: string
  name: string
  path: string
  parentId?: string
}

export const directoryNodes: DirectoryNode[] = [
  { id: 'flux', name: 'Flux', path: '服务树 / Flux' },
  {
    id: 'core',
    parentId: 'flux',
    name: '核心链路',
    path: '服务树 / Flux / 核心链路',
  },
  {
    id: 'runtime',
    parentId: 'flux',
    name: '路由与调度',
    path: '服务树 / Flux / 路由与调度',
  },
  {
    id: 'infrastructure',
    parentId: 'flux',
    name: '基础资源',
    path: '服务树 / Flux / 基础资源',
  },
  { id: 'shared', name: '共享服务', path: '服务树 / 共享服务' },
  {
    id: 'registered',
    parentId: 'shared',
    name: '工作区服务',
    path: '服务树 / 共享服务 / 工作区服务',
  },
]

function service(psm: string, name: string, nodeId: string): DirectoryEntry {
  return { psm, name, nodeId, kind: 'service', type: 'TCE' }
}
function dependency(psm: string, name: string, type: string): DirectoryEntry {
  return { psm, name, type, nodeId: 'infrastructure', kind: 'dependency' }
}

// Scope and object type are directory metadata, independent of identifier spelling.
const objects: DirectoryEntry[] = [
  service(G, '业务 API 网关', 'core'),
  service(D, '智能体交付', 'core'),
  service(L, '飞书消息代理', 'core'),
  service(R, '服务路由', 'runtime'),
  {
    ...service('flux.ai.scheduler', '任务调度', 'runtime'),
    configApproval: true,
  },
  dependency('toutiao.redis.flux_gateway', '网关缓存', 'Redis'),
  dependency('flux.ai.workspace_store', '工作区数据库', 'RDS'),
  dependency('flux.ai.routing_config', '路由配置', 'TCC'),
  service('flux.ai.preview', '环境预览', 'shared'),
  service('flux.ai.worker', '任务执行', 'shared'),
  service('flux.ai.indexer', '索引服务', 'shared'),
  service('flux.ai.renderer', '渲染服务', 'shared'),
  service('flux.redis.reconcile', '缓存对账服务', 'shared'),
  {
    ...service('flux.ai.audit', '审计服务', 'shared'),
    useApproval: true,
    tccReadApproval: true,
  },
  {
    ...service('flux.ai.restricted_service', '受限业务服务', 'shared'),
    useApproval: true,
  },
  {
    ...service('flux.demo.restricted_api', '受限接口服务', 'shared'),
    configApproval: true,
    useApproval: true,
  },
  {
    ...service('flux.ai.restricted', '受限研发服务', 'shared'),
    useApproval: true,
  },
  service('example.demo.reports', '报表服务', 'shared'),
]
const known = new Map(objects.map((o) => [o.psm, o]))
export const validPsm = (psm: string) =>
  /^[a-z][a-z0-9_]*(?:\.[a-z][a-z0-9_]*){2,}$/.test(psm)
export const directoryMetadata = (psm: string) => known.get(psm)

export function businessGroup(psm: string) {
  const nodeId = directoryMetadata(psm)?.nodeId
  const node = directoryNodes.find(entry => entry.id === nodeId)
  return node?.parentId ? directoryNodes.find(root => root.id === node.parentId)?.name : node?.name
}

export function requiresTccRead(psm: string) {
  return known.get(psm)?.tccReadApproval === true
}

// The Agent can accept a valid new PSM supplied by a developer. Bits import
// requires directoryObject() to resolve it or find an existing workspace asset.
export const isBusinessPsm = (psm: string) =>
  validPsm(psm) && known.get(psm)?.kind !== 'dependency'
export function directoryObject(
  s: DemoState,
  psm: string,
): DirectoryEntry | undefined {
  const fixed = known.get(psm)
  if (fixed) return fixed
  if (validPsm(psm) && s.assets.some((a) => a.psm === psm))
    return service(psm, psm, 'registered')
}
export function searchServices(s: DemoState, query = ''): DirectoryEntry[] {
  const needle = query.trim().toLowerCase()
  const services = [...objects.filter((o) => o.kind === 'service')]
  const seen = new Set(services.map((o) => o.psm))
  for (const a of s.assets) {
    if (!known.has(a.psm) && !seen.has(a.psm) && validPsm(a.psm)) {
      services.push(service(a.psm, a.psm, 'registered'))
      seen.add(a.psm)
    }
  }
  return services.filter(
    (o) => o.psm.includes(needle) || o.name.toLowerCase().includes(needle),
  )
}
export function servicesInNode(s: DemoState, nodeId: string): DirectoryEntry[] {
  if (!directoryNodes.some((n) => n.id === nodeId)) return []
  const ids = new Set([nodeId])
  for (const n of directoryNodes)
    if (n.parentId && ids.has(n.parentId)) ids.add(n.id)
  return searchServices(s).filter((o) => o.type === 'TCE' && ids.has(o.nodeId))
}
export const intakeServiceTree = objects
  .filter((o) => o.kind === 'service' && ['core', 'runtime'].includes(o.nodeId))
  .map((o) => o.psm)
export const intakeExample = [
  ...intakeServiceTree,
  'toutiao.redis.flux_gateway',
]
