import assert from 'node:assert/strict'
import { after, before, test } from 'node:test'
import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { createServer } from 'vite'

let server, DirectoryTabs, AssetFilter, AnalysisReceipt, BatchProgress
before(async () => {
  server = await createServer({
    configFile: false,
    appType: 'custom',
    logLevel: 'error',
    server: { middlewareMode: true, hmr: false, ws: false, watch: null },
    optimizeDeps: { noDiscovery: true },
  })
  ;({ DirectoryTabs, AssetFilter } = await server.ssrLoadModule('/src/platform/AssetFilter.tsx'))
  ;({ AnalysisReceipt, BatchProgress } = await server.ssrLoadModule('/src/platform/AnalysisReceipt.tsx'))
})
after(async () => server?.close())

const render = (component, props) => renderToStaticMarkup(createElement(component, props))

test('all three directory tabs remain visible and distinguish a reusable configuration from an instance', () => {
  for (const active of ['templates', 'assets', 'instances']) {
    const html = render(DirectoryTabs, { active, onChange: assert.fail })
    assert.match(html, /业务环境.*PSM 默认配置.*实例列表/)
    assert.equal(html.match(/role="tab"/g)?.length, 3)
    assert.match(html, new RegExp('aria-selected="true"[^>]+id="env-tab-' + active + '"'))
    assert.doesNotMatch(html, /我管理的|我收藏的/)
  }
  assert.match(render(AssetFilter, { scope: 'managed' }), /我收藏的.*aria-pressed="true".*我管理的.*全部/)
})

test('the business receipt follows the environment through analysis, failure and recovery', () => {
  const receipt = (environment) =>
    render(AnalysisReceipt, { source: { name: '联调', environment }, close: assert.fail })
  const active = receipt({ job: { psms: ['a.b.c', 'd.e.f'], ticks: 0 } })
  assert.match(active, /2 个服务.*分析服务依赖.*可先离开.*飞书通知.*查看进度/)
  assert.doesNotMatch(active, /分钟|排队|启动实例/)
  const failed = receipt({ failure: { reason: '缺少启动配置' } })
  assert.match(failed, /分析失败.*缺少启动配置.*查看详情/)
  assert.doesNotMatch(failed, /查看进度|就绪/)
  assert.match(receipt({ version: 1 }), /已就绪.*复制使用指令.*启动沙箱/)
})

test('independent defaults show partial outcomes and lead to a single-service retry', () => {
  const items = [{ status: 'saved' }, { status: 'failed' }]
  const received = (status) => render(AnalysisReceipt, { source: { items, status }, close: assert.fail })
  assert.match(received('running'), /分别生成默认配置.*PSM 默认配置.*飞书通知/)
  assert.match(received('completed'), /1 个可用，1 个失败.*重试/)
  const progress = (...statuses) =>
    render(BatchProgress, { rows: statuses.map((analysisStatus) => ({ analysisStatus })) })
  assert.match(progress('ready', 'failed'), /1 个可用，1 个失败.*单独重试/)
  assert.match(progress('ready', 'in-progress'), /1 个可用，1 个分析中.*可先离开/)
  assert.doesNotMatch(progress('ready', 'ready'), /失败|重试|分析中/)
})
