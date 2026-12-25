import { parse } from 'yaml'
import type { EnvFile } from '../environment'

type Section = 'service' | 'component' | 'mock' | 'passthrough' | 'reject' | 'local' | 'other' | 'fallback'
export type MapItem = {
  section: Section
  psm: string
  cluster: string
  file: string
  name: string
  type: string
  description: string
  ingress?: boolean
  destination?: string
  wildcard?: boolean
  rule?: string
  response?: string
  status?: string
  source?: string[]
  raw?: string
}
export type MapNode = { key: string; items: MapItem[] }
type Fields = Record<string, unknown>

const object = (value: unknown): Fields =>
  value && typeof value === 'object' && !Array.isArray(value) ? (value as Fields) : {}
const items = (value: unknown): Fields[] => (Array.isArray(value) ? value.map(object) : [])
const str = (value: unknown) => (typeof value === 'string' ? value : '')
function format(value: unknown) {
  try {
    return JSON.stringify(value, null, 2)
  } catch {
    return undefined
  }
}

function response(value: unknown) {
  if (value === undefined) return
  if (typeof value !== 'string') return format(value)
  try {
    return format(JSON.parse(value))
  } catch {
    return value
  }
}
const types: Record<string, string> = {
  rds: 'MySQL',
  mysql: 'MySQL',
  tcc: 'TCC',
  redis: 'Redis',
  mongo: 'MongoDB',
  mongodb: 'MongoDB',
  bmq: 'BMQ',
  rmq: 'RocketMQ',
  rocketmq: 'RocketMQ',
  postgresql: 'PostgreSQL',
}
export const treatment = {
  mock: 'Mock',
  passthrough: '透传',
  reject: '拒绝',
  local: '沙箱内',
  other: '其他规则',
}

function treatmentFor(action: string) {
  switch (action) {
    case 'mock':
    case 'passthrough':
    case 'reject':
    case 'local':
      return action
    default:
      return 'other'
  }
}

function load(file: EnvFile) {
  try {
    return object(/\.ya?ml$/i.test(file.path) ? parse(file.raw, { maxAliasCount: 20 }) : JSON.parse(file.raw))
  } catch {
    // Keep unreadable files accessible from the file view, without inventing a rule.
    return {}
  }
}

type Origin = Pick<MapItem, 'psm' | 'cluster' | 'file'>

// Fallback applies to one destination and protocol, unless the file specifies a wildcard.
function traffic(doc: Fields, origin: Origin, result: MapItem[]) {
  const groups = object(object(doc.mockrule).data)
  function addRules(target: string, type: string, group: Fields) {
    const wildcard = target === '*'
    const name = wildcard ? '所有目标' : target
    for (const rule of items(group.rules)) {
      const section = treatmentFor(str(rule.action))
      const request =
        [rule.http_method, rule.path].filter(Boolean).join(' ') ||
        [rule.service, rule.method].filter(Boolean).join('.') ||
        str(rule.rule_id)
      result.push({
        ...origin,
        name,
        wildcard,
        type,
        section,
        description: request || str(rule.action),
        raw: format(rule),
        rule: str(rule.rule_id),
        response: response(rule.mock_data),
        status: rule.status_code ? String(rule.status_code) : undefined,
      })
    }
    const fallback = object(group.fallback)
    const action = str(fallback.action)
    if (action)
      result.push({
        ...origin,
        section: 'fallback',
        name,
        wildcard,
        type,
        raw: format(fallback),
        description: treatmentFor(action) === 'other' ? action : treatment[treatmentFor(action)],
      })
  }
  for (const [host, routes] of Object.entries(object(groups.http))) addRules(host, 'HTTP', object(routes))
  for (const [psm, route] of Object.entries(object(groups.rpc))) {
    for (const [protocol, rules] of Object.entries(object(object(route).protocols))) {
      addRules(psm, protocol === 'grpc' ? 'gRPC' : protocol === 'thrift' ? 'Thrift' : protocol, object(rules))
    }
  }
  const passthrough = object(doc.middlewares).passthrough_psms
  if (Array.isArray(passthrough))
    for (const name of passthrough) {
      if (str(name))
        result.push({ ...origin, name, section: 'passthrough', type: '中间件', description: '外部直连' })
    }
  for (const [name, data] of Object.entries(object(doc.tcc))) {
    result.push({
      ...origin,
      name,
      section: 'component',
      type: 'TCC',
      description: '内嵌配置',
      raw: format(data),
      source: [origin.file],
    })
  }
  for (const rule of items(object(doc.ingress_routes).rules)) {
    result.push({
      ...origin,
      section: 'local',
      ingress: true,
      destination: str(rule.psm) || undefined,
      wildcard: rule.domain === '*',
      name: str(rule.domain) || '入站路由',
      type: 'HTTP',
      description: [rule.path, rule.psm].filter(Boolean).join(' → '),
      raw: format(rule),
    })
  }
}

// In older saved versions each data / mock file carries its own target.
function readDirectory(psm: string, cluster: string, files: EnvFile[]) {
  const result: MapItem[] = []
  const root = psm + '/' + cluster + '/'
  const scope = { psm, cluster }
  const spec =
    files.find((f) => /^sandbox(-spec)?\.ya?ml$/.test(f.path.slice(root.length))) ??
    files.find((f) => f.path === root + 'resources.json') ??
    files.find((f) => /^[^/]+\.json$/.test(f.path.slice(root.length)) && f.path !== root + 'traffic.json')
  const doc = spec ? load(spec) : {}
  const service = str(object(doc.metadata).psm) || str(doc.psm) || psm
  const resources = [...items(doc.component), ...items(doc.resources)]
  const own = resources.find((r) => r.psm === service)
  result.push({
    ...scope,
    section: 'service',
    name: service,
    type: 'TCE',
    file: spec?.path || '',
    description: str(doc.package_version || own?.package_version),
    raw: own ? format(own) : spec?.raw,
  })
  const byTarget = new Map<string, string[]>()
  for (const file of files) {
    const local = file.path.slice(root.length)
    if (file === spec || !local.endsWith('.json')) continue
    const value = load(file)
    const origin = { ...scope, file: file.path }
    if (local === 'traffic.json' || local === str(doc.traffic).replace(/^\.\//, '') || value.mockrule) {
      traffic(value, origin, result)
    } else if (local.startsWith('payloads/mock/')) {
      for (const [name, rules] of Object.entries(value))
        for (const rule of items(rules)) {
          result.push({
            ...origin,
            name,
            wildcard: name === '*',
            section: 'mock',
            type: 'HTTP',
            raw: format(rule),
            rule: str(rule.name),
            response: response(object(rule.response).body),
            status: String(object(rule.response).status ?? ''),
            description: [rule.method, rule.path].filter(Boolean).join(' '),
          })
        }
    } else if (local.startsWith('payloads/data/') && str(value.target)) {
      const target = str(value.target)
      byTarget.set(target, [...(byTarget.get(target) || []), file.path])
    }
  }
  for (const item of resources) {
    const name = str(item.psm || item.resource || item.name)
    const kind = str(item.type)
    if (!name || name === service || kind.toLowerCase() === 'tce') continue
    const data = str(item.data)
    result.push({
      ...scope,
      section: 'component',
      name,
      type: str(types[kind.toLowerCase()]) || kind || '组件',
      file: spec?.path || '',
      raw: format(item),
      description: '',
      source: data ? [root + data.replace(/^\.\//, '')] : byTarget.get(name),
    })
  }
  return result
}

export function environmentMap(psms: string[], files: EnvFile[]) {
  const directories = new Map<string, EnvFile[]>()
  for (const file of files) {
    const [psm, cluster] = file.path.split('/')
    if (!psms.includes(psm) || !cluster) continue
    const key = psm + '/' + cluster
    if (!directories.has(key)) directories.set(key, [])
    directories.get(key)!.push(file)
  }
  const list = psms.flatMap((psm) => {
    const groups = [...directories].filter(([key]) => key.startsWith(psm + '/'))
    return groups.length
      ? groups.flatMap(([key, group]) => readDirectory(psm, key.split('/')[1], group))
      : readDirectory(psm, 'default', [])
  })
  return list
}

export function groupedNodes(list: MapItem[]) {
  const groups = new Map<string, MapNode>()
  for (const item of list) {
    // A resource can have several data files. Rules also need to agree on
    // direction, filters and response before sharing a row across services.
    const traffic = item.section !== 'service' && item.section !== 'component'
    const key = JSON.stringify([
      item.section,
      item.type,
      item.name,
      item.description,
      item.rule,
      item.section === 'service' ? item.cluster : undefined,
      traffic
        ? [item.ingress, item.destination, item.wildcard, item.raw, item.status, item.response]
        : undefined,
    ])
    if (!groups.has(key)) groups.set(key, { key, items: [] })
    groups.get(key)!.items.push(item)
  }
  return [...groups.values()]
}
