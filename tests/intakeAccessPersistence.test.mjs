import assert from 'node:assert/strict'
import { after, before, test } from 'node:test'
import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { createServer } from 'vite'

const key = 'sandbox.studio.demo.v2'
const scheduler = 'flux.ai.scheduler'
const delivery = 'flux.ai.delivery'
const records = new Map()
const servers = []
let classifyIntake, isIntakeSelectable, intakeAccessRequest, canViewPsmConfig, missingPsmPermissions

async function openPage() {
  const server = await createServer({
    appType: 'custom',
    configFile: false,
    server: { middlewareMode: true, hmr: false, ws: false, watch: null },
    optimizeDeps: { noDiscovery: true },
    logLevel: 'error',
  })
  servers.push(server)
  let onStorage
  // Each page has separate module state. The browser shares its origin's storage
  // and dispatches a storage event to the other page when that storage changes.
  globalThis.window = {
    addEventListener(name, handler) {
      if (name === 'storage') onStorage = handler
    },
    setInterval() {},
  }
  const { actions, useDemo } = await server.ssrLoadModule('/src/engine.ts')
  ;({ classifyIntake, isIntakeSelectable, intakeAccessRequest, canViewPsmConfig, missingPsmPermissions } =
    await server.ssrLoadModule('/src/psmIntake.ts'))
  function view() {
    let state
    renderToStaticMarkup(
      createElement(function Probe() {
        state = useDemo()
        return null
      }),
    )
    return state
  }
  const { psmAccessTarget } = await server.ssrLoadModule('/src/platform/psmRecordTarget.ts')
  return { actions, view, accessTarget: target => psmAccessTarget(view(), target), sync: () => onStorage({ key }) }
}
before(() => {
  globalThis.localStorage = {
    getItem: (k) => records.get(k) ?? null,
    setItem: (k, value) => records.set(k, value),
  }
})
after(async () => {
  delete globalThis.window
  delete globalThis.localStorage
  await Promise.all(servers.map((s) => s.close()))
})

test('a legacy request persists across pages without suppressing a new analysis or starting a duplicate', async () => {
  const first = await openPage()
  first.actions.reset()
  const second = await openPage()
  const req = first.actions.requestIntakeAccess(scheduler)
  const mixed = first.actions.startIntakeBatch(
    [delivery, scheduler],
    [],
    'while-waiting',
  )
  const copy = first.view()
  const original = copy.batches.find((b) => b.id === mixed)
  assert.deepEqual(
    original.items.map((i) => i.psm),
    [delivery, scheduler],
  )

  const reload = await openPage()
  function candidate(page) {
    return classifyIntake(page.view(), scheduler)
  }
  const stored = records.get(key)
  for (const page of [second, reload, first]) {
    page.sync()
    page.sync()
    const c = candidate(page)
    assert.equal(intakeAccessRequest(page.view(), scheduler).id, req)
    assert.equal(intakeAccessRequest(page.view(), scheduler).status, 'pending')
    assert.equal(c.kind, 'processing')
    assert.equal(canViewPsmConfig(page.view(), scheduler), false)
    assert.equal(isIntakeSelectable(c), false)
  }
  assert.equal(records.get(key), stored, 'reload and sync are read-only')
  assert.equal(second.actions.requestIntakeAccess(scheduler), req)
  assert.equal(second.view().intakeAccess.length, 1)

  second.actions.reviewIntakeAccess(req, 'approved')
  const approved = records.get(key)
  reload.sync()
  first.sync()
  for (const page of [first, reload, second]) {
    const c = candidate(page)
    assert.equal(intakeAccessRequest(page.view(), scheduler).id, req)
    assert.equal(intakeAccessRequest(page.view(), scheduler).status, 'approved')
    assert.equal(canViewPsmConfig(page.view(), scheduler), true)
    assert.equal(page.view().notices.filter(n => n.intakeAccessId === req).length, 1)
    assert.equal(isIntakeSelectable(c), false)
    assert.deepEqual(page.view().batches, copy.batches)
    assert.deepEqual(page.view().assets, copy.assets)
  }
  assert.equal(records.get(key), approved)
  assert.equal(first.actions.requestIntakeAccess(scheduler), req)
  assert.equal(first.view().intakeAccess.length, 1)

  assert.throws(() => reload.actions.startIntakeBatch([scheduler], [], 'after-explicit-submit'), /没有可以提交/)
  first.sync()
  assert.deepEqual(
    first.view().batches.find((b) => b.id === mixed),
    original,
  )
  assert.equal(candidate(first).kind, 'processing')
})

test('rejection and reapplication preserve the original decision and isolate two people requesting the same PSM', async () => {
  const first = await openPage()
  first.actions.reset()
  const rejected = first.actions.requestIntakeAccess(scheduler)
  first.actions.reviewIntakeAccess(rejected, 'rejected')
  const resubmitted = first.actions.requestIntakeAccess(scheduler)
  assert.notEqual(rejected, resubmitted)
  assert.throws(() => first.actions.reviewIntakeAccess(rejected, 'approved'))
  const other = await openPage()
  other.actions.setUser('RD B')
  const before = classifyIntake(other.view(), scheduler)
  assert.equal(intakeAccessRequest(other.view(), scheduler), undefined)
  assert.equal(before.kind, 'analyze')
  assert.throws(() => other.actions.reviewIntakeAccess(resubmitted, 'approved'))
  const independent = other.actions.requestIntakeAccess(scheduler)
  other.actions.reviewIntakeAccess(independent, 'approved')
  assert.equal(intakeAccessRequest(other.view(), scheduler).id, independent)
  first.actions.setUser('RD A')
  const mine = classifyIntake(first.view(), scheduler)
  assert.equal(intakeAccessRequest(first.view(), scheduler).id, resubmitted)
  assert.equal(intakeAccessRequest(first.view(), scheduler).status, 'pending')
  assert.equal(isIntakeSelectable(mine), true)
  assert.deepEqual(
    first
      .view()
      .intakeAccess.filter((r) => r.owner === 'RD A')
      .map((r) => r.status),
    ['pending', 'rejected'],
  )
  assert.equal(
    first.view().assets.some((a) => a.psm === scheduler),
    false,
  )
})

test('a stale form cannot submit as a different user, duplicate a running job, or reprocess a ready asset', async () => {
  const page = await openPage()
  const { actions } = page
  actions.reset()
  const submit = () => actions.startIntakeBatch([scheduler], [], 'page', 'RD A')
  actions.setUser('RD B')
  assert.throws(submit, /身份已切换/)
  const batchId = actions.startIntakeBatch([scheduler], [], 'other-intake', 'RD B')
  actions.setUser('RD A')
  assert.throws(submit, /没有可以提交/)
  actions.fastForwardBatch(batchId)
  assert.throws(submit, /没有可以提交/)
  assert.equal(page.view().intakeAccess?.length ?? 0, 0)
  assert.equal(page.view().batches.find(b => b.id === batchId).owner, 'RD B')
  assert.throws(() => actions.startIntakeBatch(['missing.demo.target'], [], 'bad', 'RD A'), /没有可以提交/)
})

test('detail permissions apply only to missing scopes and never start or repeat analysis', async () => {
  const { view, actions } = await openPage()
  actions.reset()
  const psm = 'flux.demo.restricted_api'
  const scopes = (usageOnly = false) => missingPsmPermissions(view(), psm, usageOnly).map(p => p.scope)
  const before = view().batches
  assert.deepEqual(scopes(), ['config', 'use'])
  assert.deepEqual(scopes(true), ['use'])
  const config = actions.requestIntakeAccess(psm, true)
  assert.equal(actions.requestIntakeAccess(psm, true), config)
  assert.equal(missingPsmPermissions(view(), psm)[0].request.status, 'pending')
  actions.reviewIntakeAccess(config, 'approved')
  assert.match(view().notices.find(n => n.intakeAccessId === config).text, /配置查看权限已通过/)
  assert.deepEqual(scopes(), ['use'])
  assert.equal(canViewPsmConfig(view(), psm), false)
  const use = actions.requestUseAccess(psm)
  actions.reviewUseAccess(use, 'approved')
  assert.deepEqual(scopes(), [])
  assert.equal(canViewPsmConfig(view(), psm), true)
  assert.deepEqual(view().batches, before)
  actions.setUser('RD B')
  assert.deepEqual(scopes(), ['config', 'use'])
})

test('refreshing a PSM request opens the original detail only after all scopes are granted', async () => {
  const page = await openPage()
  page.actions.reset()
  const psm = 'flux.demo.restricted_api'
  const target = psm + '?instance=demo%3Ftab%3Ddata&request=access&tab=analysis'
  const detail = psm + '?instance=demo%3Ftab%3Ddata&tab=analysis'
  const use = 'use@' + psm
  const id = page.actions.startIntakeBatch([psm], [], 'request-refresh')
  page.actions.fastForwardBatch(id)
  const configId = page.actions.requestIntakeAccess(psm, true)
  const useId = page.actions.requestUseAccess(psm)
  assert.equal(page.accessTarget(target), target)
  page.actions.reviewUseAccess(useId, 'approved')
  assert.equal(page.accessTarget(target), target)
  assert.equal(page.accessTarget(use), use)
  page.actions.reviewIntakeAccess(configId, 'approved')
  assert.equal(page.accessTarget(target), detail)
  const refreshed = await openPage()
  assert.equal(refreshed.accessTarget(target), detail)
  assert.equal(refreshed.accessTarget(psm + '?request=access'), psm)
  assert.equal(refreshed.accessTarget(use), psm)
  assert.equal(refreshed.accessTarget(detail), detail)
  refreshed.actions.setUser('RD B')
  assert.equal(refreshed.accessTarget(target), target)
  assert.equal(refreshed.accessTarget(use), use)
})

test('usage granted before onboarding keeps the Agent retry path available', async () => {
  const { actions, accessTarget } = await openPage()
  actions.reset()
  const psm = 'flux.ai.restricted'
  const id = actions.requestUseAccess(psm)
  actions.reviewUseAccess(id, 'approved')
  assert.equal(accessTarget('use@' + psm), 'use@' + psm)
})
