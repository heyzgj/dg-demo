import assert from 'node:assert/strict'
import { after, before, beforeEach, test } from 'node:test'
import { createServer } from 'vite'

const storageKey = 'sandbox.studio.demo.v1'
const storage = new Map()
let server, actions, conversationTurns, filesForTurn, workspaceFiles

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
    server: { middlewareMode: true, hmr: false, watch: null },
    optimizeDeps: { noDiscovery: true },
    logLevel: 'error',
  })
  ;({ actions } = await server.ssrLoadModule('/src/engine.ts'))
  ;({ conversationTurns, filesForTurn, workspaceFiles } =
    await server.ssrLoadModule('/src/turnModel.ts'))
})

after(async () => {
  await server?.close()
  delete globalThis.localStorage
})
beforeEach(() => actions.reset())

function readChat(id) {
  const { state } = JSON.parse(storage.get(storageKey))
  const task = state.tasks.find((t) => t.id === (id ?? state.activeTaskId))
  assert.ok(task)
  return { state, task, turns: conversationTurns(task, state) }
}

function text(turn) {
  return turn.parts
    .filter((p) => p.kind === 'text')
    .map((p) => p.text)
    .join('\n')
}

function send(id, prompt) {
  const before = readChat(id)
  assert.equal(
    actions.send(id, prompt),
    id,
    'a follow-up should keep its chat identity',
  )
  const after = readChat(id)
  assert.equal(after.state.activeTaskId, id)
  const [user, assistant] = after.turns.slice(before.turns.length)
  assert.equal(user?.role, 'user')
  assert.equal(text(user), prompt)
  assert.equal(assistant?.role, 'assistant')
  assert.equal(assistant.replyTo, user.id)
  return after
}

const confirmation = '确认范围，提交批量分析。'
const missing = '哪些 PSM 还没完成接入？'
const onboarding = 'reports/psm-onboarding.md'
function fileInReply(chat, turn, path) {
  return filesForTurn(chat.task, turn, chat.state).find(
    (file) => file.path === path,
  )?.body
}

test('confirming POC intake puts completion and its report after the confirmation', () => {
  const id = actions.startCase(3)
  actions.fastForward(id)
  const waiting = readChat(id)
  const candidates = fileInReply(waiting, waiting.turns.at(-1), onboarding)
  assert.equal(waiting.task.status, 'waiting')

  send(id, confirmation)
  actions.fastForward(id)
  const finished = readChat(id)
  assert.equal(finished.task.status, 'completed')
  assert.deepEqual(finished.turns.slice(0, waiting.turns.length), waiting.turns)
  assert.match(text(finished.turns.at(-1)), /7 个|7 项|7\s*\/\s*8/)
  assert.equal(
    fileInReply(finished, finished.turns[waiting.turns.length - 1], onboarding),
    candidates,
  )
  assert.ok(fileInReply(finished, finished.turns.at(-1), onboarding))
})

test('repeated queries append distinct turns and a template follow-up retains the complete intake', () => {
  const id = actions.startCase(3)
  actions.fastForward(id)
  send(id, confirmation)
  actions.fastForward(id)
  const first = send(id, missing)
  const second = send(id, missing)
  assert.deepEqual(second.turns.slice(0, first.turns.length), first.turns)
  assert.equal(
    second.turns.filter((t) => t.role === 'user' && text(t) === missing).length,
    2,
  )
  assert.equal(new Set(second.turns.map((t) => t.id)).size, second.turns.length)
  send(id, '把 Gateway、Delivery 和 Lark Proxy 保存成 Flux 日常研发环境，团队以后直接用这个。')
  actions.fastForward(id)
  const template = readChat(id)
  assert.deepEqual(template.turns.slice(0, second.turns.length), second.turns)
  assert.match(text(template.turns.at(-1)), /模板|组合/)
  assert.ok(
    workspaceFiles(template.task, template.state).some(
      (file) => file.path === onboarding,
    ),
    'the intake report should still appear in this chat’s file tree',
  )
})

test('rechecking a blocked service on the original instance preserves the earlier not-ready report', async () => {
  const id = actions.startVariant('startup-blocked')
  actions.fastForward(id)
  const blocked = readChat(id)
  const oldReply = blocked.turns.at(-1)
  const report = fileInReply(blocked, oldReply, 'reports/environment.md')
  assert.match(report, /not-ready/)
  const { replySuggestions } = await server.ssrLoadModule('/src/chat/artifacts.ts')
  const recheck = '重新检查当前实例的服务状态。'
  const suggestions = replySuggestions(blocked.task, blocked.state)
  assert.ok(suggestions.includes(recheck))
  assert.equal(suggestions.length, 1)
  send(id, recover)
  actions.fastForward(id)
  assert.equal(readChat(id).task.sandbox.readiness, 'not-ready', 'a user message cannot release the platform rule')
  probeAt(id, 'delivery')
  assert.equal(readChat(id).task.sandbox.services.filter(svc => svc.ready).length, 2)
  probeAt(id, 'gateway')
  const ready = readChat(id)
  assert.equal(ready.task.sandbox.id, blocked.task.sandbox.id)
  assert.equal(ready.task.sandbox.readiness, 'ready')
  assert.deepEqual(ready.turns.slice(0, blocked.turns.length), blocked.turns)
  assert.equal(
    fileInReply(
      ready,
      ready.turns[blocked.turns.length - 1],
      'reports/environment.md',
    ),
    report,
  )
  assert.notEqual(
    fileInReply(ready, ready.turns.at(-1), 'reports/environment.md'),
    report,
  )
})

test('clarification in an empty chat survives starting a run and switching between tasks', () => {
  const id = actions.newTask()
  const hello = send(id, '你好')
  send(id, '请为 flux.ai.gateway 准备独立验证环境。')
  actions.fastForward(id)
  actions.newTask()
  actions.selectTask(id)
  const run = readChat()
  assert.deepEqual(run.turns.slice(0, hello.turns.length), hello.turns)
  assert.equal(run.task.id, id)
  assert.ok(run.task.sandbox)
})

test('upgrades an older POC chat whose confirmation was stored as an unnumbered message', async () => {
  const id = actions.startCase(3)
  actions.fastForward(id)
  actions.confirmBatch(id)
  actions.fastForward(id)
  const { state, task } = readChat(id)
  // This is the message order persisted by the previous release. The final result
  // lived on the task itself, with no stored reply between the two user prompts.
  delete task.turns
  delete task.liveTurn
  task.messages = [
    { role: 'user', text: confirmation },
    { role: 'user', text: missing },
    { role: 'assistant', text: 'flux.ai.audit 缺少 TCC 配置读取权限。' },
  ]
  const { initializeTurns } = await server.ssrLoadModule('/src/turnModel.ts')
  initializeTurns(task, state)
  const turns = conversationTurns(task, state)
  assert.deepEqual(
    turns.map((t) => t.role),
    ['user', 'assistant', 'user', 'assistant', 'user', 'assistant'],
  )
  assert.match(text(turns[1]), /确认/)
  assert.equal(text(turns[2]), confirmation)
  assert.match(text(turns[3]), /7 个|7 项|7\s*\/\s*8/)
  assert.equal(text(turns[4]), missing)
  assert.match(text(turns[5]), /权限/)
  const ids = turns.map((t) => t.id)
  initializeTurns(task, state)
  assert.deepEqual(
    conversationTurns(task, state).map((t) => t.id),
    ids,
  )
})

test('a second confirmation during an ongoing intake is acknowledged without submitting another batch', () => {
  const id = actions.startCase(3)
  actions.fastForward(id)
  const first = send(id, confirmation)
  const batchId = first.task.batchId
  const count = first.state.batches.length
  assert.ok(batchId)
  actions.send(id, confirmation)
  const during = readChat(id)
  assert.equal(
    during.turns.filter(
      (turn) => turn.role === 'user' && text(turn) === confirmation,
    ).length,
    2,
  )
  actions.fastForward(id)
  const done = readChat(id)
  assert.equal(done.state.activeTaskId, id)
  assert.equal(done.state.batches.length, count)
  assert.equal(done.task.batchId, batchId)
  const users = done.turns.filter(
    (turn) => turn.role === 'user' && text(turn) === confirmation,
  )
  for (const user of users)
    assert.ok(
      done.turns.some(
        (turn) => turn.role === 'assistant' && turn.replyTo === user.id,
      ),
    )
})

test('template confirmation after a question saves a receipt on that turn and preserves the review snapshot', () => {
  const id = actions.startVariant('poc-template')
  const review = readChat(id)
  const proposal = review.task.definitionRequest.definition
  const path = 'reports/template-definition.md'
  const reviewTurn = review.turns.at(-1)
  const firstReport = fileInReply(review, reviewTurn, path)
  assert.match(firstReport, /待确认保存/)
  const inquiry = send(id, '本次实际检查了什么？')
  assert.equal(inquiry.task.definitionRequest.stage, 'review')
  const saved = send(id, '确认将模板 ' + proposal.id + ' 保存到平台。')
  assert.deepEqual(saved.turns.slice(0, inquiry.turns.length), inquiry.turns)
  const receipt = saved.turns.at(-1)
  assert.match(text(receipt), /已保存/)
  assert.equal(receipt.replyTo, saved.turns.at(-2).id)
  assert.ok(receipt.links.some((link) => link.path === 'templates/' + proposal.id))
  assert.match(fileInReply(saved, receipt, path), /已保存/)
  assert.equal(fileInReply(saved, reviewTurn, path), firstReport)
  assert.equal(saved.state.templates.find((tm) => tm.id === proposal.id).checked, false)
})

test('parallel runs isolate task files and reclaiming one leaves its archive and siblings available', async () => {
  const {
    taskDirectory,
    runDirectory,
    workspacePrompt,
    reclaimPrompt,
    reclamationPath,
  } = await server.ssrLoadModule('/src/taskWorkspace.ts')
  const id = actions.startCase(8)
  const group = readChat(id).task.parallelGroup
  const siblings = () =>
    readChat(id).state.tasks.filter((t) => t.parallelGroup === group)
  for (const task of siblings()) actions.fastForward(task.id)
  const original = siblings()
  assert.equal(original.length, 3)
  for (const key of [
    runDirectory,
    (t) => t.sandbox.id,
    (t) => t.sandbox.lane,
    (t) => t.sandbox.db,
  ]) {
    assert.equal(new Set(original.map(key)).size, 3)
  }
  assert.deepEqual(original.find(t => t.branch === 'mysql').sandbox.isolatedRuntime.sampleRows, {'schema-check': {retry_count: 1}})
  assert.deepEqual(original.find(t => t.branch === 'redis').sandbox.isolatedRuntime.cache, {})
  assert.deepEqual(original.find(t => t.branch === 'iam').sandbox.isolatedRuntime.iam, {mockHits: 1, downstreamCalls: 0})
  assert.ok(original.every(t => t.sandbox.serviceLogs.some(log => log.id.startsWith(t.sandbox.id + '-check-'))))
  const ownFiles = (target) => {
    const { state, task } = readChat(target)
    return workspaceFiles(task, state)
  }
  for (const t of original) {
    assert.equal(
      ownFiles(t.id).some((f) => f.path.endsWith('/schema-change.sql')),
      t.branch === 'mysql',
    )
    assert.equal(
      ownFiles(t.id).some((f) => f.path.endsWith('/cache-fixture.json')),
      t.branch === 'redis',
    )
    assert.equal(
      ownFiles(t.id).some(
        (f) =>
          f.path.includes('/mock/') && f.body.includes('iam.authorize → error'),
      ),
      t.branch === 'iam',
    )
  }
  const initial = readChat(id)
  const report = fileInReply(
    initial,
    initial.turns.at(-1),
    'reports/environment.md',
  )
  const locations = send(id, workspacePrompt)
  for (const t of original)
    assert.ok(text(locations.turns.at(-1)).includes(runDirectory(t)))
  const hypothetical = send(id, '如果销毁 Sandbox，文件怎么处理？')
  assert.equal(hypothetical.task.sandbox.status, 'running')
  assert.match(text(hypothetical.turns.at(-1)), /未导出/)
  const closed = send(id, reclaimPrompt)
  assert.equal(closed.task.sandbox.status, 'reclaimed')
  const receipt = JSON.parse(
    fileInReply(closed, closed.turns.at(-1), reclamationPath),
  )
  assert.equal(receipt.sandbox_id, initial.task.sandbox.id)
  assert.equal(receipt.task_directory, taskDirectory(initial.task))
  assert.equal(receipt.runtime_available, false)
  assert.ok(receipt.reclaimed_at)
  assert.ok(
    ownFiles(id)
      .find((f) => f.path.endsWith('/schema-change.sql'))
      .body.includes('ADD retry_count'),
  )
  assert.match(
    ownFiles(id).find((f) => f.path === 'reports/environment.md').body,
    /已回收/,
  )
  assert.equal(
    fileInReply(closed, initial.turns.at(-1), 'reports/environment.md'),
    report,
  )
  const repeated = send(id, '请销毁当前实例。')
  assert.equal(repeated.task.sandbox.reclaimedAt, receipt.reclaimed_at)
  for (const peer of original.filter((t) => t.id !== id))
    assert.deepEqual(readChat(peer.id).task, peer)
})

const auditPsm = 'flux.ai.audit'
function completePocIntake() {
  const id = actions.startCase(3)
  actions.fastForward(id)
  actions.confirmBatch(id)
  actions.fastForward(id)
  return readChat(id)
}
test('delegated TCC application survives reload and automatically retries only its service in the original chat', async () => {
  const initial = completePocIntake()
  const id = initial.task.id,
    batchId = initial.task.batchId
  const permission = 'records/permission@' + batchId + '@' + auditPsm
  const result = initial.turns.at(-1)
  assert.match(text(result), /代.*申请/)
  assert.ok(result.links.some((link) => link.path === permission))
  assert.ok(
    fileInReply(initial, result, onboarding).includes(
      '](#/bits/' + permission + ')',
    ),
  )
  const incomplete = send(id, missing).turns.at(-1)
  assert.ok(incomplete.links.some((link) => link.path === permission))
  send(id, '不要帮我申请，我想先了解申请过程。')
  assert.equal(readChat(id).state.permissionRequests.length, 0)

  const apply = '帮我代为申请 flux.ai.audit 的 TCC 读取权限。'
  const submitted = send(id, apply)
  const request = submitted.state.permissionRequests[0]
  assert.equal(request.status, 'pending')
  assert.equal(request.source, 'agent')
  assert.equal(request.turnId, submitted.turns.at(-2).id)
  assert.match(text(submitted.turns.at(-1)), /等待审批/)
  assert.ok(
    submitted.turns.at(-1).links.some((link) => link.path === permission),
  )
  send(id, apply)
  assert.equal(actions.requestBatchPermission(batchId, auditPsm), request.id)
  const inquiry = send(id, '查看 flux.ai.audit 的权限申请进度。')
  assert.equal(inquiry.state.permissionRequests.length, 1)
  assert.match(text(inquiry.turns.at(-1)), /等待审批/)

  const other = actions.newTask()
  const { actions: reopened } = await server.ssrLoadModule(
    '/src/engine.ts?reopen-permission',
  )
  reopened.reviewBatchPermission(request.id, 'approved')
  reopened.reviewBatchPermission(request.id, 'approved')
  assert.equal(readChat(id).state.permissionRequests[0].retryStatus, 'running')
  reopened.fastForwardBatch(batchId)
  const done = readChat(id)
  const batch = done.state.batches.find((b) => b.id === batchId)
  assert.deepEqual(
    batch.items
      .filter((item) => item.retries)
      .map((item) => [item.psm, item.retries]),
    [[auditPsm, 1]],
  )
  assert.equal(done.state.activeTaskId, other)
  assert.equal(done.state.permissionRequests[0].retryStatus, 'succeeded')
  assert.equal(done.turns.at(-1).replyTo, request.turnId)
  assert.match(text(done.turns.at(-1)), /8\/8/)
  const { groupReplyLinks, linksForReply } = await server.ssrLoadModule('/src/chat/replyLinks.ts')
  const receiptLinks = groupReplyLinks(linksForReply(done.task, done.turns.at(-1), done.state))
  assert.ok(receiptLinks.main.some(link => link.path === 'assets/' + auditPsm + '?attempt=' + batchId))
  assert.ok(!receiptLinks.more.some(link => link.path.startsWith('assets/flux.ai.delivery')))
  assert.match(
    fileInReply(done, done.turns.at(-1), onboarding),
    /flux.ai.audit \| 已保存资产/,
  )
  assert.match(
    fileInReply(done, result, onboarding),
    /flux.ai.audit \| 接入受阻/,
  )
  assert.deepEqual(done.turns.slice(0, inquiry.turns.length), inquiry.turns)
})

test('manual application can be rejected and resubmitted, with approvals scoped to the original owner, batch and PSM', () => {
  const initial = completePocIntake()
  const id = initial.task.id,
    batchId = initial.task.batchId
  const denied = actions.requestBatchPermission(batchId, auditPsm)
  assert.throws(() =>
    actions.requestBatchPermission(batchId, 'flux.ai.gateway'),
  )
  actions.reviewBatchPermission(denied, 'rejected')
  const unsuccessful = readChat(id)
  assert.equal(unsuccessful.state.permissionRequests[0].status, 'rejected')
  assert.match(text(unsuccessful.turns.at(-1)), /重新提交/)
  const confirmed = initial.state.batches.find(
    (b) => b.id === batchId,
  ).confirmationTurnId
  assert.equal(unsuccessful.turns.at(-1).replyTo, confirmed)

  const record = actions.requestBatchPermission(batchId, auditPsm)
  assert.notEqual(record, denied)
  assert.equal(readChat(id).state.permissionRequests[0].attempt, 2)
  const parallel = actions.startBatch([auditPsm])
  actions.fastForwardBatch(parallel)
  actions.setUser('RD B')
  assert.throws(() => actions.reviewBatchPermission(record, 'approved'))
  assert.throws(() => actions.requestBatchPermission(batchId, auditPsm))
  const otherOwnerBatch = actions.startBatch([auditPsm])
  actions.setUser('业务 POC')
  actions.reviewBatchPermission(record, 'approved')
  actions.fastForwardBatch(otherOwnerBatch)
  actions.fastForwardBatch(batchId)
  const done = readChat(id)
  assert.equal(done.state.permissionRequests[0].source, 'manual')
  assert.deepEqual(
    done.state.permissionRequests.map((r) => r.status),
    ['approved', 'rejected'],
  )
  assert.equal(done.turns.at(-1).replyTo, confirmed)
  assert.match(text(done.turns.at(-1)), /8\/8/)
  for (const untouched of [parallel, otherOwnerBatch]) {
    const item = done.state.batches.find((b) => b.id === untouched).items[0]
    assert.equal(item.status, 'failed')
    assert.equal(item.retries, 0)
  }
})

const envReport = 'reports/environment.md'
const recover = '平台已释放保留规则，Gateway 启动也已恢复，请在原实例复验。'
function probeAt(id, service) {
  const now = Date.now
  const at = readChat(id).task.startupProbeAt[service]
  Date.now = () => at + 1
  try { send(id, '重新检查当前实例的服务状态。'); actions.fastForward(id) } finally { Date.now = now }
}
const testSave = '测试一次正常保存，核对响应和写入记录。'
const testLarkMock = '测试 Lark Proxy 的 HTTP Mock 是否命中。'

function currentReport(chat) {
  return workspaceFiles(chat.task, chat.state).find((f) => f.path === envReport)
    ?.body
}

test('a ready environment names the lane, actual services and test target before any business request', async () => {
  const id = actions.startVariant('daily-success')
  actions.fastForward(id)
  const prepared = readChat(id)
  const delivered = prepared.turns.at(-1)
  const summary = text(delivered)
  const { replySuggestions } = await server.ssrLoadModule(
    '/src/chat/artifacts.ts',
  )
  assert.ok(summary.includes(prepared.task.sandbox.lane))
  for (const svc of prepared.task.sandbox.services)
    assert.ok(currentReport(prepared).includes(svc.psm))
  assert.match(summary, /可以开始测试/)
  assert.match(summary, /还没有发送业务请求/)
  assert.match(summary, /POST \/v1\/agents\/save/)
  assert.ok(replySuggestions(prepared.task, prepared.state).includes(testSave))
  const before = fileInReply(prepared, delivered, envReport)
  const mock = send(id, testLarkMock)
  assert.match(text(mock.turns.at(-1)), /规则命中 1 次/)
  assert.match(currentReport(mock), /业务保存接口仍待测试/)
  const tested = send(id, testSave)
  assert.match(text(tested.turns.at(-1)), /HTTP 200.*Delivery 收到 1 次请求.*同一业务键回读 1 条记录/)
  assert.deepEqual(tested.turns.at(-1).paths, [envReport])
  assert.match(currentReport(tested), /saved=true/)
  assert.doesNotMatch(
    currentReport(tested),
    /当前仅交付联调环境，未发送业务请求/,
  )
  assert.equal(fileInReply(tested, tested.turns[1], envReport), before)
  const repeated = send(id, testLarkMock)
  assert.match(currentReport(repeated).split('\n\n')[1], /Lark Proxy HTTP Mock/)
  assert.deepEqual(repeated.turns.at(-1).paths, [envReport])
})

test('recovered and reclaimed reports describe current availability, with first-round failures kept in history', () => {
  const id = actions.startVariant('startup-blocked')
  actions.fastForward(id)
  const blocked = readChat(id)
  const initial = currentReport(blocked)
  assert.match(initial, /409/)
  assert.doesNotMatch(text(blocked.turns.at(-1)), /可以开始测试/)
  probeAt(id, 'gateway')
  const ready = readChat(id)
  assert.match(currentReport(ready), /环境已就绪/)
  const reportFile = (chat) =>
    workspaceFiles(chat.task, chat.state).find((f) => f.path === envReport)
  assert.match(reportFile(ready).revisionLabel, /原实例恢复/)
  assert.ok(
    reportFile(ready).versions.some((v) => /启动受阻.*1\/3/.test(v.label)),
  )
  assert.doesNotMatch(currentReport(ready), /409|BCC 等待|首轮验证|not-ready/)
  assert.equal(fileInReply(ready, ready.turns[1], envReport), initial)
  const past = workspaceFiles(ready.task, ready.state).find(
    (f) => f.path === 'evidence/startup-blocked.md',
  )
  assert.match(past.body, /历史核验记录[\s\S]*409/)
  actions.reclaim(id)
  const ended = readChat(id)
  assert.match(currentReport(ended), /已回收，已结束测试/)
  assert.match(currentReport(ended), /回收前最后一次核验/)
  assert.match(reportFile(ended).revisionLabel, /已回收/)
  assert.ok(reportFile(ended).versions.some((v) => /原实例恢复/.test(v.label)))
  assert.doesNotMatch(
    currentReport(ended),
    /当前可用性：ready|## 怎么使用|环境已就绪/,
  )
  for (const q of [
    testSave,
    '检查服务健康探针。',
    '数据真的写进去了吗？帮我回读一下。',
  ]) {
    const chat = send(id, q)
    assert.match(text(chat.turns.at(-1)), /已(?:经)?回收/)
    assert.deepEqual(chat.task.evidence, ended.task.evidence)
  }
})

test('upgrading the last delivery refreshes its report without rewriting old files or report follow-ups', async () => {
  const { upgradeCurrentHandoff } =
    await server.ssrLoadModule('/src/turnModel.ts')
  const id = actions.startVariant('startup-blocked')
  actions.fastForward(id)
  probeAt(id, 'gateway')
  const ready = readChat(id)
  const earlier = structuredClone(ready.turns.slice(0, -1))
  const delivered = ready.task.turns.at(-1)
  delivered.parts.at(-1).text = '三个服务就绪，业务接口仍待单独验证。'
  const key = delivered.fileIds.find(
    (k) => ready.state.turnFiles[k].path === envReport,
  )
  const oldBody =
    currentReport(ready) + '\n## 首轮验证\n\n409 · 原先的阻塞记录。'
  ready.state.turnFiles['old-report-fixture'] = {
    ...ready.state.turnFiles[key],
    body: oldBody,
  }
  delivered.fileIds = delivered.fileIds.map((k) =>
    k === key ? 'old-report-fixture' : k,
  )
  upgradeCurrentHandoff(ready.task, ready.state)
  assert.match(text(delivered), /可以开始测试/)
  assert.doesNotMatch(fileInReply(ready, delivered, envReport), /409/)
  assert.deepEqual(ready.task.turns.slice(0, -1), earlier)
  const followup = send(id, '把这次的报告发给我。')
  const original = structuredClone(followup.task.turns)
  upgradeCurrentHandoff(followup.task, followup.state)
  assert.deepEqual(followup.task.turns, original)
})

test('replaying the POC after intake, approval and a template follow-up opens the original decision in a fresh chat', () => {
  const original = completePocIntake()
  const { id, batchId } = original.task
  const planned = original.state.batches
    .find((b) => b.id === batchId)
    .items.filter((i) => i.status === 'reused')
    .map((i) => i.psm)
  const request = actions.requestBatchPermission(batchId, auditPsm)
  actions.reviewBatchPermission(request, 'approved')
  actions.fastForwardBatch(batchId)
  send(id, '把 Gateway、Delivery 和 Lark Proxy 保存成 Flux 日常研发环境，团队以后直接用这个。')
  actions.fastForward(id)
  const template = readChat(id)
  send(id, '确认将模板 ' + template.task.definitionRequest.definition.id + ' 保存到平台。')
  const previous = readChat(id)
  assert.equal(previous.task.branch, 'agent-template')
  const replay = actions.replay(id)
  assert.notEqual(replay, id)
  const restarted = readChat()
  assert.equal(restarted.task.id, replay)
  assert.equal(restarted.turns.length, 2)
  assert.equal(restarted.task.demoKey, 'case-3')
  assert.equal(restarted.task.batchId, undefined)
  assert.equal(restarted.task.lastBatchId, undefined)
  assert.equal(restarted.task.templateId, undefined)
  assert.equal(restarted.task.prompt, original.task.prompt)
  assert.deepEqual(readChat(id).turns, previous.turns)
  actions.fastForward(replay)
  assert.equal(readChat(replay).task.status, 'waiting')
  actions.confirmBatch(replay)
  actions.fastForward(replay)
  const repeated = readChat(replay)
  const b = repeated.state.batches.find((b) => b.id === repeated.task.batchId)
  assert.notEqual(b.id, batchId)
  assert.deepEqual(
    b.items.filter((i) => i.status === 'reused').map((i) => i.psm),
    planned,
  )
  assert.equal(b.items.find((i) => i.psm === auditPsm).status, 'failed')
  assert.ok(
    repeated.turns
      .at(-1)
      .links.some(
        (l) => l.path.includes(b.id) && l.path.includes('permission@'),
      ),
  )
  assert.equal(repeated.state.permissionRequests[0].id, request)
  assert.equal(
    repeated.state.batches
      .find((b) => b.id === batchId)
      .items.find((i) => i.psm === auditPsm).status,
    'saved',
  )
  const replayAgain = actions.replay(replay)
  actions.fastForward(replayAgain)
  assert.equal(readChat().task.status, 'waiting')
})

test('reset restores the initial scenarios, assets and identity after playback and prevents old work from resuming', () => {
  const seed = readChat()
  const poc = completePocIntake()
  const request = actions.requestBatchPermission(poc.task.batchId, auditPsm)
  const ids = [actions.replay(poc.task.id), actions.newTask()]
  const iamId = actions.startCase(7)
  actions.fastForward(iamId)
  const iamRequest = actions.requestIamPermission(
    iamId,
    readChat(iamId).task.sandbox.id,
  )
  ids.push(iamId)
  actions.reset()
  const fresh = readChat()
  assert.equal(fresh.state.user, seed.state.user)
  assert.equal(fresh.task.id, seed.task.id)
  assert.deepEqual(
    fresh.state.tasks.map((t) => t.id),
    seed.state.tasks.map((t) => t.id),
  )
  for (const id of ids) assert.ok(!fresh.state.tasks.some((t) => t.id === id))
  assert.deepEqual(
    fresh.state.assets.map((a) => a.psm),
    seed.state.assets.map((a) => a.psm),
  )
  assert.deepEqual(
    fresh.state.templates.map((t) => t.id),
    seed.state.templates.map((t) => t.id),
  )
  assert.deepEqual(
    fresh.state.batches.map((b) => b.id),
    seed.state.batches.map((b) => b.id),
  )
  assert.deepEqual(fresh.state.permissionRequests, [])
  assert.deepEqual(fresh.state.iamRequests, [])
  assert.throws(() => actions.reviewBatchPermission(request, 'approved'))
  assert.throws(() => actions.reviewIamPermission(iamRequest, 'approved'))
})

test('a replay remains interactive when the browser cannot persist one of the new revisions', () => {
  const initial = completePocIntake()
  const save = localStorage.setItem
  let replay
  try {
    localStorage.setItem = () => {
      throw new Error('storage quota exceeded')
    }
    replay = actions.replay(initial.task.id)
    actions.selectTask(replay)
    actions.fastForward(replay)
  } finally {
    localStorage.setItem = save
  }
  actions.confirmBatch(replay)
  actions.fastForward(replay)
  assert.equal(readChat().task.id, replay)
  assert.equal(readChat().task.status, 'completed')
})

function blockedIamTask() {
  const id = actions.startCase(7)
  actions.fastForward(id)
  const chat = readChat(id)
  assert.equal(chat.task.status, 'blocked')
  return chat
}

const applyIam = '帮我代为申请真实 IAM 调用权限。'
test('IAM approval after reload verifies only the originally requested instance and preserves the blocked report', async () => {
  const blocked = blockedIamTask()
  const id = blocked.task.id,
    sb = blocked.task.sandbox
  const route = 'records/iam-permission@' + id + '@' + sb.id
  const old = blocked.turns.at(-1)
  assert.match(text(old), /iam\.authorize:invoke/)
  assert.ok(old.links.some((l) => l.path === route))
  const details = send(id, '看看缺的是什么权限。')
  assert.ok(details.turns.at(-1).links.some((l) => l.path === route))
  send(id, '不要帮我申请真实 IAM 权限。')
  send(id, '模拟授权已完成，请继续验证。')
  assert.equal(readChat(id).state.iamRequests.length, 0)
  assert.equal(readChat(id).task.status, 'blocked')
  const submitted = send(id, applyIam)
  const req = submitted.state.iamRequests[0]
  assert.equal(req.instanceId, sb.id)
  assert.equal(req.scope, 'iam.authorize:invoke')
  assert.equal(req.turnId, submitted.turns.at(-2).id)
  send(id, applyIam)
  send(id, '查看真实 IAM 权限申请进度。')
  assert.equal(actions.requestIamPermission(id, sb.id), req.id)
  const before = readChat(id)
  assert.equal(before.state.iamRequests.length, 1)
  assert.ok(before.task.evidence.every((e) => e.status !== 'passed'))

  const other = actions.newTask()
  const { actions: reopened } = await server.ssrLoadModule(
    '/src/engine.ts?reload-iam-verification',
  )
  reopened.reviewIamPermission(req.id, 'approved')
  reopened.reviewIamPermission(req.id, 'approved')
  assert.equal(readChat(id).state.iamRequests[0].verification, 'running')
  reopened.fastForward(id)
  const done = readChat(id)
  assert.equal(done.state.activeTaskId, other)
  assert.equal(done.state.iamRequests[0].verification, 'succeeded')
  assert.equal(done.task.sandbox.id, sb.id)
  assert.equal(done.task.sandbox.lane, sb.lane)
  assert.ok(
    done.task.evidence.some(
      (e) =>
        e.status === 'passed' &&
        e.detail.includes(req.id) &&
        e.detail.includes('mock_hits=0'),
    ),
  )
  assert.equal(
    done.task.steps.filter((s) => s.title === '复查授权并验证真实下游').length,
    1,
  )
  assert.equal(done.turns.at(-1).replyTo, req.turnId)
  assert.deepEqual(done.turns.slice(0, before.turns.length), before.turns)
  assert.equal(
    fileInReply(done, old, 'reports/environment.md'),
    fileInReply(blocked, old, 'reports/environment.md'),
  )
})

test('manual IAM decisions are owner-scoped; rejected requests can be resubmitted and cannot validate a reclaimed instance', () => {
  const start = blockedIamTask(),
    id = start.task.id,
    sb = start.task.sandbox.id
  const first = actions.requestIamPermission(id, sb)
  actions.reviewIamPermission(first, 'rejected')
  assert.equal(readChat(id).task.status, 'blocked')
  const again = send(id, '重新申请真实 IAM 调用权限。')
  const req = again.state.iamRequests[0]
  assert.equal(req.attempt, 2)
  assert.notEqual(req.id, first)
  assert.throws(() => actions.reviewIamPermission(first, 'approved'))
  actions.setUser('RD B')
  assert.throws(() => actions.reviewIamPermission(req.id, 'approved'))
  assert.throws(() => actions.requestIamPermission(id, sb))
  actions.selectTask(id)
  actions.reclaim(id)
  actions.reviewIamPermission(req.id, 'approved')
  const done = readChat(id)
  assert.equal(done.task.sandbox.status, 'reclaimed')
  assert.equal(done.state.iamRequests[0].verification, 'skipped')
  assert.equal(done.turns.at(-1).replyTo, req.turnId)
  assert.match(text(done.turns.at(-1)), /原实例已回收/)
  assert.ok(
    done.task.evidence.every((e) => !e.name.includes('模拟真实调用路径')),
  )
  assert.equal(
    done.task.steps.filter((s) => s.title === '复查授权并验证真实下游').length,
    0,
  )
})

test('choosing Mock while awaiting IAM approval keeps the original verification scope and a replay receives no grant', () => {
  const first = blockedIamTask(),
    id = first.task.id
  const apply = send(id, applyIam).state.iamRequests[0]
  send(id, '我同意改用 Mock 验证。')
  actions.fastForward(id)
  const replay = actions.replay(id)
  actions.fastForward(replay)
  assert.notEqual(readChat(replay).task.sandbox.id, first.task.sandbox.id)
  actions.reviewIamPermission(apply.id, 'approved')
  const archived = readChat(id),
    current = readChat(replay)
  assert.equal(archived.state.iamRequests[0].verification, 'skipped')
  assert.match(archived.state.iamRequests[0].reason, /Mock/)
  assert.equal(archived.task.branch, 'mock')
  assert.equal(current.task.status, 'blocked')
  assert.equal(current.state.activeTaskId, replay)
  assert.ok(current.task.evidence.every((e) => e.status !== 'passed'))
})

test('IAM follow-up testing requires approval for the current instance, including a legacy completed chat', async () => {
  const { replySuggestions, artifactAnswer } = await server.ssrLoadModule(
    '/src/chat/artifacts.ts',
  )
  const start = blockedIamTask()
  const prompt = '复测已授权的 IAM 调用路径。'
  const legacy = {
    ...start.task,
    status: 'completed',
    branch: 'authorized',
    evidence: [
      {
        name: '真实 IAM 集成（模拟真实调用路径）',
        status: 'passed',
        detail: '既有演示回执 · HTTP 200',
      },
    ],
  }
  assert.ok(replySuggestions(legacy, start.state).includes(applyIam))
  assert.ok(!replySuggestions(legacy, start.state).includes(prompt))
  const guarded = artifactAnswer(legacy, start.state, prompt)
  assert.equal(guarded.evidence, undefined)
  assert.match(guarded.text, /审批/)

  const id = start.task.id
  const req = send(id, applyIam).state.iamRequests[0]
  const waiting = readChat(id)
  assert.match(currentReport(waiting), /等待.*审批/)
  assert.ok(
    replySuggestions(waiting.task, waiting.state).includes(
      '查看真实 IAM 权限申请进度。',
    ),
  )
  assert.ok(!replySuggestions(waiting.task, waiting.state).includes(applyIam))
  actions.reviewIamPermission(req.id, 'approved')
  actions.fastForward(id)
  const verified = readChat(id)
  assert.match(currentReport(verified), /原实例通过复验/)
  assert.ok(!replySuggestions(verified.task, verified.state).includes(prompt))
  const repeated = send(id, prompt)
  assert.match(text(repeated.turns.at(-1)), /mock_hits=0/)
  assert.ok(
    repeated.task.evidence.some(
      (e) => e.name === '已授权 IAM 调用复测' && e.status === 'passed',
    ),
  )
})

test('IAM approval waits for an independent verification and retains both results on the original lane', () => {
  const initial = blockedIamTask()
  const id = initial.task.id,
    sandboxId = initial.task.sandbox.id
  const req = send(id, applyIam).state.iamRequests[0]
  send(id, '先继续其他验证。')
  actions.reviewIamPermission(req.id, 'approved')
  const concurrent = readChat(id)
  assert.equal(concurrent.task.branch, 'other')
  assert.equal(concurrent.task.status, 'running')
  assert.equal(
    concurrent.task.steps.filter((s) => s.title === '复查授权并验证真实下游')
      .length,
    0,
  )
  actions.fastForward(id)
  assert.equal(readChat(id).task.branch, 'authorized')
  actions.fastForward(id)
  const done = readChat(id)
  assert.equal(done.task.sandbox.id, sandboxId)
  assert.equal(done.state.iamRequests[0].verification, 'succeeded')
  assert.ok(
    done.task.evidence.some(
      (e) => e.name === '本地数据读写' && e.status === 'passed',
    ),
  )
  assert.ok(
    done.task.evidence.some(
      (e) => e.name.includes('真实 IAM') && e.status === 'passed',
    ),
  )
  assert.equal(done.turns.at(-1).replyTo, req.turnId)
})

test('Router expansion records the downstream call on the original instance only', () => {
  const id = actions.startVariant('daily-success')
  actions.fastForward(id)
  const old = readChat(id)
  const sb = old.task.sandbox
  const templates = structuredClone(old.state.templates.map(t => t.definition))
  const source = sb.services.map(svc => [svc.psm, svc.version])
  send(id, '还需要 Router，帮我接进这个环境联调。')
  actions.fastForward(id)
  const done = readChat(id)
  assert.equal(done.task.sandbox.id, sb.id)
  assert.deepEqual(done.task.sandbox.services.slice(0, source.length).map(svc => [svc.psm, svc.version]), source)
  const hit = done.task.sandbox.serviceLogs.findLast(log => log.source === 'flux.ai.router')
  assert.equal(done.task.sandbox.routerRoute.target, 'flux.ai.router')
  assert.equal(done.task.sandbox.routerRoute.lane, sb.lane)
  assert.match(hit.message, /handled=true/)
  assert.equal(done.task.sandbox.serviceLogs.filter(log => log.id === hit.id).length, 3)
  assert.deepEqual(done.state.templates.map(t => t.definition), templates)
})

test('the Router replay checks readiness and resolves the version it actually deploys', () => {
  const id = actions.startCase(6)
  actions.fastForward(id)
  const { task, state } = readChat(id)
  const svc = task.sandbox.services.find(s => s.psm === 'flux.ai.router')
  assert.equal(svc.version, state.assets.find(a => a.psm === svc.psm).version)
  assert.equal(task.evidence.find(e => e.name === '跨服务联调').status, 'passed')
  assert.ok(!task.sandbox.mocks.some(rule => rule.includes('router.resolve')))
})

test('a past asset check still reports its own result after a later publication', () => {
  const psm = 'flux.ai.gateway'
  const id = actions.newTask()
  send(id, '检查 flux.ai.gateway 的更新。')
  actions.fastForward(id)
  const original = readChat(id)
  const checked = original.task.assetCheck
  assert.equal(checked.status, 'unchanged')
  assert.equal(checked.effectiveVersion, checked.previousVersion)
  actions.setUser('业务 POC')
  const release = actions.modifyAsset(psm)
  actions.fastForward(release)
  assert.equal(readChat(release).task.assetCheck.status, 'candidate')
  assert.equal(readChat(release).state.assets.find(a => a.psm === psm).version, checked.effectiveVersion)
  actions.send(release, '确认发布 flux.ai.gateway 的新基准。')
  const updated = readChat(release)
  actions.setUser('RD A')
  assert.equal(updated.task.assetCheck.status, 'published')
  assert.notEqual(
    updated.task.assetCheck.effectiveVersion,
    checked.effectiveVersion,
  )
  const followup = send(id, '这次资产检查有什么变化？')
  const reply = followup.turns.at(-1)
  assert.ok(text(reply).includes(checked.effectiveVersion))
  assert.ok(!text(reply).includes(updated.task.assetCheck.effectiveVersion))
  assert.ok(reply.paths.length)
  const document = fileInReply(followup, reply, reply.paths[0])
  assert.ok(document.includes(checked.effectiveVersion))
  assert.ok(!document.includes(updated.task.assetCheck.effectiveVersion))
  assert.deepEqual(
    followup.turns.slice(0, original.turns.length),
    original.turns,
  )
})

test('a completed save leads the report and is no longer a primary suggested action', async () => {
  const id = actions.startVariant('daily-success')
  actions.fastForward(id)
  const complete = send(id, testSave)
  const firstParagraph = currentReport(complete).split('\n\n')[1]
  assert.match(firstParagraph, /保存/)
  assert.match(firstParagraph, /通过|成功/)
  const { replySuggestions } = await server.ssrLoadModule(
    '/src/chat/artifacts.ts',
  )
  const primary = replySuggestions(complete.task, complete.state).slice(0, 2)
  assert.ok(!primary.includes(testSave))
  assert.ok(primary.includes(testLarkMock))
})

test('runtime route repair confirms only ambiguous intent, verifies the same save in place, and keeps the template unchanged', async () => {
  const { repairSuggestions, readSaveRoute } = await server.ssrLoadModule('/src/templateRepair.ts')
  for (const mode of ['template-api-decision', 'template-api-repair']) {
    const id = actions.startVariant(mode)
    const start = readChat(id)
    const instance = start.task.sandbox.id
    const definition = start.state.templates.find(t => t.id === start.task.templateId)
    actions.fastForward(id)
    const initial = readChat(id)
    if (mode === 'template-api-decision') {
      assert.equal(initial.task.repair.stage, 'needs-input')
      assert.equal(initial.task.sandbox.saveRows.length, 0)
      const first = initial.turns.at(-1)
      const failedReport = fileInReply(initial, first, envReport)
      assert.match(failedReport, /没有新增记录/)
      assert.equal(repairSuggestions(initial.task).length, 2)
      send(id, repairSuggestions(initial.task)[0])
      actions.fastForward(id)
      assert.equal(fileInReply(readChat(id), first, envReport), failedReport)
    }
    const done = readChat(id), sb = done.task.sandbox
    assert.equal(done.task.repair.stage, 'verified')
    assert.equal(sb.id, instance)
    assert.equal(sb.saveRows.length, 1)
    assert.deepEqual(readSaveRoute(sb), {mock:false, deliveredTo:'flux.ai.delivery'})
    assert.ok(sb.serviceLogs.some(l => l.id === done.task.repair.firstTrace && /mock=legacy/.test(l.message)))
    assert.ok(sb.serviceLogs.some(l => l.id === done.task.repair.verificationTrace && l.source === 'flux.ai.delivery'))
    assert.deepEqual(repairSuggestions(done.task), [])
    assert.match(currentReport(done), /回读到 1 条记录/)
    assert.doesNotMatch(currentReport(done), /模板候选|试运行|模板 v1/)
    assert.ok(workspaceFiles(done.task, done.state).some(f => f.path === done.task.repair.routeFile && f.body.includes(sb.lane)))
    const declined = send(id, '检查通过后更新团队模板。')
    assert.equal(declined.task.repair.stage, 'verified')
    assert.equal(declined.task.sandbox.id, instance)
    const after = declined.state.templates.find(t => t.id === definition.id)
    assert.deepEqual({...after, usages:undefined}, {...definition, usages:undefined})
    assert.ok(!Object.hasOwn(definition, 'version') && !Object.hasOwn(definition, 'config'))
  }
})

test('a natural save symptom reads the request in its original instance and never starts another environment', () => {
  const symptom = '怎么保存接口返回 200，但 Delivery 没有收到请求？'
  const fixture = actions.startVariant('template-api-decision')
  actions.fastForward(fixture)
  const before = readChat(fixture)
  const sb = before.task.sandbox
  const id = actions.newTask()
  send(id, symptom)
  assert.match(text(readChat(id).turns.at(-1)), /实例和日志 ID/)
  assert.equal(readChat(id).task.sandbox, undefined)
  send(id, sb.id + ' ' + before.task.repair.firstTrace)
  actions.fastForward(id)
  const found = readChat(id)
  assert.equal(found.task.sandbox.id, sb.id)
  assert.equal(found.task.repair.firstTrace, before.task.repair.firstTrace)
  assert.deepEqual(found.task.sandbox.serviceLogs, sb.serviceLogs)
  assert.equal(found.task.repair.stage, 'needs-input')
  send(id, '正常保存应走 Delivery，请修复。')
  actions.fastForward(id)
  assert.equal(readChat(id).task.sandbox.saveRows.length, 1)
  assert.deepEqual(readChat(id).task.sandbox.serviceLogs, readChat(fixture).task.sandbox.serviceLogs)
  send(id, symptom)
  actions.fastForward(id)
  const healthy = readChat(id)
  assert.match(healthy.task.result,/在原实例查到.*Delivery 调用 1 次/)
  assert.equal(healthy.task.sandbox.id,sb.id)
  assert.equal(healthy.task.sandbox.saveRows.length, 1)
})

test('keeping the legacy Mock limits the outcome to service health and leaves the team version unchanged', async () => {
  const { repairSuggestions } = await server.ssrLoadModule(
    '/src/templateRepair.ts',
  )
  const id = actions.startVariant('template-api-decision')
  actions.fastForward(id)
  const before = readChat(id)
  const retain = repairSuggestions(before.task).find((prompt) =>
    /保留旧 Mock/.test(prompt),
  )
  const after = send(id, retain)
  assert.equal(after.task.repair.stage, 'task-only')
  assert.equal(after.task.repair.decision, 'retain-mock')
  assert.ok(!after.task.repair.verificationTrace)
  assert.match(fileInReply(after, after.turns.at(-1), envReport), /未验证/)
  const effectiveTemplates = (state) =>
    state.templates.map(({ id, version, refs, config }) => ({
      id,
      version,
      refs,
      config,
    }))
  assert.deepEqual(
    effectiveTemplates(after.state),
    effectiveTemplates(before.state),
  )
})

test('retry and Router deliveries retain the scope of task-only changes in chat and in the report', () => {
  for (const [caseId, scope] of [
    [4, /重试修复.*本次实例/],
    [6, /路由和初始化数据仅在本次任务/],
  ]) {
    const id = actions.startCase(caseId)
    actions.fastForward(id)
    const chat = readChat(id)
    assert.match(text(chat.turns.at(-1)), scope)
    assert.match(currentReport(chat), scope)
  }
})

test('instance directory separates recorded readiness from lifecycle, timestamps checks, and scopes visibility', async () => {
  const { visibleInstances, readinessLabel, instanceEvidence } = await server.ssrLoadModule('/src/platform/instanceRecords.ts')
  const id = actions.startVariant('startup-blocked')
  actions.fastForward(id)
  const original = readChat(id)
  const sb = original.task.sandbox
  const [row] = visibleInstances(original.state, sb.lane, 'running')
  assert.equal(row.sandbox.id, sb.id)
  assert.equal(readinessLabel(sb), '1/3 就绪')
  assert.ok(instanceEvidence(row, original.state).some(e => e.status === 'failed' && e.detail.includes('409')))
  assert.ok(Number.isFinite(Date.parse(sb.observedAt)))
  send(id, '给我看看创建请求。')
  assert.equal(readChat(id).task.sandbox.observedAt, sb.observedAt)
  assert.equal(visibleInstances({ ...original.state, user: 'RD B' }, sb.id).length, 0)
  actions.reclaim(id)
  const closed = readChat(id)
  assert.equal(visibleInstances(closed.state, sb.id, 'running').length, 0)
  const [archived] = visibleInstances(closed.state, sb.id, 'reclaimed')
  assert.equal(archived.sandbox.observedAt, sb.observedAt)
  assert.equal(archived.recordedAt, closed.task.sandbox.reclaimedAt)
  assert.equal(readinessLabel(archived.sandbox), '1/3 就绪')
})

test('previous instances in the same chat retain their own evidence; recent checks sort within a minute', async () => {
  const { visibleInstances, instanceEvidence } = await server.ssrLoadModule('/src/platform/instanceRecords.ts')
  const id = actions.startVariant('template-api-repair')
  actions.fastForward(id)
  const original = readChat(id)
  const originalId = original.task.sandbox.id
  send(id, '使用模板 flux_save_route 创建一个新实例，准备验证环境。')
  actions.fastForward(id)
  const { task, state } = readChat(id)
  const old = task.priorSandboxes.find(s => s.id === originalId)
  assert.ok(old.observedChecks.some(check => check.name === '正常保存接口'))
  old.observedAt = '2026-12-02T04:01:07.125Z'
  task.sandbox.observedAt = '2026-12-02T04:01:58.412Z'
  const related = visibleInstances(state).filter(row => row.task.id === id)
  assert.deepEqual(related.map(row => row.sandbox.id), [task.sandbox.id, originalId])
  assert.equal(related[1].historical, true)
  assert.deepEqual(related[1].sandbox.templateRef, {id: original.task.templateId})
  const firstChecks = instanceEvidence(related[1], state)
  assert.ok(firstChecks.some(e => e.detail.includes(originalId)))
  assert.ok(!firstChecks.some(e => e.detail.includes(task.sandbox.id)))
})

test('object history identifies the person who initiated an operation, including background completion', () => {
  actions.setUser('业务 POC')
  const psm = 'example.demo.reports'
  const batchId = actions.startBatch([psm])
  actions.setUser('RD B')
  actions.fastForwardBatch(batchId)
  const asset = readChat().state.assets.find(a => a.psm === psm)
  assert.equal(asset.createdBy, '业务 POC')
  assert.equal(asset.status, 'ready')
  assert.ok(asset.updatedAtMs > 0)
  assert.ok(asset.history.length >= 2)
  assert.ok(asset.history.every(entry => entry.actor === '业务 POC'))

  actions.setUser('业务 POC')
  actions.setVisibility('flux_ai_baseline', 'Private')
  const template = readChat().state.templates.find(t => t.id === 'flux_ai_baseline')
  assert.ok(template.updatedAtMs > 0)
  assert.equal(template.history[0].actor, '业务 POC')
  assert.match(template.history[0].text, /仅自己/)
})

test('PSM detail prompts pin the exact release and block unavailable or inaccessible baselines', async () => {
  const { psmUsePrompt } = await server.ssrLoadModule('/src/psmDetailPrompts.ts')
  for (const [psm, version, expected] of [
    ['flux.ai.gateway', 'v1.4.1', 'ready'],
    ['flux.ai.gateway', 'v1.4.90', '缺少'],
    ['flux.ai.restricted_service', 'v1.0.0', '权限'],
  ]) {
    const id = actions.newTask()
    actions.send(id, psmUsePrompt(psm, version))
    actions.fastForward(id)
    const { task } = readChat(id)
    if (expected === 'ready') {
      assert.equal(task.sandbox.services[0].version, version)
      assert.equal(task.sandbox.baselines[0].config.health_timeout_ms, 1800)
      assert.equal(task.sandbox.data.length, 4)
      assert.deepEqual(task.sandbox.mocks, [])
      const replay = actions.replay(id)
      actions.fastForward(replay)
      assert.equal(readChat(replay).task.sandbox.services[0].version, version)
    } else {
      assert.equal(task.sandbox, undefined)
      assert.equal(task.status, 'blocked')
      assert.ok(task.result.includes(expected))
    }
  }
})

test('the PSM detail prompt uses the available configuration when creating an instance', async () => {
  const { psmUsePrompt } = await server.ssrLoadModule('/src/psmDetailPrompts.ts')
  const psm = 'flux.ai.delivery'
  const prompt = psmUsePrompt(psm)
  assert.doesNotMatch(prompt, /固定使用|v\d+\./)
  actions.fastForwardBatch(actions.replayDeliveryRelease(true))
  const current = readChat().state.assets.find(asset => asset.psm === psm).version
  const id = actions.newTask()
  actions.send(id, prompt)
  actions.fastForward(id)
  const { task } = readChat(id)
  assert.equal(task.status, 'completed')
  assert.deepEqual(task.sandbox.services.map(service => [service.psm, service.version]), [[psm, current]])
})

test('PSM maintenance prompts check the actor and wait for a concrete change', async () => {
  const { psmCheckPrompt, psmModifyPrompt, changeProbePrompt } = await server.ssrLoadModule('/src/psmDetailPrompts.ts')
  const psm = 'flux.ai.gateway'
  const denied = actions.newTask()
  const count = () => readChat().state.batches.length
  const before = count()
  actions.send(denied, psmCheckPrompt(psm))
  assert.equal(count(), before)
  assert.match(text(readChat(denied).turns.at(-1)), /维护权限/)
  actions.setUser('业务 POC')
  const owner = actions.newTask()
  actions.send(owner, psmModifyPrompt(psm))
  assert.equal(count(), before)
  assert.equal(readChat(owner).task.pendingPsmChange, psm)
  actions.send(owner, changeProbePrompt)
  actions.fastForward(owner)
  assert.equal(readChat(owner).task.assetCheck.status, 'candidate')
  const baseline = readChat(owner).state.assets.find(a => a.psm === psm).version
  actions.send(owner, '确认发布 flux.ai.delivery 的新基准。')
  assert.equal(readChat(owner).state.assets.find(a => a.psm === psm).version, baseline)
  actions.setUser('RD B')
  assert.throws(() => actions.send(owner, '确认发布 flux.ai.gateway 的新基准。'), /当前身份/)
  actions.setUser('业务 POC')
  actions.send(owner, '确认发布 flux.ai.gateway 的新基准。')
  const publishedVersion = readChat(owner).state.assets.find(a => a.psm === psm).version
  assert.notEqual(publishedVersion, baseline)
  actions.send(owner, '确认发布 flux.ai.gateway 的新基准。')
  assert.equal(readChat(owner).state.assets.find(a => a.psm === psm).version, publishedVersion)
  assert.equal(readChat(owner).state.assets.find(a => a.psm === psm).config.health_timeout_ms, 3500)
  actions.send(owner, psmCheckPrompt(psm))
  actions.fastForward(owner)
  assert.equal(readChat(owner).task.assetCheck.status, 'unchanged')
})

test('instance details keep the original inputs and latest report of the selected historical instance', async () => {
  const { instanceFiles } = await server.ssrLoadModule('/src/platform/instanceFiles.ts')
  const { state, task } = readChat()
  const file = (path, body) => ({ path, title: path, body })
  const receipt = (id) => file('results/sandbox.json', JSON.stringify({ id }))
  const archived = { ...task.sandbox, id: 'previous' }
  const files = {
    a: receipt('previous'), b: receipt('other'),
    first: file('sandbox-spec.yaml', 'original spec'),
    later: file('sandbox-spec.yaml', 'spec after repair'),
    failed: file('reports/environment.md', 'first check failed'),
    recovered: file('reports/environment.md', 'service ready'),
    other: file('payloads/sandbox-create.json', 'other instance only'),
  }
  const turns = [['a', 'first', 'failed'], ['a', 'later', 'recovered'], ['b', 'other']]
    .map(fileIds => ({ fileIds }))
  const row = { task: { ...task, turns }, sandbox: archived, historical: true }
  const result = instanceFiles(row, { ...state, turnFiles: files })
  assert.deepEqual(result.inputs, [files.first])
  assert.ok(result.current.includes(files.recovered))
  assert.ok(result.current.includes(files.later))
  assert.ok(!result.current.includes(files.other))
  assert.deepEqual(instanceFiles({ ...row, sandbox: { ...archived, id: 'unknown' } }, state), { current: [], inputs: [] })
})

test('blank-chat starters give way to the current template and Skill conversation', async () => {
  const { replySuggestions } = await server.ssrLoadModule('/src/chat/artifacts.ts')
  const { templateMaintenancePrompt } = await server.ssrLoadModule('/src/chat/templateDetailReply.ts')
  const { skillPrompts } = await server.ssrLoadModule('/src/skillEntry.ts')
  const template = readChat().state.templates.find(t => t.id === 'flux_gateway')
  actions.setUser(template.owner)
  const id = actions.newTask()
  const suggestions = () => {
    const { task, state } = readChat(id)
    return replySuggestions(task, state)
  }
  assert.deepEqual(suggestions(), [
    '帮我把 Gateway 和 Delivery 拉起来，后面我要联调保存接口。',
    '修一下智能体保存失败后的重试逻辑，验证 IAM 超时场景。',
  ])
  const reviewed = send(id, templateMaintenancePrompt(template.id))
  assert.match(text(reviewed.turns.at(-1)), /模板定义/)
  assert.deepEqual(suggestions(), [])
  send(id, skillPrompts.first)
  assert.ok(suggestions().includes('我想为自己的研发任务准备环境。'))
  assert.equal(readChat(id).task.sandbox, undefined)
})

test('an instance troubleshooting prompt returns the visible instance in the same conversation', async () => {
  const { replySuggestions } = await server.ssrLoadModule('/src/chat/artifacts.ts')
  const { state } = readChat()
  const blocked = state.tasks.find(t => t.variant === 'startup-blocked').sandbox
  const prompt = '请使用 Sandbox Skill 查看实例 ' + blocked.id + '（泳道 ' + blocked.lane + '）。'
  const id = actions.newTask()
  actions.send(id, prompt)
  const inspected = readChat(id)
  const { task } = inspected
  const reply = task.turns.at(-1)
  assert.match(text(reply), /409/)
  assert.deepEqual(reply.links.map(link => link.path), ['instances/' + blocked.id])
  assert.equal(task.sandbox, undefined)
  assert.deepEqual(replySuggestions(task, inspected.state), [])
  actions.setUser('RD B')
  const other = actions.newTask()
  actions.send(other, prompt)
  const deniedChat = readChat(other)
  const denied = deniedChat.task.turns.at(-1)
  assert.match(text(denied), /当前身份没有/)
  assert.deepEqual(denied.links, [])
  assert.deepEqual(replySuggestions(deniedChat.task, deniedChat.state), [])
})

test('the Agent can change the route of the requested demo instance without changing assets, templates, or other instances', async () => {
  const { readRuntimeInstance } = await server.ssrLoadModule('/src/platform/instanceRuntime.ts')
  const { replySuggestions } = await server.ssrLoadModule('/src/chat/artifacts.ts')
  const id = actions.newTask()
  const instance = 'sbx-flux-route-demo'
  const before = readChat(id).state
  const otherId = 'cpsd-370mvnn85g5a'
  const otherBefore = readRuntimeInstance(before, otherId)
  actions.send(id, '请使用 Sandbox Skill 查看实例 ' + instance + '，核对当前服务和流量配置。')
  const inspected = readChat(id)
  const [command] = replySuggestions(inspected.task, inspected.state)
  assert.match(command, /保存路由.*flux\.ai\.delivery/)
  assert.equal(inspected.state.runtimeDemo?.deliveryRouteAt, undefined)
  actions.send(id, command)
  const after = readChat(id)
  assert.deepEqual(replySuggestions(after.task, after.state), [])
  assert.deepEqual(after.task.turns.at(-1).links.map(link => link.path), ['instances/' + instance + '?tab=Traffic'])
  assert.equal(readRuntimeInstance(before, instance).mocks.length, 1)
  const changed = readRuntimeInstance(after.state, instance)
  assert.equal(changed.mocks.length, 0)
  assert.equal(changed.traffic[0].target, 'flux.ai.delivery')
  assert.deepEqual(after.state.assets, before.assets)
  assert.deepEqual(after.state.templates, before.templates)
  assert.deepEqual(readRuntimeInstance(after.state, otherId), otherBefore)
  actions.send(id, command)
  assert.equal(readChat(id).state.runtimeDemo.deliveryRouteAt, after.state.runtimeDemo.deliveryRouteAt)
})

test('delivery links prioritize the newly analyzed baseline and keep the exact instance across follow-ups', async () => {
  const { linksForReply, groupReplyLinks } = await server.ssrLoadModule('/src/chat/replyLinks.ts')
  const { psmUsePrompt } = await server.ssrLoadModule('/src/psmDetailPrompts.ts')
  const id = actions.startCase(1)
  actions.fastForward(id)
  const first = readChat(id)
  const delivered = first.turns.at(-1)
  const links = (chat, turn) => linksForReply(chat.task, turn, chat.state)
  const initial = groupReplyLinks(links(first, delivered))
  const instance = 'instances/' + first.task.sandbox.id
  const delivery = first.task.sandbox.services.find(s => s.psm === 'flux.ai.delivery')
  assert.deepEqual(initial.main.map(l => l.path), [instance, 'assets/' + delivery.psm])
  assert.deepEqual(initial.more, [])
  const tested = send(id, testSave)
  assert.deepEqual(links(tested, tested.turns.at(-1)).map(l => l.path), [instance + '?tab=Data'])

  actions.send(id, psmUsePrompt('flux.ai.gateway', 'v1.4.1'))
  actions.fastForward(id)
  const newer = readChat(id)
  const secondId = newer.task.sandbox.id
  assert.notEqual(secondId, first.task.sandbox.id)
  const second = groupReplyLinks(links(newer, newer.turns.at(-1)))
  assert.ok(second.main.some(l => l.path === 'instances/' + secondId))
  assert.ok(second.main.some(l => l.path === 'assets/flux.ai.gateway' && l.label === 'flux.ai.gateway'))
  const oldLinks = ['v1.4.1', 'v1.4.2'].map(version => ({
    label: 'flux.ai.gateway · ' + version, path: 'assets/flux.ai.gateway@' + version,
  }))
  const oldTurn = { ...newer.turns.at(-1), entityLinks: oldLinks, links: [] }
  assert.deepEqual(links(newer, oldTurn), [{ label: 'flux.ai.gateway', path: 'assets/flux.ai.gateway' }])
  const oldInstanceTurn = { ...oldTurn, entityLinks: [
    { label: '查看请求日志', path: instance + '?tab=logs&logId=previous-request' },
    { label: '查看异常服务', path: instance + '?drawer=issues' },
    { label: '查看实例 Mock 规则', path: instance + '?tab=Mock' },
    { label: '查看流量配置', path: instance + '?tab=Traffic' },
    { label: '查看保存记录', path: instance + '?tab=Data' },
  ] }
  assert.deepEqual(links(newer, oldInstanceTurn), [
    { label: '在 Bits 查看实例', path: instance },
    { label: '查看 Mock 规则', path: instance + '?tab=Mock' },
    { label: '查看流量配置', path: instance + '?tab=Traffic' },
    { label: '查看数据材料', path: instance + '?tab=Data' },
  ])
  assert.deepEqual(links(newer, delivered), links(first, delivered))
  const legacy = { ...delivered, entityLinks: undefined }
  assert.ok(links(newer, legacy).some(l => l.path === instance))
  assert.ok(!links(newer, legacy).some(l => l.path === 'instances/' + secondId))
})

test('POC replies link the batch and the Audit drawer where the user can apply directly', async () => {
  const { linksForReply, groupReplyLinks } = await server.ssrLoadModule('/src/chat/replyLinks.ts')
  const id = actions.startCase(3)
  actions.fastForward(id)
  const review = readChat(id)
  assert.deepEqual(linksForReply(review.task, review.turns.at(-1), review.state), [])
  send(id, confirmation)
  actions.fastForward(id)
  const done = readChat(id)
  const reply = done.turns.at(-1)
  const links = linksForReply(done.task, reply, done.state)
  const batchId = done.task.batchId
  const { main, more } = groupReplyLinks(links)
  assert.equal(new Set(links.map(l => l.path)).size, links.length)
  assert.ok(main.some(l => l.path === 'records/' + batchId))
  assert.ok(main.some(l => l.path === 'assets/flux.ai.audit?attempt=' + batchId))
  assert.equal(main.length, 2)
  assert.ok(main.some(l => l.label.includes('申请') && l.path.includes('flux.ai.audit')))
  assert.equal(more.length, 0)
  assert.ok(!links.some(l => l.path.startsWith('instances/')))
  const { task, turns, state } = send(id, missing)
  assert.ok(linksForReply(task, turns.at(-1), state).some(l => l.path === 'assets/flux.ai.audit?attempt=' + batchId))

  const single = { ...state.batches.find(b => b.id === batchId), items: [{ psm: 'flux.ai.audit', status: 'failed' }] }
  const limited = { ...state, batches: [single] }
  const justOne = linksForReply(task, { ...reply, entityLinks: [{ label: '单项记录', path: 'assets/flux.ai.audit?attempt=' + batchId }] }, limited)
  assert.ok(justOne.every(l => l.path !== 'records/' + batchId))
  assert.equal(justOne.filter(l => l.path === 'assets/flux.ai.audit?attempt=' + batchId).length, 1)
})

test('template links start at save, inaccessible instances have no link, and a missing fixed snapshot links only to the PSM', async () => {
  const { linksForReply } = await server.ssrLoadModule('/src/chat/replyLinks.ts')
  const { psmUsePrompt } = await server.ssrLoadModule('/src/psmDetailPrompts.ts')
  const id = actions.startVariant('poc-template')
  const links = (chat, turn = chat.turns.at(-1)) => linksForReply(chat.task, turn, chat.state)
  const pending = readChat(id)
  assert.deepEqual(links(pending), [])
  const templateId = pending.task.definitionRequest.definition.id
  const saved = send(id, '确认将模板 ' + templateId + ' 保存到平台。')
  assert.equal(links(saved).filter(l => l.path === 'templates/' + templateId).length, 1)
  assert.ok(!links(saved).some(l => l.path.startsWith('instances/') || l.path.startsWith('templates/' + templateId + '@')))
  assert.deepEqual(links(saved, pending.turns.at(-1)), [])

  const badId = actions.newTask()
  actions.send(badId, psmUsePrompt('flux.ai.gateway', 'v9.99.99'))
  const blocked = readChat(badId)
  assert.ok(!blocked.task.sandbox)
  assert.deepEqual(links(blocked).map(l => l.path), ['assets/flux.ai.gateway'])

  const denied = send(badId, '请使用 Sandbox Skill 查看实例 sbx-not-a-visible-instance。')
  assert.deepEqual(links(denied), [])
  const inaccessible = actions.newTask()
  actions.send(inaccessible, psmUsePrompt('flux.ai.restricted_service', 'v1.0.0'))
  assert.deepEqual(links(readChat(inaccessible)), [])
})

test('saving through an IAM timeout fixes the deployed handler and verifies three user requests in the original instance', async () => {
  const {readRuntimeInstance} = await server.ssrLoadModule('/src/platform/instanceRuntime.ts')
  const id = actions.startCase(4)
  actions.fastForward(id)
  const chat = readChat(id)
  const sb = chat.task.sandbox
  assert.equal(chat.task.status, 'completed')
  const [before, timeout, retry, normal] = sb.saveValidation.receipts
  assert.deepEqual(sb.saveValidation.receipts.map(r => [r.rule,r.http,r.retryable,r.rows]), [
    ['timeout',500,false,0], ['timeout',503,true,0], ['allow',200,false,1], ['allow',200,false,1],
  ])
  assert.equal(before.error, 'INTERNAL_ERROR')
  assert.notEqual(before.build, timeout.build)
  assert.equal(timeout.error, 'IAM_TIMEOUT')
  assert.equal(timeout.before, timeout.after)
  assert.equal(timeout.key, retry.key)
  assert.notEqual(normal.key, retry.key)
  assert.deepEqual(sb.saveRows,[retry.key,normal.key])
  assert.equal(new Set(sb.saveValidation.receipts.map(r => r.logId)).size,4)
  const model = readRuntimeInstance(chat.state,sb.id)
  assert.ok(model.mocks.some(mock => mock.target === 'iam.authorize' && mock.fields.模拟响应 === '允许'))
  assert.ok(model.traffic.some(route => route.target === 'flux.ai.delivery'))
  assert.ok(model.dataStores.some(store => store.target === sb.db && store.rows.length === 2))
  assert.ok(model.dataStores.some(store => store.target === sb.id+'-redis' && store.rows.some(([k,v])=>k===retry.key && v==='saved')))
  for (const r of sb.saveValidation.receipts) {
    assert.equal(sb.serviceLogs.filter(log => log.id === r.logId).length,2)
    assert.ok(workspaceFiles(chat.task,chat.state).find(f => f.path === 'evidence/save-requests.json').body.includes(r.logId))
  }
  assert.match(currentReport(chat), /BOE\/PPE/)
  assert.ok(!currentReport(chat).includes('retries='))
})

test('RD B reuses RD A’s checked baseline and verifies an expired key retrieves and refills the cache', async () => {
  const first = actions.startCase(1)
  actions.fastForward(first)
  const a = readChat(first)
  const saved = a.state.assets.find(asset => asset.psm === 'flux.ai.delivery')
  assert.equal(saved.createdBy, 'RD A')
  assert.equal(saved.lastCheck.status,'published')
  assert.equal(saved.config['flux.ai.delivery.startup'],'demo')
  assert.ok(!a.task.sandbox.saveRows)
  const again = actions.startCase(1)
  actions.fastForward(again)
  assert.ok(!readChat(again).task.steps.some(st => st.tools.some(tool => tool.name === '保存 PSM 环境资产')))
  const id = actions.startCase(2)
  actions.fastForward(id)
  const b = readChat(id)
  assert.equal(b.task.owner,'RD B')
  assert.notEqual(b.task.sandbox.id,a.task.sandbox.id)
  assert.ok(!b.task.steps.some(st => st.tools.some(tool => tool.name === '保存 PSM 环境资产')))
  const {key,originReads,cached} = b.task.sandbox.cacheValidation
  assert.equal(originReads,1)
  assert.equal(cached,'agent-42')
  assert.match(currentReport(b), /cache=miss/)
  const {readRuntimeInstance} = await server.ssrLoadModule('/src/platform/instanceRuntime.ts')
  const model = readRuntimeInstance(b.state,b.task.sandbox.id)
  assert.ok(model.dataStores.some(store => store.rows.some(([k,v]) => k === key && v === cached)))
  assert.deepEqual(b.task.sandbox.serviceLogs.filter(l=>l.message.includes('source_reads=')).map(l=>l.message.match(/cache=(\w+)/)[1]), ['hit','miss','hit'])
})

test('natural save retry request with explicit PSMs runs the same three acceptance checks', () => {
  const id = actions.newTask()
  send(id,'修一下 flux.ai.gateway 和 flux.ai.delivery 保存失败后的重试逻辑，验证 IAM 超时场景。')
  actions.fastForward(id)
  const {task} = readChat(id)
  assert.equal(task.sandbox.saveValidation.receipts.length,4)
  assert.equal(task.evidence.filter(e=>e.status==='passed').length,3)
  assert.ok(task.evidence.some(e=>e.name==='依赖恢复后重试' && e.status ==='passed'))
})

test('a cache request without context asks for the service and then runs the original assertion', () => {
  const id = actions.newTask()
  const waiting = send(id,'改完缓存逻辑了，帮我测一下 Key 过期后能不能正常重新加载。')
  assert.ok(!waiting.task.sandbox)
  assert.match(text(waiting.turns.at(-1)),/哪个服务/)
  send(id,'用 Gateway 和 Delivery。')
  actions.fastForward(id)
  const chat = readChat(id)
  assert.equal(chat.task.sandbox.cacheValidation.originReads, 1)
  assert.equal(chat.task.evidence.some(e=>e.name==='缓存过期后重新加载' && e.status==='passed'), true)
})

test('a natural repair follow-up to a ready environment reuses its running instance', () => {
  const id = actions.startCase(1)
  actions.fastForward(id)
  const sb = readChat(id).task.sandbox.id
  send(id,'修一下智能体保存失败后的重试逻辑，验证 IAM 超时场景。')
  actions.fastForward(id)
  const task = readChat(id).task
  assert.equal(task.sandbox.id,sb)
  assert.equal(task.sandbox.saveValidation.receipts.length,4)
})

test('an explicit environment-only request preserves the test scope even when it names retry or cache', () => {
  for (const goal of ['稍后我自己测试 IAM 超时重试', '先别测试缓存过期']) {
    const id = actions.newTask()
    actions.send(id, '只准备 Gateway 和 Delivery 的环境，' + goal + '。')
    actions.fastForward(id)
    const { task } = readChat(id)
    assert.equal(task.status, 'completed')
    assert.equal(task.sandbox.readiness, 'ready')
    assert.equal(task.sandbox.saveValidation, undefined)
    assert.equal(task.sandbox.cacheValidation, undefined)
    assert.ok(!task.sandbox.saveRows?.length)
  }
})
