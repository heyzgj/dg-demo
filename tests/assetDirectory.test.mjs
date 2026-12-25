import assert from 'node:assert/strict'
import { after, before, beforeEach, test } from 'node:test'
import { createServer } from 'vite'

const originalClock = Date.now
const storage = new Map()
const gateway = 'flux.ai.gateway'
const delivery = 'flux.ai.delivery'
const proxy = 'flux.ai.lark_proxy'
const router = 'flux.ai.router'
let actions, rows, searchServices, server, tick, now, analysis, history
function state() {
  return JSON.parse(storage.get('sandbox.studio.demo.v2')).state
}
const readRows = () => rows(state())
const row = (psm) => readRows().find((r) => r.item.psm === psm)
function advance() {
  now += 1250
  tick()
}

before(async () => {
  server = await createServer({
    configFile: false,
    appType: 'custom',
    server: { middlewareMode: true, hmr: false, watch: null },
    optimizeDeps: { noDiscovery: true },
    logLevel: 'error',
  })
  now = Date.parse('2026-12-04T04:56:00Z')
  Date.now = () => now
  globalThis.localStorage = {
    getItem: (key) => storage.get(key) ?? null,
    setItem: (key, value) => storage.set(key, value),
  }
  globalThis.window = {
    addEventListener: () => {},
    setInterval: (fn) => {
      tick = fn
    },
  }
  ;({ actions } = await server.ssrLoadModule('/src/engine.ts'))
  ;({ assetDirectoryRows: rows } = await server.ssrLoadModule(
    '/src/platform/catalog.ts',
  ))
  ;({ psmAnalysis: analysis, analysisHistory: history } = await server.ssrLoadModule('/src/platform/psmAnalysis.ts'))
  ;({ searchServices } = await server.ssrLoadModule('/src/psmIntake.ts'))
})
beforeEach(() => {
  now += 60_000
  actions.reset()
})
after(async () => {
  delete globalThis.window
  delete globalThis.localStorage
  Date.now = originalClock
  await server?.close()
})

test('the asset list excludes untouched service placeholders while the directory keeps them available for intake', () => {
  const s = state()
  for (const psm of [delivery, proxy, router]) {
    assert.ok(s.assets.some((a) => a.psm === psm))
    assert.ok(searchServices(s, psm).some((o) => o.psm === psm))
    assert.equal(row(psm), undefined)
  }
  assert.equal(row('flux.ai.audit').analysisStatus, 'failed')
  assert.equal(row('flux.ai.preview').analysisStatus, 'in-progress')
  assert.ok(row(gateway))
  for (const [psm, triggers] of [
    ['flux.ai.preview', ['scan', 'maintainer', 'scan', 'maintainer', 'scan']], ['flux.ai.audit', ['maintainer']], [gateway, ['maintainer', 'scan']],
  ]) assert.deepEqual(history(s, row(psm).item).map(attempt => attempt.trigger), triggers)
})

test('the first Preview example retains its files and error history when its active demo analysis finishes', async () => {
  const { resolveBaseline, baselineFiles, baselineResources } = await server.ssrLoadModule('/src/platform/baselineData.ts')
  function verify() {
    const s = state()
    const first = rows(s)[0].item
    assert.equal(first.psm, 'flux.ai.preview')
    const { snapshot } = resolveBaseline(s, first.psm)
    assert.ok(baselineResources(snapshot).every(resource => JSON.parse(resource.raw)))
    for (const tab of ['Data', 'Traffic']) {
      const files = baselineFiles(snapshot, tab)
      assert.equal(files.filter(f => f.raw && JSON.parse(f.raw)).length, tab === 'Data' ? 3 : 5)
      assert.equal(files.filter(f => f.raw === undefined).length, 1)
    }
    const records = history(s, first)
    assert.ok(records.some(r => r.status === 'checking'))
    const failures = records.filter(r => r.status === 'failed')
    assert.equal(failures.length, 2)
    assert.equal(new Set(failures.map(r => r.error)).size, 2)
    assert.ok(failures.every(r => r.error?.trim()))
    assert.ok(records.some(r => r.trigger === 'maintainer' && r.status === 'saved'))
    assert.ok(records.some(r => r.trigger === 'scan' && r.status === 'failed' && r.error))
  }
  verify()
  actions.fastForwardBatch('batch-flux-08')
  verify()
})

test('directory status follows the latest visible task even when the previous asset still has a usable configuration', () => {
  const firstFailure = row('flux.ai.audit')
  assert.equal(firstFailure.analysisStatus, 'failed')
  assert.equal(history(state(), row(gateway).item)[0].id, 'gateway-analysis-1201-02')

  const id = actions.replayDeliveryRelease(false)
  assert.equal(row(delivery).analysisStatus, 'in-progress')
  actions.fastForwardBatch(id)
  const completed = row(delivery)
  assert.equal(completed.item.status, 'ready')
  assert.equal(completed.analysisStatus, 'failed')
  const attempt = history(state(), completed.item)[0]
  assert.equal(attempt.status, completed.analysisStatus)
  assert.equal(attempt.id, completed.item.lastCheck.id)
  assert.equal(attempt.trigger, 'scan')

  const noHistory = state()
  noHistory.assets.find(a => a.psm === gateway).checkHistory = []
  assert.equal(rows(noHistory).find(r => r.item.psm === gateway).analysisStatus, 'unknown')
})

const audit = 'flux.ai.audit'
const auditExampleId = 'batch-demo-audit-rd-a'

test('the initial Audit failure can be resolved by the example owner in its original batch', () => {
  const example = row(audit)
  assert.equal(example.batchId, auditExampleId)
  assert.match(analysis(state(), example.item).error, /TCC 配置读取权限/)
  assert.equal(state().user, 'RD A')
  const request = actions.requestBatchPermission(auditExampleId, audit)
  assert.equal(actions.requestBatchPermission(auditExampleId, audit), request)
  actions.setUser('RD B')
  assert.equal(row(audit).batchId, undefined)
  assert.throws(() => actions.requestBatchPermission(auditExampleId, audit))
  assert.throws(() => actions.reviewBatchPermission(request, 'approved'))
  const newer = actions.startBatch([audit])
  assert.equal(row(audit).analysisStatus, 'in-progress')
  actions.setUser('RD A')
  assert.equal(row(audit).analysisStatus, 'in-progress')
  actions.reviewBatchPermission(request, 'approved')
  let s = state()
  assert.equal(s.batches.find(b => b.id === auditExampleId).items[0].linkedBatchId, newer)
  assert.equal(s.assets.find(a => a.psm === audit).analysis.batchId, newer)
  actions.fastForwardBatch(auditExampleId)
  s = state()
  assert.equal(s.permissionRequests.find(r => r.id === request).retryStatus, 'succeeded')
  assert.equal(s.batches.find(b => b.id === auditExampleId).items[0].status, 'saved')
  assert.equal(s.batches.find(b => b.id === newer).items[0].status, 'failed')
  assert.equal(s.assets.find(a => a.psm === audit).status, 'ready')
  assert.equal(s.batches.find(b => b.id === newer).items[0].retries, 0)
  actions.reset()
  assert.equal(row(audit).batchId, auditExampleId)
  assert.equal(analysis(state(), row(audit).item).kind, 'analysisFailed')
  assert.equal(state().permissionRequests.length, 0)
})

test('the Audit migration adds a single demo attempt only to the original unclaimed fixture', async () => {
  const key = 'sandbox.studio.demo.v2'
  const fresh = JSON.parse(storage.get(key))
  const expected = fresh.state.batches.find(b => b.id === auditExampleId)
  let index = 0
  async function reopen(schemaVersion, change = () => {}) {
    const previous = structuredClone(fresh)
    previous.state.schemaVersion = schemaVersion
    // The original, unclaimed fixture predates explicit creator attribution.
    delete previous.state.assets.find(a => a.psm === audit).createdBy
    previous.state.batches = previous.state.batches.filter(b => b.id !== auditExampleId)
    change(previous.state)
    storage.set(key, JSON.stringify(previous))
    await server.ssrLoadModule('/src/engine.ts?audit-migration=' + (++index))
    return state()
  }
  let upgraded = await reopen(7)
  assert.equal(upgraded.schemaVersion, 13)
  assert.deepEqual(upgraded.batches.filter(b => b.id === auditExampleId), [expected])
  assert.deepEqual(upgraded.tasks, fresh.state.tasks)
  const fromOlder = await reopen(5, s => { s.user = 'RD B' })
  assert.equal(fromOlder.user, 'RD B')
  assert.deepEqual(fromOlder.batches.filter(b => b.id === auditExampleId), [expected])
  upgraded = await reopen(7, s => { s.assets.find(a => a.psm === audit).createdBy = 'RD B' })
  assert.ok(!upgraded.batches.some(b => b.id === auditExampleId))
  upgraded = await reopen(7, s => { s.batches.push({...expected, id: 'real-attempt', owner: 'RD B'}) })
  assert.ok(!upgraded.batches.some(b => b.id === auditExampleId))
  assert.equal(upgraded.batches.find(b => b.id === 'real-attempt').owner, 'RD B')
  upgraded = await reopen(7, s => { s.assets.find(a => a.psm === audit).history[0].text = '配置缺失' })
  assert.ok(!upgraded.batches.some(b => b.id === auditExampleId))
  upgraded = await reopen(7, s => { s.useAccess = [{id: 'USE-0100', owner: 'RD B', psm: audit, status: 'approved', created: expected.created}] })
  assert.ok(!upgraded.batches.some(b => b.id === auditExampleId))
  upgraded = await reopen(7, s => { s.assets.find(a => a.psm === audit).createdBy = 'RD B' })
  assert.ok(!upgraded.batches.some(b => b.id === auditExampleId))
  upgraded = await reopen(7, s => { s.batches.push(expected) })
  assert.deepEqual(upgraded.batches.filter(b => b.id === auditExampleId), [expected])
})

test('a first intake owns the PSM while queued and a later submission never reassigns it', () => {
  assert.equal(state().user, 'RD A')
  const id = actions.startIntakeBatch([delivery, router], [], 'creator-test')
  assert.equal(row(delivery).item.createdBy, 'RD A')
  assert.equal(row(router).item.createdBy, 'RD A')
  actions.fastForwardBatch(id)
  actions.setUser('RD B')
  actions.startBatch([router, audit, gateway])
  assert.equal(row(router).item.createdBy, 'RD A')
  assert.equal(row(audit).item.createdBy, 'RD A')
  assert.equal(row(gateway).item.createdBy, '业务 POC')
})

test('submitted items appear first; phase transitions, completion and a single retry update only the affected services', () => {
  const initialGateway = row(gateway).updatedAtMs
  now += 100
  const id = actions.startIntakeBatch(
    [delivery, proxy, router],
    [gateway],
    'directory',
  )
  assert.deepEqual(
    new Set(
      readRows()
        .slice(0, 3)
        .map((r) => r.item.psm),
    ),
    new Set([delivery, proxy, router]),
  )
  assert.deepEqual(
    [delivery, proxy, router].map((p) => row(p).batchId),
    [id, id, id],
  )
  assert.equal(row(gateway).updatedAtMs, initialGateway)
  const submitted = row(delivery).updatedAtMs
  // One tick within the same phase must not manufacture a new activity time.
  advance()
  assert.equal(row(delivery).updatedAtMs, submitted)
  for (let i = 0; i < 20 && row(delivery).updatedAtMs === submitted; i++)
    advance()
  assert.ok(row(delivery).updatedAtMs > submitted)
  assert.equal(row(gateway).updatedAtMs, initialGateway)
  now += 100
  actions.fastForwardBatch(id)
  const accepted = row(delivery).updatedAtMs
  assert.equal(analysis(state(), row(router).item).kind, 'checkFailed')
  const failed = row(router).updatedAtMs
  now += 100
  actions.retryBatch(id, router)
  assert.equal(readRows()[0].item.psm, router)
  assert.ok(row(router).updatedAtMs > failed)
  assert.equal(row(delivery).updatedAtMs, accepted)
  assert.equal(row(gateway).updatedAtMs, initialGateway)
})

test('old partial records retain failures and actual queued work, without promoting reuse-only or directory-only items', () => {
  const s = state()
  const pending = s.assets.find((a) => a.psm === delivery)
  const prior = { ...pending, psm: 'legacy.team.failed' }
  const queued = { ...pending, psm: 'legacy.team.queue' }
  const oldSubmitted = {
    ...pending,
    psm: 'legacy.team.submitted',
    history: [{ time: pending.updated, text: '提交了 PSM 接入分析。' }],
  }
  const unused = {
    ...pending,
    psm: 'legacy.team.consumed',
    history: [{ time: pending.updated, text: '实例 sbx-old 使用资产 v1.0.0' }],
  }
  s.assets = [prior, queued, oldSubmitted, unused, pending]
  s.batches = [
    {
      id: 'old',
      status: 'running',
      owner: s.user,
      created: '2026-12-05 13:15',
      items: [
        {
          psm: prior.psm,
          status: 'failed',
          reason: '缺少启动配置',
          retries: 0,
        },
        { psm: queued.psm, status: 'queued', retries: 0 },
        { psm: unused.psm, status: 'reused', retries: 0 },
        {
          psm: 'legacy.team.orphan',
          status: 'failed',
          reason: '检查失败',
          retries: 0,
        },
      ],
      tick: 0,
    },
  ]
  const all = rows(s),
    find = (psm) => all.find((r) => r.item.psm === psm)
  assert.equal(analysis(s, find(prior.psm).item).kind, 'analysisFailed')
  assert.equal(analysis(s, find(queued.psm).item).kind, 'waiting')
  assert.equal(analysis(s, find(queued.psm).item).stage, '等待执行')
  assert.equal(analysis(s, find(oldSubmitted.psm).item).kind, 'waiting')
  assert.equal(find(unused.psm), undefined)
  assert.equal(find(delivery), undefined)
  assert.equal(
    find(prior.psm).updatedAtMs,
    Date.parse(prior.updated.replace(' ', 'T') + ':00+08:00'),
  )
  assert.equal(find('legacy.team.orphan').recordOnly, true)
  assert.equal(find('legacy.team.orphan').batchId, 'old')
  s.user = 'RD B'
  assert.equal(
    rows(s).some((r) => r.item.psm === 'legacy.team.orphan'),
    false,
  )
})
