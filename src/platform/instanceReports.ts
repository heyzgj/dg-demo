import { parse } from 'yaml'
import { canViewPsmConfig } from '../psmIntake'
import { canInspectInstance } from './instanceSnapshot'
import type { DemoState, Evidence } from '../types'
import type { RuntimeInstance } from './runtimeTypes'

type Check = { name: string; outcome: Evidence['status']; evidence: string }
type Report = { id: string; task: string; checks: Check[]; versions: string[] }

function isCheck(check: Partial<Check> | null): check is Check {
  return !!check && typeof check.name === 'string' && typeof check.evidence === 'string' &&
    ['passed', 'failed', 'skipped'].includes(check.outcome ?? '')
}

// Only the archived report for this turn is authoritative. Later Agent turns
// and the instance's present readiness do not change a shared result.
export function instanceReports(state: DemoState, model: RuntimeInstance) {
  const reports: Report[] = []
  if (!model.taskId || !canInspectInstance(state, model)) return reports
  // New sessions are prepended, turns within each session are appended.
  for (const task of [...state.tasks].reverse()) {
    if (task.owner !== state.user) continue
    for (const turn of task.turns ?? []) {
      if (turn.live || !turn.id || turn.role !== 'assistant') continue
      const files = turn.fileIds?.map(id => state.turnFiles?.[id])
      const report = files?.find(file => file?.path === 'results/readiness.yaml')
      const receipt = files?.find(file => file?.path === 'results/sandbox.json')
      if (!report || !receipt) continue
      try {
        const { id, services = [] } = JSON.parse(receipt.body)
        if (id !== model.id || !Array.isArray(services)) continue
        const { sandbox_id, checks } = parse(report.body, { maxAliasCount: 0 })
        if (sandbox_id !== model.id || !Array.isArray(checks) || !checks.length || !checks.every(isCheck)) continue
        const versions: string[] = []
        for (const svc of services) {
          if (typeof svc.psm !== 'string' || !canViewPsmConfig(state, svc.psm)) throw Error('不可见的服务')
          if (typeof svc.deployed_version === 'string') versions.push(svc.psm + ' ' + svc.deployed_version)
        }
        reports.push({ id: turn.id, task: task.id, checks, versions })
      } catch { /* Partial or unreadable receipts cannot support a conclusion. */ }
    }
  }
  return reports
}
