import assert from 'node:assert/strict'
import { after, before, beforeEach, test } from 'node:test'
import { createServer } from 'vite'

const store = new Map()
let server, actions, skillPrompts, suggestions, filesForTurn
before(async () => {
  globalThis.localStorage = {
    getItem: (key) => store.get(key) ?? null,
    setItem: (k, v) => store.set(k, v),
  }
  server = await createServer({
    configFile: false,
    appType: 'custom',
    server: { middlewareMode: true, hmr: false, ws: false, watch: null },
    optimizeDeps: { noDiscovery: true },
    logLevel: 'error',
  })
  ;({ actions } = await server.ssrLoadModule('/src/engine.ts'))
  ;({ skillPrompts } = await server.ssrLoadModule('/src/skillEntry.ts'))
  ;({ replySuggestions: suggestions } = await server.ssrLoadModule(
    '/src/chat/artifacts.ts',
  ))
  ;({ filesForTurn } = await server.ssrLoadModule('/src/turnModel.ts'))
})
after(async () => {
  await server?.close()
  delete globalThis.localStorage
})
beforeEach(() => actions.reset())
const model = (id) => {
  const state = JSON.parse(store.get('sandbox.studio.demo.v1')).state
  const task = state.tasks.find((t) => t.id === id)
  return { state, task, choices: suggestions(task, state) }
}
const say = (id, msg) => {
  actions.send(id, msg)
  return model(id)
}
function pick(id, term) {
  const { choices } = model(id)
  const matched = choices.find((v) => term.test(v))
  assert.ok(
    matched,
    'No suggestion matching ' + term + ' in ' + choices.join(', '),
  )
  return say(id, matched)
}
const words = (turn) =>
  turn.parts
    .filter((p) => p.kind === 'text')
    .map((p) => p.text)
    .join('\n')

test('Bits copy actions send verification tasks without installers and preserve the selected scope', async () => {
  const { psmDetailUsePrompt } = await server.ssrLoadModule('/src/psmDetailPrompts.ts')
  const { templateDetailUsePrompt } = await server.ssrLoadModule('/src/templateSkillPrompts.ts')
  const psm = psmDetailUsePrompt('flux.ai.gateway')
  const regression = templateDetailUsePrompt('flux_gateway')
  for (const prompt of [skillPrompts.daily, psm, regression]) {
    assert.match(prompt, /Sandbox Skill.*当前分支的代码改动/)
    assert.match(prompt, /预期结果.*实际结果.*未验证/)
    assert.doesNotMatch(prompt, /安装|npm|agentbuddy|【/)
  }
  const home = say(actions.newTask(), skillPrompts.daily)
  assert.equal(home.task.skillIntake.mode, 'daily')
  assert.match(words(home.task.turns.at(-1)), /代码改动.*PSM.*预期结果/)
  assert.equal(home.task.sandbox, undefined)

  const service = actions.newTask()
  const requested = say(service, psm)
  assert.match(requested.task.intro, /flux\.ai\.gateway.*预期结果/)
  actions.fastForward(service)
  assert.equal(model(service).task.prompt, psm)
  assert.deepEqual(model(service).task.sandbox.services.map(s => s.psm), ['flux.ai.gateway'])

  const template = actions.newTask()
  assert.match(regression, /团队.*flux_gateway.*回归/)
  assert.match(say(template, regression).task.intro, /flux_gateway.*回归用例/)
  actions.fastForward(template)
  assert.equal(model(template).task.sandbox.templateRef.id, 'flux_gateway')
  assert.ok(model(template).task.evidence.some(e => e.name === '业务 API 验证' && e.status === 'skipped'))
  const missing = say(actions.newTask(), templateDetailUsePrompt('no_such_template'))
  assert.match(words(missing.task.turns.at(-1)), /no_such_template/)
  assert.equal(missing.task.sandbox, undefined)
})

test('a PSM verification can prepare a missing service, then a team regression runs on the selected template', async () => {
  const { psmDetailUsePrompt } = await server.ssrLoadModule('/src/psmDetailPrompts.ts')
  const { templateDetailUsePrompt } = await server.ssrLoadModule('/src/templateSkillPrompts.ts')
  const service = actions.newTask()
  say(service, psmDetailUsePrompt('flux.ai.delivery'))
  actions.fastForward(service)
  assert.deepEqual(model(service).task.sandbox.services.map(s => s.psm), ['flux.ai.delivery'])

  const regression = actions.newTask()
  say(regression, templateDetailUsePrompt('cache_lab'))
  actions.fastForward(regression)
  const original = model(regression).task.sandbox
  assert.equal(original.templateRef.id, 'cache_lab')
  const result = pick(regression, /正常保存/)
  assert.equal(result.task.sandbox.id, original.id)
  assert.ok(result.task.evidence.some(e => e.name === '正常保存 API' && e.status === 'passed'))
})

test('previous Bits prompts still work with their original installer and Windows line endings', async () => {
  const { skillInstallPrefix } = await server.ssrLoadModule('/src/templateSkillPrompts.ts')
  const previousHome = '请用 Sandbox Skill 为当前分支创建隔离的业务仿真环境。结合本次代码改动选择需要的 TCE 服务、中间件和版本。先与我确认验证目标和缺少的信息。准备测试数据，配置沙箱内的请求路由，验证主要流程和异常场景。完成后返回实例链接、预期结果、实际结果和未验证的内容。'
  assert.equal(say(actions.newTask(), previousHome).task.skillIntake.mode, 'daily')
  const prefix = skillInstallPrefix.replaceAll('\n', '\r\n')
  const service = actions.newTask()
  say(service, prefix + '使用 Sandbox Skill，为 flux.ai.gateway 创建 Sandbox。结合当前研发任务确定服务版本及所需依赖。如果信息不足，向我确认后再创建。完成后返回实例 ID、服务状态及实例详情链接。')
  actions.fastForward(service)
  assert.deepEqual(model(service).task.pinnedPsm, { psm: 'flux.ai.gateway', version: 'latest' })
  const template = actions.newTask()
  say(template, prefix + '使用 Sandbox Skill，基于环境模板 flux_gateway 创建 Sandbox。结合当前研发任务按需调整环境配置。完成后返回实例 ID、服务状态及实例详情链接。')
  actions.fastForward(template)
  assert.equal(model(template).task.sandbox.templateRef.id, 'flux_gateway')
})

test('copying first-time entry starts a short dialogue and only analyzes the named personal services', () => {
  const id = actions.newTask()
  const intro = say(id, skillPrompts.first)
  assert.equal(intro.task.status, 'idle')
  assert.equal(intro.task.sandbox, undefined)
  assert.equal(intro.choices.length, 2)
  assert.ok(!skillPrompts.first.includes('flux.'))
  const personal = pick(id, /自己的/)
  assert.equal(personal.task.status, 'idle')
  say(id, '暂时不要准备 flux.ai.gateway。')
  assert.equal(model(id).task.status, 'idle')
  say(id, '只准备 flux.ai.lark_proxy。')
  actions.fastForward(id)
  const { task } = model(id)
  assert.equal(task.status, 'completed')
  assert.deepEqual(
    task.sandbox.services.map((v) => v.psm),
    ['flux.ai.lark_proxy'],
  )
  assert.equal(words(task.turns[0]), skillPrompts.first)
  assert.ok(task.turns.length >= 8)
})
test('a POC can choose a subset and confirm once before a batch is created', () => {
  const id = actions.newTask()
  const original = say(id, skillPrompts.first)
  const role = pick(id, /团队/)
  assert.deepEqual(role.state.batches, original.state.batches)
  pick(id, /只接入/)
  actions.fastForward(id)
  const pending = model(id)
  assert.equal(pending.task.status, 'waiting')
  assert.equal(pending.task.batchId, undefined)
  pick(id, /确认范围/)
  actions.fastForward(id)
  const { task, state } = model(id)
  assert.equal(task.sandbox, undefined)
  assert.deepEqual(
    state.batches.find((b) => b.id === task.batchId).items.map((x) => x.psm),
    ['flux.ai.gateway', 'flux.ai.delivery'],
  )
  assert.ok(
    !task.steps.some((st) =>
      st.tools.some((tool) => tool.input === 'service-tree://flux/ai'),
    ),
  )
})
test('daily intake remembers a business assertion until service context arrives, then executes that assertion', () => {
  const id = actions.newTask()
  const entry = say(id, skillPrompts.daily)
  assert.equal(entry.task.status, 'idle')
  const request = pick(id, /正常保存/)
  assert.equal(request.task.sandbox, undefined)
  assert.match(words(request.task.turns.at(-1)), /还需要/)
  say(id, '使用模板 not_here。')
  assert.equal(model(id).task.status, 'idle')
  const resolved = pick(id, /flux.ai.gateway/)
  assert.equal(resolved.task.status, 'running')
  actions.fastForward(id)
  const { task, state } = model(id)
  assert.ok(
    task.evidence.some(
      (e) => e.name === '正常保存 API' && e.status === 'passed',
    ),
  )
  const report = filesForTurn(task, task.turns.at(-1), state).find(
    (f) => f.path === 'reports/environment.md',
  )
  assert.match(report.body, /saved=true/)
})
test('daily use checks the same active instance and never reuses a reclaimed instance as if it were ready', () => {
  const id = actions.startVariant('daily-success')
  actions.fastForward(id)
  const original = model(id).task
  const opened = say(id, skillPrompts.daily)
  assert.ok(words(opened.task.turns.at(-1)).includes(original.sandbox.lane))
  pick(id, /正常保存/)
  const task = model(id).task
  assert.equal(task.sandbox.id, original.sandbox.id)
  assert.deepEqual(task.turns.slice(0, original.turns.length), original.turns)
  assert.ok(task.evidence.some((e) => e.name === '正常保存 API'))
  actions.reclaim(id)
  const old = say(id, skillPrompts.daily)
  assert.match(words(old.task.turns.at(-1)), /已回收/)
  const fresh = say(id, '先检查服务是否就绪。')
  assert.equal(fresh.task.sandbox.status, 'reclaimed')
  assert.ok(!fresh.task.liveTurn)
  pick(id, /flux.ai.gateway/)
  actions.fastForward(id)
  assert.notEqual(model(id).task.sandbox.id, task.sandbox.id)
})
test('a legacy copied prompt still routes to the requested PSM', () => {
  const id = actions.newTask()
  say(
    id,
    '请使用 Sandbox Skill，为 flux.ai.delivery 准备独立验证环境。复用已检查的基础资产，核验实际运行版本和必要数据，完成后给我业务泳道。',
  )
  actions.fastForward(id)
  assert.deepEqual(
    model(id).task.sandbox.services.map((s) => s.psm),
    ['flux.ai.delivery'],
  )
})

test('running work receives the daily starter without guessing a new test; scope alone still needs a goal', () => {
  const id = actions.startCase(1)
  say(id, skillPrompts.daily)
  actions.fastForward(id)
  const { task } = model(id)
  assert.equal(task.status, 'completed')
  assert.ok(!task.evidence.some((e) => e.name === '正常保存 API'))
  assert.equal(task.skillIntake?.mode, 'daily')
  const blank = actions.newTask()
  say(blank, skillPrompts.daily)
  const scoped = say(blank, '服务是 flux.ai.gateway 和 flux.ai.delivery。')
  assert.equal(scoped.task.status, 'idle')
  assert.equal(scoped.task.sandbox, undefined)
  assert.match(words(scoped.task.turns.at(-1)), /怎样算通过/)
  const unknown = say(blank, '想测另一个业务接口。')
  assert.equal(unknown.task.status, 'idle')
  assert.match(words(unknown.task.turns.at(-1)), /测试输入/)
})

test('first-time intake accepts a valid new PSM', () => {
  const id = actions.newTask()
  say(id, skillPrompts.first)
  pick(id, /团队/)
  const psm = 'flux.demo.first_service'
  say(id, '要接入 ' + psm + '。')
  actions.fastForward(id)
  assert.deepEqual(model(id).task.targetPsms, [psm])
  assert.equal(model(id).task.status, 'waiting')
  pick(id, /确认范围/)
  actions.fastForward(id)
  assert.ok(
    model(id).state.assets.some((a) => a.psm === psm && a.status === 'ready'),
  )
  const second = actions.newTask()
  say(second, skillPrompts.first)
  pick(second, /自己的/)
  say(second, '需要准备 flux.demo.first_rd。')
  actions.fastForward(second)
  assert.deepEqual(
    model(second).task.sandbox.services.map((s) => s.psm),
    ['flux.demo.first_rd'],
  )
})

test('rejecting a template in a saved chat cannot silently run a check on the previous lane', () => {
  const id = actions.startVariant('daily-success')
  actions.fastForward(id)
  const original = model(id).task
  say(id, skillPrompts.daily)
  say(id, '使用模板 unavailable_demo，验证正常保存。')
  const pending = say(id, '先检查服务是否就绪。')
  assert.ok(pending.task.skillIntake)
  assert.deepEqual(pending.task.evidence, original.evidence)
  assert.match(words(pending.task.turns.at(-1)), /还需要/)
  assert.ok(pending.choices.some((v) => v.includes('flux.ai.gateway')))
})

test('daily use in an existing team intake reports pending confirmation and later offers its blocked permission path', () => {
  const id = actions.startCase(3)
  actions.fastForward(id)
  const before = say(id, skillPrompts.daily)
  assert.match(words(before.task.turns.at(-1)), /8 个候选.*确认/)
  assert.ok(before.choices.some((x) => x.includes('确认范围')))
  pick(id, /确认范围/)
  actions.fastForward(id)
  const after = say(id, skillPrompts.daily)
  const result = after.task.turns.at(-1)
  assert.match(words(result), /7\/8/)
  assert.match(words(result), /flux.ai.audit/)
  assert.doesNotMatch(words(result), /验证什么|测试哪个/)
  assert.ok(
    result.links.some((l) => l.path === 'records/' + after.task.batchId),
  )
  assert.ok(result.links.some((l) => l.path.startsWith('records/permission@')))
  const application = pick(id, /代为申请/)
  assert.equal(application.state.permissionRequests[0].psm, 'flux.ai.audit')
})

test('daily use of a team template reports the pending decision and links only the saved definition', () => {
  const id = actions.startVariant('poc-template')
  const waiting = say(id, skillPrompts.daily)
  const req = waiting.task.definitionRequest
  assert.equal(req.stage, 'review')
  assert.ok(!waiting.state.templates.some((tm) => tm.id === req.definition.id))
  const review = waiting.task.turns.at(-1)
  assert.match(words(review), /请确认是否保存/)
  assert.equal(review.links.length, 0)
  pick(id, /确认将模板/)
  const saved = say(id, skillPrompts.daily)
  const tm = saved.state.templates.find((item) => item.id === req.definition.id)
  assert.ok(!tm.checked && !tm.analysis)
  const report = saved.task.turns.at(-1)
  assert.ok(words(report).includes(tm.id))
  assert.equal(tm.version, undefined)
  assert.ok(report.links.some((link) => link.path === 'templates/' + tm.id))
  assert.doesNotMatch(words(report), /验证什么|组合检查已通过/)
})

test('a fresh POC can continue team work, inspect their templates, or switch to service verification', () => {
  actions.setUser('业务 POC')
  const id = actions.newTask()
  const opened = say(id, skillPrompts.daily)
  assert.ok(opened.choices.some((x) => x.includes('接入和模板')))
  assert.ok(opened.choices.some((x) => x.includes('验证一个服务')))
  const batch = pick(id, /接入和模板/)
  assert.equal(batch.task.sandbox, undefined)
  assert.match(words(batch.task.turns.at(-1)), /批次/)
  pick(id, /维护的模板/)
  assert.match(words(model(id).task.turns.at(-1)), /模板/)
  pick(id, /验证一个服务/)
  pick(id, /同一请求应该/)
  pick(id, /使用 flux.ai.gateway/)
  actions.fastForward(id)
  assert.ok(
    model(id).task.evidence.some(
      (e) => e.name === '正常保存 API' && e.status === 'passed',
    ),
  )
})

test('personal use requires permission while team preheating proceeds to confirmation', () => {
  const restricted = 'flux.ai.restricted_service'
  const id = actions.newTask()
  say(id, skillPrompts.first)
  const denied = say(id, '个人验证，使用 ' + restricted + ' 准备环境。')
  assert.match(words(denied.task.turns.at(-1)), /不能使用/)
  const request = actions.requestUseAccess(restricted)
  actions.reviewUseAccess(request, 'approved')
  say(id, '使用 ' + restricted + '，检查服务就绪。')
  actions.fastForward(id)
  assert.equal(model(id).task.sandbox.services[0].psm, restricted)

  actions.setUser('业务 POC')
  const poc = actions.newTask()
  say(poc, skillPrompts.first)
  say(poc, '团队接入 flux.ai.scheduler 和 flux.demo.restricted_api。')
  actions.fastForward(poc)
  const { task } = model(poc)
  assert.deepEqual(task.targetPsms, ['flux.ai.scheduler', 'flux.demo.restricted_api'])
  assert.doesNotMatch(words(task.turns.at(-1)), /申请 PSM 分析权限/)
  assert.equal(task.status, 'waiting')
  pick(poc, /确认范围/)
  actions.fastForward(poc)
  assert.ok(model(poc).state.assets.some(a => a.psm === 'flux.demo.restricted_api' && a.status === 'ready'))
  assert.equal(model(poc).task.sandbox, undefined)
})

test('a filled starter passes its target through intake without treating the boilerplate as a readiness goal', () => {
  const personal = actions.newTask()
  const filled = skillPrompts.first.replace('【业务场景或接口】', 'POST /v1/agents/save')
  assert.equal(say(personal, filled).task.skillIntake.goal, 'save')
  const daily = actions.startVariant('daily-success')
  actions.fastForward(daily)
  const original = model(daily).task.sandbox.id
  const result = say(daily, skillPrompts.daily + '重点验证正常保存只写入一条记录。')
  assert.equal(result.task.sandbox.id, original)
  assert.ok(result.task.evidence.some(e => e.name === '正常保存 API' && e.status === 'passed'))
})
