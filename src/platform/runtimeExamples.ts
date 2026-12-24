import { previewBuild, previewCacheFile, previewDatabase, previewData, previewRuleFiles, previewPsm, previewDataReference, previewTrafficReference, previewMiddleware, previewServiceDefinition, previewStoreDefinition, previewTraffic } from '../previewDemo'
import { blockedRuntime, fluxData, okRuntime } from '../flux'
import { D, G, L, R } from '../scenarios'
import type { DemoState } from '../types'
import type { InspectionItem } from './instanceInspection'
import { demoRouteInstance, demoStartedAt } from './runtimeDemoState'
import { instanceLifecycle } from './instanceLifecycle'
import type { RuntimeInstance, RuntimeStore, RuntimeSummary } from './runtimeTypes'

const previewId = 'sbx-flux-preview'
const readyId = 'cpsd-370mvnn85g5a'
const blockedId = 'cpsd-1k04w7yxwyfp'
export const creatingId = 'sbx-flux-starting'
const serviceStartingId = 'sbx-flux-service-starting'
const failedId = 'sbx-flux-init-timeout'
const sql = 'toutiao.mysql.flux_next_harness'
const cache = 'toutiao.redis.flux_gateway'
const middleware: [string, string][] = [
  [sql, 'MySQL'],
  [cache, 'Redis'],
  ['toutiao.redis.flux_delivery', 'Redis'],
  ['bytedance.bytedoc.flux_gateway', 'MongoDB'],
  ['data.inf.kafka_register', 'BMQ'],
  ['data.inf.kafka_register_bmq_boe_test2', 'BMQ'],
  ['toutiao.webarch.rocketmq_consumer_proxy_v2_test_common6', 'RocketMQ'],
  ['toutiao.webarch.rocketmq_producer_proxy_v2_test_common6', 'RocketMQ'],
]
const imageError = '初始化镜像拉取超时'
const registrationError = '服务注册返回 409，retained rules 仍保留此 PSM。'
const gatewayError = '就绪检查超时，BCC 初始化仍在等待。'
const directSource = (psms: string[]) => ({ label: psms.join('、'), psms })
const iso = (ms: number) => new Date(ms).toISOString()

// The two cpsd records are separate archived Flux handoffs. The reports omit
// creator, creation time, exact startup duration, raw rule bodies, and raw logs.
export function exampleSummaries(state: DemoState, now: number): RuntimeSummary[] {
  const epoch = Date.parse(demoStartedAt(state))
  const elapsed = now - epoch
  const flux = { label: '配置 flux_ai', psms: [D, G, L] }
  const sample = (id: string, lifecycle: string, offset: number): RuntimeSummary => ({
    id, ...instanceLifecycle(lifecycle), created: iso(epoch - offset),
    historical: lifecycle === 'deleted', owner: 'RD A', source: directSource([D]),
  })
  const preview: RuntimeSummary[] = state.runtimeDemo?.previewCreatedAt ? [{
    id: previewId, ...instanceLifecycle('running'), historical: false, readiness: 'ready',
    created: state.runtimeDemo.previewCreatedAt, owner: '业务 POC', lane: 'sandbox-flux-preview',
    source: directSource([G, previewPsm, D, L, R]),
  }] : []
  return [
    ...preview,
    {
      id: readyId,
      ...instanceLifecycle(),
      historical: true,
      lane: 'boe_capsid_cpsd370mvnn85g5a',
      observedAt: '11-25 14:52',
      source: flux,
    },
    { id: blockedId, ...instanceLifecycle(), historical: true, source: flux },
    sample(serviceStartingId, 'running', 60000),
    sample('sbx-flux-initializing', 'initializing', 120000),
    { ...sample('sbx-flux-paused', 'suspended', 180000), snapshotAt: iso(epoch - 90000) },
    sample('sbx-flux-deleted', 'deleted', 240000),
    {
      ...sample('sbx-flux-archived', 'deleted', 3300000),
      lane: 'sandbox-flux-archived',
      snapshotAt: iso(epoch - 1860000),
      endedAt: iso(epoch - 1800000),
    },
    {
      id: creatingId,
      ...instanceLifecycle(elapsed >= 240000 ? 'running' : 'creating'),
      statusAction: 'creation',
      readiness: elapsed >= 240000 ? 'ready' : 'unknown',
      historical: false,
      owner: 'RD A',
      created: iso(epoch),
      ...(elapsed >= 240000 && { firstReadyAt: iso(epoch + 240000) }),
      lane: 'sandbox-flux-starting',
      source: directSource([G]),
    },
    {
      id: failedId,
      ...instanceLifecycle('failed'),
      statusAction: 'creation',
      historical: false,
      owner: 'RD B',
      created: iso(epoch - 3600000),
      endedAt: iso(epoch - 3449000),
      failure: imageError,
      source: directSource([D]),
    },
    {
      id: demoRouteInstance,
      ...instanceLifecycle('running'),
      statusAction: 'creation',
      readiness: 'ready',
      historical: false,
      owner: 'RD A',
      created: iso(epoch - 7200000),
      firstReadyAt: iso(epoch - 6960000),
      observedAt: state.runtimeDemo?.deliveryRouteAt,
      lane: 'sandbox-flux-route-demo',
      source: directSource([G, D]),
    },
  ]
}

function item(
  name: string,
  kind: string,
  target: string,
  state: string,
  fields: Record<string, string> = {},
  detail = '',
): InspectionItem {
  return { name, kind, target, state, fields, detail }
}
const service = (
  psm: string,
  version: string | undefined,
  state: string,
  detail = '',
  scm?: string,
): InspectionItem => ({
  ...item(psm, 'TCE', psm, state, {
    ...(version && { 实际版本: version }), ...(scm && { 'SCM 包': scm }),
  }, detail),
  ready: state === 'ready',
})
const rule = (host: string, psm: string, digest: string) =>
  item(host, 'HTTP', host, '已回读', {
    来源服务: psm,
    材料文件: 'cli-ready/v1/' + psm + '/http-' + digest + '.json',
  })
const resource = (name: string, kind: string, id: string) =>
  item(name, kind, id, '', { 绑定实例: id })

// Independent readbacks from the demo retry scenario. Seed files and archived
// inspection reports are not a source of current data.
function previewStores(): (RuntimeStore & { kind: string })[] {
  const rows = [
    ['req_1024', 'saved', 1, '2026-12-15 10:32:08'],
    ['req_1025', 'failed', 3, '2026-12-15 10:33:12'],
    ['req_1026', 'saved', 0, '2026-12-15 10:34:19'],
  ]
  const columns = ['request_id', 'status', 'retry_count', 'updated_at']
  return [
    {
      kind: 'MySQL', target: 'demo.mysql.delivery', scope: 'delivery', table: 'requests',
      columns, rows, example: "SELECT * FROM requests WHERE request_id = 'req_1024';",
    },
    {
      kind: 'Redis', target: 'demo.redis.delivery', scope: 'DB 0', columns: ['Key', 'Value'],
      rows: rows.map(([request_id, status, retry_count]) => [
        'request:' + request_id, JSON.stringify({ request_id, status, retry_count }),
      ]),
      example: 'request:req_1024',
    },
    {
      kind: 'MongoDB', target: 'demo.mongo.delivery', scope: 'delivery.requests',
      columns: ['_id', ...columns], rows: rows.map(row => [String(row[0]).replace('req_', 'delivery_'), ...row]),
      example: '{"request_id": "req_1024"}',
    },
  ]
}

function archive(instance: RuntimeInstance, ready: boolean) {
  instance.dataComplete = true
  const pkgs = ready ? okRuntime : blockedRuntime
  instance.resources = [D, G, L].map((psm) => {
    const state = ready || psm === L ? 'ready' : psm === D ? 'registering' : 'starting'
    const detail = state === 'registering' ? registrationError : state === 'starting' ? gatewayError : ''
    return service(psm, pkgs[psm], state, detail, ready ? psm.replaceAll('.', '/') : undefined)
  })
  instance.resources.push(...middleware.map(([name, kind]) => resource(name, kind, instance.id)))
  if (ready) {
    instance.data = fluxData.map((path) => {
      const label = path
        .split('/')
        .pop()!
        .replace(/\.json$/, '')
      const redis = label === 'iam-cache-states'
      return item(
        label,
        redis ? 'Redis' : 'MySQL',
        redis ? cache : sql,
        '已加载',
        {
          材料文件: path,
          执行方: 'apisvr',
          核验操作: redis ? '3 × GET、3 × TTL' : 'SELECT',
        },
        redis ? '3 次 GET 非空，首次检查 TTL 为 42、41、41 秒' : 'SELECT 返回 1 行',
      )
    })
    instance.mocks = [
      rule(
        'paas-gw.byted.org',
        G,
        '7003fff9f6aaccb2fb535f8b8d1f8f9268bec5a13759f5a72c8b5e6815429b07',
      ),
      rule(
        'fsopen.bytedance.net',
        L,
        'c88f35117ca822ca4913a8bec28a9222d4108d7dc16a4ffaaeed7bdb947e1981',
      ),
    ]
    // The captured inventory identifies these namespaces, but omits the key/value payloads.
    instance.traffic = [D, L].map((psm) => item(psm, 'TCC', psm, '已回读', { Namespace: psm }))
  } else {
    instance.traffic = [
      item(
        'reporting_v1',
        'TCC',
        'flux.ai.monitor_config / workflow',
        '已回读',
        {
          Namespace: 'flux.ai.monitor_config',
          配置空间: 'workflow',
          Key: 'reporting_v1',
          Value: '{}',
          修订: '2',
        },
        '{}',
      ),
    ]
  }
}

function routeExample(instance: RuntimeInstance, state: DemoState) {
  instance.dataComplete = true
  const changed = !!state.runtimeDemo?.deliveryRouteAt
  const match = 'POST /v1/agents/save'
  const destination = changed ? D : G
  const body = { method: 'POST', path: '/v1/agents/save', target: destination }
  instance.resources = [service(G, '1.0.4.18', 'ready'), service(D, '1.0.1.2431', 'ready')]
  const route = item(
    match,
    '入口路由',
    destination,
    '已回读',
    { 路径: '/v1/agents/save', '目标 PSM': destination },
    destination,
  )
  route.file = {
    path: 'runtime/traffic/save-route.json',
    title: match,
    body: JSON.stringify(body, null, 2),
  }
  instance.traffic = [route]
  if (!changed) {
    const response = { status: 200, body: { saved: true } }
    const stub = item('legacy-save-stub', 'HTTP', 'flux.ai.gateway', '已回读', {
      匹配条件: match,
      动作: 'Mock',
      模拟响应: JSON.stringify(response),
      作用范围: instance.lane!,
    })
    stub.file = {
      path: 'runtime/mock/save.json',
      title: stub.name,
      body: JSON.stringify(
        { name: stub.name, target: G, action: 'Mock', scope: instance.lane, match, response },
        null,
        2,
      ),
    }
    instance.mocks = [stub]
  }
}

export function readExample(
  summary: RuntimeSummary,
  state: DemoState,
  now: number,
): RuntimeInstance {
  const instance: RuntimeInstance = {
    ...summary,
    resources: [],
    data: [],
    mocks: [],
    traffic: [],
  }
  if (instance.id === readyId || instance.id === blockedId)
    archive(instance, instance.id === readyId)
  else if (instance.id === previewId) {
    instance.dataComplete = true
    const stores = previewStores()
    instance.dataStores = stores
    instance.resources = [
      service(G, okRuntime[G], 'ready'),
      { ...service(previewPsm, previewBuild, 'ready'), raw: previewServiceDefinition.raw },
      service(D, okRuntime[D], 'failed'),
      service(L, okRuntime[L], 'starting'),
      service(R, undefined, 'pending'),
      { ...resource(previewDatabase, 'MySQL', instance.id), state: 'running', ready: true, raw: previewStoreDefinition.raw },
      ...previewMiddleware.map(({ name, kind, state }) => ({
        ...resource(name, kind, instance.id), state, ready: state === 'running',
      })),
      ...stores.map(({ target, kind }) => ({
        ...resource(target, kind, instance.id), state: 'running', ready: true,
      })),
    ]
    instance.data = previewData.map(file => ({ ...item(file.title, 'MySQL', previewDatabase, '已加载'), file }))
    instance.data.push({ ...item(previewCacheFile.title, 'Redis', 'demo.redis.preview', '已加载'), file: previewCacheFile })
    instance.data.push(item(previewDataReference, 'MySQL', previewDatabase, ''))
    instance.traffic = [...previewTraffic, ...previewRuleFiles].map(file => ({ ...item(file.title, '流量配置', previewPsm, '已回读'), file }))
    instance.traffic.push({ ...item(previewTrafficReference, 'HTTP', previewPsm, ''), fileReference: previewTrafficReference })
  } else if (instance.id === 'sbx-flux-archived' || instance.id === 'sbx-flux-paused') {
    // Fixtures captured before suspension or deletion, independent of today's PSM definition.
    const database = 'demo.mysql.delivery'
    const retained = (path: string, kind: string, target: string, value: unknown) => {
      const title = path.split('/').at(-1)!
      return { ...item(title, kind, target, '已留存'), file: { path, title, body: JSON.stringify(value, null, 2) } }
    }
    instance.resources = [
      service(D, '1.0.1.2431', 'stopped'),
      { ...resource(database, 'MySQL', instance.id), state: 'stopped' },
    ]
    instance.mocks = [retained('payloads/mock/authorize.json', 'RPC', 'iam.authorize', {
      method: 'Authorize', action: 'mock', mock_data: '{"allowed":true}',
    })]
    instance.data = [retained('payloads/data/delivery/draft.json', 'MySQL', database, {
      table: 'drafts', rows: [{ id: 'draft-01', revision: 1 }],
    })]
    instance.traffic = [retained('runtime/traffic/traffic.json', 'HTTP', D, {
      schema_version: 1,
      ingress_routes: { rules: [{ domain: 'delivery.example.com', psm: D, path: '/v1/agents/save', match_type: 'prefix' }] },
    })]
  } else if (instance.id === demoRouteInstance) routeExample(instance, state)
  else if (instance.id === serviceStartingId) {
    instance.resources = [service(D, '1.0.1.2431', 'starting')]
  } else if (instance.id === creatingId) {
    const start = Date.parse(instance.created!)
    const elapsed = Math.max(0, now - start)
    if (elapsed >= 10000) {
      instance.resources.push(resource('toutiao.redis.flux_gateway', 'Redis', instance.id))
    }
    if (elapsed >= 20000) {
      instance.resources.push(
        service(G, '1.0.4.18', instance.status === 'ready' ? 'ready' : 'starting'),
      )
    }
  }
  return instance
}
