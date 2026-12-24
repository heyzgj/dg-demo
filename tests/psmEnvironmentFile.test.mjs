import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import { after, before, test } from 'node:test'
import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { createServer } from 'vite'

let server, preview, resolveBaseline, psmConfiguration, psmDirectories, PsmConfigDialog

before(async () => {
  server = await createServer({
    configFile: false,
    appType: 'custom',
    server: { middlewareMode: true, hmr: false, watch: null },
    optimizeDeps: { noDiscovery: true },
    logLevel: 'error',
  })
  preview = await server.ssrLoadModule('/src/previewDemo.ts')
  ;({ psmConfiguration, psmDirectories } = await server.ssrLoadModule('/src/platform/psmConfiguration.ts'))
  ;({ PsmConfigDialog } = await server.ssrLoadModule('/src/platform/PsmConfigDialog.tsx'))
  ;({ resolveBaseline } = await server.ssrLoadModule('/src/platform/baselineData.ts'))
})
after(async () => server?.close())

function fixture() {
  const psm = preview.previewPsm
  const id = 'batch-flux-08'
  const state = {
    user: 'RD A',
    assets: [{ psm, repo: 'flux/preview', version: '—', analysis: { batchId: id } }],
    batches: [{ id, owner: '业务 POC', items: [{ psm }] }],
  }
  preview.installPreviewDemo(state)
  preview.expandPreviewDemo(state)
  return state
}

test('the Preview file is the unmodified source and matches the published baseline, including reference-only paths', async () => {
  const state = fixture()
  const { snapshot } = resolveBaseline(state, preview.previewPsm)
  const file = preview.previewEnvironmentFile(state, snapshot)
  const raw = await readFile(new URL('../src/assets/flux.ai.preview.example.json', import.meta.url), 'utf8')
  assert.equal(file.raw, raw)
  assert.equal(psmConfiguration(state, snapshot).raw, raw)
  const sample = JSON.parse(raw)
  assert.equal(sample.psm, snapshot.psm)
  assert.equal(sample.version, snapshot.version)
  assert.deepEqual(sample.resources, snapshot.resourceDefinitions.map(({ kind, raw }) => ({ type: kind, ...JSON.parse(raw) })))
  for (const [entries, paths, payloads] of [
    [sample.data, snapshot.data, snapshot.dataFileContents],
    [[...sample.mocks, ...sample.traffic], snapshot.traffic, snapshot.trafficFileContents],
  ]) {
    assert.deepEqual(entries.map(entry => entry.file).sort(), [...paths].sort())
    for (const { file, ...value } of entries) {
      assert.deepEqual(value, payloads[file] ? JSON.parse(payloads[file]) : {})
    }
  }
})

test('the Preview file does not carry over to unrelated baselines or accounts without access', () => {
  const state = fixture()
  const { snapshot } = resolveBaseline(state, preview.previewPsm)
  for (const changes of [{ psm: 'flux.ai.gateway' }, { version: 'v1.0.2' }, { runtimeVersion: '2.0.0.1' }, { code: '1872fee' }]) {
    assert.equal(preview.previewEnvironmentFile(state, { ...snapshot, ...changes }), undefined)
  }
  assert.equal(preview.previewEnvironmentFile({ ...state, batches: [] }, snapshot), undefined)
  for (const permission of ['intakeAccess', 'useAccess']) {
    const blocked = { ...state, [permission]: [{ psm: preview.previewPsm, owner: state.user, status: 'pending' }] }
    assert.equal(resolveBaseline(blocked, preview.previewPsm).snapshot, undefined)
  }
})

test('the document and individual resources use the same read-only dialog without a submit footer', async () => {
  const { FilePreviewDialog } = await server.ssrLoadModule('/src/platform/FileConfigViewer.tsx')
  const state = fixture()
  const { snapshot } = resolveBaseline(state, preview.previewPsm)
  const source = preview.previewEnvironmentFile(state, snapshot)
  const file = { id: source.name, ...source }
  for (const props of [
    { title: '完整配置', subtitle: snapshot.psm, file },
    { title: 'demo.mysql.preview', file: { id: 'mysql', name: '资源配置', raw: '{}', language: 'json' } },
  ]) {
    const dialog = renderToStaticMarkup(createElement(FilePreviewDialog, props))
    assert.match(dialog, /<dialog[^>]+data-variant="reader"/)
    assert.ok(dialog.includes(props.title) && dialog.includes(props.file.name))
    assert.match(dialog, /aria-label="复制原文"/)
    assert.match(dialog, /aria-label="关闭详情"/)
    assert.match(dialog, /tabindex="0"/i)
    assert.doesNotMatch(dialog, /<footer|<textarea|<input/)
  }
})

test('complete configuration uses the supplied raw file ahead of any Demo fallback', () => {
  const state = fixture()
  const { snapshot } = resolveBaseline(state, preview.previewPsm)
  const environmentFile = { name: 'saved.yaml', raw: 'a: 1\n' }
  assert.deepEqual(psmConfiguration(state, { ...snapshot, environmentFile }), environmentFile)
})

test('structured baselines export their own resources and materials without editing history or inventing file contents', () => {
  const state = fixture()
  const snapshot = {
    psm: 'flux.ai.worker', version: 'v2', components: ['MySQL'], config: { port: 1234 },
    data: ['input.sql', 'unknown.json'], traffic: ['route.json'], mocks: ['m.json'],
    dataFileContents: { 'input.sql': 'SELECT 1;\n' }, trafficFileContents: { 'route.json': '{"target":"worker"}' },
    resourceDefinitions: [{ name:'db.worker', kind:'MySQL', raw:'{"database":"worker"}' }]
  }
  const before = structuredClone(snapshot)
  const file = psmConfiguration(state, snapshot)
  const config = JSON.parse(file.raw)
  assert.equal(file.name, 'flux.ai.worker.json')
  assert.equal(config.psm, snapshot.psm)
  assert.equal(config.version, 'v2')
  assert.deepEqual(config.config, snapshot.config)
  assert.deepEqual(config.resources, [{resource:'db.worker',type:'MySQL',database:'worker'}])
  assert.deepEqual(config.data, [{file:'input.sql',raw:'SELECT 1;\n'},{file:'unknown.json'}])
  assert.deepEqual(config.traffic, [{file:'route.json',target:'worker'}])
  assert.deepEqual(config.mocks, [{file:'m.json'}])
  assert.deepEqual(snapshot, before)
})

test('the Preview directory opens the YAML with three working references and one traffic document', async () => {
  const state = fixture()
  const { snapshot } = resolveBaseline(state, preview.previewPsm)
  const original = structuredClone(snapshot)
  const directories = psmDirectories(state, snapshot)
  assert.deepEqual(directories.map(d => d.cluster), ['default', 'cluster-2'])
  const [{ files }, second] = directories
  assert.deepEqual(second.files.map(f => f.path), ['sandbox.yaml', 'traffic.json', 'data/rds.dat'])
  for (const file of second.files) {
    const url = new URL('../src/assets/preview-config/cluster-2/' + file.path, import.meta.url)
    assert.equal(file.raw, await readFile(url, 'utf8'))
    assert.notEqual(file.raw, files.find(f => f.path === file.path).raw)
  }
  assert.deepEqual(files.map(f => f.path), ['sandbox.yaml', 'traffic.json', 'data/rds.dat', 'data/redis.dat'])
  for (const file of files) {
    const url = new URL('../src/assets/preview-config/' + file.path, import.meta.url)
    assert.equal(file.raw, await readFile(url, 'utf8'))
  }
  const traffic = JSON.parse(files[1].raw)
  assert.equal(traffic.mockrule.schema_version, 1)
  assert.ok(traffic.mockrule.data.http && traffic.mockrule.data.rpc && traffic.middlewares)
  assert.ok(traffic.ingress_routes.rules.every(r => r.psm === snapshot.psm))
  const html = renderToStaticMarkup(createElement(PsmConfigDialog, { ...snapshot, directories }))
  assert.match(html, /aria-current="true"[^>]*title="sandbox.yaml"/)
  assert.equal((html.match(/class="psm-source-link"/g) ?? []).length, 3)
  assert.equal((html.match(/aria-label="复制原文"/g) ?? []).length, 1)
  assert.doesNotMatch(html, /aria-haspopup="menu"|<footer|<textarea|<input/)
  assert.deepEqual(snapshot, original)
})

test('only an unchanged Preview demo gets example files, saved and reference-only files stay distinct', () => {
  const state = fixture()
  const { snapshot } = resolveBaseline(state, preview.previewPsm)
  const path = snapshot.data[0]
  for (const overrides of [{ version: 'v2' }, { code: 'other' }, { psm: 'another.psm' }]) {
    assert.equal(psmDirectories(state, { ...snapshot, ...overrides })[0].files[0].path, 'resources.json')
  }
  snapshot.dataFileContents[path] = '  saved verbatim\n'
  const [dir] = psmDirectories(state, snapshot)
  assert.equal(dir.files.find(f => f.path === path).raw, '  saved verbatim\n')
  assert.equal(dir.files.find(f => f.path === preview.previewTrafficReference).raw, undefined)
  assert.ok(!dir.files.some(f => f.path === 'traffic.json'))
  snapshot.environmentFile = { name: 'sandbox.yaml', raw: '# preserved\n' }
  const [saved] = psmDirectories(state, snapshot)
  assert.deepEqual(saved.files[0], { path: 'sandbox.yaml', raw: '# preserved\n' })
})

test('only existing, local YAML references become links, with cluster-local file selection', () => {
  const state = fixture()
  const { snapshot } = resolveBaseline(state, preview.previewPsm)
  const raw = [
    'data: ./data/missing.dat', 'traffic: "./traffic.json" # available', 'data: ./data/../outside',
    'data: https://example.com', 'command: ./traffic.json', 'data: ./data/only-in-second.dat',
  ].join('\n')
  const directories = [
    { cluster: 'default', files: [{ path: 'traffic.json', raw: '{}' }, { path: 'sandbox.yaml', raw }] },
    { cluster: 'second', files: [{ path: 'data/only-in-second.dat', raw: 'other cluster content' }] },
  ]
  assert.deepEqual(psmDirectories(state, { ...snapshot, environmentDirectories: directories }), directories)
  const html = renderToStaticMarkup(createElement(PsmConfigDialog, { ...snapshot, directories }))
  assert.match(html, /role="group" aria-label="default"/)
  assert.match(html, /role="group" aria-label="second"/)
  assert.doesNotMatch(html, /aria-haspopup="menu"|集群：|v1\.0\.1/)
  assert.equal((html.match(/aria-current="true"/g) ?? []).length, 1)
  assert.equal((html.match(/class="psm-source-link"/g) ?? []).length, 1)
  assert.match(html, /class="psm-source-link">\.\/traffic.json/)
  assert.doesNotMatch(html, /other cluster content/)
})

test('configuration paths without raw contents are visible but cannot be copied', () => {
  const directories = [{ files: [{ path: 'traffic.json' }] }]
  const html = renderToStaticMarkup(createElement(PsmConfigDialog, { psm: 'test.app', version: 'v1', directories }))
  assert.match(html, /traffic.json/)
  assert.match(html, /未取得配置原文/)
  assert.doesNotMatch(html, /复制原文|文件源码/)
})

test('directories prefer default, keep raw file names, and avoid guessing legacy cluster names', () => {
  const render = directories => renderToStaticMarkup(createElement(PsmConfigDialog, {
    psm: 'sample.hello.api', directories,
  }))
  const html = render([
    { cluster: 'other', files: [{ path: 'sandbox.yaml', raw: 'other-content' }] },
    { cluster: 'default', files: [
      { path: 'traffic.json', raw: '{}' }, { path: 'sandbox-spec.yaml', raw: 'primary-content' },
    ] },
  ])
  assert.match(html, /aria-current="true"[^>]*title="sandbox-spec.yaml"/)
  assert.match(html, /primary-content/)
  assert.doesNotMatch(html, /other-content/)
  const legacy = render([{ files: [{ path: 'resources.json', raw: '{}' }] }])
  assert.match(legacy, /sample.hello.api/)
  assert.doesNotMatch(legacy, /default|未标注集群|aria-expanded/)
  const empty = render([{ cluster: 'default', files: [] }])
  assert.match(empty, /暂无配置/)
  assert.doesNotMatch(empty, /复制原文/)
})
