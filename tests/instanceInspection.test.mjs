import assert from 'node:assert/strict'
import { after, before, test } from 'node:test'
import { createServer } from 'vite'

let server, inspectInstance, resourceStatus
before(async () => {
  server = await createServer({
    configFile: false,
    appType: 'custom',
    server: { middlewareMode: true, hmr: false, ws: false, watch: null },
    optimizeDeps: { noDiscovery: true },
    logLevel: 'error',
  })
  ;({ inspectInstance, resourceStatus } = await server.ssrLoadModule('/src/platform/instanceInspection.ts'))
})
after(() => server.close())

const row = () => ({
  task: { caseId: 4 },
  sandbox: {
    id: 'sample',
    lane: 'test',
    status: 'running',
    readiness: 'ready',
    services: [{ psm: 'sample.api.test', ready: true }],
    data: [],
    mocks: [],
    checks: [],
    db: '',
  },
})

test('submitted files, business reports and ordinary lane bindings are never runtime rules, logs, or data', () => {
  const record = row()
  record.sandbox.data = ['payloads/data/fixture.json']
  record.sandbox.mocks = ['payloads/mock/fixture.json']
  record.sandbox.traffic = ['payloads/traffic/config.json', 'sample.api.test → test · same_lane']
  record.task.evidence = [{ name: '保存失败', detail: 'HTTP 504 · trace_c1b7', status: 'failed' }]
  const observed = inspectInstance(record)
  for (const field of ['data', 'mocks', 'traffic']) assert.deepEqual(observed[field], [])
  assert.ok(!('logs' in observed))
  assert.equal(resourceStatus(observed.resources[0]), 'unknown')
})

test('services and Mock-mid require their own phase and readiness observations', () => {
  const project = (kind, state, ready, error) => resourceStatus({ kind, state, ready, error })
  for (const phase of ['waiting-profile', 'pending']) assert.equal(project('TCE', phase), 'pending')
  for (const phase of ['resolving', 'building', 'preparing', 'waiting', 'starting', 'registering', 'stopping'])
    assert.equal(project('TCE', phase), 'in-progress')
  for (const ready of [false, undefined]) assert.equal(project('TCE', 'ready', ready), 'unknown')
  assert.equal(project('TCE', 'ready', true), 'ready')
  assert.equal(project('TCE', '', true), 'unknown')
  assert.equal(project('TCE', 'running', true), 'unknown')
  for (const kind of ['TCE', 'mock-mid']) {
    assert.equal(project(kind, 'stopped'), 'finished')
    assert.equal(project(kind, 'failed'), 'failed')
    assert.equal(project(kind, 'unknown'), 'unknown')
    assert.equal(project(kind, ''), undefined)
    assert.equal(project(kind, '', undefined, 'read failed'), 'unknown')
  }
  for (const phase of ['starting', 'stopping']) assert.equal(project('mock-mid', phase), 'in-progress')
  assert.equal(project('mock-mid', 'running', true), 'ready')
  assert.equal(project('mock-mid', 'running', false), 'in-progress')
  assert.equal(project('mock-mid', 'running', false, 'failed to listen'), 'failed')
  assert.equal(project('mock-mid', 'running'), 'unknown')
  // A stored DB binding, or a cache read made by a test, is not a readiness observation.
  assert.equal(project('Redis', ''), undefined)
})

test('old startup-blocked receipts preserve confirmed faults without interpreting arbitrary phase strings', () => {
  const record = row()
  record.sandbox.services = [
    { psm: 'flux.ai.delivery', phase: 'registering · 409', ready: false, error: '服务注册返回 409' },
    { psm: 'flux.ai.gateway', phase: 'starting · BCC 等待', ready: false, error: 'BCC 初始化仍在等待' },
    { psm: 'flux.ai.lark_proxy', phase: 'ready', ready: true },
    { psm: 'unrelated', phase: 'registering · 409', ready: false },
    { psm: 'previously.ready', state: 'stopping', phase: 'ready', ready: true },
    { psm: 'read.failed', state: null, phase: 'ready', ready: true },
  ]
  assert.deepEqual(inspectInstance(record).resources.map(resourceStatus), ['failed', 'in-progress', 'ready', 'unknown', 'in-progress', 'unknown'])
})

const sampleState = () => ({
  user: 'RD A',
  tasks: [],
  templates: [],
  assets: [],
  batches: [],
  notices: [],
  sequence: 0,
  runtimeDemo: { startedAt: '2026-12-02T12:00:00.000Z' },
})

test('handoff snapshots preserve the two different Flux deployments and their evidence boundaries', async () => {
  const { readRuntimeInstance, instanceElapsed } = await server.ssrLoadModule(
    '/src/platform/instanceRuntime.ts',
  )
  const state = sampleState()
  const ready = readRuntimeInstance(state, 'cpsd-370mvnn85g5a')
  const blocked = readRuntimeInstance(state, 'cpsd-1k04w7yxwyfp')
  assert.equal(ready.status, 'unknown')
  assert.equal(ready.historical, true)
  assert.equal(ready.statusAction, undefined)
  assert.equal(ready.owner, undefined)
  assert.equal(instanceElapsed(ready), undefined)
  assert.equal(ready.resources.length, 11)
  assert.deepEqual(
    ready.resources.filter((r) => r.kind === 'TCE').map((r) => r.fields.实际版本),
    ['1.0.1.2691', '1.0.4.473', '1.0.0.393'],
  )
  assert.ok(ready.resources.filter((r) => r.kind !== 'TCE').every((r) => resourceStatus(r) === undefined))
  assert.equal(ready.data.length, 7)
  assert.match(ready.data.find((d) => d.kind === 'Redis').detail, /42、41、41/)
  assert.equal(ready.mocks.length, 2)
  assert.equal(blocked.status, 'unknown')
  assert.equal(blocked.lifecycle, undefined)
  assert.equal(blocked.data.length + blocked.mocks.length, 0)
  assert.match(blocked.resources.find((r) => r.name === 'flux.ai.delivery').detail, /409/)
  assert.ok(!('logs' in blocked))
  assert.equal(blocked.dataStores, undefined)
  assert.equal(
    ready.traffic.some((t) => t.name === 'reporting_v1'),
    false,
  )
  assert.equal(
    blocked.traffic.find((t) => t.name === 'reporting_v1').fields.Namespace,
    'flux.ai.monitor_config',
  )
})

test('creation clocks begin at allocation and stop at first readiness or failure', async () => {
  const { readRuntimeInstance, instanceElapsed } = await server.ssrLoadModule(
    '/src/platform/instanceRuntime.ts',
  )
  const state = sampleState(),
    start = Date.parse(state.runtimeDemo.startedAt)
  const live = (ms) => readRuntimeInstance(state, 'sbx-flux-starting', start + ms)
  assert.equal(live(0).status, 'in-progress')
  assert.equal(live(0).statusAction, 'creation')
  assert.equal(live(0).resources.length, 0)
  assert.equal(resourceStatus(live(20000).resources.find((r) => r.kind === 'TCE')), 'in-progress')
  assert.equal(instanceElapsed(live(20000), start + 20000), '已耗时 20s')
  assert.equal(live(600000).status, 'ready')
  assert.ok(live(600000).firstReadyAt)
  assert.equal(instanceElapsed(live(900000), start + 900000), '启动耗时 4m 0s')
  const failed = readRuntimeInstance(state, 'sbx-flux-init-timeout')
  assert.equal(failed.status, 'failed')
  assert.equal(failed.statusAction, 'creation')
  assert.equal(failed.resources.length, 0)
  assert.equal(instanceElapsed(failed), '耗时 2m 31s')
  assert.match(failed.failure, /镜像/)
})

test('Agent applies a route only to the selected runtime and retries idempotently', async () => {
  const { readRuntimeInstance } = await server.ssrLoadModule('/src/platform/instanceRuntime.ts')
  const { setDemoDeliveryRoute, demoRouteInstance } = await server.ssrLoadModule(
    '/src/platform/runtimeDemoState.ts',
  )
  const state = sampleState(),
    read = () => readRuntimeInstance(state, demoRouteInstance)
  const other = readRuntimeInstance(state, 'cpsd-370mvnn85g5a')
  assert.equal(read().mocks.length, 1)
  assert.equal(read().traffic[0].target, 'flux.ai.gateway')
  assert.equal(read().mocks[0].fields.动作, 'Mock')
  setDemoDeliveryRoute(state)
  const changed = structuredClone(state)
  setDemoDeliveryRoute(state)
  assert.deepEqual(state, changed)
  assert.equal(read().traffic[0].target, 'flux.ai.delivery')
  assert.equal(read().mocks.length, 0)
  assert.deepEqual(readRuntimeInstance(state, 'cpsd-370mvnn85g5a'), other)
})

test('instance resources do not inherit declarations from a plan or a newer shared baseline', () => {
  const record = row()
  record.sandbox.services[0].runtimeVersion = '2.1.0'
  record.sandbox.services[0].version = 'v1'
  record.sandbox.baselines = [
    { psm: 'sample.api.test', runtimeVersion: '2.0.0', components: ['MongoDB'] },
  ]
  const result = inspectInstance(record)
  assert.deepEqual(
    result.resources.map((r) => r.name),
    ['sample.api.test'],
  )
  assert.deepEqual(result.resources[0].fields, {})
  record.sandbox.services[0].deployedVersion = '2.1.1'
  assert.deepEqual(inspectInstance(record).resources[0].fields, { 实际版本: '2.1.1' })
})

test('an unreadable Mock readback is isolated, retry uses repaired runtime and private links stay private', async () => {
  const { readRuntimeInstance, instanceElapsed } = await server.ssrLoadModule(
    '/src/platform/instanceRuntime.ts',
  )
  const state = sampleState()
  const sandbox = {
    ...row().sandbox,
    created: '2026-12-02T11:00:00Z',
    firstReadyAt: '2026-12-02T11:01:07Z',
    data: ['seed.sql'],
    mocks: null,
    db: 'sample_db',
  }
  state.tasks = [
    {
      id: 'private-task',
      owner: 'RD A',
      title: '查看服务',
      prompt: '',
      caseId: 1,
      status: 'completed',
      created: sandbox.created,
      targetPsms: ['sample.api.test'],
      messages: [],
      steps: [],
      evidence: [],
      sandbox,
    },
  ]
  const read = () => readRuntimeInstance(state, sandbox.id)
  const first = read()
  assert.deepEqual(first.errors, { Traffic: '加载失败' })
  assert.equal(first.resources[0].name, 'sample.api.test')
  assert.equal(first.data.length, 0)
  assert.equal(first.dataComplete, undefined)
  sandbox.mocks = ['iam.authorize']
  sandbox.readiness = 'not-ready'
  assert.deepEqual(read().errors, {})
  assert.equal(read().mocks.length, 0)
  assert.equal(read().status, 'ready')
  assert.equal(read().readiness, 'not-ready')
  assert.equal(read().statusAction, 'creation')
  assert.equal(instanceElapsed(read()), '启动耗时 1m 7s')
  state.user = 'RD B'
  assert.equal(read(), undefined)
})

test('task runtime uses current lifecycle and service observations; history and missing objects stay unknown', async () => {
  const { readRuntimeInstance, listRuntimeInstances } = await server.ssrLoadModule(
    '/src/platform/instanceRuntime.ts',
  )
  const state = sampleState()
  const sandbox = { ...row().sandbox, created: '2026-12-02T11:00:00Z', db: 'test_db', traffic: [] }
  state.tasks.push({
    id: 'task',
    owner: state.user,
    title: '调试',
    sandbox,
    priorSandboxes: [{ ...sandbox, id: 'old' }],
  })
  const detail = () => readRuntimeInstance(state, sandbox.id)
  const filters = (status) => listRuntimeInstances(state, 'sample', status).map((row) => row.id)
  assert.equal(detail().status, 'ready')
  assert.deepEqual(filters('运行中'), [sandbox.id])
  assert.equal(readRuntimeInstance(state, 'old').status, 'unknown')
  assert.equal(readRuntimeInstance(state, 'never-allocated'), undefined)
  sandbox.readiness = 'unknown'
  sandbox.services[0].ready = undefined
  assert.equal(detail().status, 'ready')
  assert.equal(detail().readiness, 'unknown')
  Object.assign(sandbox.services[0], { ready: false, phase: 'starting', runtimeVersion: '1.0' })
  assert.equal(detail().status, 'ready')
  assert.equal(resourceStatus(detail().resources[0]), 'in-progress')
  assert.equal(detail().resources[0].fields.实际版本, undefined)
  Object.assign(sandbox.services[0], { phase: 'failed', error: '服务注册返回 409', deployedVersion: '0.9' })
  assert.equal(detail().status, 'ready')
  assert.equal(detail().statusAction, 'creation')
  assert.match(detail().resources[0].detail, /409/)
  assert.equal(detail().resources[0].fields.实际版本, '0.9')
  sandbox.firstReadyAt = '2026-12-02T11:00:10Z'
  sandbox.readiness = 'ready'
  delete sandbox.services[0].phase
  assert.equal(detail().status, 'ready')
  assert.deepEqual(filters('异常'), [])
  assert.deepEqual(filters('运行中'), [sandbox.id])
  assert.equal(detail().readiness, 'ready')
  sandbox.status = 'reclaimed'
  assert.equal(detail().status, 'finished')
  assert.equal(detail().statusAction, undefined)
})

test('current data stays scoped to its instance while chat evidence stays outside the instance detail', async () => {
  const { readRuntimeInstance } = await server.ssrLoadModule('/src/platform/instanceRuntime.ts')
  const state = sampleState()
  const sandbox = {
    ...row().sandbox,
    db: 'test_db',
    created: '2026-12-02T11:00:00Z',
    saveRows: ['save-regression/test'],
    serviceLogs: [
      {
        source: 'sample.api.test',
        level: 'INFO',
        message: 'saved key=save-regression/test',
        id: 'save-1',
      },
    ],
  }
  state.tasks.push({ id: 'task', owner: state.user, title: '调试', sandbox })
  const read = () => readRuntimeInstance(state, sandbox.id)
  assert.deepEqual(read().dataStores[0], {
    target: 'test_db',
    columns: ['业务键'],
    rows: [['save-regression/test']],
  })
  assert.ok(!('logs' in read()))
  sandbox.saveRows.push('save-regression/next')
  assert.equal(read().dataStores[0].rows.length, 2)
  sandbox.status = 'reclaimed'
  assert.equal(read().dataStores, undefined)
})

test('a bad resource field cannot suppress other service or store records', async () => {
  const { readRuntimeInstance } = await server.ssrLoadModule('/src/platform/instanceRuntime.ts')
  const sb = {
    ...row().sandbox,
    db: 'test_db',
    saveRows: ['ok', {}],
    services: [...row().sandbox.services, null],
    serviceLogs: [
      null,
      { source: 'sample.api.test', level: 'ERROR', message: 'registration refused', id: 'r1' },
    ],
  }
  const state = sampleState()
  state.tasks.push({ id: 'task', owner: state.user, sandbox: sb })
  const result = readRuntimeInstance(state, sb.id)
  assert.deepEqual(result.errors, { Resources: '加载失败' })
  assert.deepEqual(
    result.resources.map((r) => r.name),
    ['sample.api.test', 'test_db'],
  )
  assert.deepEqual(result.dataStores[0].rows, [['ok']])
  assert.ok(!('logs' in result))
})

test('the normal Agent entry point emits real simulated request logs, then updates the same runtime store and route', async () => {
  const storage = new Map()
  globalThis.localStorage = {
    getItem: (key) => storage.get(key) ?? null,
    setItem: (key, value) => storage.set(key, value),
  }
  try {
    const { actions } = await server.ssrLoadModule('/src/engine.ts')
    const { readRuntimeInstance } = await server.ssrLoadModule('/src/platform/instanceRuntime.ts')
    actions.reset()
    const state = () => JSON.parse(storage.get('sandbox.studio.demo.v2')).state
    const initial = state()
    const blocked = initial.tasks.find((task) => task.variant === 'startup-blocked')
    const live = readRuntimeInstance(initial, blocked.sandbox.id)
    assert.equal(live.status, 'ready')
    assert.equal(live.resources.filter(item => item.kind === 'TCE' && item.detail).length, 2)
    assert.equal(resourceStatus(live.resources.find(r => r.name === 'flux.ai.delivery')), 'failed')
    assert.ok(!('logs' in live))
    const taskId = actions.startVariant('template-api-decision')
    const get = () => {
      const s = state()
      return readRuntimeInstance(s, s.tasks.find((task) => task.id === taskId).sandbox.id)
    }
    actions.fastForward(taskId)
    const before = get()
    assert.equal(before.mocks[0].fields.动作, 'Mock')
    assert.equal(before.dataStores[0].rows.length, 0)
    const agentEvidence = () => state().tasks.find(task => task.id === taskId).sandbox.serviceLogs
    assert.ok(agentEvidence().some(log => log.message.includes('mock=legacy-save-stub')))
    actions.send(taskId, '正常保存应走 Delivery，请修复。')
    actions.fastForward(taskId)
    const after = get()
    assert.equal(after.id, before.id)
    assert.equal(after.mocks.length, 0)
    assert.equal(after.traffic[0].target, 'flux.ai.delivery')
    assert.equal(after.dataStores[0].rows.length, 1)
    assert.ok(agentEvidence().some(entry => entry.source === 'flux.ai.delivery' &&
      entry.message.includes(after.dataStores[0].rows[0][0])))
  } finally {
    delete globalThis.localStorage
  }
})

test('instance files use the last matching receipt, runtime observations and one creation-only note', async () => {
  const { instanceConfigFiles } = await server.ssrLoadModule('/src/platform/instanceFiles.ts')
  const { readRuntimeInstance } = await server.ssrLoadModule('/src/platform/instanceRuntime.ts')
  const state = sampleState()
  const sandbox = { ...row().sandbox, id: 'archived' }
  const file = (path, body) => ({ path, body, title: path })
  const dataPath = 'payloads/data/gateway/fixture.json'
  const routePath = 'payloads/traffic/route.json'
  state.turnFiles = {
    receipt: file('results/sandbox.json', '{"id":"archived"}'),
    spec: file('sandbox-spec.yaml', 'config: initial'),
    data: file(dataPath, '{"seed":1}'),
    sameName: file('payloads/data/delivery/fixture.json', '{"seed":1}'),
    revised: file(dataPath, '{"seed":2}'),
    route: file(routePath, '{"ingress_routes":[]}'),
    revisedRoute: file(routePath, '{"ingress_routes":["Delivery"]}'),
  }
  const opening = { fileIds: ['receipt', 'data', 'route', 'spec'] }
  const task = { id: 'task', owner: state.user, priorSandboxes: [sandbox], turns: [opening] }
  state.tasks.push(task)
  const model = readRuntimeInstance(state, sandbox.id)
  const read = tab => instanceConfigFiles(state, model, tab)
  assert.equal(read('Traffic').creationOnly, true)
  assert.deepEqual(read('Traffic').files.map(f => f.name), ['route.json'])
  const baselinePath = 'baseline/sample.api.test/traffic.json'
  sandbox.baselines = [{ traffic: [baselinePath, 'unselected.json'] }]
  sandbox.traffic = [baselinePath, 'sample.api.test → current lane']
  assert.deepEqual(read('Traffic').files.map(f => [f.id, f.raw]), [
    [routePath, state.turnFiles.route.body], [baselinePath, undefined],
  ])
  assert.equal(read('Data').creationOnly, true)
  task.turns.push({ fileIds: ['receipt', 'data', 'sameName', 'revisedRoute'] })
  assert.equal(read('Traffic').creationOnly, false)
  assert.deepEqual(read('Traffic').files.map(f => f.raw), ['{"ingress_routes":["Delivery"]}'])
  assert.equal(read('Data').creationOnly, false)
  assert.deepEqual(read('Data').files.map(f => f.name), [dataPath, state.turnFiles.sameName.path])
  model.traffic = [{ name: 'route', fields: {}, file: file(routePath, '{"current":true}') }]
  assert.deepEqual(read('Traffic').files.map(f => f.raw), ['{"current":true}'])
  model.traffic = []
  task.turns.push({ fileIds: ['receipt', 'revised'] })
  assert.deepEqual(read('Data').files.map(f => f.raw), ['{"seed":2}'])
  assert.deepEqual(read('Traffic'), { files: [], creationOnly: false })
  const example = readRuntimeInstance(state, 'sbx-flux-route-demo')
  const actual = instanceConfigFiles(state, example, 'Traffic')
  assert.equal(actual.creationOnly, false)
  assert.equal(JSON.parse(actual.files[0].raw).target, 'flux.ai.gateway')
  const handoff = readRuntimeInstance(state, 'cpsd-370mvnn85g5a')
  assert.ok(instanceConfigFiles(state, handoff, 'Data').files.every(f => f.name.endsWith('.json') && f.raw === undefined))
})

test('WebShell simulates a click when the instance has no usable external HTTPS link', async () => {
  const { WebShellEntry } = await server.ssrLoadModule('/src/platform/InstanceDetail.tsx')
  for (const url of [undefined, 'not a url', 'javascript:void(0)', 'https://user:secret@webshell.example/']) {
    let clicked = false
    const entry = WebShellEntry({ url, onSimulate: () => { clicked = true } })
    assert.equal(entry.type, 'button')
    assert.ok(!entry.props.disabled)
    entry.props.onClick()
    assert.ok(clicked)
  }
  const url = 'https://webshell.example/instance-id'
  const entry = WebShellEntry({ url })
  assert.equal(entry.type, 'a')
  assert.equal(entry.props.href, url)
  assert.equal(entry.props.target, '_blank')
  assert.equal(entry.props.rel, 'noopener noreferrer')
})


test('instance lifecycle maps raw control-plane states without inheriting any resource health', async () => {
  const { instanceLifecycle } = await server.ssrLoadModule('/src/platform/instanceLifecycle.ts')
  const { readRuntimeInstance, listRuntimeInstances } = await server.ssrLoadModule('/src/platform/instanceRuntime.ts')
  const stages = { preparing: '准备中', creating: '创建中', initializing: '初始化中',
    suspending: '暂停中', resuming: '恢复中', deleting: '回收中' }
  for (const [lifecycle, stage] of Object.entries(stages)) {
    assert.deepEqual(instanceLifecycle(lifecycle), { lifecycle, status: 'in-progress', stage })
  }
  for (const [raw, expected] of Object.entries({ running: 'ready', failed: 'failed',
    suspended: 'paused', deleted: 'finished', reclaimed: 'finished', unrecognized: 'unknown' })) {
    assert.equal(instanceLifecycle(raw).status, expected)
  }
  assert.equal(instanceLifecycle().status, 'unknown')
  const state = sampleState(), sandbox = { ...row().sandbox, state: 'running', readiness: 'not-ready' }
  Object.assign(sandbox.services[0], { phase: 'failed', ready: false })
  state.tasks.push({ id: 'active', owner: state.user, sandbox })
  assert.equal(readRuntimeInstance(state, sandbox.id).status, 'ready')
  sandbox.state = 'suspended'
  sandbox.services[0].phase = 'ready'
  assert.equal(readRuntimeInstance(state, sandbox.id).status, 'paused')
  assert.equal(listRuntimeInstances(state, sandbox.id, 'paused')[0].id, sandbox.id)
  sandbox.state = 'unrecognized'
  assert.equal(readRuntimeInstance(state, sandbox.id).status, 'unknown')
  const prior = { ...sandbox, state: 'deleted', reclaimedAt: '2026-12-03T12:00:00Z' }
  state.tasks.push({ id: 'old', owner: state.user, priorSandboxes: [prior] })
  assert.equal(readRuntimeInstance(state, sandbox.id).status, 'finished')
  assert.equal(listRuntimeInstances(state, sandbox.id, 'finished').length, 1)
})

test('preview lookups are scoped to running readbacks and never execute arbitrary input', async () => {
  const { readRuntimeInstance } = await server.ssrLoadModule('/src/platform/instanceRuntime.ts')
  const { querySources, runQuery } = await server.ssrLoadModule('/src/platform/queryRuntime.ts')
  const state = sampleState()
  state.runtimeDemo.previewCreatedAt = state.runtimeDemo.startedAt
  const model = readRuntimeInstance(state, 'sbx-flux-preview')
  const sources = querySources(model)
  assert.deepEqual(sources.map(source => source.kind), ['MySQL', 'Redis', 'MongoDB'])
  assert.ok(sources.every(source =>
    model.resources.some(item => item.name === source.target && resourceStatus(item) === 'ready')))
  const [mysql, redis, mongo] = sources
  const before = structuredClone(model)
  assert.equal(runQuery(mysql, mysql.example).rows[0][0], 'req_1024')
  assert.equal(runQuery(mysql, "SELECT status FROM delivery.requests WHERE request_id='req_1025';").copy, 'status\nfailed')
  assert.equal(runQuery(mysql, "select count(*) from requests where status='saved'").rows[0][0], 2)
  assert.equal(runQuery(mysql, 'SELECT * FROM requests LIMIT 0').rows.length, 0)
  assert.deepEqual(runQuery(mysql, "select * from requests where request_id='missing'").rows, [])
  for (const input of ['delete from requests', 'SELECT * FROM other.requests', 'select * from requests; drop table requests', 'select missing from requests'])
    assert.ok(runQuery(mysql, input).error)
  assert.equal(runQuery(redis, 'request:req_1024').copy, '{"request_id":"req_1024","status":"saved","retry_count":1}')
  assert.equal(runQuery(redis, 'request:req_1024 ').rows.length, 0)
  assert.deepEqual(JSON.parse(runQuery(mongo, '{"retry_count":3}').copy).request_id, 'req_1025')
  assert.equal(JSON.parse(runQuery(mongo, '{"status":"saved"}').copy).length, 2)
  assert.ok(runQuery(mongo, '{"$set":{"status":"saved"}}').error)
  assert.ok(runQuery(mongo, '{').error)
  assert.deepEqual(model, before)
  for (const status of ['paused', 'finished', 'in-progress', 'failed', 'unknown'])
    assert.deepEqual(querySources({ ...model, status }), [])
  assert.deepEqual(querySources({ ...model, historical: true }), [])
  assert.deepEqual(querySources({ ...model, resources: [] }), [])
  const cache = model.resources.find(r => r.name === redis.target)
  cache.state = 'stopped'
  assert.deepEqual(querySources(model).map(s => s.kind), ['MySQL', 'MongoDB'])
  assert.deepEqual(querySources(readRuntimeInstance(state, 'cpsd-370mvnn85g5a')), [])
})

test('repeating a lookup reads that task’s current saves and cache, never the preview or seed files', async () => {
  const { readRuntimeInstance } = await server.ssrLoadModule('/src/platform/instanceRuntime.ts')
  const { querySources, runQuery } = await server.ssrLoadModule('/src/platform/queryRuntime.ts')
  const state = sampleState()
  const sandbox = {
    ...row().sandbox, created: '2026-12-02T10:00:00Z', db: 'test_db', data: ['seed.sql'],
  }
  state.tasks.push({ id: 'local', owner: state.user, title: '调试', sandbox })
  const read = () => querySources(readRuntimeInstance(state, sandbox.id))
  assert.deepEqual(read(), [])
  sandbox.saveRows = []
  sandbox.saveValidation = { cache: { 'draft/key': 'pending' } }
  const [db, cache] = read()
  assert.deepEqual(runQuery(db, 'SELECT * FROM saves').rows, [])
  assert.equal(runQuery(cache, 'draft/key').copy, 'pending')
  assert.equal(runQuery(cache, 'request:req_1024').rows.length, 0)
  sandbox.saveRows.push('draft/key')
  sandbox.saveValidation.cache['draft/key'] = 'saved'
  assert.deepEqual(runQuery(read()[0], "SELECT 业务键 FROM saves WHERE 业务键 = 'draft/key'").rows, [['draft/key']])
  assert.equal(runQuery(read()[1], 'draft/key').copy, 'saved')
  sandbox.status = 'reclaimed'
  assert.deepEqual(read(), [])
})

test('snapshot groups Preview files by purpose and keeps archive references separate from live data', async () => {
  const { readRuntimeInstance } = await server.ssrLoadModule('/src/platform/instanceRuntime.ts')
  const { instanceSnapshot } = await server.ssrLoadModule('/src/platform/instanceSnapshot.ts')
  const state = sampleState()
  state.runtimeDemo.previewCreatedAt = state.runtimeDemo.startedAt
  const read = id => instanceSnapshot(state, readRuntimeInstance(state, id))
  const preview = read('sbx-flux-preview')
  assert.deepEqual(preview.markers.map(m => m.key), ['resources', 'mocks', 'seed_data', 'traffic'])
  for (const { key, line } of preview.markers) assert.ok(preview.text.split('\n')[line].startsWith(key + ':'))
  assert.match(preview.text, /mocks:[\s\S]*profile\.rpc\.json[\s\S]*seed_data:[\s\S]*revision\.json[\s\S]*traffic:[\s\S]*preview\.tcc\.json/)
  assert.doesNotMatch(preview.text, /req_1024|retry_count|SELECT \*/)
  assert.match(preview.text, /archived-workspace\.json"\n\ntraffic:/)
  const archived = read('cpsd-370mvnn85g5a')
  assert.match(archived.text, /mocks:[\s\S]*cli-ready\/v1\/[\s\S]*seed_data:[\s\S]*iam-cache-states\.json/)
  assert.doesNotMatch(archived.text, /content:|preview|INSERT INTO/)
  assert.match(archived.text, /Namespace.*flux.ai.delivery/)
  assert.equal(read('sbx-flux-deleted').text, '')
  assert.deepEqual(read('sbx-flux-init-timeout').markers, [])
})

test('snapshot uses only the visible instance receipt, including failures and missing originals', async () => {
  const { readRuntimeInstance } = await server.ssrLoadModule('/src/platform/instanceRuntime.ts')
  const { instanceSnapshot } = await server.ssrLoadModule('/src/platform/instanceSnapshot.ts')
  const state = sampleState()
  const sandbox = row().sandbox
  Object.assign(sandbox.services[0], { error: 'service failed: not JSON', deployedVersion: '2.1.4' })
  const task = { id: 'task', owner: state.user, priorSandboxes: [sandbox], turns: [
    { fileIds: ['receipt', 'old'] },
    { fileIds: ['receipt', 'mock', 'data'] },
    { fileIds: ['other', 'foreign'] },
  ] }
  state.tasks = [task]
  state.turnFiles = {
    receipt: { path: 'results/sandbox.json', body: '{"id":"sample"}' },
    old: { path: 'payloads/traffic/old.json', body: 'removed' },
    mock: { path: 'payloads/mock/stub.json', body: '{"example":true}' },
    data: { path: 'payloads/data/seed.sql', body: '    SELECT 1;\n    SELECT 2;\n' },
    other: { path: 'results/sandbox.json', body: '{"id":"other"}' },
    foreign: { path: 'payloads/data/foreign.sql', body: 'foreign' },
  }
  const model = readRuntimeInstance(state, sandbox.id)
  const snapshot = instanceSnapshot(state, model)
  assert.deepEqual(snapshot.markers.map(m => m.key), ['resources', 'mocks', 'seed_data'])
  assert.match(snapshot.text, /package_version: "2\.1\.4"/)
  assert.match(snapshot.text, /"example":true/)
  assert.match(snapshot.text, /\n          SELECT 1;\n          SELECT 2;/)
  assert.doesNotMatch(snapshot.text, /removed|foreign|service failed/)
  state.user = 'RD B'
  assert.equal(instanceSnapshot(state, model), undefined)
  state.user = 'RD A'
  sandbox.services.push({ psm: 'flux.ai.restricted_service', ready: true })
  assert.equal(instanceSnapshot(state, readRuntimeInstance(state, sandbox.id)), undefined)
})

test('legacy instances without a receipt use only selected, unambiguous pinned originals', async () => {
  const { readRuntimeInstance } = await server.ssrLoadModule('/src/platform/instanceRuntime.ts')
  const { instanceSnapshot } = await server.ssrLoadModule('/src/platform/instanceSnapshot.ts')
  const state = sampleState()
  const sandbox = row().sandbox
  const psm = sandbox.services[0].psm
  sandbox.data = ['selected.sql', 'ambiguous.json']
  sandbox.traffic = ['route.json']
  sandbox.baselines = [
    { psm, data: [...sandbox.data, 'excluded.sql'], traffic: sandbox.traffic,
      dataFileContents: { 'selected.sql': 'SELECT 1;\r\n', 'ambiguous.json': 'first', 'excluded.sql': 'excluded' },
      trafficFileContents: { 'route.json': '{"bound":true}' } },
    { psm, data: ['ambiguous.json'], dataFileContents: { 'ambiguous.json': 'second' } },
  ]
  state.tasks.push({ id: 'task', owner: state.user, sandbox })
  const { text } = instanceSnapshot(state, readRuntimeInstance(state, sandbox.id))
  assert.match(text, /selected\.sql"[\s\S]*SELECT 1;\\r\\n/)
  assert.match(text, /ambiguous\.json/)
  assert.match(text, /"bound":true/)
  assert.doesNotMatch(text, /excluded|first|second/)
})

test('all instance detail views expose two tabs and old links open the read-only snapshot', async () => {
  const { createElement } = await import('react')
  const { renderToStaticMarkup } = await import('react-dom/server')
  const { InstanceDetail } = await server.ssrLoadModule('/src/platform/InstanceDetail.tsx')
  const { snapshotSection } = await server.ssrLoadModule('/src/platform/instanceSnapshot.ts')
  const state = sampleState()
  const render = (id, tab) => renderToStaticMarkup(createElement(InstanceDetail, {
    state, id, params: new URLSearchParams({ tab }), onAsset() {}, onClose() {},
  }))
  for (const [tab, section] of [['Data', 'seed_data'], ['Mock', 'mocks'], ['Traffic', 'traffic'], ['Config', 'resources']]) {
    assert.equal(snapshotSection(tab), section)
    const page = render('cpsd-370mvnn85g5a', tab)
    assert.equal(page.match(/role="tab"/g).length, 2)
    assert.match(page, /aria-label="配置快照" role="tabpanel"/)
    assert.match(page, /instance-snapshot\.yaml/)
    assert.doesNotMatch(page, /textarea|数据查询|class="lk-bar"/)
  }
  assert.match(render('sbx-flux-deleted', 'Config'), /暂无配置快照/)
  assert.match(render('sbx-flux-service-starting', 'Resources'), /aria-label="资源状态" role="tabpanel"/)
  const sandbox = { ...row().sandbox, data: null }
  state.tasks.push({ id: 'task', owner: state.user, sandbox })
  const partial = render(sandbox.id, 'Config')
  assert.match(partial, /部分配置加载失败/)
  assert.match(partial, /sample\.api\.test/)
  assert.match(partial, /重试/)
  sandbox.services.push({ psm: 'flux.ai.restricted_service' })
  const denied = render(sandbox.id, 'Config')
  assert.match(denied, /无权查看配置快照/)
  assert.doesNotMatch(denied, /instance-snapshot\.yaml|复制全部配置|sample\.api\.test/)
})

test('retained files are readable without a running instance and archived instances cannot open Webshell', async () => {
  const { createElement } = await import('react')
  const { renderToStaticMarkup } = await import('react-dom/server')
  const { InstanceDetail } = await server.ssrLoadModule('/src/platform/InstanceDetail.tsx')
  const { readRuntimeInstance } = await server.ssrLoadModule('/src/platform/instanceRuntime.ts')
  const { instanceSnapshot } = await server.ssrLoadModule('/src/platform/instanceSnapshot.ts')
  const state = sampleState()
  const render = id => renderToStaticMarkup(createElement(InstanceDetail, {
    state, id, params: new URLSearchParams({ tab: 'Config' }), onAsset() {}, onClose() {},
  }))
  for (const id of ['sbx-flux-archived', 'sbx-flux-paused']) {
    const model = readRuntimeInstance(state, id)
    if (model.endedAt) assert.ok(Date.parse(model.snapshotAt) < Date.parse(model.endedAt))
    const { markers } = instanceSnapshot(state, model)
    assert.deepEqual(markers.flatMap(m => m.files.map(f => f.name)), ['authorize.json', 'draft.json', 'traffic.json'])
    assert.equal(JSON.parse(markers.at(-1).files[0].raw).ingress_routes.rules[0].psm, model.source.psms[0])
    const html = render(id)
    assert.match(html, /最后留存/)
    assert.match(html, /disabled="" title="仅运行中的实例可使用 Webshell"/)
    assert.match(html, /aria-label="快照目录"/)
    assert.doesNotMatch(html, /重试|暂无配置快照/)
  }
  const empty = render('sbx-flux-deleted')
  assert.match(empty, /实例已结束，暂无配置快照/)
  assert.doesNotMatch(empty, /重试|复制全部配置|最后留存/)
  assert.doesNotMatch(render('sbx-flux-service-starting'), /仅运行中的实例可使用 Webshell/)
})

test('the instance shows only checks from its own stored Agent receipts, including a shareable previous run', async () => {
  const { createElement } = await import('react')
  const { renderToStaticMarkup } = await import('react-dom/server')
  const { InstanceDetail } = await server.ssrLoadModule('/src/platform/InstanceDetail.tsx')
  const { readRuntimeInstance } = await server.ssrLoadModule('/src/platform/instanceRuntime.ts')
  const { instanceReports } = await server.ssrLoadModule('/src/platform/instanceReports.ts')
  const state = sampleState()
  const sandbox = { ...row().sandbox, templateRef: { id: 'save', version: 'v2' } }
  const task = {
    id: 'task', owner: state.user, sandbox, turns: [],
    templateSnapshot: { id: 'save', name: '原业务环境' },
  }
  state.tasks.push(task)
  state.templates.push({ id: 'save', name: '新版', environment: { version: 5 } })
  const read = () => readRuntimeInstance(state, sandbox.id)
  assert.equal(read().source.label, '原业务环境')
  assert.equal(read().source.environmentVersion, 'v2')
  assert.deepEqual(instanceReports(state, read()), [])
  const receipt = (id, deployed_version) => ({
    path: 'results/sandbox.json', body: JSON.stringify({ id, services: [{ psm: 'sample.api.test', deployed_version }] }),
  })
  const evidence = (sandbox_id, outcome, detail) => ({
    path: 'results/readiness.yaml',
    body: JSON.stringify({
      sandbox_id, conclusion: 'ready', checks: [{ name: 'IAM 超时', outcome, evidence: detail }],
    }),
  })
  state.turnFiles = {
    receipt1: receipt(sandbox.id, 'test-1'), receipt2: receipt(sandbox.id, 'test-2'),
    first: evidence(sandbox.id, 'failed', 'HTTP 500 retryable=false'),
    next: evidence(sandbox.id, 'passed', 'HTTP 503 retryable=true'),
    foreign: evidence('other', 'failed', '不可见'),
    corrupt: { path: 'results/readiness.yaml', body: 'checks: [broken' },
  }
  const turn = (id, ...fileIds) => ({ id, role: 'assistant', fileIds })
  task.turns.push(turn('t/1', 'receipt1', 'first'), turn('t/2', 'receipt2', 'next'),
    turn('foreign', 'receipt2', 'foreign'), turn('broken', 'receipt1', 'corrupt'))
  const reports = instanceReports(state, read())
  assert.deepEqual(reports.map(r => r.id), ['t/1', 't/2'])
  const render = check => renderToStaticMarkup(createElement(InstanceDetail, {
    state, id: sandbox.id, params: new URLSearchParams({ check }), onAsset() {}, onClose() {},
  }))
  const first = render('t/1')
  assert.match(first, /test-1/)
  assert.match(first, /HTTP 500/)
  assert.match(first, /写入后响应丢失/)
  assert.match(first, /复制验证链接/)
  assert.doesNotMatch(first, /test-2|HTTP 503|不可见/)
  assert.match(render('t/2'), /HTTP 503/)
  assert.match(render('missing'), /未找到这次验证记录/)
  state.user = 'RD B'
  assert.deepEqual(instanceReports(state, { ...read(), owner: 'RD A', taskId: task.id }), [])
  state.user = 'RD A'
  sandbox.services.push({ psm: 'flux.ai.restricted_service' })
  assert.deepEqual(instanceReports(state, read()), [])
  assert.doesNotMatch(render('t/1'), /HTTP 500|复制验证链接|原业务环境/)
})

test('only live readable stores offer an instance query, separate from retained snapshot files', async () => {
  const { createElement } = await import('react')
  const { renderToStaticMarkup } = await import('react-dom/server')
  const { InstanceDetail } = await server.ssrLoadModule('/src/platform/InstanceDetail.tsx')
  const state = sampleState()
  const sandbox = { ...row().sandbox, db: 'demo_db', saveRows: [] }
  Object.assign(sandbox.services[0], { code: '12abc77', deployedVersion: '2.5.9', version: 'v2' })
  state.tasks.push({ id: 'task', owner: state.user, sandbox })
  const render = tab => renderToStaticMarkup(createElement(InstanceDetail, {
    state, id: sandbox.id, params: new URLSearchParams({ tab }), onAsset() {}, onClose() {},
  }))
  const live = render('Resources')
  assert.match(live, /查询数据/)
  assert.match(live, /默认配置/)
  assert.match(live, /v2/)
  assert.match(live, /12abc77/)
  assert.match(live, /2.5.9/)
  assert.doesNotMatch(live, /查看证据/)
  assert.doesNotMatch(render('Config'), /查询数据/)
  sandbox.status = 'reclaimed'
  assert.doesNotMatch(render('Resources'), /查询数据/)
  assert.match(render('Config'), /code_revision/)
})
