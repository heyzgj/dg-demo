import assert from 'node:assert/strict'
import { after, before, beforeEach, test } from 'node:test'
import { createServer } from 'vite'
import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'

let server, actions, intake
const storage = new Map()
const G = 'flux.ai.gateway',
  D = 'flux.ai.delivery',
  L = 'flux.ai.lark_proxy'
const R = 'flux.ai.router',
  scheduler = 'flux.ai.scheduler',
  redis = 'toutiao.redis.flux_gateway'
const read = () => JSON.parse(storage.get('sandbox.studio.demo.v1')).state
const batch = (id) => read().batches.find((b) => b.id === id)
const asset = (psm) => read().assets.find((a) => a.psm === psm)

before(async () => {
  Object.defineProperty(globalThis, 'localStorage', {
    configurable: true,
    value: {
      getItem: (key) => storage.get(key) ?? null,
      setItem: (key, value) => storage.set(key, value),
    },
  })
  server = await createServer({
    configFile: false,
    appType: 'custom',
    server: {
      middlewareMode: true,
      hmr: false,
      watch: null,
    },
    optimizeDeps: { noDiscovery: true },
    logLevel: 'error',
  })
  ;({ actions } = await server.ssrLoadModule('/src/engine.ts'))
  intake = await server.ssrLoadModule('/src/psmIntake.ts')
})
after(async () => {
  await server?.close()
  delete globalThis.localStorage
})
beforeEach(() => actions.reset())

test('reset and a new chat expose the six input outcomes and only business services in the tree', () => {
  const before = read().assets
  actions.newTask()
  assert.deepEqual(read().assets, before)
  const result = intake.parseIntake(read(), [
    ...intake.intakeExample,
    G,
    'bad-name',
  ])
  assert.deepEqual(
    result.candidates.map((c) => [c.psm, c.kind]),
    [
      [G, 'reuse'],
      [D, 'analyze'],
      [L, 'analyze'],
      [R, 'analyze'],
      [scheduler, 'analyze'],
      [redis, 'unsupported'],
    ],
  )
  assert.deepEqual(result.invalid, ['bad-name'])
  assert.equal(result.duplicates, 1)
  assert.ok(intake.intakeServiceTree.every(intake.isBusinessPsm))
  assert.ok(!read().templates.some((t) => t.id === 'flux_ai'))
  assert.ok(intake.assetVersions(asset(G)).every((v) => v.checks.length > 0))
  assert.deepEqual(intake.assetVersions(asset(D)), [])
})

test('historical analysis approvals remain personal and do not block preheating', () => {
  const assets = read().assets
  const id = actions.requestIntakeAccess(scheduler)
  assert.equal(actions.requestIntakeAccess(scheduler), id)
  assert.equal(intake.hasAnalysisAccess(read(), scheduler), false)
  assert.equal(
    intake.psmUseAccess(read(), scheduler).action,
    'intake',
  )
  actions.reviewIntakeAccess(id, 'rejected')
  const second = actions.requestIntakeAccess(scheduler)
  assert.notEqual(second, id)
  actions.setUser('RD B')
  assert.equal(intake.intakeAccessRequest(read(), scheduler), undefined)
  assert.throws(() => actions.reviewIntakeAccess(second, 'approved'))
  actions.setUser('RD A')
  actions.reviewIntakeAccess(second, 'approved')
  assert.equal(intake.classifyIntake(read(), scheduler).kind, 'analyze')
  assert.deepEqual(read().assets, assets)
  const mine = actions.startIntakeBatch([scheduler], [], 'permission-followup')
  actions.fastForwardBatch(mine)
  actions.setUser('RD B')
  assert.equal(intake.hasAnalysisAccess(read(), scheduler), false)
  assert.equal(intake.psmUseAccess(read(), scheduler).usable, true)
  assert.equal(intake.classifyIntake(read(), scheduler).kind, 'reuse')
  assert.throws(() => actions.refreshAsset(scheduler))
  assert.equal(asset(scheduler).status, 'ready')
})

test('preheating never grants configuration, another user’s analysis history or deployment rights', async () => {
  const { resolveBaseline } = await server.ssrLoadModule('/src/platform/baselineData.ts')
  const { analysisHistory } = await server.ssrLoadModule('/src/platform/psmAnalysis.ts')
  const target = 'flux.demo.restricted_api'
  const id = actions.startIntakeBatch([scheduler, target], [], 'preheat-private', 'RD A')
  actions.fastForwardBatch(id)
  for (const psm of [scheduler, target]) {
    assert.equal(asset(psm).status, 'ready')
    assert.equal(intake.canViewPsmConfig(read(), psm), false)
    assert.equal(resolveBaseline(read(), psm).label, '无权限')
    assert.equal(analysisHistory(read(), asset(psm)).length, 1)
    assert.deepEqual(analysisHistory({ ...read(), user: 'RD B' }, asset(psm)), [])
  }
  assert.equal(intake.psmUseAccess(read(), scheduler).usable, true)
  assert.equal(intake.psmUseAccess(read(), target).action, 'permission')
  assert.equal(read().intakeAccess?.length || 0, 0)
  assert.equal(read().useAccess?.length || 0, 0)
})

test('only an analysis approval notifies its applicant once and never submits work', () => {
  const target = 'flux.demo.restricted_api'
  const batches = read().batches
  const notices = () => read().notices.filter(n => n.intakeAccessId)
  const rejected = actions.requestIntakeAccess(target)
  actions.reviewIntakeAccess(rejected, 'rejected')
  const id = actions.requestIntakeAccess(target)
  assert.equal(notices().length, 0)
  assert.equal(intake.approvedIntakeRequest(read(), id), undefined)
  actions.reviewIntakeAccess(id, 'approved')
  actions.reviewIntakeAccess(id, 'approved')
  assert.equal(notices().length, 1)
  assert.equal(notices()[0].intakeAccessId, id)
  assert.equal(notices()[0].read, false)
  assert.match(notices()[0].text, /飞书通知（模拟）.*flux\.demo\.restricted_api.*分析权限/)
  assert.equal(intake.approvedIntakeRequest(read(), id).psm, target)
  assert.equal(intake.approvedIntakeRequest(read(), rejected), undefined)
  assert.deepEqual(read().batches, batches)
  assert.equal(intake.hasUseAccess(read(), target), false)
  actions.setUser('RD B')
  assert.equal(intake.approvedIntakeRequest(read(), id), undefined)
  actions.setUser('RD A')
  actions.readNotices([notices()[0].id])
  assert.equal(notices()[0].read, true)
  const use = actions.requestUseAccess(target)
  actions.reviewUseAccess(use, 'approved')
  actions.reviewUseAccess(use, 'approved')
  assert.equal(read().notices.filter(n => n.useAccessId === use).length, 1)
  assert.equal(notices().length, 1)
})

test('a selected batch tracks distinct stages, automatically saves successes, and retries Router alone', () => {
  const id = actions.startIntakeBatch(
    [D, L, R, scheduler, redis, D],
    [G],
    'full-intake',
  )
  assert.equal(actions.startIntakeBatch([D, L, R], [G], 'full-intake'), id)
  assert.deepEqual(
    batch(id).items.map((i) => [i.psm, i.status]),
    [
      [G, 'reused'],
      [D, 'analyzing'],
      [L, 'checking'],
      [R, 'queued'],
      [scheduler, 'queued'],
    ],
  )
  assert.equal(intake.psmUseAccess(read(), D).action, 'progress')
  assert.deepEqual(batch(id).items.map(intake.intakePhase), [
    '复用已有资产',
    '分析服务依赖',
    '检查基础运行条件',
    '等待执行',
    '等待执行',
  ])
  actions.setUser('RD B')
  actions.fastForwardBatch(id)
  const first = batch(id)
  assert.equal(first.status, 'completed')
  const failure = first.items.find((i) => i.psm === R)
  assert.match(failure.reason, /router_bootstrap/)
  assert.match(failure.suggestion, /重试/)
  assert.ok(failure.failedStage)
  assert.ok([D, L].every((p) => intake.psmUseAccess(read(), p).usable))
  assert.ok(read().notices.some((n) => n.batchId === id))
  assert.equal(intake.psmUseAccess(read(), R).action, 'retry')
  actions.retryBatch(id, R)
  assert.deepEqual(batch(id), first)
  actions.setUser('RD A')
  actions.retryBatch(id, R)
  assert.match(
    intake.intakePhase(batch(id).items.find((i) => i.psm === R)),
    /补齐/,
  )
  actions.fastForwardBatch(id)
  assert.deepEqual(
    batch(id).items.filter((i) => i.psm !== R),
    first.items.filter((i) => i.psm !== R),
  )
  assert.ok(intake.psmUseAccess(read(), R).usable)
  assert.equal(asset(R).config.router_bootstrap, 'sandbox-local')
  assert.deepEqual(
    asset(R).checkHistory.map((c) => c.status),
    ['published', 'failed'],
  )
  assert.equal(actions.startIntakeBatch([R], [], 'full-intake'), id)
  assert.ok(
    [D, L, R].every((p) => intake.assetVersions(asset(p))[0].checks.length > 0),
  )
  actions.reset()
  assert.equal(intake.classifyIntake(read(), R).kind, 'analyze')
})

test('a subset leaves omitted assets untouched and a used baseline has separate per-person use permission', () => {
  const existing = asset(L)
  const id = actions.startIntakeBatch([D], [G], 'subset')
  actions.fastForwardBatch(id)
  assert.deepEqual(
    batch(id).items.map((i) => i.psm),
    [G, D],
  )
  assert.deepEqual(asset(L), existing)
  const restricted = 'flux.ai.restricted_service'
  const published = asset(restricted)
  assert.equal(intake.classifyIntake(read(), restricted).kind, 'reuse')
  assert.equal(intake.psmUseAccess(read(), restricted).action, 'permission')
  const request = actions.requestUseAccess(restricted)
  assert.equal(actions.requestUseAccess(restricted), request)
  assert.equal(intake.psmUseAccess(read(), restricted).usable, false)
  actions.reviewUseAccess(request, 'approved')
  assert.equal(intake.psmUseAccess(read(), restricted).usable, true)
  actions.setUser('RD B')
  assert.equal(intake.psmUseAccess(read(), restricted).action, 'permission')
  assert.throws(() => actions.reviewUseAccess(request, 'approved'))
  assert.deepEqual(asset(restricted), published)
})

test('a failed private TCC recheck leaves a published baseline available without lending another batch its approval', async () => {
  const psm = 'flux.ai.audit'
  const { psmAnalysis, baselineCheck } = await server.ssrLoadModule('/src/platform/psmAnalysis.ts')
  const analysis = () => psmAnalysis(read(), asset(psm))
  const first = actions.startBatch([psm])
  actions.fastForwardBatch(first)
  assert.equal(analysis().kind, 'analysisFailed')
  assert.equal(analysis().available, false)
  const request = actions.requestBatchPermission(first, psm)
  actions.reviewBatchPermission(request, 'approved')
  actions.fastForwardBatch(first)
  const effective = asset(psm).version
  assert.notEqual(effective, '—')
  const pinned = intake.assetVersions(asset(psm))
  actions.setUser('RD B')
  const recheck = actions.refreshAsset(psm)
  assert.equal(analysis().kind, 'ready')
  actions.fastForwardBatch(recheck)
  const item = batch(recheck).items[0]
  assert.equal(item.check.status, 'failed')
  assert.equal(item.check.effectiveVersion, effective)
  assert.ok(intake.usableBaseline(asset(psm)))
  assert.deepEqual(intake.assetVersions(asset(psm)), pinned)
  assert.equal(asset(psm).status, 'ready')
  const afterFailure = analysis()
  assert.equal(afterFailure.refresh, '刷新失败')
  assert.equal(afterFailure.kind, 'ready')
  assert.equal(afterFailure.baseline.version, effective)
  assert.equal(afterFailure.check.id, item.check.id)
  assert.notEqual(baselineCheck(asset(psm), effective).id, item.check.id)
  const access = actions.requestUseAccess(psm)
  actions.reviewUseAccess(access, 'approved')
  assert.equal(intake.psmUseAccess(read(), psm).usable, true)
  assert.equal(batch(recheck).items[0].status, 'failed')
  const id = actions.useAsset(psm)
  actions.fastForward(id)
  assert.equal(
    read().tasks.find((t) => t.id === id).sandbox.services[0].version,
    effective,
  )
})

test('directory metadata, not the identifier, determines business services and dependency types', () => {
  const state = read()
  const service = 'flux.redis.reconcile'
  const resource = 'flux.ai.workspace_store'
  const unknown = 'flux.redis.unknown_name'
  const typed = intake.parseIntake(state, [
    service,
    resource,
    unknown,
    service,
    'bad',
  ])
  assert.equal(typed.duplicates, 1)
  assert.deepEqual(typed.invalid, ['bad'])
  assert.deepEqual(
    typed.candidates.map((c) => c.kind),
    ['analyze', 'unsupported', 'unknown'],
  )
  assert.equal(intake.classifyIntake(state, 'bad').kind, 'invalid')
  assert.equal(intake.directoryObject(state, resource).type, 'RDS')
  assert.equal(
    intake.directoryObject(state, 'flux.ai.routing_config').type,
    'TCC',
  )
  assert.equal(intake.directoryObject(state, unknown), undefined)
  assert.ok(intake.searchServices(state, '对账').some((o) => o.psm === service))
  assert.deepEqual(intake.searchServices(state, resource), [])
  assert.deepEqual(
    intake.servicesInNode(state, 'flux').map((o) => o.psm),
    [G, D, L, R, scheduler],
  )
  assert.deepEqual(
    intake.servicesInNode(state, 'core').map((o) => o.psm),
    [G, D, L],
  )
  assert.deepEqual(intake.servicesInNode(state, 'infrastructure'), [])
  assert.deepEqual(intake.servicesInNode(state, 'missing-node'), [])
  assert.ok(
    intake.servicesInNode(state, 'shared').some((o) => o.psm === service),
  )
  assert.throws(() =>
    actions.startIntakeBatch([unknown, resource], [], 'unknowns'),
  )
  assert.throws(() => actions.startBatch([unknown]))
  assert.equal(asset(unknown), undefined)
})

test('the same entry classifies queued, analyzing, checking, failed, and available with scoped recovery links', () => {
  const id = actions.startIntakeBatch([D, L, R], [G], 'recognition')
  function observation(psm) {
    const candidate = intake.classifyIntake(read(), psm)
    return [
      candidate.kind,
      candidate.phase,
      candidate.batchId,
    ]
  }
  assert.deepEqual(observation(D), ['processing', 'analyzing', id])
  assert.deepEqual(observation(L), ['processing', 'checking', id])
  assert.deepEqual(observation(R), ['processing', 'queued', id])
  const count = read().batches.length
  assert.throws(() =>
    actions.startIntakeBatch([D, L, R], [G], 'stale-other-form'),
  )
  assert.equal(actions.startBatch([D]), id)
  actions.setUser('RD B')
  assert.deepEqual(observation(D), ['processing', 'analyzing', undefined])
  assert.throws(() => actions.startBatch([D]))
  assert.equal(read().batches.length, count)
  actions.fastForwardBatch(id)
  assert.deepEqual(observation(R), ['failed', undefined, undefined])
  assert.deepEqual(observation(D), ['reuse', undefined, undefined])
  const first = structuredClone(batch(id))
  const repair = actions.retryFailedIntake(R)
  assert.notEqual(repair, id)
  assert.equal(actions.retryFailedIntake(R), repair)
  actions.fastForwardBatch(repair)
  assert.equal(batch(repair).owner, 'RD B')
  assert.deepEqual(
    batch(repair).items.map((i) => [i.psm, i.retries, i.status]),
    [[R, 1, 'saved']],
  )
  assert.equal(asset(R).config.router_bootstrap, 'sandbox-local')
  assert.deepEqual(batch(id), first)
})

test('search, tree and bulk input allow preheating independently of historical approval decisions', () => {
  const status = () => {
    const s = read()
    const search = intake.searchServices(s, scheduler)[0]
    const fromTree = intake
      .servicesInNode(s, 'runtime')
      .find((r) => r.psm === scheduler)
    const pasted = intake.parseIntake(s, scheduler).candidates[0]
    return [search, fromTree]
      .map((r) => intake.classifyIntake(s, r.psm))
      .concat(pasted)
      .map((c) => [intake.isIntakeOnboarded(c), intake.isIntakeSelectable(c)])
  }
  const request = actions.requestIntakeAccess(scheduler)
  assert.deepEqual(status(), Array(3).fill([false, true]))
  actions.setUser('RD B')
  assert.deepEqual(status(), Array(3).fill([false, true]))
  actions.setUser('RD A')
  actions.reviewIntakeAccess(request, 'rejected')
  assert.deepEqual(status(), Array(3).fill([false, true]))
  const next = actions.requestIntakeAccess(scheduler)
  actions.reviewIntakeAccess(next, 'approved')
  assert.deepEqual(status(), Array(3).fill([false, true]))
})

test('intake only selects outstanding services and can re-analyze failed rows in the same submission', () => {
  const status = (psm) => {
    const c = intake.classifyIntake(read(), psm)
    return [intake.isIntakeOnboarded(c), intake.isIntakeSelectable(c)]
  }
  assert.deepEqual(status(G), [true, false])
  assert.deepEqual(status(D), [false, true])
  const first = actions.startIntakeBatch([D, R], [], 'first-attempt')
  assert.deepEqual(status(R), [false, false])
  actions.fastForwardBatch(first)
  const snapshot = batch(first)
  assert.deepEqual(status(R), [false, true])
  const newBatch = actions.startIntakeBatch([D, G, L, R, scheduler], [], 'retry-with-lark')
  assert.deepEqual(batch(newBatch).items.map(i => i.psm), [L, R, scheduler])
  assert.equal(batch(newBatch).items.find(i => i.psm === R).retries, 1)
  assert.equal(actions.startIntakeBatch([L, R], [], 'retry-with-lark'), newBatch)
  actions.fastForwardBatch(newBatch)
  assert.deepEqual(status(R), [true, false])
  assert.deepEqual(batch(first), snapshot)
})

test('an explicitly supplied custom Agent service enters the workspace directory when its baseline is saved', () => {
  const psm = 'release.redis.ledger'
  assert.equal(intake.classifyIntake(read(), psm).kind, 'unknown')
  const id = actions.newTask()
  actions.send(id, '请使用 Sandbox Skill，为 ' + psm + ' 准备独立验证环境。')
  actions.fastForward(id)
  assert.equal(intake.classifyIntake(read(), psm).kind, 'reuse')
  assert.equal(intake.directoryObject(read(), psm).nodeId, 'registered')
  assert.ok(intake.servicesInNode(read(), 'shared').some((o) => o.psm === psm))
})

test('PSM analysis events stay bound to the attempt and published version across a failed check and retry', async () => {
  const { psmAnalysis, baselineCheck } = await server.ssrLoadModule('/src/platform/psmAnalysis.ts')
  const observe = (psm) => psmAnalysis(read(), asset(psm))
  const id = actions.startIntakeBatch([D, L, R], [G], 'observed-events')
  assert.deepEqual([D, L, R].map((psm) => observe(psm).kind), ['analyzing', 'checking', 'waiting'])
  actions.fastForwardBatch(id)
  const failed = observe(R)
  assert.equal(failed.kind, 'checkFailed')
  assert.equal(failed.available, false)
  assert.match(failed.error, /router_bootstrap/)
  assert.equal(failed.check.events.at(-1).status, 'failed')
  assert.deepEqual(failed.check.events, failed.attempt.item.events)
  assert.ok(failed.check.events.every((e) => Number.isFinite(Date.parse(e.time))))
  actions.retryBatch(id, R)
  const retry = observe(R)
  assert.equal(retry.kind, 'analyzing')
  assert.equal(retry.error, undefined)
  assert.equal(retry.check, undefined)
  assert.ok(retry.attempt.item.events.every((e) => e.status !== 'failed'))
  actions.fastForwardBatch(id)
  const saved = observe(R)
  assert.equal(saved.kind, 'ready')
  assert.equal(saved.available, true)
  const archive = baselineCheck(asset(R), saved.baseline.version)
  assert.notEqual(archive.id, failed.check.id)
  assert.equal(archive.events.at(-1).status, 'saved')
  assert.deepEqual(asset(R).checkHistory.find((c) => c.id === failed.check.id).events, failed.check.events)
})

test('analysis history exposes the recorded error only on its own visible task', async () => {
  const { analysisHistory } = await server.ssrLoadModule('/src/platform/psmAnalysis.ts')
  const psm = 'flux.ai.audit'
  const id = actions.startBatch([psm])
  actions.fastForwardBatch(id)
  const check = asset(psm).lastCheck
  const row = analysisHistory(read(), asset(psm)).find(r => r.taskId === check.id)
  assert.equal(row.error, check.reason)
  assert.equal(row.creator, 'RD A')
  assert.equal(row.status, 'failed')
  assert.equal(row.trigger, 'maintainer')
  const legacy = read()
  const legacyBatch = legacy.batches.find(batch => batch.id === id)
  delete legacyBatch.trigger
  delete legacyBatch.items[0].check.trigger
  legacyBatch.confirmationTurnId = 'user-confirmed-intake'
  assert.equal(analysisHistory(legacy, asset(psm)).find(r => r.taskId === check.id).trigger, undefined)
  actions.setUser('RD B')
  assert.equal(analysisHistory(read(), asset(psm)).some(r => r.taskId === check.id), false)
})

test('old single-PSM batch and permission links open analysis history for the original owner', async () => {
  const { psmRecordTarget } = await server.ssrLoadModule('/src/platform/psmRecordTarget.ts')
  const psm = 'flux.ai.audit'
  const first = actions.startBatch([psm])
  actions.fastForwardBatch(first)
  actions.startBatch([psm])
  const expected = psm + '?attempt=' + first
  assert.equal(psmRecordTarget(read(), first), expected)
  assert.equal(psmRecordTarget(read(), 'permission@' + first + '@' + psm), expected)
  actions.setUser('RD B')
  assert.equal(psmRecordTarget(read(), first), undefined)
})

test('PSM history opens supplied task URLs and never manufactures task targets or raw errors', async () => {
  const { analysisHistory } = await server.ssrLoadModule('/src/platform/psmAnalysis.ts')
  const { PsmHistoryTable } = await server.ssrLoadModule('/src/platform/PsmHistoryTable.tsx')
  const state = read(), asset = state.assets.find(a => a.psm === G)
  const success = asset.checkHistory.find(c => c.status === 'published')
  const failed = asset.checkHistory.find(c => c.status === 'failed')
  success.taskUrl = 'https://tasks.example.test/build/34'
  failed.taskUrl = 'javascript:alert(1)'
  const records = () => analysisHistory(state, asset)
  const row = records().find(r => r.id === failed.id)
  assert.equal(row.error, failed.reason)
  assert.equal(row.status, 'failed')
  assert.equal(row.taskUrl, undefined)
  assert.equal(records().find(r => r.id === success.id).taskUrl, success.taskUrl)
  const table = renderToStaticMarkup(createElement(PsmHistoryTable, { rows: records() }))
  assert.match(table, /href="https:\/\/tasks\.example\.test\/build\/34"/)
  assert.match(table, /<button type="button" class="bd-link">详情<\/button>/)
  assert.match(table, />详情<\/a>/)
  assert.doesNotMatch(table, /待确认|查看报错|失败原因|原始日志|启动探针在 1800 ms 内未返回|已发布/)
  delete failed.reason
  assert.equal(records().find(r => r.id === failed.id).error, failed.checks.find(c => c.status === 'failed').detail)
  failed.checks = []
  assert.equal(records().find(r => r.id === failed.id).error, undefined)
  assert.doesNotMatch(renderToStaticMarkup(createElement(PsmHistoryTable, { rows: records() })), /查看报错/)
})

test('analysis version, duration and creator come from the recorded task, without copying current service values', async () => {
  const { analysisHistory } = await server.ssrLoadModule('/src/platform/psmAnalysis.ts')
  const { PsmHistoryTable } = await server.ssrLoadModule('/src/platform/PsmHistoryTable.tsx')
  const state = read(), asset = state.assets.find(a => a.psm === G)
  const [known, missing] = asset.checkHistory
  known.targetRelease = '1.0.4.390'
  delete missing.targetRelease
  const entries = analysisHistory(state, asset)
  assert.equal(entries.find(r => r.id === known.id).analysisVersion, known.targetRelease)
  assert.equal(entries.find(r => r.id === missing.id).analysisVersion, undefined)
  assert.equal(entries.find(r => r.id === known.id).creator, undefined)
  const table = renderToStaticMarkup(createElement(PsmHistoryTable, { rows: entries }))
  for (const label of ['发起时间','分析版本','创建者','触发类型','状态','耗时']) assert.ok(table.includes(label))
  assert.match(table, /1\.0\.4\.390/)
  assert.match(renderToStaticMarkup(createElement(PsmHistoryTable, { rows: entries.map(r => ({...r, elapsedMinutes: undefined})) })), /<th>耗时</)
})

test('a retried analysis keeps its original failure in task history even if its old batch had no AssetCheck', async () => {
  const { analysisHistory } = await server.ssrLoadModule('/src/platform/psmAnalysis.ts')
  const psm = 'flux.ai.audit'
  const batch = 'batch-demo-audit-rd-a'
  const request = actions.requestBatchPermission(batch, psm)
  actions.reviewBatchPermission(request, 'approved')
  actions.fastForwardBatch(batch)
  const history = () => analysisHistory(read(), asset(psm))
  const before = history().find(r => r.id === [batch, psm, 0].join('/'))
  assert.equal(before.status, 'failed')
  assert.match(before.error, /TCC 配置读取权限/)
  assert.equal(history().find(r => r.id === [batch, psm, 1].join('/')).status, 'saved')
  actions.setUser('RD B')
  assert.equal(history().some(r => r.id === before.id), false)
})

test('PSM configuration readers preserve resource JSON, file names and recorded Traffic content', async () => {
  const { baselineResources, baselineFiles, baselineMaterials } = await server.ssrLoadModule('/src/platform/baselineData.ts')
  const snapshot = intake.assetVersions(asset(G)).find(s => s.version === asset(G).version)
  const resources = baselineResources(snapshot)
  const [tce] = resources
  assert.deepEqual(Object.keys(tce).sort(), ['kind', 'name', 'raw'])
  const definition = JSON.parse(tce.raw)
  assert.equal(definition.commit, snapshot.code)
  assert.deepEqual(definition.startup, snapshot.config)
  assert.deepEqual(definition.dependencies, resources.slice(1).map(row => row.name))

  const material = baselineFiles(snapshot, 'Data')[0]
  assert.equal(material.name, snapshot.data[0].split('/').at(-1))
  assert.equal(material.raw, baselineMaterials(snapshot, 'Data')[0].raw)
  assert.equal(material.path, undefined)

  const files = baselineFiles(snapshot, 'Traffic')
  assert.deepEqual(files.map(f => f.name), ['traffic.json', 'paas-gw.http.json'])
  assert.equal(files[0].raw, undefined)
  const raw = 'default_policy:\n  fallback: true\n'
  const path = 'recorded/policy.yaml'
  const recorded = { ...snapshot, traffic: [path], trafficFileContents: { [path]: raw }, mocks: [] }
  assert.deepEqual(baselineFiles(recorded, 'Traffic'), [{ id: path, name: 'policy.yaml', raw }])
  assert.equal(baselineMaterials(recorded, 'Traffic')[0].raw, raw)
  const standalone = baselineFiles({ ...snapshot, traffic: [] }, 'Traffic')
  assert.equal(standalone.length, 1)
  assert.equal(standalone[0].name, snapshot.mocks[0].split('/').at(-1))
  assert.equal(standalone[0].raw, baselineMaterials(snapshot, 'Mock')[0].raw)

  const [unknown] = baselineFiles({ ...snapshot, traffic: ['other/config.json'], mocks: [] }, 'Traffic')
  assert.equal(unknown.name, 'config.json')
  assert.equal(unknown.raw, undefined)
  assert.equal(unknown.path, undefined)
})

test('a service outside the Flux fixtures exposes only recorded configuration and file references', async () => {
  const { baselineResources, baselineFiles } = await server.ssrLoadModule('/src/platform/baselineData.ts')
  const template = intake.assetVersions(asset(G))[0]
  const snapshot = { ...template, psm: 'another.team.worker', components: ['MySQL', 'Redis'],
    config: { worker_count: 3 }, data: ['sql/seed.sql'], traffic: ['config/traffic.json'], mocks: ['rules/test.json'] }
  const rows = baselineResources(snapshot)
  assert.equal(rows.length, 1)
  assert.equal(rows[0].name, snapshot.psm)
  assert.equal(rows[0].kind, '业务服务')
  assert.deepEqual(JSON.parse(rows[0].raw), snapshot.config)
  assert.equal(baselineResources({ ...snapshot, config: {} })[0].raw, undefined)
  for (const [category, names] of [['Data', ['seed.sql']], ['Traffic', ['traffic.json', 'test.json']]]) {
    const files = baselineFiles(snapshot, category)
    assert.deepEqual(files.map(file => file.name), names)
    assert.ok(files.every(file => file.raw === undefined && file.path === undefined))
  }
})

test('legacy jobs preserve only their recorded ID, state and error and do not duplicate retained tasks', async () => {
  const { analysisHistory } = await server.ssrLoadModule('/src/platform/psmAnalysis.ts')
  const state = read()
  const asset = state.assets.find(a => a.psm === G)
  state.batches = []
  asset.checkHistory = []
  delete asset.lastCheck
  asset.analysis = { kind: 'refresh', status: 'failed', batchId: 'legacy-job', error: 'raw service error', elapsedMinutes: 5 }
  const inspect = () => analysisHistory(state, asset)
  assert.equal(inspect().length, 1)
  assert.equal(inspect()[0].status, 'failed')
  assert.equal(inspect()[0].error, 'raw service error')
  assert.equal(inspect()[0].taskId, 'legacy-job')
  assert.equal(inspect()[0].startedAt, undefined)
  assert.equal(inspect()[0].trigger, undefined)
  asset.lastCheck = { id: 'legacy-job/' + G + '/0', psm: G, status: 'failed' }
  assert.equal(inspect().length, 1)
  assert.equal(inspect()[0].error, 'raw service error')
  delete asset.lastCheck
  delete asset.analysis.batchId
  assert.equal(inspect()[0].taskId, undefined)
  asset.analysis.taskId = 'retained-task'
  assert.equal(inspect()[0].taskId, 'retained-task')
  asset.psm = 'flux.ai.audit'
  assert.deepEqual(inspect(), [])
})
