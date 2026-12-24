import assert from 'node:assert/strict'
import { after, before, beforeEach, test } from 'node:test'
import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { createServer } from 'vite'

const store = new Map()
let vite,
  actions,
  filesForTurn,
  DocumentText,
  exportReportMarkdown,
  reportDetails,
  archivedReportDetails
before(async () => {
  globalThis.localStorage = {
    getItem: (k) => store.get(k) ?? null,
    setItem: (k, v) => store.set(k, v),
  }
  vite = await createServer({
    configFile: false,
    appType: 'custom',
    server: { middlewareMode: true, hmr: false, watch: null, ws: false },
    optimizeDeps: { noDiscovery: true },
    logLevel: 'error',
  })
  ;({ actions } = await vite.ssrLoadModule('/src/engine.ts'))
  ;({ filesForTurn } = await vite.ssrLoadModule('/src/turnModel.ts'))
  ;({ DocumentText } = await vite.ssrLoadModule('/src/chat/ArtifactViewer.tsx'))
  ;({ exportReportMarkdown } = await vite.ssrLoadModule(
    '/src/bitsEntityLinks.ts',
  ))
  ;({ reportDetails, archivedReportDetails } = await vite.ssrLoadModule(
    '/src/chat/reportDetails.ts',
  ))
})
after(async () => {
  await vite.close()
  delete globalThis.localStorage
})
beforeEach(() => actions.reset())

function read(id) {
  const { state } = JSON.parse(store.get('sandbox.studio.demo.v1'))
  const task = state.tasks.find((t) => t.id === id)
  return { task, state }
}
function artifact(id, path, turnId) {
  const { state, task } = read(id)
  const turn = turnId
    ? task.turns.find((t) => t.id === turnId)
    : task.turns.at(-1)
  return filesForTurn(task, turn, state).find((f) => f.path === path)
}
const env = 'reports/environment.md'
const onboarding = 'reports/psm-onboarding.md'
const definition = 'reports/template-definition.md'

test('a published asset leads its report and existing references each link in place only once', () => {
  const id = actions.startCase(9)
  actions.fastForward(id)
  actions.send(id, '确认发布 flux.ai.delivery 的新基准。')
  const { state, task } = read(id)
  const file = artifact(id, 'reports/asset-check.md')
  const check = task.assetCheck
  const href = '#/bits/assets/' + check.psm
  const all = [...file.body.matchAll(/\]\((#\/bits\/[^)]+)\)/g)].map(
    (m) => m[1],
  )
  assert.deepEqual(all.filter(link => link.startsWith('#/bits/assets/')), [href])
  assert.ok(file.body.includes('检查前版本：' + check.previousVersion))
  assert.ok(file.body.includes('检查结束时的生效版本：' + check.effectiveVersion))
  assert.equal(new Set(all).size, all.length)
  assert.match(
    file.body,
    /## 现有引用[\s\S]*\[模板 [^\]]+\]\(#\/bits\/templates\/[^)]+\) 引用/,
  )
  const tm = check.templateRefs.find((ref) =>
    state.templates.some(
      (t) =>
        t.id === ref.id &&
        (t.owner === task.owner || t.visibility === 'Public'),
    ),
  )
  const old = {
    ...file,
    body:
      '# PSM 环境资产检查\n\n' +
      check.psm +
      ' 已通过检查。\n\n- 检查结束时的生效版本：' +
      check.effectiveVersion +
      '\n\n## 现有引用\n\n- 模板 `' +
      tm.id +
      '` ' +
      'v1.0.0' +
      ' 引用 ' +
      tm.assetVersion +
      '。\n\n## Bits 详情\n\n- [模板 ' +
      tm.id +
      '](#/bits/templates/' +
      tm.id +
      ')\n- [' +
      check.psm +
      ' ' +
      check.previousVersion +
      '](' +
      href + '%40' +
      check.previousVersion +
      ')\n- [' +
      check.psm +
      ' ' +
      check.effectiveVersion +
      '](' +
      href + '%40' +
      check.effectiveVersion +
      ')\n',
  }
  const restored = archivedReportDetails(old, state, task.owner)
  assert.equal(
    restored.body.match(/\]\((#\/bits\/[^)]+)\)/)[1],
    href + '%40' + check.effectiveVersion,
  )
  assert.equal(
    restored.body.match(new RegExp('#/bits/templates/' + tm.id, 'g')).length,
    1,
  )
  assert.equal(
    archivedReportDetails(restored, state, task.owner).body,
    restored.body,
  )
})

test('8/8 audit points to the original analysis even when its owner has no PSM use grant', async () => {
  const id = actions.startCase(3)
  actions.fastForward(id)
  actions.confirmBatch(id)
  actions.fastForward(id)
  const batchId = read(id).task.batchId,
    psm = 'flux.ai.audit'
  const request = actions.requestBatchPermission(batchId, psm)
  actions.reviewBatchPermission(request, 'approved')
  actions.fastForwardBatch(batchId)
  const { task, state } = read(id)
  const { hasUseAccess } = await vite.ssrLoadModule('/src/psmIntake.ts')
  assert.equal(hasUseAccess(state, psm, task.owner), false)
  const report = artifact(id, onboarding)
  assert.match(report.body, /8\/8 个服务可复用/)
  const target = '#/bits/assets/' + psm + '%3Fattempt%3D' + batchId
  const html = renderToStaticMarkup(
    createElement(DocumentText, { text: report.body }),
  )
  assert.ok(html.includes('href="' + target + '"'))
  assert.ok(!report.body.includes('#/bits/assets/' + psm + '%40'))
  const old = {
    ...report,
    body: report.body
      .split('\n')
      .filter((line) => !line.includes(target))
      .join('\n'),
  }
  assert.ok(archivedReportDetails(old, state, task.owner).body.includes(target))
  assert.ok(!archivedReportDetails(old, state, 'RD B').body.includes(target))
})

test('blocked and recovered reports link the observed instance and keep the blocked snapshot intact', () => {
  const id = actions.startVariant('startup-blocked')
  actions.fastForward(id)
  const { task } = read(id)
  const original = artifact(id, env)
  const sb = task.sandbox
  const first = task.turns.at(-1).id
  assert.ok(original.body.includes('](#/bits/instances/' + sb.id + ')'))
  assert.ok(
    original.body.includes('](#/bits/templates/' + sb.templateRef.id + ')'),
  )
  assert.ok(original.body.includes('not-ready'))
  const receipt = JSON.parse(artifact(id, 'results/sandbox.json').body)
  assert.deepEqual(receipt.template_ref, sb.templateRef)
  assert.deepEqual(
    receipt.services.map((s) => s.asset_version),
    sb.services.map((s) => s.version),
  )
  actions.send(id, '平台已释放保留规则，Gateway 启动也已恢复，请在原实例复验。')
  actions.fastForward(id)
  assert.equal(artifact(id, env, first).body, original.body)
  assert.ok(
    artifact(id, env).body.includes('](#/bits/instances/' + sb.id + ')'),
  )
  assert.ok(artifact(id, env).versions.some((v) => v.body === original.body))
})

test('completed intake and saved templates link the current asset and original attempt, never draft template IDs', () => {
  const id = actions.startCase(3)
  actions.fastForward(id)
  const draft = artifact(id, onboarding)
  const first = read(id).task.turns.at(-1).id
  assert.doesNotMatch(draft.body, /#\/bits\/(?:assets|templates)\//)
  actions.send(id, '确认范围，提交批量分析。')
  actions.fastForward(id)
  const body = artifact(id, onboarding).body
  assert.match(body, /\[flux\.ai\.delivery\]\(#\/bits\/assets\/flux\.ai\.delivery\)/)
  assert.ok(
    body.includes(
      '#/bits/assets/flux.ai.audit%3Fattempt%3D' + read(id).task.batchId,
    ),
  )
  assert.equal(artifact(id, onboarding, first).body, draft.body)

  const proposal = actions.startVariant('poc-template')
  const tm = read(proposal).task.definitionRequest.definition
  const href = '#/bits/templates/' + tm.id
  const before = read(proposal).task.turns.at(-1).id
  assert.ok(!artifact(proposal, definition).body.includes(href))
  actions.send(proposal, '确认将模板 ' + tm.id + ' 保存到平台。')
  assert.ok(artifact(proposal, definition).body.includes(href))
  assert.ok(!artifact(proposal, definition, before).body.includes(href))
})

test('web exports resolve the selected snapshot against the deployment and preview renders native safe anchors', () => {
  const id = actions.startCase(1)
  actions.fastForward(id)
  const report = artifact(id, env)
  const instance = read(id).task.sandbox.id
  const html = renderToStaticMarkup(
    createElement(DocumentText, {
      text:
        report.body +
        '\n[无效编码](#/bits/templates/%FF)\n[外部](javascript:alert(1))',
    }),
  )
  assert.ok(html.includes('href="#/bits/instances/' + instance + '"'))
  assert.ok(html.includes('href="#/bits/assets/flux.ai.gateway"'))
  assert.ok(
    !html.includes('href="javascript:') &&
      !html.includes('href="#/bits/templates/%FF'),
  )
  const qualified = exportReportMarkdown(
    report.body,
    'https://demo.example/workspace/v2/index.html?temporary=1#/agent',
  )
  assert.ok(
    qualified.includes(
      '](https://demo.example/workspace/v2/index.html#/bits/instances/' +
        instance +
        ')',
    ),
  )
  assert.ok(
    qualified.includes(
      'workspace/v2/index.html#/bits/assets/flux.ai.gateway)',
    ),
  )
  assert.ok(!qualified.includes('?temporary=1'))
  assert.equal(
    exportReportMarkdown(report.body, 'file:///private/demo.html#/agent'),
    report.body,
  )
  const quoted = '```text\n[原始输入](#/bits/assets/example.psm.one)\n```'
  assert.equal(exportReportMarkdown(quoted, 'https://demo.example'), quoted)
})

test('legacy reports recover recorded IDs and cannot link another identity’s private template, instance, or batch', () => {
  const id = actions.startVariant('startup-blocked')
  actions.fastForward(id)
  const { task, state } = read(id),
    sb = task.sandbox
  const original = {
    ...artifact(id, env),
    body: '# 环境核验记录\n\n- 原实例：`' + sb.id + '`\n- 业务泳道：`' + sb.lane + '`\n',
  }
  const enriched = archivedReportDetails(original, state, task.owner)
  assert.ok(enriched.body.includes('](#/bits/instances/' + sb.id + ')'))
  assert.ok(!original.body.includes('#/bits/instances/'))
  state.templates.push({
    id: 'private_fixture',
    owner: task.owner,
    visibility: 'Private',
  })
  state.batches.push({
    id: 'private-batch',
    owner: task.owner,
    items: [{ psm: 'example.psm.failed' }],
  })
  const refs = {
    instances: [sb.id],
    templates: ['private_fixture'],
    assets: [{ psm: 'example.psm.failed', attemptId: 'private-batch' }],
  }
  assert.equal(reportDetails(state, 'RD B', refs).length, 0)
})

test('3.3 scans order Latest by service release, preserve failures and require confirmation for manual TCC repair', () => {
  const first = actions.replayDeliveryRelease(true)
  const second = actions.replayDeliveryRelease(true)
  const delivery = () => read().state.assets.find(a => a.psm === 'flux.ai.delivery')
  actions.fastForwardBatch(second)
  const newest = delivery().version
  actions.fastForwardBatch(first)
  assert.equal(delivery().version, newest)
  const snapshots = structuredClone(delivery().versions)
  const fail = actions.replayDeliveryRelease(false)
  actions.fastForwardBatch(fail)
  assert.equal(delivery().version, newest)
  assert.deepEqual(delivery().versions, snapshots)
  const build = delivery().lastCheck.targetRelease
  const task = actions.startCase(9)
  actions.fastForward(task)
  assert.equal(read(task).task.assetCheck.status, 'candidate')
  assert.equal(read(task).task.assetCheck.targetRelease, build)
  assert.equal(delivery().version, newest)
  actions.send(task, '确认发布 flux.ai.delivery 的新基准。')
  const saved = delivery().versions.find(v => v.version === delivery().version)
  assert.equal(saved.runtimeVersion, build)
  assert.ok(saved.config['tcc.bootstrap_profile'])
  assert.ok(delivery().checkHistory.some(c => c.trigger === 'scan' && c.status === 'failed' && c.targetRelease === build))
  actions.send(task, '确认发布 flux.ai.delivery 的新基准。')
  assert.equal(delivery().version, saved.version)
})
