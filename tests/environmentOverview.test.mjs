import assert from 'node:assert/strict'
import { after, before, test } from 'node:test'
import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { createServer } from 'vite'

let server, EnvironmentOverview, groupFiles
before(async () => {
  server = await createServer({
    configFile: false,
    appType: 'custom',
    server: { middlewareMode: true, hmr: false, ws: false, watch: null },
    optimizeDeps: { noDiscovery: true },
    logLevel: 'error',
  })
  ;({ EnvironmentOverview } = await server.ssrLoadModule('/src/platform/EnvironmentOverview.tsx'))
  ;({ groupFiles } = await server.ssrLoadModule('/src/environment.ts'))
})
after(async () => server?.close())

const render = (psms, files = groupFiles(psms)) =>
  renderToStaticMarkup(createElement(EnvironmentOverview, { psms, files, onFile: assert.fail }))

test('overview links services, initial data and rules to their respective read-only source files', () => {
  const html = render(['flux.ai.gateway', 'flux.ai.worker'])
  assert.match(html, /title="flux.ai.worker\/default\/sandbox.yaml"/)
  assert.match(html, /title="flux.ai.worker\/default\/data\/tcc.json"/)
  assert.match(html, /title="flux.ai.gateway\/default\/traffic.json"/)
  for (const label of ['Mock', '透传', '拒绝', '未命中规则时']) assert.ok(html.includes(label))
  const disclosure = html.match(/<button[^>]*aria-expanded="false".*?<\/button>/g)
  assert.ok(disclosure.some((button) => button.includes('所有目标') && button.includes('2 个来源')))
  assert.doesNotMatch(html, /复制修改指令|可调整项|aria-haspopup="dialog"|编辑/)
})

test('the active cluster controls both the visible components and their file locations', () => {
  const psms = ['flux.ai.worker']
  const first = groupFiles(psms)
  const other = first.map((f) => ({
    path: f.path.replace('/default/', '/cluster-2/'),
    raw: f.raw.replace('demo.tcc.worker', 'demo.tcc.alternate'),
  }))
  const html = render(psms, [...first, ...other])
  assert.match(html, /选择集群：default/)
  assert.match(html, /demo.tcc.worker/)
  assert.doesNotMatch(html, /cluster-2|demo.tcc.alternate/)
})

test('shared component references stay grouped, and missing data never links to another file', () => {
  const psms = ['flux.ai.worker', 'flux.ai.router']
  const shared = groupFiles(psms).map((f) => ({
    ...f,
    raw: f.raw.replace('demo.tcc.router', 'demo.tcc.worker'),
  }))
  const html = render(psms, shared)
  assert.equal(html.match(/demo.tcc.worker/g)?.length, 1)
  assert.match(html, /demo\.tcc\.worker<\/b><small>TCC · 2 个来源/)
  assert.match(html, /aria-description="关联服务 flux\.ai\.worker、flux\.ai\.router"/)
  const missing = render(
    [psms[0]],
    shared.filter((f) => !f.path.endsWith('tcc.json')),
  )
  assert.match(missing, /文件不可用/)
  assert.doesNotMatch(missing, /title="[^"]*tcc.json"/)
  assert.doesNotMatch(render(psms, []), /flux.ai|<button/)
})

test('the overview keeps fallback exceptions and shows the actual ingress target and mock status', () => {
  const http = {
    '*': { fallback: { action: 'reject' } },
    'uniform.test': { fallback: { action: 'reject' } },
    'exception.test': { fallback: { action: 'passthrough' } },
    'mock.test': { rules: [{ action: 'mock', http_method: 'GET', path: '/check', status_code: 204 }] },
  }
  const config = {
    mockrule: { data: { http } },
    ingress_routes: { rules: [{ domain: 'in.test', path: '/orders', psm: 'test.app.orders' }] },
  }
  const html = render(
    ['test.app.gateway'],
    [{ path: 'test.app.gateway/default/traffic.json', raw: JSON.stringify(config) }],
  )
  assert.match(html, /所有目标/)
  assert.doesNotMatch(html, /uniform\.test/)
  assert.match(html, /exception\.test.{0,800}透传/)
  assert.match(html, /HTTP · GET \/check · 204/)
  assert.match(html, /HTTP · \/orders → test\.app\.orders/)
  assert.match(html, /入站/)
})
test('a wildcard in one service does not suppress a fallback from another service', () => {
  const files = ['test.app.a', 'test.app.b'].map((owner, i) => ({
    path: owner + '/default/traffic.json',
    raw: JSON.stringify({
      mockrule: { data: { http: { [i ? 'one.test' : '*']: { fallback: { action: 'reject' } } } } },
    }),
  }))
  const html = render(['test.app.a', 'test.app.b'], files)
  assert.match(html, /aria-description="关联服务 test\.app\.a"[^>]*>[^]*?所有目标/)
  assert.match(html, /aria-description="关联服务 test\.app\.b"[^>]*>[^]*?one\.test/)
})
