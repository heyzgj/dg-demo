import { invokeSave as invokeRoutedSave, readSaveRoute } from './templateRepair'
import { fluxTraffic } from './flux'
import { D, G } from './scenarios'
import type { Evidence, Sandbox, Task } from './types'

export type IamReply = 'timeout' | 'allow'
export interface SaveReceipt {
  logId: string
  at: string
  key: string
  rule: IamReply
  build: string
  http: number
  error?: string
  retryable: boolean
  before: 'pending' | 'saved'
  after: 'pending' | 'saved'
  rows: number
}
export interface SaveFixture {
  key: string
  rule: IamReply
  cache: Record<string, string>
  receipts: SaveReceipt[]
  lastVerification?: string[]
}
export interface CacheFixture {
  key: string
  ttl: number
  origin: string
  cached?: string
  expires: number
  clock: number
  originReads: number
}

export const iamRule = 'iam.authorize · 保存验证'
export const cacheResource = (sb: Sandbox) => sb.id + '-redis'
export const fixedBuild = '8f3a7d2'
const previousBuild = '2c8d6a1'
const endpoint = 'POST /v1/agents/save'
const proof = (name: string, passed: boolean, detail: string): Evidence => ({
  name, status: passed ? 'passed' : 'failed', detail,
})

export function deploySaveService(sb: Sandbox, code: string) {
  const delivery = sb.services.find(s => s.psm === D)
  if (!delivery) throw new Error('保存验证缺少 Delivery。')
  delivery.code = code
  delivery.deployedVersion = 'task-' + code
  delivery.ready = true
  delivery.phase = 'ready'
}

export function prepareSaveValidation(sb: Sandbox) {
  if (sb.saveValidation) return
  const key = 'agent/' + sb.lane + '/draft'
  sb.saveValidation = { key, rule: 'timeout', cache: { [key]: 'pending' }, receipts: [] }
  sb.mocks = [...new Set([...sb.mocks, iamRule])]
  sb.saveRows ??= []
  const path = endpoint + ' → ' + sb.lane + ' / ' + D
  if (!sb.traffic?.includes(path)) (sb.traffic ??= []).push(path)
  deploySaveService(sb, previousBuild)
}

// Each invocation represents one user request. The deployed handler determines which error is returned.
function invokeSave(sb: Sandbox, key: string): SaveReceipt {
  const fixture = sb.saveValidation!
  const delivery = sb.services.find(s => s.psm === D)!
  const accepted = fixture.rule === 'allow'
  const fixed = delivery.code === fixedBuild
  const rows = sb.saveRows!
  const before = fixture.cache[key] === 'saved' || rows.includes(key) ? 'saved' : 'pending'
  if (accepted) {
    if (!rows.includes(key)) rows.push(key)
    fixture.cache[key] = 'saved'
  }
  const at = new Date().toISOString()
  const receipt: SaveReceipt = {
    at,
    logId: sb.id + '-save-' + (fixture.receipts.length + 1),
    key, rule: fixture.rule, build: delivery.deployedVersion!,
    http: accepted ? 200 : fixed ? 503 : 500,
    ...(accepted ? {} : { error: fixed ? 'IAM_TIMEOUT' : 'INTERNAL_ERROR' }),
    retryable: !accepted && fixed,
    before, after: fixture.cache[key] === 'saved' ? 'saved' : 'pending',
    rows: rows.filter(k => k === key).length,
  }
  fixture.receipts.push(receipt)
  const logs = (sb.serviceLogs ??= [])
  logs.push({ source: G, time: at, id: receipt.logId, level: 'INFO', message: endpoint + ' HTTP ' + receipt.http + ' upstream=' + D })
  logs.push({ source: D, time: at, id: receipt.logId, level: accepted ? 'INFO' : 'WARN',
    message: 'iam.authorize mock=' + receipt.rule + ' HTTP ' + receipt.http + ' retryable=' + receipt.retryable +
      ' rule=' + iamRule + ' key=' + key + ' status=' + receipt.after + ' rows=' + receipt.rows })
  return receipt
}

function saveBlocker(sb: Sandbox) {
  const ready = sb.status === 'running' && sb.readiness === 'ready' &&
    [G,D].every(psm => sb.services.some(svc => svc.psm === psm && svc.ready !== false))
  if (!ready) return 'Gateway 和 Delivery 尚未在这个实例就绪。'
  if (!sb.mocks.includes(iamRule)) return '实例中没有用于这次验证的 IAM Mock。'
  const route = readSaveRoute(sb)
  if (route?.mock || route?.deliveredTo !== D) return '保存请求没有路由到本泳道的 Delivery。'
}

function canVerifySave(t: Task) {
  const reason = saveBlocker(t.sandbox!)
  if (!reason) return true
  t.result = reason
  t.status = 'blocked'
  t.evidence = [proof('保存验证条件', false, reason)]
  return false
}

export function firstSaveValidation(t: Task) {
  const sb = t.sandbox!
  prepareSaveValidation(sb)
  if (!canVerifySave(t)) return
  const fixture = sb.saveValidation!
  const r = invokeSave(sb, fixture.key)
  t.evidence = [proof('IAM 超时', r.retryable && r.after === 'pending',
    'HTTP ' + r.http + ' / ' + r.error + '，retryable=' + r.retryable + '；' + r.key +
    ' 仍为 ' + r.after + '。LogID ' + r.logId)]
  t.firstEvidence = structuredClone(t.evidence)
  t.result = 'IAM 超时后保存接口返回通用错误，待保存记录仍为 pending。我已保留本次请求及实例。'
  t.record.push(r.logId + ' · ' + r.build + ' · ' + r.error)
}

export function verifySave(t: Task) {
  if (!canVerifySave(t)) return
  const sb = t.sandbox!
  const fixture = sb.saveValidation!
  fixture.rule = 'timeout'
  // Later verifications exercise a fresh pending row, preserving the evidence from earlier requests.
  const runKey = sb.saveRows?.includes(fixture.key) ? fixture.key + '-' + (fixture.receipts.length + 1) : fixture.key
  fixture.cache[runKey] = 'pending'
  const timeout = invokeSave(sb, runKey)
  fixture.rule = 'allow'
  const retry = invokeSave(sb, timeout.key)
  const otherKey = runKey + '-normal'
  fixture.cache[otherKey] = 'pending'
  const normal = invokeSave(sb, otherKey)
  fixture.lastVerification = [timeout, retry, normal].map(receipt => receipt.logId)
  t.evidence = [
    proof('IAM 超时', timeout.http === 503 && timeout.retryable && timeout.after === 'pending' && timeout.rows === 0,
      '命中超时 Mock，HTTP ' + timeout.http + ' / ' + timeout.error + '，retryable=' + timeout.retryable + '，保存状态 ' + timeout.after + '，成功写入 ' + timeout.rows + ' 条。'),
    proof('依赖恢复后重试', retry.http === 200 && retry.rule === 'allow' && retry.key === timeout.key && retry.before === 'pending' && retry.rows === 1,
      '同一笔待保存数据重新提交，命中正常 IAM Mock；HTTP ' + retry.http + '，数据库回读 ' + retry.rows + ' 条成功记录。'),
    proof('正常保存', normal.http === 200 && normal.key !== retry.key && normal.rows === 1,
      '另一笔数据首次提交返回 HTTP ' + normal.http + '，数据库回读 ' + normal.rows + ' 条成功记录。'),
    { name: '真实 IAM、BOE/PPE 集成', status: 'skipped', detail: '三组请求均使用实例内 IAM Mock。' },
  ]
  const failed = t.evidence.find(e => e.status === 'failed')
  const inspect = t.branch === 'inspect-save'
  t.result = failed ? failed.name + '未通过。' + failed.detail
    : inspect ? '当前版本三项验证均通过。' : '已修复保存接口的超时处理，三项验证均通过。'
  if (inspect && failed?.name === 'IAM 超时' && !timeout.retryable && retry.rows === 1 && !timeout.rows)
    t.result = '本次手动重试只写入了 1 条记录，但鉴权超时时接口返回通用错误，调用方无法判断是否可以重试。'
  if (failed && !inspect) t.status = 'blocked'
  t.record.push(sb.id + ' · ' + retry.build + ' · ' + t.result)
}

export function saveResultText(t: Task) {
  const checks = t.evidence.filter(e => ['IAM 超时', '依赖恢复后重试', '正常保存'].includes(e.name))
  if (!checks.length) return t.result
  if (t.branch === 'inspect-save')
    return [t.result, '', ...checks.map(e => '- **' + e.name + '**　' + e.detail),
      '', '本次使用模拟鉴权，只覆盖写入前超时，未验证并发重试或写入后响应丢失。代码未修改。',
      checks.some(e => e.status === 'failed') ? '需要我修复超时处理，在这个实例里复验吗？' : '',
    ].join('\n').trim()
  const conclusion = checks.length === 3 && checks.every(c => c.status === 'passed')
    ? '已修复保存接口的超时处理，三项验证均通过。' : t.result
  return [conclusion, '', ...checks.map(e => '- **' + e.name + '**　' + e.detail),
    '', '重试修复只部署到本次实例。真实 IAM 和 BOE/PPE 集成未验证，如需验收可在获权后用同一组请求复测。'].join('\n')
}

export function checkCache(t: Task): Evidence {
  const sb = t.sandbox!
  const c: CacheFixture = { key: 'cache:agent:42', ttl: 5, origin: 'agent-42', cached: 'agent-42', clock: 0, expires: 5, originReads: 0 }
  sb.cacheValidation = c
  const material = c.key + ' · TTL ' + c.ttl + 's'
  if (!sb.data.includes(material)) sb.data.push(material)
  function read(clock: number) {
    c.clock = clock
    const hit = c.cached !== undefined && clock < c.expires
    if (!hit) {
      c.originReads++
      c.cached = c.origin
      c.expires = clock + c.ttl
    }
    ;(sb.serviceLogs ??= []).push({ source: G, level: 'INFO', time: new Date().toISOString(),
      message: c.key + ' elapsed=' + clock + 's cache=' + (hit ? 'hit' : 'miss') + ' value=' + c.cached + ' source_reads=' + c.originReads })
    return { hit, value: c.cached, originReads: c.originReads }
  }
  const first = read(0), expired = read(c.ttl), after = read(c.ttl + 1)
  return proof('缓存过期后重新加载', first.hit && !expired.hit && expired.value === c.origin && after.hit && after.originReads === 1,
    '5 秒 TTL 到期前命中缓存；到期后回源 ' + expired.originReads + ' 次并重新写入。再读命中 ' + after.value + '，没有再次回源。')
}

export function normalSave(sb: Sandbox): Evidence {
  const key = 'normal/' + sb.lane + '/' + ((sb.serviceLogs?.length ?? 0) + 1)
  const logId = sb.id + '-normal-' + ((sb.serviceLogs?.length ?? 0) + 1)
  const defaultDelivery = sb.traffic?.includes(fluxTraffic) ||
    [G, D].every(psm => sb.traffic?.some(rule => rule.startsWith(psm + ' → ' + sb.lane)))
  if (sb.saveValidation) {
    const blocker = saveBlocker(sb)
    if (blocker) return proof('正常保存 API', false, blocker)
    sb.saveValidation.cache[key] = 'pending'
    const r = invokeSave(sb, key)
    return proof('正常保存 API', r.http === 200 && r.rows === 1, 'HTTP ' + r.http + '，saved=' +
      (r.after === 'saved') + '，按同一业务键回读 ' + r.rows + ' 条记录。LogID ' + r.logId)
  }
  const read = invokeRoutedSave(sb, logId, key, defaultDelivery)
  const passed = read.http === 200 && read.deliveryCalls === 1 && read.rows === 1
  return proof('正常保存 API', passed, 'HTTP ' + read.http + '，Delivery 收到 ' + read.deliveryCalls +
    ' 次请求，saved=' + (read.rows === 1) + '，按同一业务键回读 ' + read.rows + ' 条记录。LogID ' + logId)
}
