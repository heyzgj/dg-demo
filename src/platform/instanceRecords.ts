import { sandboxLifecycle } from './instanceLifecycle'
import { currentEvidence } from '../chat/handoff'
import type { DemoState, Sandbox, Task } from '../types'

export interface InstanceRecord {
  sandbox: Sandbox
  task: Task
  historical: boolean
  recordedAt: string
}

// Persisted legacy dates are local wall-clock dates in Shanghai; new observations use ISO UTC.
function timeOf(value: string) {
  const wallTime =
    /^(\d{4}-\d{2}-\d{2})[ T](\d{2}:\d{2}(?::\d{2}(?:\.\d{1,3})?)?)$/.exec(
      value,
    )
  const ms = Date.parse(
    wallTime ? wallTime[1] + 'T' + wallTime[2] + '+08:00' : value,
  )
  return Number.isFinite(ms) ? ms : 0
}
export function displayInstanceTime(value?: string) {
  if (!value) return '未记录'
  if (!/Z$|[+-]\d{2}:\d{2}$/.test(value)) return value
  const ms = timeOf(value)
  return ms
    ? new Date(ms).toLocaleString('sv-SE', { timeZone: 'Asia/Shanghai' })
    : value
}
export function shortInstanceTime(value: string) {
  return displayInstanceTime(value).replace(/^\d{4}-/, '').replace(/(\d{2}:\d{2}):\d{2}$/, '$1')
}
export function visibleInstances(
  state: DemoState,
  query = '',
  filter = 'all',
): InstanceRecord[] {
  const records = new Map<string, InstanceRecord>()
  for (const task of state.tasks) {
    if (task.owner !== state.user) continue
    const snapshots = [
      task.sandbox,
      ...(task.priorSandboxes ?? []).slice().reverse(),
    ]
    for (const sandbox of snapshots) {
      if (!sandbox) continue
      const historical = sandbox !== task.sandbox
      const recordedAt =
        sandbox.reclaimedAt ?? sandbox.observedAt ?? sandbox.created
      const previous = records.get(sandbox.id)
      if (previous) {
        // Reclamation is final even when an older chat retains the original running snapshot.
        const previousEnded = sandboxLifecycle(previous.sandbox).status === 'finished'
        const ended = sandboxLifecycle(sandbox).status === 'finished'
        if (previousEnded !== ended) {
          if (previousEnded) continue
        } else if (previous.historical !== historical) {
          if (historical) continue
        } else if (timeOf(previous.recordedAt) >= timeOf(recordedAt)) continue
      }
      records.set(sandbox.id, { sandbox, task, historical, recordedAt })
    }
  }
  const text = query.trim().toLocaleLowerCase()
  return [...records.values()]
    .filter(({ sandbox, task }) => {
      if (filter !== 'all' && filter !== sandbox.status) return false
      if (!text) return true
      return [
        sandbox.id,
        sandbox.lane,
        task.title,
        sandbox.templateRef?.id,
        ...sandbox.services.map((s) => s.psm),
      ].some((value) => value?.toLocaleLowerCase().includes(text))
    })
    .sort((a, b) => timeOf(b.recordedAt) - timeOf(a.recordedAt))
}
export function instanceEvidence(row: InstanceRecord, state: DemoState) {
  if (!row.historical) return currentEvidence(row.task, state)
  if (row.sandbox.observedChecks) return row.sandbox.observedChecks
  const template = state.templates.find(
    (t) => t.id === row.sandbox.templateRef?.id,
  )
  return (
    template?.usages?.find(
      (u) => u.sandboxId === row.sandbox.id && u.owner === row.task.owner,
    )?.evidence ?? []
  )
}
export function readinessLabel(sb: Sandbox) {
  if (sb.readiness === 'unknown') return '待核验'
  const total = sb.services.length
  const ready = sb.services.filter((service) => service.ready === true).length
  if (total > 0 && sb.services.every((s) => s.ready !== undefined))
    return `${ready}/${total} 就绪`
  if (sb.readiness === 'ready') return '整体已就绪'
  if (sb.readiness === 'not-ready') return '整体未就绪'
  return '待核验'
}
