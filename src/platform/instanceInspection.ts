import { cacheResource, iamRule } from '../taskValidation'
import type { RunFile } from '../chat/runFiles'
import { G } from '../scenarios'
import { readSaveRoute } from '../templateRepair'
import type { Service } from '../types'
import type { InstanceRecord } from './instanceRecords'
import type { ProductState } from './ProductStatus'

export interface InspectionItem {
  name: string
  kind: string
  target: string
  state: string
  ready?: boolean
  error?: string
  detail: string
  fields: Record<string, string>
  raw?: string
  fileReference?: string
  file?: RunFile
  configVersion?: string
  revision?: string
}
const middlewareKinds = new Set(['mock-mid', 'MySQL', 'Redis', 'MongoDB', 'BMQ', 'RocketMQ', 'TCC'])

export function resourceStatus(item: InspectionItem): ProductState | undefined {
  const { kind, state, ready } = item
  if (!state) return ready === undefined && !item.error ? undefined : 'unknown'
  if (kind === 'TCE') {
    switch (state) {
      case 'waiting-profile': case 'pending': return 'pending'
      case 'resolving': case 'building': case 'preparing': case 'waiting':
      case 'starting': case 'registering': case 'stopping': return 'in-progress'
      case 'ready': return ready === true ? 'ready' : 'unknown'
      case 'stopped': return 'finished'
      case 'failed': return 'failed'
      default: return 'unknown'
    }
  }
  if (middlewareKinds.has(kind)) {
    switch (state) {
      case 'starting': case 'stopping': return 'in-progress'
      case 'running':
        if (ready === true) return 'ready'
        if (ready === false) return item.error?.trim() ? 'failed' : 'in-progress'
        return 'unknown'
      case 'stopped': return 'finished'
      case 'failed': return 'failed'
      default: return 'unknown'
    }
  }
  return 'unknown'
}

function serviceItem(service: Service): InspectionItem {
  // A service may have a current state alongside an older demo phase.
  const hasCurrentState = Object.hasOwn(service, 'state')
  let state = hasCurrentState ? (service.state || 'unknown') : service.phase ?? ''
  // Older startup-blocked receipts embedded the recorded fault in the phase.
  if (!hasCurrentState && service.psm === 'flux.ai.delivery' && state === 'registering · 409' && service.error?.includes('409'))
    state = 'failed'
  if (!hasCurrentState && service.psm === G && state === 'starting · BCC 等待' && service.error?.includes('BCC'))
    state = 'starting'
  return {
    name: service.psm, kind: 'TCE', target: service.psm, state, ready: service.ready,
    detail: service.error ?? '', error: service.error,
    fields: service.deployedVersion ? { 实际版本: service.deployedVersion } : {},
    configVersion: service.version,
    // A resolved package or branch alone is not evidence of a deployed commit.
    revision: service.deployedVersion && /^[a-f0-9]{7,40}$/i.test(service.code) ? service.code : undefined,
  }
}

export function inspectInstance(row: InstanceRecord) {
  const sb = row.sandbox
  const resources = sb.services.map(serviceItem)
  // A group run records the middleware of the exact release used at startup.
  // Older demos only recorded a database identifier on the sandbox.
  if (sb.templateRef?.version && row.task.templateSnapshot?.environment) {
    const stopped = sb.status === 'reclaimed'
    const started = !row.historical && sb.status === 'running' && sb.readiness === 'ready'
    const seen = new Set<string>()
    for (const release of sb.baselines ?? []) {
      for (const resource of release.resourceDefinitions ?? []) {
        if (resource.kind === 'TCE' || seen.has(resource.name)) continue
        seen.add(resource.name)
        resources.push({
          name: resource.name, kind: resource.kind, target: sb.id,
          state: stopped ? 'stopped' : started ? 'running' : '',
          ready: started || undefined, fields: { 绑定实例: sb.id }, detail: '',
        })
      }
    }
  } else if (sb.db && sb.db !== '未记录') {
    resources.push({
      name: sb.db,
      kind: 'MySQL',
      target: sb.id,
      state: '',
      fields: { 绑定实例: sb.id },
      detail: '',
    })
  }
  if (sb.saveValidation || sb.cacheValidation)
    resources.push({ name: cacheResource(sb), kind: 'Redis', target: sb.id,
      state: '', detail: '', fields: { 绑定实例: sb.id } })
  const mocks: InspectionItem[] = []
  const traffic: InspectionItem[] = []
  // Only routes handled by the local save simulator have a known target / action.
  // Other identifiers on legacy Sandboxes are submitted files or lane bindings.
  const routing = readSaveRoute(sb)
  if (sb.saveValidation) {
    mocks.push({ name: iamRule, kind: 'RPC', target: 'iam.authorize', state: '已回读', detail: '',
      fields: { 匹配条件: 'Delivery / iam.authorize', 模拟响应: sb.saveValidation.rule === 'timeout' ? '超时' : '允许',
        作用范围: sb.lane } })
  }
  if (routing?.mock) {
    mocks.push({
      name: 'legacy-save-stub',
      kind: 'HTTP',
      target: G,
      state: '已回读',
      detail: '',
      fields: {
        匹配条件: 'POST /v1/agents/save',
        动作: 'Mock',
        模拟响应: 'HTTP 200',
        作用范围: sb.lane,
      },
    })
  }
  if (routing?.deliveredTo && !routing.mock) {
    traffic.push({
      name: 'POST /v1/agents/save',
      kind: '入口路由',
      target: routing.deliveredTo,
      state: '已回读',
      detail: '',
      fields: {
        路径: '/v1/agents/save',
        '目标 PSM': routing.deliveredTo,
      },
    })
  }
  if (sb.routerRoute) {
    traffic.push({ name: 'router.resolve', kind: 'RPC', target: sb.routerRoute.target, state: '已回读', detail: '',
      fields: { '目标 PSM': sb.routerRoute.target, '作用范围': sb.routerRoute.lane } })
  }
  return { resources, data: [] as InspectionItem[], mocks, traffic }
}
