import assert from 'node:assert/strict'
import { after, before, beforeEach, test } from 'node:test'
import { createServer } from 'vite'

const store = new Map()
const key = 'sandbox.studio.demo.v2'
const state = () => JSON.parse(store.get(key)).state
const task = id => state().tasks.find(t => t.id === id)
const text = turn => turn.parts.filter(part => part.kind === 'text').map(part => part.text).join('\n')
const notices = id => state().notices.filter(n => n.analysis?.taskId === id)
const request = psm => '请为 ' + psm + ' 准备独立验证环境。'
const begin = psm => actions.send(actions.newTask(), request(psm))

let server, actions, analysisHistory, linksForReply, replySuggestions, filesForTurn
before(async () => {
  Object.defineProperty(globalThis, 'localStorage', {
    configurable: true,
    value: {
      getItem: k => store.get(k) ?? null,
      setItem: (k, v) => store.set(k, v),
    },
  })
  server = await createServer({
    configFile: false, appType: 'custom', logLevel: 'error',
    server: { middlewareMode: true, hmr: false, watch: null },
    optimizeDeps: { noDiscovery: true },
  })
  ;({ actions } = await server.ssrLoadModule('/src/engine.ts'))
  ;({ analysisHistory } = await server.ssrLoadModule('/src/platform/psmAnalysis.ts'))
  ;({ linksForReply } = await server.ssrLoadModule('/src/chat/replyLinks.ts'))
  ;({ replySuggestions } = await server.ssrLoadModule('/src/chat/artifacts.ts'))
  ;({ filesForTurn } = await server.ssrLoadModule('/src/turnModel.ts'))
})
after(async () => {
  await server?.close()
  delete globalThis.localStorage
})
beforeEach(() => actions.reset())

test('first-use analysis provides a working receipt, handles independent requests and continues the original test in the background', async () => {
  const id = actions.newTask()
  actions.send(id, '修一下 flux.ai.gateway 和 flux.ai.delivery 保存失败后的重试逻辑，验证 IAM 超时场景。')
  const started = task(id)
  const [origin, receipt] = started.turns
  assert.equal(receipt.replyTo, origin.id)
  assert.match(text(receipt), /IAM 超时/)
  assert.match(text(receipt), /后台.*其他任务.*飞书通知/)
  assert.equal(started.sandbox, undefined)
  const [{ psm, batchId }] = started.coldStart.jobs
  assert.equal(psm, 'flux.ai.delivery')
  const target = 'assets/' + psm + '?attempt=' + batchId
  assert.deepEqual(linksForReply(started, receipt, state()).map(l => l.path), [target])
  assert.equal(analysisHistory(state(), state().assets.find(a => a.psm === psm))[0].id, batchId + '/' + psm + '/0')
  for (const message of replySuggestions(started, state())) actions.send(id, message)
  const responding = task(id)
  assert.equal(responding.queue?.length ?? 0, 0)
  assert.equal(responding.sandbox, undefined)
  const replies = responding.turns.filter(turn => turn.role === 'assistant')
  assert.equal(replies[1].links[0].path, target)
  assert.match(text(replies[1]), /分析服务依赖/)
  assert.match(text(replies[2]), /复现 IAM 超时/)
  assert.ok(filesForTurn(responding, replies[2], state()).some(file => file.path === 'preparation-plan.yaml'))
  const other = begin('flux.ai.gateway')
  actions.fastForward(other)
  assert.equal(task(other).status, 'completed')
  assert.equal(task(id).sandbox, undefined)
  const reloaded = await server.ssrLoadModule('/src/engine.ts?analysisReload')
  reloaded.actions.fastForwardBatch(batchId)
  assert.equal(notices(id).length, 1)
  assert.equal(notices(id)[0].analysis.failurePath, undefined)
  assert.match(notices(id)[0].text, /飞书通知（模拟）.*分析完成/)
  reloaded.actions.fastForward(id)
  const done = task(id)
  assert.equal(done.status, 'completed')
  assert.equal(done.turns.at(-1).replyTo, origin.id)
  assert.deepEqual(done.turns.slice(0, responding.turns.length), responding.turns)
  assert.ok(done.evidence.some(e => e.name === '依赖恢复后重试' && e.status === 'passed'))
  assert.equal(state().activeTaskId, other)
  assert.equal(notices(id).length, 1)
  const warm = begin(psm)
  assert.equal(task(warm).coldStart, undefined)
  actions.fastForward(warm)
  assert.equal(task(warm).status, 'completed')
  assert.equal(notices(warm).length, 0)
})

test('failed Router analysis links to the recorded error, and retry preserves the first attempt and resumes the original scope', () => {
  const psm = 'flux.ai.router'
  const id = begin(psm)
  const [{ batchId }] = task(id).coldStart.jobs
  actions.fastForward(id)
  const blocked = task(id)
  assert.equal(blocked.status, 'blocked')
  assert.equal(blocked.sandbox, undefined)
  const failure = notices(id)[0]
  const target = 'assets/' + psm + '?attempt=' + batchId
  assert.equal(failure.analysis.failurePath, target)
  assert.equal(failure.analysis.progress.phase, 'blocked')
  assert.match(failure.text, /分析失败/)
  assert.deepEqual(linksForReply(blocked, blocked.turns.at(-1), state()).map(link => link.path), [target])
  const history = () => analysisHistory(state(), state().assets.find(a => a.psm === psm))
  const failed = history().find(row => row.id === batchId + '/' + psm + '/0')
  assert.equal(failed.status, 'failed')
  assert.match(failed.error, /router_bootstrap/)
  assert.ok(text(blocked.turns.at(-1)).includes(failed.error))
  actions.send(id, replySuggestions(blocked, state())[0])
  actions.fastForward(id)
  const recovered = task(id)
  assert.equal(recovered.status, 'completed')
  assert.deepEqual(recovered.turns.slice(0, blocked.turns.length), blocked.turns)
  assert.deepEqual(recovered.sandbox.services.map(service => service.psm), [psm])
  assert.deepEqual(history().find(row => row.id === failed.id), failed)
  assert.equal(notices(id).length, 2)
  assert.equal(notices(id)[0].analysis.failurePath, undefined)
  assert.equal(notices(id)[0].analysis.progress.phase, 'ready')
})

test('two threads share active analysis but retain independent notifications, runs and access scopes', () => {
  const psm = 'flux.ai.worker'
  const first = begin(psm)
  const second = begin(psm)
  assert.deepEqual(task(second).coldStart.jobs, task(first).coldStart.jobs)
  assert.equal(state().batches.filter(b => b.items.some(i => i.psm === psm)).length, 1)
  actions.setUser('RD B')
  const third = begin(psm)
  const shared = task(third).turns.at(-1)
  const sharedPath = 'assets/' + psm + '?tab=analysis'
  assert.deepEqual(linksForReply(task(third), shared, state()).map(link => link.path), [sharedPath])
  assert.deepEqual(linksForReply(task(first), task(first).turns.at(-1), state()), [])
  const active = actions.newTask()
  for (const id of [first, second, third]) {
    actions.fastForward(id)
    assert.equal(notices(id).length, 1)
    assert.equal(task(id).status, 'completed')
    assert.equal(state().activeTaskId, active)
    assert.equal(state().user, 'RD B')
  }
  assert.equal(new Set([first, second, third].map(id => task(id).sandbox.id)).size, 3)
  assert.equal(linksForReply(task(third), shared, state())[0].path, sharedPath)
})

test('restricted services do not start unauthorized analysis or send false notifications', () => {
  const id = begin('flux.demo.restricted_api')
  assert.equal(task(id).status, 'blocked')
  assert.equal(task(id).coldStart, undefined)
  assert.equal(notices(id).length, 0)
  assert.ok(!state().batches.some(b => b.items.some(i => i.psm === 'flux.demo.restricted_api')))
})

test('a configuration read restriction alone does not block an authorized cold start', () => {
  const id = begin('flux.ai.scheduler')
  assert.deepEqual(task(id).coldStart?.jobs.map(job => job.psm), ['flux.ai.scheduler'])
  actions.fastForward(id)
  assert.equal(task(id).sandbox.services[0].psm, 'flux.ai.scheduler')
})

test('a copied team regression prompt prepares only missing services and launches the requested versions', async () => {
  const { templateDetailUsePrompt } = await server.ssrLoadModule('/src/templateSkillPrompts.ts')
  const id = actions.newTask()
  const template = 'flux_ai_baseline'
  const prompt = templateDetailUsePrompt(template)
  actions.send(id, prompt)
  const started = task(id)
  assert.deepEqual(started.coldStart?.jobs.map(job => job.psm), ['flux.ai.delivery', 'flux.ai.lark_proxy'])
  assert.equal(started.sandbox, undefined)
  assert.equal(started.turns.at(-1).links.length, 2)
  actions.fastForward(id)
  const done = task(id)
  assert.equal(done.status, 'completed', done.result)
  assert.equal(done.sandbox.templateRef.id, template)
  assert.deepEqual(done.sandbox.services.map(v => v.deployedVersion), ['1.0.4.473', '1.0.1.2691', '1.0.0.393'])
  assert.equal(notices(id).length, 1)
  assert.ok(done.evidence.some(e => e.name === '业务 API 验证' && e.status === 'skipped'))
  assert.equal(notices(id)[0].analysis.progress.phase, 'ready')
  const warm = actions.newTask()
  actions.send(warm, prompt)
  assert.equal(task(warm).coldStart, undefined)
})

test('retrying the mixed template resumes only the failed service, preserving its pinned commit', async () => {
  const { templateDetailUsePrompt } = await server.ssrLoadModule('/src/templateSkillPrompts.ts')
  const id = actions.newTask()
  actions.send(id, templateDetailUsePrompt('flux_version_mix'))
  actions.fastForward(id)
  assert.equal(task(id).status, 'blocked')
  assert.match(task(id).result, /router_bootstrap/)
  actions.send(id, '重试分析并继续原任务。')
  assert.deepEqual(task(id).coldStart?.jobs.map(job => job.psm), ['flux.ai.router'])
  actions.fastForward(id)
  assert.equal(task(id).status, 'completed', task(id).result)
  assert.equal(task(id).sandbox.templateRef.id, 'flux_version_mix')
  assert.deepEqual(task(id).sandbox.services.map(v => v.deployedVersion || v.code), ['1.0.4.473', '1.0.1.2691', '1.0.0.393', '37bb2ad'])
})

test('DevGround first run waits for consent, checks the original build and only fixes it with a separate confirmation', async () => {
  const { firstRunPrompt, confirmFirstRun, repairFirstRun } = await server.ssrLoadModule('/src/devGround.ts')
  assert.equal(firstRunPrompt,'请按照 https://sandbox-prd-demo.pages.dev/install.md 的指引配置 DevGround。')
  const id = actions.newTask(firstRunPrompt)
  const before = state().batches.length
  assert.equal(task(id).initialPrompt, firstRunPrompt)
  actions.send(id, firstRunPrompt)
  assert.equal(task(id).initialPrompt, undefined)
  assert.equal(state().batches.length, before)
  assert.match(text(task(id).turns.at(-1)), /flux.ai.delivery 需要先预热/)
  assert.equal(task(id).sandbox, undefined)
  assert.equal(replySuggestions(task(id), state())[0], confirmFirstRun)
  actions.send(id, confirmFirstRun)
  assert.deepEqual(task(id).coldStart.jobs.map(j => j.psm), ['flux.ai.delivery'])
  assert.ok(task(id).steps.every(s => !s.title.includes('修复')))
  actions.fastForward(id)
  const checked = task(id)
  const initial = checked.sandbox
  const issue = notices(id)[0]
  assert.equal(issue.analysis.progress.phase, 'issue')
  assert.equal(issue.analysis.progress.instanceId, initial.id)
  assert.deepEqual(initial.saveValidation.receipts.map(r => [r.http, r.rows]), [[500, 0], [200, 1], [200, 1]])
  assert.equal(initial.saveValidation.receipts[0].key, initial.saveValidation.receipts[1].key)
  assert.equal(checked.evidence[0].status, 'failed')
  assert.match(text(checked.turns.at(-1)), /代码未修改/)
  const file = filesForTurn(checked, checked.turns.at(-1), state()).find(f => f.path === 'reports/environment.md')
  assert.doesNotMatch(file.body, /已修复|改为返回/)
  assert.ok(replySuggestions(checked, state()).includes(repairFirstRun))
  actions.send(id, repairFirstRun)
  actions.fastForward(id)
  const fixed = task(id)
  assert.equal(fixed.sandbox.id, initial.id)
  assert.equal(fixed.evidence.filter(e => e.status === 'passed').length, 3)
  assert.deepEqual(fixed.sandbox.saveValidation.receipts.slice(-3).map(r => [r.http, r.rows]), [[503, 0], [200, 1], [200, 1]])
  assert.equal(state().batches.length, before + 1)
  assert.equal(notices(id).length, 1)
  assert.equal(notices(id)[0].id, issue.id)
  assert.equal(notices(id)[0].analysis.progress.phase, 'checked')
})

test('first run can be cancelled and the two copied cases land on different verification paths', async () => {
  const { firstRunPrompt, exampleCommand, retryExample, routingExample } = await server.ssrLoadModule('/src/devGround.ts')
  const id = actions.newTask()
  actions.send(id, firstRunPrompt)
  actions.send(id, '暂不验证。')
  assert.equal(task(id).pendingFirstRun, undefined)
  assert.equal(task(id).coldStart, undefined)
  assert.equal(task(id).sandbox, undefined)
  actions.send(id, exampleCommand(retryExample))
  actions.fastForward(id)
  assert.equal(task(id).branch, 'inspect-save')
  const route = actions.newTask()
  actions.send(route, exampleCommand(routingExample))
  actions.fastForward(route)
  assert.equal(task(route).repair.stage, 'needs-input')
  assert.ok(task(route).sandbox.mocks.some(m => m.includes('legacy-save-stub')))
  assert.equal(replySuggestions(task(route), state()).length, 2)
})
