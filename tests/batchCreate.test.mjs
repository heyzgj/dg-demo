import assert from 'node:assert/strict'
import { after, before, beforeEach, test } from 'node:test'
import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { createServer } from 'vite'

let server, actions, BatchCreate, intakeMatches, TemplateCreate, ServicePicker, emptyPicker, addServiceInput, templateOptions, mergeTemplateServices, splitPsmInput
const storage = new Map()
const drafts = new Map()
const read = () => JSON.parse(storage.get('sandbox.studio.demo.v2')).state
function render(draft) {
  if (draft) drafts.set('sandbox.bits.v2.draft.intake.' + read().user, JSON.stringify(draft))
  return renderToStaticMarkup(createElement(BatchCreate, { state: read() }))
}

before(async () => {
  globalThis.localStorage = {
    getItem: key => storage.get(key) ?? null,
    setItem: (key, value) => storage.set(key, value),
  }
  globalThis.sessionStorage = { getItem: key => drafts.get(key) ?? null }
  server = await createServer({
    appType: 'custom',
    configFile: false,
    server: { middlewareMode: true, hmr: false, watch: null },
    optimizeDeps: { noDiscovery: true },
    logLevel: 'error',
  })
  ;({ actions } = await server.ssrLoadModule('/src/engine.ts'))
  ;({ intakeMatches } = await server.ssrLoadModule('/src/platform/PsmInput.tsx'))
  ;({ templateOptions } = await server.ssrLoadModule('/src/templateCreation.ts'))
  ;({ mergeTemplateServices } = await server.ssrLoadModule('/src/templateImport.ts'))
  ;({ splitPsmInput } = await server.ssrLoadModule('/src/psmIntake.ts'))
  ;({ ServicePicker, emptyPicker, addServiceInput } = await server.ssrLoadModule('/src/platform/ServicePicker.tsx'))
  ;({ TemplateCreate } = await server.ssrLoadModule('/src/platform/TemplateCreate.tsx'))
  ;({ BatchCreate } = await server.ssrLoadModule('/src/platform/BatchFlow.tsx'))
})
beforeEach(() => {
  drafts.clear()
  actions.reset()
})
after(async () => {
  await server?.close()
  delete globalThis.localStorage
  delete globalThis.sessionStorage
})

test('the PSM dialog exposes three import modes, distinguishes active assets and restores per-user selections', () => {
  const empty = render()
  for (const title of ['分析 PSM', '选择 PSM', '批量输入', '引用服务树']) assert.ok(empty.includes(title))
  assert.match(empty, /disabled="">开始分析/)
  assert.match(empty, /已选服务（0）/)
  assert.match(empty, /暂无已选服务/)
  assert.match(empty, /type="search" aria-label="搜索 PSM"/)
  assert.doesNotMatch(empty, /role="listbox"|flux\.ai\.|可分析 0 个|未找到/)
  assert.deepEqual(intakeMatches(read(), '   '), [])
  const tree = render({source:'tree'})
  assert.match(tree, /仅 TCE 服务/)
  assert.doesNotMatch(tree, /role="listbox"|展开节点列表|全选 TCE 服务/)
  assert.doesNotMatch(render({mode:'bulk', value:'   ，，  ; '}), /服务清单|已合并|可分析 0 个/)
  const saved = render({ singleSelected: ['flux.ai.delivery', 'flux.ai.delivery', 'flux.ai.gateway'] })
  assert.match(saved, /完成后会通过飞书通知你。/)
  assert.doesNotMatch(saved, /可分析|排队|审批|申请权限/)
  assert.match(saved, /移除 flux\.ai\.delivery/)
  assert.doesNotMatch(saved, /移除 flux\.ai\.gateway/)
  actions.setUser('RD B')
  assert.doesNotMatch(render(), /移除 flux\.ai\.delivery/)
})

test('an exact PSM match precedes longer names sharing the same prefix', () => {
  const html = render({ query: 'flux.ai.restricted' })
  assert.doesNotMatch(html, /role="listbox"/)
  assert.deepEqual(intakeMatches(read(), '审计服务'), [])
  const audit = render({singleSelected: ['flux.ai.audit']})
  assert.match(audit, /移除 flux\.ai\.audit/)
  assert.doesNotMatch(audit, /审计服务|可重试/)
  const names = intakeMatches(read(), 'flux.ai.restricted').map(row => row.psm)
  assert.deepEqual(names, ['flux.ai.restricted', 'flux.ai.restricted_service'])
})

test('all sources use the same persistent service selection and preheat one configuration per PSM', () => {
  const selected = ['flux.ai.router', 'flux.ai.scheduler']
  for (const source of ['search','tree','bulk']) {
    const dialog = render({source, node:'runtime', selected})
    assert.match(dialog, /将为 2 个服务分别生成默认配置。首次分析耗时较长，完成后会通过飞书通知你。/)
    assert.match(dialog, /已选服务（2）/)
    assert.match(dialog, /移除 flux\.ai\.scheduler/)
    assert.doesNotMatch(dialog, /可分析|排队|预计|申请权限|disabled="">开始分析/)
  }
})

test('unapplied bulk text is kept across tabs and never submitted silently', () => {
  const before = read()
  assert.match(render({source:'bulk', value:' , ， '}), /disabled="">添加到已选/)
  for (const value of ['bad-id,flux.ai.nonexistent', 'flux.ai.gateway', 'flux.ai.delivery flux.ai.delivery']) {
    const selected = ['flux.ai.router']
    const html = render({source:'bulk', value, selected})
    assert.match(html, /disabled="">开始分析/)
    assert.doesNotMatch(html, /disabled="">添加到已选|无法识别|已分析|已合并|可分析|申请权限/)
    const elsewhere = render({source:'tree', value, selected})
    assert.match(elsewhere, /继续处理批量输入/)
    assert.match(elsewhere, /disabled="">开始分析/)
  }
  assert.deepEqual(read().batches, before.batches)
})

test('the shared picker preserves paste order, excludes middleware and only skips ready or active PSMs during preheat', () => {
  actions.startIntakeBatch(['flux.ai.worker'], [], 'prior', 'RD A')
  const before = read()
  const raw = 'flux.ai.gateway,flux.ai.worker flux.ai.router，flux.ai.delivery;flux.ai.delivery bad-id bad-id toutiao.redis.flux_gateway'
  const selected = ['flux.ai.router']
  const expected = { remaining: ['bad-id','toutiao.redis.flux_gateway'], duplicates: 3 }
  assert.deepEqual(addServiceInput(before,'business',selected,raw), {
    ...expected, added: ['flux.ai.gateway','flux.ai.worker','flux.ai.delivery'], skipped: []
  })
  assert.deepEqual(addServiceInput(before,'preheat',selected,raw), {
    ...expected, added: ['flux.ai.delivery'],
    skipped: [{psm:'flux.ai.gateway',reason:'可用'}, {psm:'flux.ai.worker',reason:'分析中'}]
  })
  assert.deepEqual(read().batches,before.batches)
})

test('only selected services show their own default configuration status when creating a business environment', () => {
  actions.startIntakeBatch(['flux.ai.worker'], [], 'pending', 'RD A')
  const state = read()
  const selected = ['flux.ai.gateway', 'flux.ai.worker', 'flux.ai.delivery', 'flux.ai.audit']
  const picker = renderToStaticMarkup(createElement(ServicePicker, { state, selected, mode:'business' }))
  const chosen = picker.slice(picker.indexOf('aria-label="已选服务"'))
  for (const [index, label] of ['可用', '分析中', '未分析', '分析失败'].entries()) {
    const psm = selected[index]
    assert.ok(chosen.slice(chosen.indexOf(psm), chosen.indexOf('移除 ' + psm)).includes(label), psm + ' · ' + label)
  }
  assert.doesNotMatch(chosen, /预热中|开始分析|立即接入/)
})

test('business environments offer a separate permission application without gating preheating', () => {
  const psm = 'flux.ai.scheduler'
  const business = () => renderToStaticMarkup(createElement(ServicePicker, {
    state:read(), selected:[psm], mode:'business'
  }))
  assert.match(business(), /申请权限/)
  assert.match(business(), /flux.ai.scheduler\?request=access" target="_blank"/)
  const id = actions.requestIntakeAccess(psm,true)
  assert.match(business(), /审批中/)
  assert.doesNotMatch(render({selected:[psm]}), /审批中|申请权限|disabled="">开始分析/)
  actions.reviewIntakeAccess(id,'approved')
  assert.doesNotMatch(business(), /审批中|申请权限/)
})

test('submit deduplicates the request, separates already analyzed and in-progress services, and retains bad entries', async () => {
  const { prepareBulkIntake } = await server.ssrLoadModule('/src/psmIntake.ts')
  actions.startIntakeBatch(['flux.ai.worker'], [], 'prior', 'RD A')
  const before = read()
  const value = 'flux.ai.delivery, flux.ai.delivery，flux.ai.gateway flux.ai.worker flux.ai.scheduler ' +
    'bad-id flux.ai.nonexistent toutiao.redis.flux_gateway'
  const result = prepareBulkIntake(before, value)
  assert.deepEqual(result.psms, ['flux.ai.delivery', 'flux.ai.scheduler'])
  assert.deepEqual(result.remaining, ['bad-id', 'flux.ai.nonexistent', 'toutiao.redis.flux_gateway'])
  assert.deepEqual(result.ready, ['flux.ai.gateway'])
  assert.deepEqual(result.processing, ['flux.ai.worker'])
  assert.equal(result.duplicates, 1)
  const none = prepareBulkIntake(before, 'flux.ai.gateway，bad-id flux.ai.worker')
  assert.deepEqual(none.psms, [])
  assert.deepEqual(none.ready, ['flux.ai.gateway'])
  assert.deepEqual(none.processing, ['flux.ai.worker'])
  assert.deepEqual(none.remaining, ['bad-id'])
  assert.deepEqual(read().batches, before.batches)
  const id = actions.startIntakeBatch(result.psms, [], 'mixed-input', 'RD A')
  assert.deepEqual(read().batches.find(b => b.id === id).items.map(i => i.psm), result.psms)
})

test('review keeps individual names in their group even with no analyzable services', async () => {
  const { prepareBulkIntake } = await server.ssrLoadModule('/src/psmIntake.ts')
  const state = read()
  const ready = ['flux.ai.gateway', 'flux.ai.delivery', 'flux.ai.lark_proxy', 'flux.ai.router', 'flux.ai.scheduler']
  const baseline = state.assets.find(a => a.psm === ready[0])
  state.assets = ready.map(psm => ({ ...baseline, psm }))
  const result = prepareBulkIntake(state, [...ready, '1212313', ready[0]].join('\n'))
  assert.deepEqual(result, { psms: [], ready, remaining: ['1212313'], processing: [], duplicates: 1 })
  assert.match(render({ mode: 'bulk', value: ', ; ，' }), /disabled="">开始分析/)
})

test('historical reviewed drafts keep unchecked services excluded for bulk and service tree import', () => {
  const common = { step: 1, selection: ['flux.ai.delivery'] }
  const bulk = render({ ...common, source: 'paste', value: 'flux.ai.delivery flux.ai.lark_proxy' })
  assert.match(bulk, /flux\.ai\.delivery/)
  assert.doesNotMatch(bulk, /flux\.ai\.lark_proxy|可分析/)
  const tree = render({ ...common, source: 'tree', node: 'all' })
  assert.match(tree, /服务树 \/ Flux/)
  assert.equal(tree.match(/checked=""/g)?.length, 1)
  assert.doesNotMatch(tree, /可分析/)
  assert.match(tree, /flux\.ai\.router/)
  assert.doesNotMatch(tree, /服务路由|任务调度|审计服务|可重试/)
})

test('the approval link selects only its own PSM and leaves the ordinary intake draft intact', () => {
  const psm = 'flux.ai.scheduler'
  const id = actions.requestIntakeAccess(psm)
  const draft = { mode: 'bulk', value: psm + ' flux.ai.worker', bulkSkipped: [psm] }
  assert.doesNotMatch(render(draft), /审批中|申请权限|flux\.ai\.scheduler/)
  actions.reviewIntakeAccess(id, 'approved')
  const state = read()
  const resume = state.intakeAccess.find(item => item.id === id)
  const html = renderToStaticMarkup(createElement(BatchCreate, { state, resume }))
  assert.match(html, /移除 flux\.ai\.scheduler/)
  assert.doesNotMatch(html, /flux\.ai\.worker/)
  assert.match(html, /完成后会通过飞书通知你。/)
  assert.match(render(), /flux\.ai\.worker/)
  assert.doesNotMatch(render(), /flux\.ai\.scheduler|可分析/)
  assert.deepEqual(read().batches, state.batches)
})

test('stale form submission cannot enqueue analyses under a newly active identity', () => {
  actions.setUser('RD B')
  const before = read()
  assert.throws(() => actions.startIntakeBatch(['flux.ai.worker'], [], 'stale', 'RD A'), /身份已切换/)
  assert.deepEqual(read().batches, before.batches)
  const id = actions.startIntakeBatch(['flux.ai.worker'], [], 'fresh', 'RD B')
  assert.equal(read().batches.find(b => b.id === id).owner, 'RD B')
})

const templateDialog = state => renderToStaticMarkup(createElement(TemplateCreate, { state }))

function templateDirectory(state) {
  return new Map(templateOptions(state).map(o => [o.psm, o]))
}

test('the initial template dialog offers three ways to add PSMs without preselecting the directory', () => {
  actions.startIntakeBatch(['flux.ai.worker'], [], 'pending', 'RD A')
  const dialog = templateDialog(read())
  assert.match(dialog, /搜索 PSM/)
  assert.match(dialog, /批量输入/)
  assert.match(dialog, /引用服务树/)
  assert.match(dialog, /创建业务环境/)
  assert.match(dialog, /已选服务/)
  assert.doesNotMatch(dialog, /按线上版本整体分析|环境 ID|搜索 PSM，或直接粘贴多个 PSM/)
  assert.match(dialog, /disabled="">创建环境/)
  assert.doesNotMatch(dialog, /开始分析|重新分析|业务 POC|<select|<table|type="checkbox"|role="listbox"|role="alert"|flux\.ai\./)
  const directory = templateDirectory(read())
  for (const psm of ['flux.ai.gateway', 'flux.ai.audit', 'flux.ai.worker', 'flux.ai.delivery']) assert.ok(directory.has(psm))
})

test('an empty workspace can define a template without starting an analysis', () => {
  const state = {...read(), assets:[], batches:[]}
  const fresh = templateDialog(state)
  assert.match(fresh, /环境名称/)
  assert.doesNotMatch(fresh, /环境 ID/)
  assert.match(fresh, /搜索 PSM/)
  assert.ok(templateDirectory(state).has('flux.ai.gateway'))
  assert.doesNotMatch(fresh, /暂无可用的 PSM|前往 PSM 环境资产|前往单 PSM 环境|开始分析/)
})

test('the searchable template directory includes registered services but excludes middleware', () => {
  const state = read()
  const gateway = state.assets.find(a => a.psm === 'flux.ai.gateway')
  const choices = n => templateDirectory({...state, batches:[], assets:Array.from({length:n}, (_,i) =>
    JSON.parse(JSON.stringify(gateway).replaceAll(gateway.psm, 'flux.ai.service_' + i)))})
  const large = choices(7)
  assert.ok(large.has('flux.ai.service_6'))
  assert.equal(large.size, choices(0).size + 7)
  for (const psm of ['toutiao.redis.flux_gateway','flux.ai.workspace_store','flux.ai.routing_config']) assert.ok(!large.has(psm))
})

test('template bulk import handles 12 services in paste order and keeps edited versions on repeated inputs', () => {
  const directory = templateDirectory(read())
  const example = [...directory.keys()].slice(0, 12)
  const initial = { [example[0]]: {mode:'branch',value:'feature/demo'} }
  const result = mergeTemplateServices(initial, splitPsmInput(example.join('，\r\n') + ';' + example[2] + ' ' + example[3]), directory)
  assert.deepEqual(Object.keys(result.services),example)
  assert.deepEqual(initial, { [example[0]]: {mode:'branch',value:'feature/demo'} })
  assert.deepEqual(result.services[example[0]], initial[example[0]])
  assert.ok(example.slice(1).every(psm => result.services[psm].mode === 'online'))
  assert.equal(result.added,11)
  assert.equal(result.duplicates,3)
  assert.deepEqual(result.remaining,[])
})

test('only unresolved template inputs need correction, preserving the rest and excluding dependencies', () => {
  const state = read()
  const dir = templateDirectory(state)
  const raw = 'flux.ai.worker；bad-id、flux.ai.scheduler\ttoutiao.redis.flux_gateway,bad-id __proto__'
  const { services, remaining } = mergeTemplateServices({},splitPsmInput(raw),dir)
  assert.deepEqual(Object.keys(services), ['flux.ai.worker','flux.ai.scheduler'])
  assert.deepEqual(remaining,['bad-id','toutiao.redis.flux_gateway','__proto__'])
  const actual = addServiceInput(state,'business',[],raw)
  assert.deepEqual(actual.added, Object.keys(services))
  assert.deepEqual(actual.remaining, remaining)
  assert.equal(actual.duplicates,1)
  assert.equal(mergeTemplateServices(services,['flux.ai.gateway'],dir).added,1)
})

test('a repeated service in a checked submission only starts one job, even without prior approval', () => {
  const psm = 'flux.ai.scheduler'
  const id = actions.startIntakeBatch([psm, psm], [], 'same-service', 'RD A')
  assert.deepEqual(read().batches.find(b => b.id === id).items.map(i => i.psm), [psm])
  assert.equal(read().intakeAccess?.length || 0, 0)
})

test('a stale selection cannot be silently shortened during submission', () => {
  actions.startIntakeBatch(['flux.ai.worker'], [], 'active', 'RD A')
  const before = read()
  assert.throws(() => actions.startIntakeBatch(['flux.ai.worker','flux.ai.delivery'], [], 'race', 'RD A'), /状态已变化/)
  assert.deepEqual(read().batches, before.batches)
})

test('a failed Bits analysis and its successful retry report the actual service and outcome', async () => {
  const { newSubmissionKey } = await server.ssrLoadModule('/src/psmIntake.ts')
  const psm = 'flux.ai.router'
  const run = () => actions.fastForwardBatch(actions.startIntakeBatch([psm], [], newSubmissionKey(), 'RD A'))
  run()
  assert.equal(read().notices[0].failed, true)
  assert.equal(read().notices[0].text, psm + ' 分析失败')
  run()
  assert.equal(read().notices[0].failed, undefined)
  assert.equal(read().notices[0].text, psm + ' 分析完成')
})

test('one multi-service analysis shows only product states and sends a single completion notice', async () => {
  const { newSubmissionKey } = await server.ssrLoadModule('/src/psmIntake.ts')
  const { BatchDetail } = await server.ssrLoadModule('/src/platform/BatchFlow.tsx')
  const names = ['flux.ai.delivery', 'flux.ai.scheduler', 'flux.ai.router', 'flux.ai.lark_proxy']
  const id = actions.startIntakeBatch(names, [], newSubmissionKey(), 'RD A')
  const notices = () => read().notices.filter(n => n.batchId === id)
  const detail = () => {
    const state = read()
    return renderToStaticMarkup(createElement(BatchDetail, {
      state, batch: state.batches.find(b => b.id === id),
    }))
  }
  const started = detail()
  assert.match(started, /4 个分析中/)
  assert.doesNotMatch(started, /检查基础运行条件|等待执行|排队中|分析服务依赖|预计/)
  assert.equal(notices().length, 0)
  actions.fastForwardBatch(id)
  actions.fastForwardBatch(id)
  const completed = detail()
  assert.match(completed, /3 个已完成 · 1 个失败/)
  assert.equal(notices().length, 1)
  assert.equal(notices()[0].text, '批量分析完成 · 3 个成功，1 个失败')
})

test('business and preheat share the empty picker without a dropdown or mixed paste field', () => {
  const state = read()
  for (const initial of [render(), templateDialog(state)]) {
    assert.match(initial, /选择 PSM/)
    assert.match(initial, /type="search"[^>]+aria-label="搜索 PSM"/)
    assert.match(initial, /已选服务（0）/)
    assert.match(initial, /批量输入/)
    assert.match(initial, /引用服务树/)
    assert.doesNotMatch(initial, /role="listbox"|返回|或直接粘贴/)
    assert.equal((initial.match(/role="tablist"/g) ?? []).length, 1)
    assert.equal((initial.match(/role="tab"/g) ?? []).length, 3)
    assert.match(initial, /aria-selected="true"[^>]*>搜索 PSM</)
  }
  const analysis = render({source:'bulk', value: ''})
  const template = renderToStaticMarkup(createElement(ServicePicker, {
    state, mode:'business', draft:{...emptyPicker, source:'bulk'}, selected:[],
  }))
  for (const group of [analysis, template]) {
    assert.match(group, /每行一个 PSM，也可用空格或逗号分隔/)
    assert.match(group, /填入 Flux 示例/)
    assert.match(group, /aria-selected="true"[^>]*>批量输入</)
    assert.doesNotMatch(group, /返回|批量添加 PSM/)
    assert.doesNotMatch(group, /可分析|无法识别|已分析|已合并/)
    assert.match(group, /disabled="">添加到已选/)
  }
  assert.match(analysis, /disabled="">开始分析/)
  assert.doesNotMatch(template, /开始分析|<dialog/)
})

test('service tree keeps the selected list and does not silently discard pending bulk input', () => {
  const state = read()
  const draft = {...emptyPicker, source:'tree', node:'runtime', value:'flux.ai.worker'}
  const selected = ['flux.ai.router']
  const tree = renderToStaticMarkup(createElement(ServicePicker, {
    state, draft, mode:'business', selected,
  }))
  for (const html of [tree, render({...draft,selected})]) {
    assert.match(html, /aria-selected="true"[^>]*>引用服务树</)
    assert.equal((html.match(/role="tab"/g) ?? []).length, 3)
    assert.match(html, /aria-label="flux.ai.router"[^>]*checked/)
    assert.match(html, /移除 flux.ai.router/)
    assert.match(html, /继续处理批量输入/)
    assert.doesNotMatch(html, /返回|<textarea/)
  }
  assert.doesNotMatch(tree, /<dialog/)
})
