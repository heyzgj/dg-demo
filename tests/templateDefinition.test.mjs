import assert from 'node:assert/strict'
import { after, before, beforeEach, test } from 'node:test'
import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { createServer } from 'vite'

let server, actions, definition, getTurns
const storage = new Map()
const key = 'sandbox.studio.demo.v1'
const gateway = 'flux.ai.gateway'
const delivery = 'flux.ai.delivery'
const legacySandboxHeading = '使用 sandbox skill 创建沙箱，拉起以下指定版本的 TCE 服务：'
const legacyTemplateHeading = '使用 sandbox skill 创建一个可复用的业务模板，包含以下服务：'
const state = () => JSON.parse(storage.get(key)).state
const task = (id) => state().tasks.find((t) => t.id === id)
const tm = (id) => state().templates.find((t) => t.id === id)
const draft = (id = 'team_daily', visibility = 'Public') => ({
  id,
  visibility,
  name: 'Flux 日常研发环境',
  description: 'Flux 服务端 API 研发验证',
  refs: [{ psm: gateway, version: 'v1.4.2' }],
})
const confirm = (id, name) =>
  actions.send(id, '确认将模板 ' + name + ' 保存到平台。')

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
    logLevel: 'error',
    server: { middlewareMode: true, hmr: false, watch: null },
    optimizeDeps: { noDiscovery: true },
  })
  ;({ actions } = await server.ssrLoadModule('/src/engine.ts'))
  definition = await server.ssrLoadModule('/src/templateDefinition.ts')
  ;({ conversationTurns: getTurns } =
    await server.ssrLoadModule('/src/turnModel.ts'))
})
beforeEach(() => actions.reset())
after(async () => {
  await server?.close()
  delete globalThis.localStorage
})
function submit(d) {
  const id = actions.newTask()
  actions.send(id, definition.templateDefinitionPrompt(d))
  return id
}

test('public and personal copyable prompts explicitly name the scope and the version of every service', () => {
  const before = state()
  const d = draft('flux_ai')
  d.refs.push(
    { psm: delivery, version: 'v1.0.0' },
    { psm: 'flux.ai.lark_proxy', version: 'v1.2.0' },
  )
  const prompt = definition.templateDefinitionPrompt(d)
  assert.equal(
    prompt,
    [
      '使用 Sandbox Skill 创建环境模板：',
      '名称：Flux 日常研发环境',
      'Template ID：flux_ai',
      '用途：Flux 服务端 API 研发验证',
      '可见范围：公开',
      'PSM 及版本：',
      '- flux.ai.gateway @ v1.4.2',
      '- flux.ai.delivery @ v1.0.0',
      '- flux.ai.lark_proxy @ v1.2.0',
      '检查资产引用及权限，确认后将模板保存到平台。',
    ].join('\n'),
  )
  assert.deepEqual(definition.parseTemplateDefinition(prompt), d)
  d.refs[0].version = 'v1.4.1'
  d.visibility = 'Private'
  const personal = definition.templateDefinitionPrompt(d)
  assert.match(personal, /可见范围：仅自己/)
  assert.match(personal, /gateway @ v1.4.1/)
  assert.doesNotMatch(personal, /Latest|Public|Private/)
  assert.deepEqual(definition.parseTemplateDefinition(personal), d)
  assert.deepEqual(state(), before)
})

test('previously copied team and personal commands retain dynamic and fixed refs', () => {
  const d = draft('flux_ai')
  d.refs = [
    { psm: gateway, version: 'latest' },
    { psm: delivery, version: 'latest' },
  ]
  const old = [
    '使用 Sandbox Skill 创建团队环境模板：',
    '名称：' + d.name,
    'Template ID：' + d.id,
    '用途：' + d.description,
    '包含以下 PSM，使用 Latest 基准：',
    '- ' + gateway,
    '- ' + delivery,
    '检查资产引用及权限，确认后将模板保存到平台。',
  ].join('\n')
  assert.deepEqual(definition.parseTemplateDefinition(old), d)
  const mixed = old
    .replace('创建团队', '创建个人')
    .replace('使用 Latest 基准', '分别使用指定的基准')
    .replace('- ' + gateway, '- ' + gateway + ' @ v1.4.1')
    .replace('- ' + delivery, '- ' + delivery + ' @ Latest')
  d.visibility = 'Private'
  d.refs[0].version = 'v1.4.1'
  assert.deepEqual(definition.parseTemplateDefinition(mixed), d)
  assert.deepEqual(
    definition.parseTemplateDefinition(definition.templateDefinitionPrompt(d)),
    d,
  )
  const withObserved = definition.templateDefinitionPrompt(d, [
    { psm: delivery, version: 'v1.0.0' },
  ])
  assert.match(withObserved, /v1.0.0（随有效版本更新）/)
  assert.deepEqual(definition.parseTemplateDefinition(withObserved), d)
})

test('review requires the correct maintainer and a fresh affirmative turn; duplicate and cancelled saves create nothing', () => {
  const d = draft()
  const rd = submit(d)
  assert.equal(task(rd).definitionRequest.stage, 'blocked')
  assert.match(task(rd).result, /业务 POC 确认/)
  confirm(rd, d.id)
  assert.equal(tm(d.id), undefined)

  actions.setUser('业务 POC')
  const first = submit(d)
  const second = submit(d)
  assert.equal(task(first).definitionRequest.stage, 'review')
  assert.equal(tm(d.id), undefined)
  actions.send(first, '确认保存了吗？')
  assert.equal(tm(d.id), undefined)
  actions.send(first, '暂不保存模板。')
  confirm(first, d.id)
  assert.equal(tm(d.id), undefined)
  actions.send(first, '重新检查模板定义。')
  actions.setUser('RD B')
  assert.throws(() => confirm(first, d.id), /当前身份/)
  actions.setUser('业务 POC')
  confirm(first, d.id)
  assert.equal(tm(d.id).owner, '业务 POC')
  assert.equal(tm(d.id).checked, false)
  assert.equal(tm(d.id).analysis, undefined)
  assert.equal(task(first).sandbox, undefined)
  const turns = getTurns(task(first), state())
  assert.equal(turns.at(-1).replyTo, turns.at(-2).id)
  assert.match(turns.at(-1).parts[0].text, /使用 team_daily 准备验证环境/)
  assert.equal(tm(d.id).version, undefined)
  assert.equal(tm(d.id).config, undefined)
  assert.match(turns.at(-1).parts[0].text, /可见范围为「公开」/)
  assert.doesNotMatch(turns.at(-1).parts[0].text, /Latest|Public|Private/)
  assert.ok(turns.at(-1).links.some((l) => l.path === 'templates/' + d.id))
  confirm(second, d.id)
  assert.equal(task(second).definitionRequest.stage, 'blocked')
  assert.match(task(second).result, /已被占用/)
  confirm(first, d.id)
  assert.equal(state().templates.filter((t) => t.id === d.id).length, 1)
  assert.equal(tm(d.id).history.length, 1)
})

test('unknown snapshots, unknown services and duplicate references stay unsaved', () => {
  actions.setUser('业务 POC')
  for (const refs of [
    [{ psm: gateway, version: 'v123.0.0' }],
    [{ psm: 'red.team.unprepared', version: 'latest' }],
    [{ psm: 'flux.ai.workspace_store', version: 'latest' }],
    [
      { psm: gateway, version: 'latest' },
      { psm: gateway, version: 'v1.4.1' },
    ],
  ]) {
    const d = { ...draft(), refs }
    const id = submit(d)
    assert.equal(task(id).definitionRequest.stage, 'blocked')
    confirm(id, d.id)
    assert.equal(tm(d.id), undefined)
  }
})

test('creating an instance resolves Latest at creation and pins sources; an explicit historical version uses its own config and code', () => {
  actions.setUser('业务 POC')
  const latest = draft('latest_template')
  latest.refs[0].version = 'latest'
  confirm(submit(latest), latest.id)
  const fixed = draft('fixed_template')
  fixed.refs[0].version = 'v1.4.1'
  confirm(submit(fixed), fixed.id)
  const original = actions.useTemplate(latest.id)
  actions.fastForward(original)
  const before = task(original).sandbox
  assert.equal(before.services[0].version, 'v1.4.2')
  assert.equal(tm(latest.id).checked, false)
  assert.equal(tm(latest.id).usages[0].sandboxId, before.id)
  assert.equal(tm(fixed.id).checked, false)
  const fixedUse = actions.useTemplate(fixed.id)
  actions.fastForward(fixedUse)
  const selected = task(fixedUse).sandbox.baselines[0]
  assert.equal(selected.version, 'v1.4.1')
  assert.equal(selected.code, 'b5809d2')
  assert.equal(selected.config.health_timeout_ms, 1800)
  const future = actions.useTemplate(latest.id)
  const adjust = actions.modifyAsset(gateway)
  actions.fastForward(adjust)
  actions.send(adjust, '确认发布 flux.ai.gateway 的新基准。')
  const effective = state().assets.find((a) => a.psm === gateway).version
  assert.notEqual(effective, before.services[0].version)
  actions.fastForward(future)
  const after = task(future).sandbox
  assert.equal(after.baselines[0].version, effective)
  assert.equal(after.baselines[0].config.health_timeout_ms, 3500)
  assert.equal(
    task(original).sandbox.services[0].version,
    before.services[0].version,
  )
  assert.equal(
    task(fixedUse).sandbox.baselines[0].config.health_timeout_ms,
    1800,
  )
  assert.deepEqual(tm(latest.id).definition.refs, latest.refs)
  assert.equal(task(future).templateSnapshot.refs[0].version, effective)
  assert.equal(tm(latest.id).usages[0].refs[0].version, effective)
})

test('only a maintainer can save a template; explicitly private definitions retain their access scope', () => {
  const d = draft('private_daily', 'Private')
  const rejected = submit(d)
  confirm(rejected, d.id)
  assert.equal(tm(d.id), undefined)
  actions.setUser('业务 POC')
  const id = submit(d)
  confirm(id, d.id)
  assert.equal(tm(d.id).visibility, 'Private')
  actions.send(id, '使用模板 ' + d.id + ' 创建独立 Sandbox。')
  actions.fastForward(id)
  assert.equal(task(id).sandbox.templateRef.id, d.id)
  assert.equal(tm(d.id).usages[0].taskId, id)
  actions.setUser('RD B')
  assert.throws(() => actions.useTemplate(d.id), /无法使用/)
})

test('historical pin choices require a usable version and retain the original healthy release during refresh', () => {
  const choices = (actor) => definition.templateAssetChoices(state(), actor)
  const ids = () => choices().map((c) => c.psm)
  const restricted = 'flux.ai.restricted_service',
    router = 'flux.ai.router',
    proxy = 'flux.ai.lark_proxy'
  assert.ok(ids().includes(gateway))
  assert.ok(
    [
      restricted,
      delivery,
      router,
      proxy,
      'flux.ai.audit',
      'flux.ai.preview',
    ].every((p) => !ids().includes(p)),
  )
  const original = choices().find((c) => c.psm === gateway)
  assert.equal(original.currentVersion, 'v1.4.2')
  assert.deepEqual(original.versions, ['v1.4.2', 'v1.4.1'])
  actions.refreshAsset(gateway)
  assert.deepEqual(
    choices().find((c) => c.psm === gateway),
    original,
  )
  actions.setUser('RD B')
  const access = actions.requestUseAccess(restricted)
  actions.reviewUseAccess(access, 'approved')
  assert.ok(ids().includes(restricted))
  assert.ok(!choices('RD A').some((c) => c.psm === restricted))
  const batch = actions.startIntakeBatch(
    [delivery, proxy, router],
    [],
    'template-first-intake',
  )
  assert.ok(!ids().includes(delivery))
  actions.fastForwardBatch(batch)
  assert.ok([delivery, proxy].every((p) => ids().includes(p)))
  assert.ok(!ids().includes(router))
  assert.deepEqual(definition.availableAssetVersions(state(), router), [])
})

test('saving a new template rechecks a failed refresh even after review; a previously saved template can still launch its published baseline', () => {
  const audit = 'flux.ai.audit'
  actions.setUser('业务 POC')
  const intake = actions.startBatch([audit])
  actions.fastForwardBatch(intake)
  const access = actions.requestBatchPermission(intake, audit)
  actions.reviewBatchPermission(access, 'approved')
  actions.fastForwardBatch(intake)
  const use = actions.requestUseAccess(audit)
  actions.reviewUseAccess(use, 'approved')
  const choice = definition
    .templateAssetChoices(state())
    .find((c) => c.psm === audit)
  assert.ok(choice)
  const saved = {
    ...draft('before_failed_check'),
    refs: [{ psm: audit, version: 'latest' }],
  }
  const candidate = {
    ...draft('after_failed_check'),
    refs: [{ psm: audit, version: choice.currentVersion }],
  }
  confirm(submit(saved), saved.id)
  const review = submit(candidate)
  assert.equal(task(review).definitionRequest.stage, 'review')
  // Intake had approval for its own TCC request. A fresh check requires a new scope.
  const check = actions.refreshAsset(audit)
  actions.fastForwardBatch(check)
  assert.equal(
    state().batches.find((b) => b.id === check).items[0].status,
    'failed',
  )
  assert.deepEqual(definition.availableAssetVersions(state(), audit), [])
  assert.ok(
    !definition.templateAssetChoices(state()).some((c) => c.psm === audit),
  )
  confirm(review, candidate.id)
  assert.equal(task(review).definitionRequest.stage, 'blocked')
  assert.equal(tm(candidate.id), undefined)
  const environment = actions.useTemplate(saved.id)
  actions.fastForward(environment)
  assert.equal(
    task(environment).sandbox.services[0].version,
    choice.currentVersion,
  )
  assert.deepEqual(tm(saved.id).definition.refs, saved.refs)
})

test('fixed options come from distinct usable snapshots; incomplete current archives and missing heads do not admit a new definition', () => {
  const s = state(),
    asset = s.assets.find((a) => a.psm === gateway)
  const [current, old] = asset.versions
  asset.versions = [
    old,
    old,
    { ...old, version: 'v0.4.0', data: undefined },
    { ...old, psm: delivery, version: 'v0.3.0' },
    current,
  ]
  assert.deepEqual(definition.availableAssetVersions(s, gateway), [
    current.version,
    old.version,
  ])
  const fixed = {
    ...draft('old_fixed', 'Private'),
    refs: [{ psm: gateway, version: old.version }],
  }
  const bad = { ...fixed, refs: [{ psm: gateway, version: 'v0.4.0' }] }
  assert.equal(definition.reviewDefinition(s, bad, 'RD A').ok, false)
  asset.versions = [{ ...current, mocks: undefined }, old]
  assert.deepEqual(definition.availableAssetVersions(s, gateway), [])
  const historical = definition.resolveDefinition(s, fixed, 'RD A')
  assert.equal(historical.ok, true)
  assert.equal(historical.versions[0].code, old.code)
  asset.status = 'failed'
  asset.version = '—'
  assert.equal(definition.resolveDefinition(s, fixed, 'RD A').ok, true)
  assert.equal(definition.reviewDefinition(s, fixed, 'RD A').ok, false)
  assert.equal(
    definition.resolveDefinition(
      s,
      { ...fixed, refs: [{ psm: gateway, version: 'latest' }] },
      'RD A',
    ).ok,
    false,
  )
})

test('a verified fixed commit from an early saved template remains launchable without offering a phantom historical option to new templates', () => {
  const s = state()
  const asset = s.assets.find((a) => a.psm === gateway)
  const known = asset.versions.find((v) => v.version === 'v1.4.1')
  asset.version = 'v1.4.9'
  delete asset.versions
  const old = {
    ...draft('legacy_pin', 'Private'),
    refs: [{ psm: gateway, version: known.version }],
  }
  const template = {
    ...s.templates[0],
    id: old.id,
    definition: old,
    refs: [{ psm: gateway, version: known.version, code: known.code }],
  }
  s.templates.push(template)
  const resolved = definition.resolveDefinition(s, old, 'RD A')
  assert.ok(resolved.ok)
  assert.equal(resolved.versions[0].code, known.code)
  assert.deepEqual(definition.availableAssetVersions(s, gateway), [
    asset.version,
  ])
  assert.equal(
    definition.reviewDefinition(s, { ...old, id: 'new_pin' }, 'RD A').ok,
    false,
  )
})

test('versions chosen before a baseline update are preserved through paste, confirmation, and launch', () => {
  actions.setUser('业务 POC')
  const d = draft('pinned_copy')
  const prompt = definition.templateDefinitionPrompt(d)
  const before = actions.newTask()
  actions.send(before, prompt)
  assert.equal(task(before).definitionRequest.stage, 'review')
  const adjust = actions.modifyAsset(gateway)
  actions.fastForward(adjust)
  actions.send(adjust, '确认发布 flux.ai.gateway 的新基准。')
  const head = state().assets.find((a) => a.psm === gateway).version
  assert.notEqual(head, d.refs[0].version)
  confirm(before, d.id)
  assert.deepEqual(tm(d.id).definition.refs, d.refs)
  assert.equal(tm(d.id).refs[0].version, d.refs[0].version)
  assert.deepEqual(task(before).definitionRequest.definition.refs, d.refs)
  const run = actions.useTemplate(d.id)
  actions.fastForward(run)
  assert.equal(task(run).sandbox.services[0].version, 'v1.4.2')
  assert.ok(!task(before).result.includes(head))
})

test('incomplete structured instructions ask for scope or a specific version without publishing an earlier proposal', () => {
  actions.setUser('业务 POC')
  const d = draft('await_scope'),
    prompt = definition.templateDefinitionPrompt(d),
    id = submit(d)
  actions.send(id, prompt.replace('可见范围：公开', '可见范围：'))
  assert.match(task(id).turns.at(-1).parts[0].text, /公开.*仅自己/)
  confirm(id, d.id)
  assert.equal(tm(d.id), undefined)
  const other = actions.newTask()
  actions.send(other, prompt.replace(' @ v1.4.2', ''))
  assert.match(task(other).turns.at(-1).parts[0].text, /具体版本/)
  assert.equal(task(other).definitionRequest, undefined)
})

test('legacy dynamic Agent replies resolve visible versions and do not reveal inaccessible heads', async () => {
  actions.setUser('业务 POC')
  const d = draft('dynamic_reply')
  const legacy = [
    '使用 Sandbox Skill 创建团队环境模板：',
    '名称：示例',
    'Template ID：' + d.id,
    '包含以下 PSM，使用 Latest 基准：',
    '- ' + gateway,
  ].join('\n')
  const id = actions.newTask()
  actions.send(id, legacy)
  assert.match(task(id).result, /gateway` \| Latest/)
  confirm(id, d.id)
  assert.equal(tm(d.id).definition.refs[0].version, 'latest')
  const { templateMaintenancePrompt, templateDetailReply } =
    await server.ssrLoadModule('/src/chat/templateDetailReply.ts')
  actions.send(id, templateMaintenancePrompt(d.id))
  const text = task(id).turns.at(-1).parts[0].text
  assert.match(text, /v1.4.2（随有效版本更新）/)
  assert.doesNotMatch(text, /Latest|Public|Private/)
  const s = state(),
    template = s.templates.find((t) => t.id === d.id)
  template.definition.refs = [
    { psm: 'flux.ai.restricted_service', version: 'latest' },
  ]
  const blocked = templateDetailReply(
    s,
    task(id),
    templateMaintenancePrompt(d.id),
  )
  assert.match(blocked.text, /随有效版本更新/)
  assert.doesNotMatch(blocked.text, /v\d+\.\d+/)
})

test('Bits shows the saved PSM membership and the copied instruction selects that exact template in the Agent', async () => {
  const { templateServices } = await server.ssrLoadModule('/src/platform/templateReferences.ts')
  const { templateUsePrompt } = await server.ssrLoadModule('/src/templateSkillPrompts.ts')
  const template = tm('flux_gateway')
  const refs = [{ psm: gateway, version: 'v0.0.0' }, { psm: delivery, version: 'latest' }]
  const services = templateServices({ ...template, definition: { ...draft(), refs } })
  assert.deepEqual(services.map(ref => ref.psm), [gateway, delivery])
  assert.deepEqual(services.map(ref => ref.runtimeVersion), [undefined, undefined])
  const explicit = { psm: gateway, version: 'latest', runtimeVersion: '1.0.4.473' }
  assert.equal(templateServices({ ...template, definition: { ...draft(), refs: [explicit] } })[0].runtimeVersion, '1.0.4.473')
  assert.equal(templateServices({ ...template, definition: undefined, refs: [explicit] })[0].runtimeVersion, '1.0.4.473')
  assert.deepEqual(templateServices({ ...template, definition: undefined, checked: false, refs: [], analysis: {draft: {psms: [delivery]}} }), [{psm: delivery}])
  const id = actions.newTask()
  actions.send(id, templateUsePrompt(template.id))
  actions.fastForward(id)
  assert.equal(task(id).sandbox.templateRef.id, template.id)
})

test('template filters survive a round trip through the current PSM asset, including special characters', async () => {
  const { readTemplateView, templateTarget, templateAssetTarget } = await server.ssrLoadModule('/src/platform/templateView.ts')
  const initial = readTemplateView(new URLSearchParams())
  assert.equal(templateTarget('flux_gateway', initial), 'flux_gateway')
  const view = { ...initial, psmQuery: 'gateway&name=测试#1', instance: 'sbx-flux-a02' }
  const target = templateAssetTarget(gateway, 'flux_gateway', view)
  const [asset, query] = decodeURIComponent(encodeURIComponent(target)).split('?')
  assert.equal(asset, gateway)
  const params = new URLSearchParams(query)
  assert.equal(params.get('template'), 'flux_gateway')
  const returned = templateTarget(params.get('template'), readTemplateView(params))
  assert.deepEqual(readTemplateView(new URLSearchParams(returned.split('?')[1])), view)
})

test('natural requests preserve selected services, ask for missing scope, and accept historical versions before saving', () => {
  actions.setUser('业务 POC')
  const id = actions.newTask()
  actions.send(id, '把 Gateway 保存成 Flux 日常研发环境。')
  assert.match(task(id).turns.at(-1).parts[0].text, /公开.*仅自己/)
  actions.send(id, '团队公开使用。')
  assert.deepEqual(task(id).definitionRequest.definition.refs, [{psm:gateway, version:'latest'}])
  actions.send(id, 'Gateway 固定到 v1.4.1。')
  assert.match(task(id).result, /v1.4.1/)
  confirm(id, 'flux_ai')
  assert.deepEqual(tm('flux_ai').definition.refs, [{psm:gateway, version:'v1.4.1'}])
  assert.equal(tm('flux_ai').version, undefined)
  assert.equal(tm('flux_ai').config, undefined)
})

test('maintainer updates only the selected reference after confirmation; existing instances keep their original release', async () => {
  actions.setUser('业务 POC')
  const d = draft('edit_ref')
  confirm(submit(d),d.id)
  const run = actions.useTemplate(d.id)
  actions.fastForward(run)
  const id = actions.newTask()
  const {templateMaintenancePrompt} = await server.ssrLoadModule('/src/chat/templateDetailReply.ts')
  actions.send(id,templateMaintenancePrompt(d.id))
  actions.send(id,'Gateway 固定到 v1.4.1。')
  assert.deepEqual(tm(d.id).definition.refs,d.refs)
  confirm(id,d.id)
  assert.deepEqual(tm(d.id).definition.refs,[{psm:gateway,version:'v1.4.1'}])
  assert.equal(task(run).sandbox.services[0].version,'v1.4.2')
  assert.ok(tm(d.id).usages.some(u => u.sandboxId === task(run).sandbox.id))
  assert.equal(tm(d.id).version,undefined)
})

test('reloading an older pending route publication retires it while keeping instance evidence and past turns', () => {
  const id = actions.startVariant('template-api-repair')
  actions.fastForward(id)
  const snapshot = JSON.parse(storage.get(key))
  const t = snapshot.state.tasks.find(task => task.id === id)
  const before = structuredClone(t.turns)
  const tm = snapshot.state.templates.find(item => item.id === t.templateId)
  tm.version = 'v1.0.0'
  tm.config = '{"traffic":{"targets":[]}}'
  tm.repairCandidate = {taskId:id, baseVersion:tm.version, submittedAt:tm.updated}
  t.repair.stage = 'validating-template'
  t.status = 'running'
  t.sandbox.templateRef.version = tm.version
  snapshot.state.schemaVersion = 8
  snapshot.revision = 'legacy-' + id
  storage.set(key, JSON.stringify(snapshot))
  actions.refreshInstanceRecord()
  actions.fastForward(id)
  assert.equal(state().schemaVersion,13)
  assert.equal(task(id).repair.stage,'verified')
  assert.deepEqual(task(id).turns,before)
  const migrated = state().templates.find(item => item.id === tm.id)
  assert.equal(migrated.repairCandidate,undefined)
  assert.equal(migrated.config,undefined)
  assert.equal(migrated.version,undefined)
  assert.deepEqual(task(id).sandbox.templateRef,{id:tm.id})
  assert.equal(task(id).sandbox.saveRows.length,1)
})

test('the Agent saves the confirmed template without creating a trial instance or intake batch', () => {
  const d = { ...draft('team_demo'), refs: [{ psm: gateway, version: 'latest' }] }
  actions.setUser('业务 POC')
  const before = state()
  const id = submit(d)
  assert.equal(tm(d.id), undefined)
  confirm(id, d.id)
  assert.deepEqual(tm(d.id).definition, d)
  assert.equal(tm(d.id).analysis, undefined)
  assert.equal(task(id).sandbox, undefined)
  assert.deepEqual(state().batches, before.batches)
})

test('quick start prompts ask for missing context without starting a job', async () => {
  const {createSandboxExample, createTemplateExample} = await server.ssrLoadModule('/src/templateSkillPrompts.ts')
  for (const [user, prompt, question] of [
    ['RD A', createSandboxExample, /PSM/],
    ['业务 POC', createTemplateExample, /模板要包含哪些服务/],
  ]) {
    actions.setUser(user)
    const id = actions.newTask()
    actions.send(id, prompt)
    assert.match(task(id).messages.at(-1).text, question)
    assert.equal(task(id).sandbox, undefined)
    assert.equal(task(id).definitionRequest, undefined)
  }
})

test('a previously copied versioned prompt confirms membership and offers the saved template immediately', async () => {
  const { templateUsePrompt } = await server.ssrLoadModule('/src/templateSkillPrompts.ts')
  const { replySuggestions, filesForTask } = await server.ssrLoadModule('/src/chat/artifacts.ts')
  actions.setUser('业务 POC')
  const id = actions.newTask()
  const prompt = legacyTemplateHeading + '\n\n- flux.ai.gateway：SCM 版本 1.0.4.473\n- flux.ai.preview：SCM 版本 1.0.1.12'
  actions.send(id, prompt)
  assert.match(task(id).messages.at(-1).text, /使用哪个模板 ID/)
  actions.send(id, 'flux_sandbox')
  const request = task(id).definitionRequest
  assert.equal(request.stage, 'review')
  assert.match(request.message, /flux\.ai\.gateway/)
  assert.match(request.message, /SCM 版本 1\.0\.4\.473/)
  assert.doesNotMatch(request.message, /可见范围|仅自己|公开|Latest|基准引用/)
  assert.equal(tm('flux_sandbox'), undefined)
  const confirmPrompt = replySuggestions(task(id), state()).find(text => text.includes('确认将模板'))
  actions.send(id, confirmPrompt)
  assert.equal(task(id).definitionRequest.stage, 'saved')
  assert.doesNotMatch(task(id).result, /可见范围|仅自己|公开|Latest/)
  assert.deepEqual(replySuggestions(task(id), state()), [templateUsePrompt('flux_sandbox')])
  const report = filesForTask(task(id), state()).find(file => file.path === 'reports/template-definition.md')
  assert.match(report.body, /flux\.ai\.gateway/)
  assert.doesNotMatch(report.body, /可见范围|仅自己|公开|Latest|基准引用/)
  actions.send(id, templateUsePrompt('flux_sandbox'))
  actions.fastForward(id)
  assert.equal(task(id).sandbox.templateRef.id, 'flux_sandbox')
  assert.equal(task(id).sandbox.services[0].deployedVersion, '1.0.4.473')
})

test('previously copied examples keep the service selections when their PSMs are missing', async () => {
  for (const prompt of [
    legacySandboxHeading + '\n\n- sandbox.demo.api：SCM 版本 1.0.0.1\n- sandbox.demo.engine：分支 feat/demo',
    legacyTemplateHeading + '\n\n- sandbox.demo.api：SCM Online Latest\n- sandbox.demo.engine：分支 feat/demo 的最新版本',
  ]) {
    const id = actions.newTask()
    actions.send(id, prompt)
    const reply = task(id).messages.at(-1).text
    assert.match(reply, /当前工作空间找不到/)
    for (const line of prompt.split('\n').filter(line => line.startsWith('- '))) {
      const [psm, selector] = line.slice(2).split('：')
      assert.ok(reply.includes(psm) && reply.includes(selector))
    }
    assert.equal(task(id).sandbox, undefined)
    assert.equal(task(id).definitionRequest, undefined)
  }
})

test('versioned Sandbox creation requires a recorded service build and preserves it through replay', async () => {
  for (const version of ['分支 feat/demo', 'SCM 版本 v1.4.2']) {
    const id = actions.newTask()
    actions.send(id, legacySandboxHeading + '\n\n- flux.ai.gateway：' + version)
    assert.ok(task(id).messages.at(-1).text.includes(version))
    assert.equal(task(id).sandbox, undefined)
  }
  for (const expected of ['1.0.4.473', '1.0.4.16']) {
    const id = actions.newTask()
    actions.send(id, legacySandboxHeading + '\n\n- flux.ai.gateway：SCM 版本 ' + expected)
    actions.fastForward(id)
    assert.equal(task(id).sandbox.services[0].deployedVersion, expected)
    const replay = actions.replay(id)
    actions.fastForward(replay)
    assert.equal(task(replay).sandbox.services[0].deployedVersion, expected)
  }
})

test('unknown expected branches can be saved but cannot silently deploy another package', async () => {
  const {templateUsePrompt} = await server.ssrLoadModule('/src/templateSkillPrompts.ts')
  actions.setUser('业务 POC')
  const id = actions.newTask()
  actions.send(id, legacyTemplateHeading + '\n\n- flux.ai.gateway：分支 feat/demo 的最新版本')
  actions.send(id, 'flux_branch')
  confirm(id, 'flux_branch')
  assert.equal(tm('flux_branch').definition.refs[0].runtimeVersion, '分支 feat/demo 的最新版本')
  actions.send(id, templateUsePrompt('flux_branch'))
  actions.fastForward(id)
  assert.equal(task(id).sandbox, undefined)
  assert.match(task(id).result, /feat\/demo 的最新版本/)
})

test('the recorded Flux AI template resolves each demo selector to the original service build', async () => {
  const {templateUsePrompt} = await server.ssrLoadModule('/src/templateSkillPrompts.ts')
  const intake = actions.startIntakeBatch([delivery, 'flux.ai.lark_proxy'], [], 'seed-template-handoff')
  actions.fastForwardBatch(intake)
  const id = actions.newTask()
  actions.send(id, templateUsePrompt('flux_ai_baseline'))
  actions.fastForward(id)
  assert.deepEqual(task(id).sandbox.services.map(s => [s.psm, s.deployedVersion]), [
    [gateway, '1.0.4.473'], [delivery, '1.0.1.2691'], ['flux.ai.lark_proxy', '1.0.0.393'],
  ])
  assert.deepEqual(tm('flux_ai_baseline').definition.refs.map(ref => ref.runtimeVersion),
    ['SCM Online Latest', 'feat/demo', 'feat/demo · 最新版本'])
})

test('a Bits template handoff opens a catalog template for another RD while respecting the PSM checks', async () => {
  const { templateUsePrompt } = await server.ssrLoadModule('/src/templateSkillPrompts.ts')
  actions.setUser('RD B')
  const intake = actions.startIntakeBatch([delivery], [], 'bits-template-use')
  actions.fastForwardBatch(intake)
  const id = actions.newTask()
  actions.send(id, templateUsePrompt('cache_lab'))
  actions.fastForward(id)
  assert.equal(task(id).sandbox.templateRef.id, 'cache_lab')
  const saved = JSON.parse(storage.get(key))
  const template = saved.state.templates.find(t => t.id === 'cache_lab')
  const deniedPsm = 'flux.ai.restricted_service'
  template.definition.refs = [{psm:deniedPsm,version:'latest'}]
  template.refs = [{psm:deniedPsm,version:'latest',code:''}]
  saved.revision = 'blocked-psm-' + id
  storage.set(key, JSON.stringify(saved))
  actions.refreshInstanceRecord()
  const denied = actions.newTask()
  actions.send(denied, templateUsePrompt('cache_lab'))
  actions.fastForward(denied)
  assert.equal(task(denied).sandbox, undefined)
  assert.match(task(denied).result, /权限/)
})

test('the mixed-version template uses its three SCM bindings and its pinned Router commit', async () => {
  const {templateUsePrompt} = await server.ssrLoadModule('/src/templateSkillPrompts.ts')
  const psms = [gateway, delivery, 'flux.ai.lark_proxy', 'flux.ai.router']
  const {refs} = tm('flux_version_mix').definition
  assert.deepEqual(refs.map(r => r.serviceVersion.rule.kind), ['online', 'branch', 'fixed', 'fixed'])
  const intake = actions.startIntakeBatch(psms.slice(1), [], 'version-showcase')
  actions.fastForwardBatch(intake)
  actions.retryBatch(intake, 'flux.ai.router')
  actions.fastForwardBatch(intake)
  const id = actions.newTask()
  actions.send(id, templateUsePrompt('flux_version_mix'))
  actions.fastForward(id)
  assert.ok(task(id).sandbox, task(id).result)
  assert.deepEqual(task(id).sandbox.services.map(s => s.deployedVersion || s.code),
    ['1.0.4.473', '1.0.1.2691', '1.0.0.393', '37bb2ad'])
})

test('Bits saves a reusable team template with explicit online, branch and pinned commit rules', async () => {
  const { templateDetailUsePrompt } = await server.ssrLoadModule('/src/templateSkillPrompts.ts')
  const proxy = 'flux.ai.lark_proxy'
  actions.setUser('业务 POC')
  actions.fastForwardBatch(actions.startIntakeBatch([delivery, proxy], [], 'bits-template-intake'))
  const before = state()
  const id = actions.createBitsTemplate({
    id: '  flux_regression  ', name: '  Flux 回归验证  ',
    services: {
      [gateway]: { mode: 'online', value: '' },
      [delivery]: { mode: 'branch', value: 'feat/demo' },
      [proxy]: { mode: 'commit', value: 'bf13d04' },
    },
  })
  assert.equal(id, 'flux_regression')
  const saved = tm(id)
  assert.equal(saved.name, 'Flux 回归验证')
  assert.equal(saved.owner, '业务 POC')
  assert.equal(saved.visibility, 'Public')
  assert.deepEqual(saved.definition.refs.map(r => r.serviceVersion), [
    { rule: { kind: 'online' }, resolved: { scmVersion: '1.0.4.473' } },
    { rule: { kind: 'branch', name: 'feat/demo' }, resolved: { scmVersion: '1.0.1.2691' } },
    { rule: { kind: 'fixed' }, resolved: { commitSha: 'bf13d04' } },
  ])
  assert.deepEqual(state().templates.slice(1), before.templates)
  assert.deepEqual(state().batches, before.batches)
  assert.deepEqual(state().tasks, before.tasks)
  actions.setUser('RD A')
  const run = actions.newTask()
  actions.send(run, templateDetailUsePrompt(id))
  actions.fastForward(run)
  assert.equal(task(run).sandbox.templateRef.id, id)
  assert.deepEqual(task(run).sandbox.services.map(v => [v.psm, v.deployedVersion]), [
    [gateway, '1.0.4.473'], [delivery, '1.0.1.2691'], [proxy, '1.0.0.393'],
  ])
})

test('Bits validates the creator, availability, version and unique ID at save time without changing history', () => {
  const input = { id: 'smoke', name: '回归测试', services: { [gateway]: { mode: 'online', value: '' } } }
  assert.throws(() => actions.createBitsTemplate(input, 'RD B'), /身份已切换/)
  const before = state()
  const save = patch => actions.createBitsTemplate({ ...input, ...patch })
  const setRule = (mode, value) => save({ services: { [gateway]: { mode, value } } })
  assert.throws(() => save({ id: 'bad id' }), /模板 ID/)
  assert.throws(() => save({ id: 'flux_gateway' }), /占用/)
  assert.throws(() => save({ name: ' ' }), /模板名称/)
  assert.throws(() => save({ services: {} }), /至少选择/)
  assert.throws(() => save({ services: { 'flux.ai.unknown': { mode: 'online', value: '' } } }), /不可用/)
  assert.throws(() => setRule('branch', ' '), /分支名称/)
  assert.throws(() => setRule('scm', '9.9.9.9'), /固定版本/)
  assert.throws(() => setRule('commit', 'deadbeef'), /固定版本/)
  assert.deepEqual(state(), before)
  setRule('scm', '1.0.4.16')
  assert.equal(tm(input.id).owner, 'RD A')
  assert.equal(state().user, 'RD A')
  assert.equal(tm(input.id).definition.refs[0].version, 'v1.4.1')
  assert.equal(tm(input.id).definition.refs[0].serviceVersion.resolved.scmVersion, '1.0.4.16')
  assert.throws(() => save({}), /占用/)
  const run = actions.useTemplate(input.id)
  actions.fastForward(run)
  assert.equal(task(run).sandbox.services[0].deployedVersion, '1.0.4.16')
})

test('Bits preserves an unresolved branch verbatim without borrowing a PSM or historical instance version', () => {
  actions.setUser('业务 POC')
  const branch = 'feature/unpublished/very-long-branch-name-for-verification'
  const id = actions.createBitsTemplate({
    name: '分支验证', id: 'branch_test', services: { [gateway]: { mode: 'branch', value: branch } },
  })
  assert.deepEqual(tm(id).definition.refs[0].serviceVersion, { rule: { kind: 'branch', name: branch } })
  const run = actions.useTemplate(id)
  actions.fastForward(run)
  assert.equal(task(run).sandbox, undefined)
  assert.ok(task(run).result.includes(branch))
})

test('Bits keeps old Delivery builds as fixed choices without resolving stale online or branch mappings', async () => {
  const { templateOptions, templateFromInput } = await server.ssrLoadModule('/src/templateCreation.ts')
  actions.fastForwardBatch(actions.startIntakeBatch([delivery], [], 'delivery-versions'))
  const options = () => templateOptions(state()).find(o => o.psm === delivery)
  const original = options()
  assert.equal(original.online, '1.0.1.2691')
  assert.ok(original.branches.includes('feat/demo'))

  actions.fastForwardBatch(actions.replayDeliveryRelease(true))
  const current = state()
  const updated = options()
  assert.equal(updated.online, undefined)
  assert.deepEqual(updated.branches, [])
  assert.deepEqual(updated.scm, ['1.0.1.2692', original.online])
  const ref = (mode, value = '') => templateFromInput(current, {
    id: 'delivery_updated', name: 'Delivery', services: { [delivery]: { mode, value } },
  }).refs[0]
  assert.deepEqual(ref('online').serviceVersion, { rule: { kind: 'online' } })
  assert.deepEqual(ref('branch', 'feat/demo').serviceVersion, { rule: { kind: 'branch', name: 'feat/demo' } })
  assert.equal(ref('scm', original.online).version, original.builds[0].version)
})

test('Bits excludes placeholder commits and malformed SCM values from fixed choices and rejects manual pins', async () => {
  const { templateOptions, templateFromInput } = await server.ssrLoadModule('/src/templateCreation.ts')
  const worker = 'flux.ai.worker'
  actions.fastForwardBatch(actions.startIntakeBatch([worker], [], 'worker-versions'))
  const current = state()
  const asset = current.assets.find(a => a.psm === worker)
  const snapshot = asset.versions.find(v => v.version === asset.version)
  snapshot.runtimeVersion = 'SCM Online Latest'
  const option = templateOptions(current).find(o => o.psm === worker)
  assert.equal(option.online, undefined)
  assert.deepEqual(option.commit, [])
  assert.deepEqual(option.scm, [])
  const pin = (mode, value) => templateFromInput(current, {
    id: 'worker_pin', name: 'Worker', services: { [worker]: { mode, value } },
  })
  assert.throws(() => pin('commit', snapshot.code), /固定版本/)
  assert.throws(() => pin('scm', snapshot.runtimeVersion), /固定版本/)
})

const online = { mode: 'online', value: '' }
const create = (id, services) => actions.createBitsTemplate({ id, name: '模板 ' + id, services })

test('Bits preanalysis queues only missing services and emits one completion notice per batch', () => {
  const working = 'flux.ai.indexer'
  const pending = actions.startIntakeBatch([working], [], 'in-progress')
  const fresh = ['flux.ai.worker', 'flux.ai.renderer', 'flux.ai.scheduler']
  const id = create('prepare', Object.fromEntries([gateway, working, ...fresh].map(psm => [psm, online])))
  const before = state()
  assert.equal(actions.preanalyzeBitsTemplate(id, 'RD B'), 0)
  assert.equal(actions.preanalyzeBitsTemplate(id, before.user), fresh.length)
  const batch = state().batches[0]
  assert.match(batch.intakeKey, /^bits-intake:/)
  assert.equal(batch.trigger, 'scan')
  assert.equal(batch.status, 'running')
  assert.deepEqual(batch.items.map(i => i.psm), fresh)
  assert.equal(batch.items.filter(i => i.status === 'queued').length, 1)
  assert.deepEqual(state().notices, before.notices)
  assert.equal(actions.preanalyzeBitsTemplate(id, before.user), 0)
  const other = create('also_needed', { [fresh[0]]: online })
  assert.equal(actions.preanalyzeBitsTemplate(other, before.user), 0)
  actions.fastForwardBatch(batch.id)
  const after = state()
  assert.equal(after.batches.length, before.batches.length + 1)
  assert.deepEqual(after.batches.slice(1), before.batches)
  assert.equal(after.batches.find(b => b.id === pending).status, 'running')
  assert.deepEqual(after.batches[0].items.map(i => i.status), ['saved', 'saved', 'saved'])
  assert.equal(after.notices.filter(n => n.batchId === batch.id).length, 1)
  assert.deepEqual(after.tasks, before.tasks)
  assert.deepEqual(after.intakeAccess, before.intakeAccess)
  assert.deepEqual(after.useAccess, before.useAccess)
  assert.deepEqual(after.assets.find(a => a.psm === gateway), before.assets.find(a => a.psm === gateway))
  assert.equal(actions.preanalyzeBitsTemplate(other, before.user), 0)
})

test('preanalysis never substitutes a default build for unknown branches or archived pins', () => {
  const id = create('version_prep', {
    [gateway]: { mode: 'scm', value: '1.0.4.16' },
    [delivery]: { mode: 'branch', value: 'feat/demo' },
    'flux.ai.worker': { mode: 'branch', value: 'unknown/branch' },
  })
  const saved = tm(id)
  assert.equal(actions.preanalyzeBitsTemplate(id, state().user), 1)
  const batch = state().batches[0]
  assert.deepEqual(batch.items.map(i => i.psm), [delivery])
  actions.fastForwardBatch(batch.id)
  assert.deepEqual(tm(id), saved)
  assert.equal(state().assets.some(a => a.psm === 'flux.ai.worker'), false)
})

test('preanalysis failures keep the saved template and do not restart on duplicate callbacks', () => {
  const id = create('prep_failure', { 'flux.ai.router': online, 'flux.ai.worker': online })
  const saved = tm(id)
  assert.equal(actions.preanalyzeBitsTemplate(id, saved.owner), 2)
  const batch = state().batches[0]
  actions.fastForwardBatch(batch.id)
  assert.deepEqual(state().batches[0].items.map(i => i.status), ['failed', 'saved'])
  const notices = state().notices.filter(n => n.batchId === batch.id)
  assert.equal(notices.length, 1)
  assert.equal(notices[0].failed, true)
  assert.equal(actions.preanalyzeBitsTemplate(id, saved.owner), 0)
  assert.deepEqual(tm(id), saved)
})

test('launch during template preanalysis joins the existing job and still verifies permissions', () => {
  const id = create('start_early', { 'flux.ai.worker': online })
  assert.equal(actions.preanalyzeBitsTemplate(id, state().user), 1)
  const before = state().batches
  const run = actions.useTemplate(id)
  assert.deepEqual(task(run).coldStart.jobs, [{ psm: 'flux.ai.worker', batchId: before[0].id }])
  assert.deepEqual(state().batches, before)
  actions.fastForward(run)
  assert.equal(task(run).status, 'completed', task(run).result)
  assert.equal(task(run).sandbox.templateRef.id, id)
  const restricted = create('restricted_prep', { 'flux.ai.restricted': online })
  assert.equal(actions.preanalyzeBitsTemplate(restricted, state().user), 1)
  actions.fastForwardBatch(state().batches[0].id)
  const blocked = task(actions.useTemplate(restricted))
  assert.equal(blocked.status, 'blocked')
  assert.equal(blocked.sandbox, undefined)
})

test('submit returns the existing template for ID and configuration conflicts and accepts a corrected draft', async () => {
  const { TemplateConflict } = await server.ssrLoadModule('/src/templateCreation.ts')
  const before = state()
  const conflict = kind => error => {
    assert.ok(error instanceof TemplateConflict)
    assert.equal(error.kind, kind)
    assert.equal(error.templateId, 'flux_gateway')
    assert.equal(error.templateName, 'Gateway 基础验证')
    return true
  }
  assert.throws(() => create('flux_gateway', { [gateway]: online }), conflict('id'))
  assert.throws(() => create('new_gateway', { [gateway]: { mode: 'scm', value: '1.0.4.473' } }), conflict('configuration'))
  assert.deepEqual(state(), before)
  assert.equal(create('new_gateway', { [gateway]: online }), 'new_gateway')
})

test('a directory-only service is saved as a selector, then prepared once on first use', async () => {
  const { templateDetailUsePrompt } = await server.ssrLoadModule('/src/templateSkillPrompts.ts')
  const { TemplateDetail } = await server.ssrLoadModule('/src/platform/TemplateDetail.tsx')
  const worker = 'flux.ai.worker'
  const before = state()
  const id = create('on_demand', { [gateway]: online, [worker]: online })
  const render = () => renderToStaticMarkup(createElement(TemplateDetail, {
    template: tm(id), view: { psmQuery: '' },
    hasAsset: psm => state().assets.some(asset => asset.psm === psm),
  }))
  const savedDetail = render()
  assert.match(savedDetail, />flux\.ai\.gateway<\/a>/)
  assert.match(savedDetail, /<td>flux\.ai\.worker<\/td>/)
  assert.deepEqual(state().assets, before.assets)
  assert.deepEqual(state().batches, before.batches)
  assert.deepEqual(state().tasks, before.tasks)
  assert.deepEqual(tm(id).refs.map(({psm}) => psm), [gateway, worker])
  assert.deepEqual(tm(id).definition.refs[1].serviceVersion, { rule: { kind: 'online' } })
  const run = actions.newTask()
  actions.send(run, templateDetailUsePrompt(id))
  assert.deepEqual(task(run).coldStart?.jobs.map(job => job.psm), [worker])
  actions.fastForward(run)
  assert.equal(task(run).status, 'completed', task(run).result)
  assert.deepEqual(task(run).sandbox.services.map(service => service.psm), [gateway, worker])
  assert.match(render(), />flux\.ai\.worker<\/a>/)
  const warm = actions.useTemplate(id)
  assert.equal(task(warm).coldStart, undefined)
  actions.fastForward(warm)
  assert.equal(task(warm).status, 'completed', task(warm).result)
})

test('a failed or restricted PSM can be saved, but launching checks every permission before starting analysis', () => {
  const before = state()
  const id = create('needs_use', { [delivery]: online, 'flux.ai.audit': online })
  const run = actions.useTemplate(id)
  assert.equal(task(run).status, 'blocked')
  assert.match(task(run).result, /flux\.ai\.audit.*使用权限/)
  assert.equal(task(run).sandbox, undefined)
  assert.equal(task(run).coldStart, undefined)
  assert.deepEqual(state().assets, before.assets)
  assert.deepEqual(state().batches, before.batches)
})

test('configuration identity ignores name, owner and ordering but distinguishes selectors and their exact arguments', () => {
  const branch = value => ({ mode: 'branch', value })
  create('first', { [gateway]: online, [delivery]: branch('feat/demo') })
  actions.setUser('RD B')
  const before = state()
  assert.throws(() => create('duplicate', { [delivery]: branch('feat/demo'), [gateway]: online }), /模板 first.*相同/)
  assert.throws(() => create('duplicate_seed', { [gateway]: { mode: 'scm', value: '1.0.4.473' } }), /Gateway 基础验证/)
  assert.deepEqual(state(), before)
  create('another_branch', { [delivery]: branch('feat/Demo'), [gateway]: online })
  create('same_package', { [gateway]: online, [delivery]: online })
  create('same_service', { [gateway]: online })
  create('different_build', { [gateway]: { mode: 'scm', value: '1.0.4.16' } })
  const refs = tm('first').definition.refs
  refs[0].serviceVersion.resolved = { scmVersion: '2.0.0.1' }
  assert.equal(definition.matchingTemplate(state().templates, refs).id, 'first')
  assert.equal(definition.matchingTemplate(state().templates, refs, 'first'), undefined)
  const mixed = tm('flux_version_mix').definition.refs
  mixed.at(-1).serviceVersion.resolved.commitSha = '37BB2AD'
  assert.equal(definition.matchingTemplate(state().templates, mixed).id, 'flux_version_mix')
  mixed.at(-1).serviceVersion.resolved.commitSha = 'ba5e456'
  assert.equal(definition.matchingTemplate(state().templates, mixed), undefined)
})

test('the agent rejects an existing fixed definition and rechecks after a concurrent Bits save', () => {
  actions.setUser('业务 POC')
  const blocked = actions.newTask()
  actions.send(blocked, legacyTemplateHeading + '\n\n- flux.ai.gateway：SCM 版本 1.0.4.473')
  actions.send(blocked, 'duplicate_agent')
  assert.equal(task(blocked).definitionRequest.stage, 'blocked')
  assert.match(task(blocked).result, /Gateway 基础验证/)
  assert.ok(getTurns(task(blocked), state()).at(-1).links.some(link => link.path === 'templates/flux_gateway'))
  assert.equal(tm('duplicate_agent'), undefined)
  const parent = actions.newTask()
  actions.send(parent, legacyTemplateHeading + '\n\n- flux.ai.worker：SCM Online Latest')
  actions.send(parent, 'pending_agent')
  assert.equal(task(parent).definitionRequest.stage, 'review')
  create('created_earlier', { 'flux.ai.worker': online })
  confirm(parent, 'pending_agent')
  assert.equal(task(parent).definitionRequest.stage, 'blocked')
  assert.match(task(parent).result, /created_earlier/)
  assert.ok(getTurns(task(parent), state()).at(-1).links.some(link => link.path === 'templates/created_earlier'))
  assert.equal(tm('pending_agent'), undefined)
})

test('launching the saved template directly also prepares missing services without requiring raw config access', () => {
  const psm = 'flux.ai.scheduler'
  const id = create('direct', { [psm]: online })
  const run = actions.useTemplate(id)
  assert.deepEqual(task(run).coldStart?.jobs.map(job => job.psm), [psm])
  actions.fastForward(run)
  assert.equal(task(run).status, 'completed', task(run).result)
  assert.equal(task(run).sandbox.templateRef.id, id)
})
