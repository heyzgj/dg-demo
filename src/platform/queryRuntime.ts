import { resourceStatus } from './instanceInspection'
import type { RuntimeInstance, RuntimeStore } from './runtimeTypes'

type Kind = 'MySQL' | 'Redis' | 'MongoDB'
export type QuerySource = RuntimeStore & { kind: Kind; label: string; scope: string; hint: string }

export function querySources(model: RuntimeInstance): QuerySource[] {
  if (model.historical || model.status !== 'ready') return []
  const sources: QuerySource[] = []
  for (const store of model.dataStores ?? []) {
    const resource = model.resources.find((r) => r.name === store.target)
    if (!resource) continue
    // A task may have a live readback without a separate health observation.
    const health = resourceStatus(resource)
    if (health !== undefined && health !== 'ready') continue
    const { kind } = resource
    const scope = store.scope ?? store.target
    if (kind === 'MySQL') {
      // The save simulator exposes one local relation containing business keys.
      const table = store.table ?? 'saves'
      sources.push({
        ...store,
        kind,
        scope,
        table,
        label: '只读 SQL',
        hint: '输入只读 SQL，例如 SELECT * FROM ' + table,
      })
    } else if (kind === 'Redis') {
      sources.push({ ...store, kind, scope, label: 'Key', hint: '输入 Key' })
    } else if (kind === 'MongoDB') {
      sources.push({ ...store, kind, scope, label: 'Filter', hint: '输入 JSON 查询条件' })
    }
  }
  return sources
}

// Match a small read-only subset locally. Input never goes to a database or JS evaluator.
const selectPattern =
  /^SELECT\s+(\*|COUNT\s*\(\s*\*\s*\)|[\w\p{L}]+(?:\s*,\s*[\w\p{L}]+)*)\s+FROM\s+(?:([\w-]+)\.)?(\w+)(?:\s+WHERE\s+([\w\p{L}]+)\s*=\s*(?:'([^']*)'|"([^"]*)"|(-?\d+)))?(?:\s+LIMIT\s+(\d+))?\s*;?$/iu

function selectRows(source: QuerySource, input: string) {
  const match = selectPattern.exec(input.trim())
  if (
    !match ||
    match[3].toLowerCase() !== source.table?.toLowerCase() ||
    (match[2] && match[2].toLowerCase() !== source.scope.toLowerCase())
  ) {
    throw new Error('仅支持对 ' + source.table + ' 表执行 SELECT 查询')
  }
  const [, fields, , , condition, single, double, number, limit] = match
  const indexOf = (field: string) => {
    const index = source.columns.findIndex((name) => name.toLowerCase() === field.toLowerCase())
    if (index < 0) throw new Error(source.table + ' 中没有字段 ' + field)
    return index
  }
  const count = /^count\s*\(/i.test(fields)
  const indices =
    count || fields === '*' ? source.columns.map((_, i) => i) : fields.split(/\s*,\s*/).map(indexOf)
  const field = condition ? indexOf(condition) : undefined
  const found =
    field === undefined
      ? source.rows
      : source.rows.filter((row) => String(row[field]) === (single ?? double ?? number))
  const columns = count ? ['COUNT(*)'] : indices.map((i) => source.columns[i])
  const rows = count ? [[found.length]] : found.map((row) => indices.map((i) => row[i]))
  const records = rows.slice(0, limit === undefined ? rows.length : Number(limit))
  return { columns, rows: records, copy: [columns, ...records].map((row) => row.join('\t')).join('\n') }
}

function filterDocuments(source: QuerySource, input: string) {
  let filter: unknown
  try {
    filter = JSON.parse(input)
  } catch {
    throw new Error('请输入有效的 JSON 查询条件')
  }
  if (
    !filter ||
    typeof filter !== 'object' ||
    Array.isArray(filter) ||
    Object.entries(filter).some(
      ([key, value]) => key.startsWith('$') || (value !== null && typeof value === 'object'),
    )
  ) {
    throw new Error('请使用字段等值查询')
  }
  const fields = Object.entries(filter).map(([key, value]) => ({ index: source.columns.indexOf(key), value }))
  const rows = source.rows.filter((row) =>
    fields.every(({ index, value }) => index >= 0 && row[index] === value),
  )
  const documents = rows.map((row) => Object.fromEntries(source.columns.map((name, i) => [name, row[i]])))
  return { rows, copy: JSON.stringify(documents.length === 1 ? documents[0] : documents, null, 2) }
}

export type QueryResult = {
  at: string
  columns?: string[]
  rows: RuntimeStore['rows']
  copy: string
  error?: string
}

export function runQuery(source: QuerySource, input: string): QueryResult {
  const at = new Date().toTimeString().slice(0, 8)
  try {
    if (source.kind === 'Redis') {
      const row = source.rows.find(([key]) => key === input)
      return { at, rows: row ? [row] : [], copy: row ? String(row[1]) : '' }
    }
    const result = source.kind === 'MongoDB' ? filterDocuments(source, input) : selectRows(source, input)
    return { ...result, at }
  } catch (e) {
    return { error: (e as Error).message, at, rows: [], copy: '' }
  }
}
