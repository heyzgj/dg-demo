import { cacheResource } from '../taskValidation'
import type { DemoState, Sandbox } from '../types'
import { instanceFilterValue, sandboxLifecycle } from './instanceLifecycle'
import { inspectInstance } from './instanceInspection'
import { visibleInstances, type InstanceRecord } from './instanceRecords'
import { exampleSummaries, readExample } from './runtimeExamples'
import type { RuntimeInstance, RuntimeSummary } from './runtimeTypes'

export type { RuntimeInstance, RuntimeSummary } from './runtimeTypes'

function timeMs(value?: string) {
  if (!value || !/^\d{4}-\d{2}-\d{2}/.test(value)) return NaN
  const local = /^(\d{4}-\d{2}-\d{2})[ T](\d{2}:\d{2}(?::\d{2})?)$/.exec(value)
  return Date.parse(local ? local[1] + 'T' + local[2] + '+08:00' : value)
}

export function instanceElapsed(model: RuntimeSummary, now = Date.now()): string | undefined {
  const start = timeMs(model.created)
  let end = timeMs(model.firstReadyAt)
  let label = '启动耗时'
  if (!Number.isFinite(end)) {
    if (model.status === 'failed' && model.statusAction === 'creation') {
      end = timeMs(model.endedAt)
      label = '耗时'
    } else if (['preparing', 'creating', 'initializing'].includes(model.lifecycle ?? '')) {
      end = now
      label = '已耗时'
    }
  }
  if (!Number.isFinite(start) || !Number.isFinite(end) || end < start) return
  const secs = Math.floor((end - start) / 1000)
  const minutes = Math.floor(secs / 60)
  return label + ' ' + (minutes ? minutes + 'm ' : '') + (secs % 60) + 's'
}

function summarize(row: InstanceRecord, state: DemoState): RuntimeSummary {
  const { sandbox: sb, task } = row
  const phase = sandboxLifecycle(sb, row.historical)
  const ended = phase.status === 'finished'
  const services = Array.isArray(sb.services)
    ? sb.services.filter((s) => s && typeof s.psm === 'string')
    : []
  const psms = services.map((s) => s.psm)
  const templateId = sb.templateRef?.id
  // A renamed or republished environment must not rewrite the instance's origin.
  const pinned = templateId && task.templateSnapshot?.id === templateId ? task.templateSnapshot : undefined
  const template = pinned ?? state.templates.find(t => t.id === templateId &&
    (t.visibility === 'Public' || t.owner === state.user))
  const historical = ended || row.historical
  const running = !historical && phase.status === 'ready'
  return {
    id: sb.id,
    owner: task.owner,
    ...phase,
    statusAction: running && (sb.created || sb.firstReadyAt) ? 'creation' : undefined,
    readiness: historical ? undefined : sb.readiness,
    historical,
    created: sb.created,
    lane: sb.lane,
    observedAt: sb.observedAt,
    endedAt: sb.reclaimedAt,
    // Legacy fixtures use a scenario wall clock. Their later replay timestamp cannot time the original boot.
    firstReadyAt:
      sb.created?.endsWith('Z') || !sb.firstReadyAt?.endsWith('Z') ? sb.firstReadyAt : undefined,
    waitingForFirstReady: sb.waitingForFirstReady,
    taskId: task.id,
    taskTitle: task.title,
    source: {
      psms,
      label: template ? template.name : (templateId ?? psms.join('、')),
      templateId,
      environmentVersion: sb.templateRef?.version,
    },
  }
}

export function filterRuntimeInstances(rows: RuntimeSummary[], query = '', filter = 'all') {
  const term = query.trim().toLowerCase()
  const selected = instanceFilterValue(filter)
  return rows.filter((row) => {
    if (selected !== 'all' && selected !== row.status) return false
    return (
      !term ||
      [row.id, row.owner].some((v) => v?.toLowerCase().includes(term))
    )
  })
}
export function listRuntimeInstances(
  state: DemoState,
  query = '',
  filter = 'all',
  now = Date.now(),
) {
  const rows = [
    ...visibleInstances(state).map((row) => summarize(row, state)),
    ...exampleSummaries(state, now),
  ]
  const time = (row: RuntimeSummary) => timeMs(row.created) || 0
  return filterRuntimeInstances(rows, query, filter).sort((a, b) => time(b) - time(a))
}

function readTaskRuntime(row: InstanceRecord, state: DemoState): RuntimeInstance {
  const summary = summarize(row, state)
  const errors: RuntimeInstance['errors'] = {}
  const sandbox: Sandbox = { ...row.sandbox }
  if (!Array.isArray(sandbox.baselines)) delete sandbox.baselines
  // A malformed or missing readback in one area must not remove other observed resources.
  for (const [field, tab] of [
    ['data', 'Data'],
    ['mocks', 'Traffic'],
    ['traffic', 'Traffic'],
  ] as const) {
    const value = sandbox[field]
    if (!Array.isArray(value) || value.some((v) => typeof v !== 'string')) {
      if (value !== undefined) errors[tab] = '加载失败'
      sandbox[field] = Array.isArray(value)
        ? value.filter((entry) => typeof entry === 'string')
        : []
    }
  }
  if (
    !Array.isArray(sandbox.services) ||
    sandbox.services.some((s) => !s || typeof s.psm !== 'string')
  ) {
    errors.Resources = '加载失败'
    sandbox.services = Array.isArray(sandbox.services)
      ? sandbox.services.filter((s) => s && typeof s.psm === 'string')
      : []
  }
  if (sandbox.saveRows !== undefined) {
    const rows = Array.isArray(sandbox.saveRows) ? sandbox.saveRows : undefined
    const readable = rows?.filter((key) => typeof key === 'string')
    sandbox.saveRows = readable
  }
  const inspection = inspectInstance({ ...row, sandbox })
  const canReadData =
    !summary.historical &&
    summary.status === 'ready' &&
    typeof sandbox.db === 'string' &&
    sandbox.db.length > 0 &&
    Array.isArray(sandbox.saveRows)
  const stores = canReadData
    ? [{ target: sandbox.db, columns: ['业务键'], rows: sandbox.saveRows!.map(key => [key]) }]
    : []
  if (!summary.historical && summary.status === 'ready' && (sandbox.saveValidation || sandbox.cacheValidation)) {
    const cached = { ...sandbox.saveValidation?.cache }
    const item = sandbox.cacheValidation
    if (item?.cached !== undefined) cached[item.key] = item.cached
    stores.push({ target: cacheResource(sandbox), columns: ['Key', 'Value'], rows: Object.entries(cached) })
  }
  return {
    ...summary,
    ...inspection,
    webShellUrl: sandbox.webShellUrl,
    dataStores: stores.length ? stores : undefined,
    errors,
  }
}

export function readRuntimeInstance(
  state: DemoState,
  id: string,
  now = Date.now(),
): RuntimeInstance | undefined {
  const example = exampleSummaries(state, now).find((row) => row.id === id)
  if (example) return readExample(example, state, now)
  const row = visibleInstances(state).find((row) => row.sandbox.id === id)
  return row ? readTaskRuntime(row, state) : undefined
}
