import assert from 'node:assert/strict'
import { after, before, test } from 'node:test'
import { createServer } from 'vite'

let server, environmentMap, groupedNodes
before(async () => {
  server = await createServer({
    configFile: false,
    appType: 'custom',
    server: { middlewareMode: true, hmr: false, ws: false, watch: null },
    optimizeDeps: { noDiscovery: true },
    logLevel: 'error',
  })
  ;({ environmentMap, groupedNodes } = await server.ssrLoadModule('/src/platform/environmentMap.ts'))
})
after(async () => server?.close())

const psm = 'test.app.gateway'
const directory = (owner, config, cluster = 'default') => ({
  path: owner + '/' + cluster + '/traffic.json',
  raw: JSON.stringify(config),
})

test('ingress records the explicit destination, separate from the owning PSM and a local outbound rule', () => {
  const target = 'test.app.orders'
  const data = { http: { 'api.test': { rules: [{ action: 'local', path: '/search' }] } } }
  const config = {
    mockrule: { data },
    ingress_routes: {
      rules: [{ domain: 'orders.test', psm: target, path: '/orders' }, { path: '/unknown' }],
    },
  }
  const routes = environmentMap([psm], [directory(psm, config, 'review')]).filter(
    (i) => i.section === 'local',
  )
  const [outbound, inbound, incomplete] = routes
  assert.equal(routes.length, 3)
  assert.ok(!outbound.ingress)
  assert.equal(inbound.ingress, true)
  assert.equal(inbound.destination, target)
  assert.equal(inbound.psm, psm)
  assert.equal(inbound.cluster, 'review')
  assert.equal(inbound.description, '/orders → ' + target)
  assert.equal(incomplete.destination, undefined)
})

test('wildcards stay distinct from literal destinations for HTTP, RPC and fallbacks', () => {
  const group = { rules: [{ action: 'passthrough' }], fallback: { action: 'reject' } }
  const data = {
    http: { '*': group, 所有目标: group },
    rpc: { '*': { protocols: { thrift: group } }, 'demo.profile': { protocols: { grpc: group } } },
  }
  const routes = environmentMap([psm], [directory(psm, { mockrule: { data } })]).filter(
    (i) => i.section !== 'service',
  )
  assert.equal(groupedNodes(routes).length, 8)
  for (const action of ['passthrough', 'fallback']) {
    const scoped = routes.filter((i) => i.section === action)
    assert.deepEqual(
      scoped.filter((i) => i.wildcard).map((i) => i.type),
      ['HTTP', 'Thrift'],
    )
    assert.deepEqual(
      scoped.filter((i) => !i.wildcard).map((i) => i.type),
      ['HTTP', 'gRPC'],
    )
  }
})

test('matching rule IDs and paths do not hide different filters, mock bodies, or status codes', () => {
  const rule = {
    action: 'mock',
    rule_id: 'orders',
    http_method: 'GET',
    path: '/orders',
    status_code: 200,
    mock_data: '{}',
  }
  const variants = [
    rule,
    rule,
    { ...rule, mock_data: '[]' },
    { ...rule, status_code: 204 },
    { ...rule, filters: [{ filterType: 'header', value: { client: 'test' } }] },
  ]
  const owners = variants.map((_, i) => psm + i)
  const files = variants.map((value, i) =>
    directory(owners[i], {
      mockrule: { data: { http: { 'api.test': { rules: [value] } } } },
    }),
  )
  const nodes = groupedNodes(environmentMap(owners, files).filter((i) => i.section === 'mock'))
  assert.equal(nodes.length, 4)
  assert.deepEqual(
    nodes[0].items.map((i) => i.file),
    [files[0].path, files[1].path],
  )
  assert.deepEqual(
    nodes.slice(1).map((node) => node.items[0].psm),
    owners.slice(2),
  )
})

test('a shared component keeps its separate per-service data files', () => {
  const owners = [psm, 'test.app.worker']
  const files = owners.map((owner, i) => ({
    path: owner + '/default/sandbox.yaml',
    raw: 'component:\n  - type: tcc\n    psm: demo.tcc.shared\n    data: ./data/' + i + '.json',
  }))
  const nodes = groupedNodes(environmentMap(owners, files).filter((i) => i.section === 'component'))
  assert.equal(nodes.length, 1)
  assert.deepEqual(
    nodes[0].items.map((item) => item.source[0]),
    owners.map((owner, i) => owner + '/default/data/' + i + '.json'),
  )
})
