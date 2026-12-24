import { D } from './scenarios'
import type { Evidence, Task } from './types'

export interface IsolatedRuntime {
  columns?: string[]
  sampleRows?: Record<string, { retry_count: number }>
  cache?: Record<string, { value: string; expiresAt: number }>
  iam?: { mockHits: number; downstreamCalls: number }
}

export function runIsolatedCheck(t: Task, name: string, prepare = false): Evidence {
  const sb = t.sandbox!
  const runtime = sb.isolatedRuntime ??= {}
  let passed = false
  let result = ''
  if (t.branch === 'mysql') {
    const migration = 'ALTER TABLE agents ADD retry_count INT'
    const columns = runtime.columns ??= ['id']
    if (prepare && !sb.data.includes(migration)) sb.data.push(migration)
    if (sb.data.includes(migration) && !columns.includes('retry_count')) columns.push('retry_count')
    const rows = runtime.sampleRows ??= {}
    const key = 'schema-check'
    if (columns.includes('retry_count')) rows[key] = {retry_count: 1}
    const count = rows[key]?.retry_count
    passed = count === 1
    result = sb.db + ' · agents/' + key + ' 回读 retry_count=' + (count ?? '未写入') + '。'
  } else if (t.branch === 'redis') {
    const key = 'cache:parallel'
    const material = key + ' · TTL 1s'
    if (prepare && !sb.data.includes(material)) sb.data.push(material)
    const cache = runtime.cache ??= {}
    if (sb.data.includes(material)) cache[key] = {value: 'sample', expiresAt: 1000}
    const read = (at: number) => {
      const item = cache[key]
      if (item && item.expiresAt <= at) delete cache[key]
      return cache[key]?.value
    }
    const before = read(0)
    const after = read(1000)
    passed = before === 'sample' && after === undefined
    result = key + ' · 设置后回读 ' + (before ?? '无值') + '，模拟时钟推进 1 秒后回读 ' + (after ?? 'cache_miss') + '。'
  } else if (t.branch === 'iam') {
    const rule = 'iam.authorize → error'
    if (prepare && !sb.mocks.includes(rule)) sb.mocks.push(rule)
    const fixture = runtime.iam ??= {mockHits: 0, downstreamCalls: 0}
    const before = fixture.mockHits
    if (sb.mocks.includes(rule)) fixture.mockHits++
    passed = fixture.mockHits === before + 1
    result = 'iam.authorize 返回 ' + (passed ? 'IAM_ERROR' : '未取得响应')
      + '，本次 Mock 命中 ' + (fixture.mockHits - before) + ' 次，真实下游调用 ' + fixture.downstreamCalls + ' 次。'
  }
  const logs = sb.serviceLogs ??= []
  const id = sb.id + '-check-' + (logs.length + 1)
  logs.push({ source: D, id, time: new Date().toISOString(), level: passed ? 'INFO' : 'WARN', message: result })
  return {name, status: passed ? 'passed' : 'failed', detail: result + ' LogID ' + id}
}
