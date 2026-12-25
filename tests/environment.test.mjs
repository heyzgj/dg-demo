import assert from 'node:assert/strict'
import { after, before, beforeEach, test } from 'node:test'
import { createServer } from 'vite'

const store = new Map()
const state = () => JSON.parse(store.get('sandbox.studio.demo.v2')).state
const group = id => state().templates.find(t => t.id === id)
const env = id => group(id).environment
const task = id => state().tasks.find(t => t.id === id)
const gateway = 'flux.ai.gateway'
const delivery = 'flux.ai.delivery'
const worker = 'flux.ai.worker'
const router = 'flux.ai.router'
const serviceFiles = (id, psm) => env(id).files.filter(f => f.path.startsWith(psm + '/default/'))
const gatewayRules = id => JSON.parse(serviceFiles(id, gateway).find(f => f.path.endsWith('/traffic.json')).raw)
  .mockrule.data.rpc

let server, actions, model
before(async () => {
  Object.defineProperty(globalThis, 'localStorage', {
    configurable: true,
    value: {
      getItem: key => store.get(key) ?? null,
      setItem: (key, value) => store.set(key, value),
    },
  })
  server = await createServer({
    configFile: false, appType: 'custom', logLevel: 'error',
    server: { middlewareMode: true, hmr: false, watch: null },
    optimizeDeps: { noDiscovery: true },
  })
  ;({ actions } = await server.ssrLoadModule('/src/engine.ts'))
  model = await server.ssrLoadModule('/src/environment.ts')
})
after(async () => {
  await server?.close()
  delete globalThis.localStorage
})
beforeEach(() => actions.reset())

function create(id, psms = [gateway, delivery], purpose = '保存接口回归') {
  const services = Object.fromEntries(psms.map(p => [p, { mode: 'online', value: '' }]))
  return actions.createGroup({ id, name: 'Flux 联调', services }, purpose, state().user)
}

function launch(id) {
  const run = actions.send(actions.newTask(), model.environmentPrompt(id))
  actions.fastForward(run)
  return task(run)
}

test('the whole service group is analyzed once without creating separate PSM intake jobs', () => {
  const before = state()
  const id = create('save_flow')
  assert.equal(model.envStatus(group(id)), 'running')
  assert.deepEqual(env(id).job.psms, [gateway, delivery])
  assert.equal(env(id).version, 0)
  assert.deepEqual(env(id).files, [])
  const early = launch(id)
  assert.equal(early.status, 'blocked')
  assert.equal(early.sandbox, undefined)
  actions.finishEnvironment(id)
  assert.equal(model.envStatus(group(id)), 'ready')
  assert.equal(env(id).version, 1)
  assert.deepEqual(env(id).history.map(h => h.operation), ['创建环境'])
  for (const psm of [gateway, delivery]) {
    assert.ok(serviceFiles(id, psm).some(f => f.path.endsWith('/sandbox.yaml')))
  }
  assert.equal(gatewayRules(id)[delivery], undefined)
  assert.deepEqual(state().assets, before.assets)
  assert.deepEqual(state().batches, before.batches)
  const notices = state().notices.filter(n => n.environment?.path === 'templates/' + id)
  assert.equal(notices.length, 1)
  assert.equal(notices[0].environment.owner, before.user)
})

test('equal service sets may serve different purposes, while IDs stay unique and one PSM is enough', () => {
  assert.throws(() => create('empty', []), /至少/)
  const single = create('alone', [gateway])
  actions.finishEnvironment(single)
  assert.deepEqual(launch(single).sandbox.services.map(s => s.psm), [gateway])
  actions.updateEnvironment(single,1,{operation:'调整服务', psms:[gateway,delivery]})
  actions.finishEnvironment(single)
  assert.deepEqual(model.members(group(single)),[gateway,delivery])
  actions.updateEnvironment(single,2,{operation:'调整服务', psms:[delivery]})
  actions.finishEnvironment(single)
  assert.deepEqual(model.members(group(single)),[delivery])
  assert.throws(()=>actions.updateEnvironment(single,3,{operation:'调整服务',psms:[]}), /至少/)
  const a = create('regression')
  const b = create('perf', [gateway, delivery], '  性能测试  ')
  assert.throws(() => create(a, [gateway, worker]), e => e.kind === 'id')
  actions.finishEnvironment(a)
  actions.finishEnvironment(b)
  assert.equal(group(a).definition.description, '保存接口回归')
  assert.equal(group(b).definition.description, '性能测试')
  assert.throws(() => create(b), /ID/)
  assert.equal(state().templates.filter(t => t.id === b).length, 1)
})

test('failed creation cannot be used until the failed job has been successfully retried', () => {
  const id = create('router_flow', [gateway, router])
  actions.finishEnvironment(id)
  assert.match(env(id).failure.reason, /router_bootstrap/)
  assert.equal(launch(id).sandbox, undefined)
  actions.updateEnvironment(id, 0, { operation: '重试' })
  actions.finishEnvironment(id)
  assert.equal(env(id).failure, undefined)
  assert.equal(env(id).version, 1)
  assert.equal(env(id).history.length, 2)
  assert.deepEqual(launch(id).sandbox.services.map(s => s.psm), [gateway, router])
})

test('invalid changes retain the published version and failed draft, then a correction advances exactly once', async () => {
  const id = create('save_edit')
  actions.finishEnvironment(id)
  const original = env(id).files
  const broken = original.map(f => ({ ...f, raw: f.raw.replace('./data/rds.dat', './data/missing.dat') }))
  actions.updateEnvironment(id, 1, { operation: '修改配置', files: broken })
  assert.equal(model.envStatus(group(id)), 'updating')
  assert.throws(() => actions.updateEnvironment(id, 1, { operation: '环境保鲜' }), /进行中/)
  actions.finishEnvironment(id)
  assert.match(env(id).failure.reason, /missing.dat/)
  assert.equal(model.envStatus(group(id)), 'ready')
  assert.match(state().notices[0].environment.detail, /原配置仍可用/)
  assert.deepEqual(env(id).failure.draft.files, broken)
  assert.deepEqual(env(id).files, original)
  assert.equal(env(id).version, 1)
  assert.equal(env(id).history[0].version, undefined)
  const oldRun = launch(id)
  assert.equal(oldRun.sandbox.templateRef.version, 'v1')
  const fixed = original.map(f => ({ ...f, raw: f.raw.replace('Demo workspace', 'Test workspace') }))
  actions.updateEnvironment(id, 1, { operation: '修改配置', files: fixed })
  actions.finishEnvironment(id)
  assert.deepEqual(env(id).files, fixed)
  assert.equal(env(id).version, 2)
  assert.equal(env(id).failure, undefined)
  assert.throws(() => actions.updateEnvironment(id, 1, { operation: '环境保鲜' }), /版本已更新/)
  const current = launch(id)
  assert.equal(current.status, 'completed', current.result)
  assert.deepEqual(current.sandbox.templateRef, { id, version: 'v2' })
  assert.equal(current.sandbox.readiness, 'ready')
  assert.ok(current.evidence.some(e => e.name === '业务 API 验证' && e.status === 'skipped'))
  assert.notEqual(current.sandbox.id, oldRun.sandbox.id)
  const { readRuntimeInstance } = await server.ssrLoadModule('/src/platform/instanceRuntime.ts')
  const { instanceSnapshot } = await server.ssrLoadModule('/src/platform/instanceSnapshot.ts')
  const after = state()
  const resources = readRuntimeInstance(after, current.sandbox.id).resources
  assert.deepEqual(resources.map(r => r.name).sort(),
    [gateway, delivery, 'demo.tcc.gateway', 'demo.redis.gateway', 'demo.rds.delivery'].sort())
  const snapshot = run => instanceSnapshot(after, readRuntimeInstance(after, run.sandbox.id)).text
  assert.match(snapshot(current), /Test workspace/)
  assert.match(snapshot(oldRun), /Demo workspace/)
  assert.doesNotMatch(snapshot(oldRun), /Test workspace/)
})

test('adding a deployed service supersedes its Mock and removing it restores the Mock, preserving other edits', () => {
  const id = create('route_flow', [gateway, worker])
  actions.finishEnvironment(id)
  const rule = gatewayRules(id)[delivery]
  assert.equal(rule.protocols.thrift.rules[0].action, 'mock')
  const files = env(id).files.map(f => ({ ...f, raw: f.raw.replace('3000', '2500') }))
  actions.updateEnvironment(id, 1, { operation: '修改配置', files })
  actions.finishEnvironment(id)
  actions.updateEnvironment(id, 2, { operation: '调整服务', psms: [gateway, worker, delivery] })
  assert.deepEqual(model.members(group(id)), [gateway, worker])
  assert.deepEqual(gatewayRules(id)[delivery], rule)
  actions.finishEnvironment(id)
  assert.equal(gatewayRules(id)[delivery], undefined)
  assert.deepEqual(model.members(group(id)), [gateway, worker, delivery])
  actions.updateEnvironment(id, 3, { operation: '调整服务', psms: [gateway, worker] })
  actions.finishEnvironment(id)
  assert.deepEqual(gatewayRules(id)[delivery], rule)
  assert.deepEqual(serviceFiles(id, delivery), [])
  const tcc = serviceFiles(id, worker).find(f => f.path.endsWith('/data/tcc.json'))
  assert.equal(JSON.parse(tcc.raw).timeout_ms, 2500)
  assert.equal(env(id).version, 4)
})

test('a service without access cannot join a published environment or appear in a running instance', () => {
  const id = create('access_guard')
  actions.finishEnvironment(id)
  const restricted = 'flux.ai.restricted_service'
  actions.updateEnvironment(id, 1, { operation: '调整服务', psms: [gateway, delivery, restricted] })
  actions.finishEnvironment(id)
  assert.match(env(id).failure.reason, /restricted_service.*权限/)
  assert.deepEqual(model.members(group(id)), [gateway, delivery])
  assert.deepEqual(launch(id).sandbox.services.map(s => s.psm), [gateway, delivery])
})

test('a recheck without file changes preserves the version and independent runs', () => {
  const id = create('group_refresh')
  const other = create('other_group')
  actions.finishEnvironment(id)
  actions.finishEnvironment(other)
  const files = env(id).files
  const run = launch(id)
  actions.updateEnvironment(id, 1, { operation: '环境保鲜' })
  assert.equal(launch(id).sandbox.templateRef.version, 'v1')
  actions.finishEnvironment(id)
  assert.equal(env(id).history[0].operation, '环境保鲜')
  assert.deepEqual(env(id).files, files)
  assert.equal(env(other).version, 1)
  assert.equal(task(run.id).sandbox.templateRef.version, 'v1')
  assert.equal(launch(id).sandbox.templateRef.version, 'v1')
  assert.equal(env(id).version, 1)
})

test('only the creator with service access may edit the business configuration', () => {
  const id = create('maintainer')
  actions.finishEnvironment(id)
  const before = env(id)
  const request = { operation: '修改配置', files: before.files.map(f => ({ ...f, raw: f.raw + '\n' })) }
  assert.equal(model.canMaintainEnvironment(state(), group(id)), true)
  actions.setUser('业务 POC')
  assert.equal(model.canMaintainEnvironment(state(), group(id)), false)
  assert.throws(() => actions.updateEnvironment(id, 1, request), /无权/)
  assert.deepEqual(env(id), before)
})

test('Web defaults are read-only. Internal publishing updates only the targeted cluster and preserves prior releases', () => {
  const psm = 'flux.ai.preview'
  const asset = () => model.findEnvironment(state(), psm)
  actions.fastForwardBatch(asset().analysis.batchId)
  const priorVersion = asset().version
  const original = model.initialEnvironment(state(), asset())
  const path = psm + '/cluster-2/data/rds.dat'
  const files = original.files.map(f => f.path === path ? { ...f, raw: f.raw.replace('demo-review', 'demo-edited') } : f)
  const request = { operation: '修改配置', files }
  assert.equal(model.canMaintainEnvironment(state(), asset()), false)
  assert.throws(() => actions.updateEnvironment(psm, original.version, request), /默认配置只读/)
  assert.equal(asset().version, priorVersion)
  const platform = state()
  const published = model.findEnvironment(platform, psm)
  model.updateEnvironment(platform, psm, original.version, request)
  model.advanceEnvironment(platform, published, true)
  assert.equal(published.environment.version, original.version + 1)
  assert.equal(published.environment.history[0].summary, path)
  assert.ok(published.versions.some(v => v.version === priorVersion))
  assert.notEqual(published.version, priorVersion)
  const release = published.versions.find(v => v.version === published.version)
  const seed = cluster => release.environmentDirectories.find(d => d.cluster === cluster).files
    .find(f => f.path === 'data/rds.dat').raw
  assert.match(seed('cluster-2'), /demo-edited/)
  assert.equal(seed('default'), original.files.find(f => f.path === psm + '/default/data/rds.dat').raw)
})

test('service changes reject unknown directory entries before enqueueing analysis', () => {
  const id = create('known_services')
  actions.finishEnvironment(id)
  const published = env(id)
  assert.throws(() => actions.updateEnvironment(id, 1, {
    operation: '调整服务', psms: [gateway, delivery, 'bad.name.xxx'],
  }), /未找到/)
  assert.deepEqual(env(id), published)
})

test('two services cannot publish conflicting values for a shared TCC key from separate data files', () => {
  const indexer = 'flux.ai.indexer'
  const id = create('shared_tcc', [gateway, worker, indexer])
  actions.finishEnvironment(id)
  const original = env(id).files
  const conflict = original.map(file => {
    if (file.path === indexer + '/default/sandbox.yaml') {
      return { ...file, raw: file.raw.replace('demo.tcc.indexer', 'demo.tcc.worker') }
    }
    if (file.path === indexer + '/default/data/tcc.json') {
      return { ...file, raw: JSON.stringify({ ...JSON.parse(file.raw), timeout_ms: 5000 }) }
    }
    return file
  })
  for (const psm of [indexer, worker]) {
    const spec = conflict.find(f => f.path === psm + '/default/sandbox.yaml')
    assert.match(spec.raw, /type: tcc\s+psm: demo\.tcc\.worker\s+data: \.\/data\/tcc\.json/)
  }
  actions.updateEnvironment(id, 1, { operation: '修改配置', files: conflict })
  actions.finishEnvironment(id)
  assert.match(env(id).failure?.reason ?? '', /timeout_ms/)
  assert.equal(env(id).version, 1)
  assert.deepEqual(env(id).files, original)
  const fixed = conflict.map(file => file.path === indexer + '/default/data/tcc.json'
    ? { ...file, raw: JSON.stringify({ enabled: true, timeout_ms: 3000 }) } : file)
  actions.updateEnvironment(id, 1, { operation: '修改配置', files: fixed })
  actions.finishEnvironment(id)
  assert.equal(env(id).failure, undefined)
  assert.equal(env(id).version, 2)
})

test('business creation generates a stable ID, submits once, and does not alter default configurations', () => {
  const before = state()
  const req = { name:'离线演练', psms:[worker,worker], description:'隔离外部依赖', owner:before.user, submission:'one' }
  const { id } = actions.submitBusiness(req)
  assert.match(id,/^env_[0-9a-f]{12}$/)
  assert.equal(actions.submitBusiness(req).id,id)
  assert.equal(state().templates.length, before.templates.length + 1)
  actions.finishEnvironment(id)
  assert.deepEqual(model.members(group(id)), [worker])
  assert.equal(group(id).definition.name,req.name)
  assert.equal(group(id).definition.description,req.description)
  assert.deepEqual(state().assets,before.assets)
  assert.deepEqual(state().batches,before.batches)
  assert.throws(()=>actions.submitBusiness({...req,owner:'RD B'}), /身份/)
  assert.throws(()=>actions.submitBusiness({...req,submission:'other',psms:['flux.ai.restricted_service']}), /权限/)
})

test('same services show a visible match, exact duplicates are blocked and new purposes start from scratch', () => {
  const req = { name:'验证 A', description:'请求重放', psms:[worker,delivery], owner:state().user, submission:'A' }
  const {id} = actions.submitBusiness(req)
  actions.finishEnvironment(id)
  const custom = env(id).files.map(f=>({...f,raw:f.raw.replace('Demo workspace','Named seed')}))
  actions.updateEnvironment(id,1,{operation:'修改配置',files:custom})
  actions.finishEnvironment(id)
  launch(id)
  const second = {...req,description:'支付联调',psms:[delivery,worker],submission:'B'}
  const before = state()
  assert.deepEqual(actions.submitBusiness(second),{review:[id]})
  assert.equal(state().templates.length, before.templates.length)
  const acknowledgedIds = [id]
  const same = {...second, name:'  验证 A ', description:'请求重放  ', submission:'again'}
  assert.deepEqual(actions.submitBusiness(same),{review:[id]})
  assert.throws(()=>actions.submitBusiness({...same,acknowledgedIds}),/同名/)
  assert.equal(state().templates.length, before.templates.length)
  const fresh = actions.submitBusiness({...second,acknowledgedIds}).id
  actions.finishEnvironment(fresh)
  assert.notEqual(fresh,id)
  assert.notDeepEqual(env(fresh).files,custom)
  assert.deepEqual(env(fresh).files,model.groupFiles(second.psms))
  assert.equal(group(fresh).usages,undefined)
  assert.equal(env(fresh).version,1)
  assert.equal(env(id).version,2)
  assert.deepEqual(state().tasks,before.tasks)
  const personal = actions.submitBusiness({...req,submission:'private',psms:[delivery,gateway]}).review
  assert.ok(personal.includes('cache_lab'))
  actions.setUser('RD B')
  const other = actions.submitBusiness({...req,owner:'RD B',submission:'others',psms:[delivery,gateway]})
  assert.ok(!other.review?.includes('cache_lab'))
})

test('the Agent follow-up keeps PSM seed files in the same instance snapshot', async () => {
  const { readRuntimeInstance } = await server.ssrLoadModule('/src/platform/instanceRuntime.ts')
  const { instanceSnapshot } = await server.ssrLoadModule('/src/platform/instanceSnapshot.ts')
  const { saveCheckPrompt } = await server.ssrLoadModule('/src/skillEntry.ts')
  const id = create('first_walk', [gateway, delivery, worker])
  actions.finishEnvironment(id)
  const run = launch(id)
  assert.equal(run.sandbox.readiness, 'ready')
  actions.send(run.id, saveCheckPrompt)
  const after = state()
  const live = readRuntimeInstance(after, run.sandbox.id)
  assert.equal(live.source.templateId, id)
  const snapshot = instanceSnapshot(after, live)
  const data = snapshot.markers.find(m => m.key === 'seed_data')
  assert.ok(data, 'the link to data must have a destination after a save')
  assert.deepEqual(data.files.map(f => f.id).sort(), run.sandbox.data.slice().sort())
  assert.match(snapshot.text, /Demo workspace/)
  assert.match(snapshot.text, /SET gateway:preview 1/)
})
