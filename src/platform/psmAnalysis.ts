import { activeJob } from '../jobs'
import { assetVersions, canViewPsmConfig, intakePhase, usableBaseline } from '../psmIntake'
import type { AnalysisJob, AnalysisTrigger, Asset, AssetCheck, AssetVersion, Batch, BatchItem, BatchItemState, DemoState, User } from '../types'
import { latestPsmAttempts, type PsmAttempt } from './psmAttempts'

export const psmStatusLabels = {
  waiting: '待分析',
  analyzing: '分析中',
  checking: '检查中',
  ready: '可用',
  analysisFailed: '分析失败',
  checkFailed: '检查失败',
} as const
export type PsmStatusKind = keyof typeof psmStatusLabels
function savedCheck(check: AssetCheck | undefined, version: string) {
  return check?.effectiveVersion === version && (check.status === 'published' || check.status === 'unchanged')
}

function failedKind(stage?: string): PsmStatusKind {
  return /检查|核验|探针|试运行|就绪|验证|初始化/.test(stage ?? '') ? 'checkFailed' : 'analysisFailed'
}

function runningKind(item: BatchItem | undefined, job: AnalysisJob | undefined): PsmStatusKind | undefined {
  if (item?.status === 'queued') return 'waiting'
  if (item?.status === 'checking' || item?.status === 'analyzing') return item.status
  if (item) return
  if (job?.status === 'queued') return 'waiting'
  if (job && activeJob(job)) return /检查|试运行/.test(job.stage) ? 'checking' : 'analyzing'
}

function versionSnapshot(asset: Asset, version: string) {
  try {
    return assetVersions(asset).find((v) => v.version === version)
  } catch {
    // Older storage can contain a malformed snapshot. Its recorded task state is still usable.
    return undefined
  }
}

export interface PsmAnalysis {
  kind: PsmStatusKind
  label: string
  refresh?: '刷新中' | '刷新失败'
  stage?: string
  error?: string
  batchId?: string
  available: boolean
  check?: AssetCheck
  baseline?: AssetVersion
  attempt?: PsmAttempt
  attemptKind: PsmStatusKind
}

export function psmAnalysis(
  state: DemoState,
  asset: Asset,
  version = 'latest',
  recorded?: PsmAttempt | null,
): PsmAnalysis {
  let attempt = recorded === undefined ? latestPsmAttempts(state).get(asset.psm) : (recorded ?? undefined)
  let item = attempt?.item
  let job = asset.analysis
  if (item && job?.batchId && job.batchId !== attempt?.batch.id) job = undefined
  const active = runningKind(item, job)
  const latestCheck = asset.lastCheck ?? asset.checkHistory?.[0]
  let check = item
    ? (item.check ??
      (latestCheck?.id === attempt!.batch.id + '/' + asset.psm + '/' + item.retries
        ? latestCheck
        : undefined))
    : active
      ? undefined
      : latestCheck
  // Some Agent checks fail before a batch exists (for example an access denial).
  // A completed batch from an earlier run must not supply this direct check's logs or retry action.
  if (!active && latestCheck && item?.check && item.check.id !== latestCheck.id) {
    check = latestCheck
    item = undefined
    attempt = undefined
    job = undefined
  }
  const failed =
    !active &&
    (item?.status === 'failed' ||
      check?.status === 'failed' ||
      job?.status === 'failed' ||
      asset.status === 'failed')
  const failedCheck = check?.checks?.find((c) => c.status === 'failed')
  const error = failed
    ? item?.reason || check?.reason || job?.error || failedCheck?.detail
    : undefined
  const stage =
    item?.status === 'saved'
      ? check?.status === 'unchanged'
        ? '检查通过，沿用原基准'
        : '检查通过，已保存基准'
      : item
        ? intakePhase(item)
        : (job?.stage ?? failedCheck?.name)
  const attemptKind: PsmStatusKind =
    active ??
    (failed
      ? failedKind(item?.failedStage ?? failedCheck?.name ?? stage)
      : usableBaseline(asset) || check?.status === 'published' || check?.status === 'unchanged'
        ? 'ready'
        : asset.status === 'analyzing'
          ? 'analyzing'
          : 'waiting')

  const selected = version.toLowerCase() === 'latest' ? asset.version : version
  const baseline = selected && selected !== '—' ? versionSnapshot(asset, selected) : undefined
  const hasUsable = usableBaseline(asset)
  const isCurrent = selected === asset.version
  const previousRelease = !isCurrent && !!baseline
  const available = (hasUsable || previousRelease) && !!baseline
  const kind = hasUsable || previousRelease ? 'ready' : attemptKind
  const refresh = hasUsable && isCurrent ? (active ? '刷新中' : failed ? '刷新失败' : undefined) : undefined
  return {
    label: psmStatusLabels[kind],
    kind,
    refresh,
    stage,
    error,
    available,
    baseline,
    attemptKind,
    check,
    attempt,
    batchId: attempt?.batch.owner === state.user ? attempt.batch.id : undefined,
  }
}

export function baselineCheck(asset: Asset, version: string) {
  return [asset.lastCheck, ...(asset.checkHistory ?? [])].find((check) => savedCheck(check, version))
}

export type AnalysisTaskStatus = BatchItemState | AssetCheck['status'] | AnalysisJob['status']
export const analysisStatusLabels = {
  'in-progress': '分析中', ready: '已完成', failed: '失败', unknown: '未知',
} as const
export type AnalysisStatusKind = keyof typeof analysisStatusLabels

export function analysisStatus(status?: string): AnalysisStatusKind {
  switch (status) {
    case 'queued': case 'analyzing': case 'checking': return 'in-progress'
    case 'saved': case 'ready': case 'reused': case 'published':
    case 'candidate': case 'unchanged': return 'ready'
    case 'failed': return 'failed'
    default: return 'unknown'
  }
}

export interface AnalysisHistoryEntry {
  id: string
  taskId?: string
  startedAt?: string
  elapsedMinutes?: number
  analysisVersion?: string
  creator?: User
  trigger?: AnalysisTrigger
  status: AnalysisTaskStatus
  stage?: string
  error?: string
  taskUrl?: string
}

// Only navigate to a task link supplied by the record itself.
function taskUrl(value?: string) {
  if (!value) return
  try {
    const url = new URL(value)
    if ((url.protocol === 'https:' || url.protocol === 'http:') && !url.username && !url.password) return url.href
  } catch { /* Missing or invalid task links cannot be opened. */ }
}

function checkError(check?: AssetCheck) {
  if (check?.reason?.trim()) return check.reason
  if (check?.status === 'failed') return check.checks?.find(result => result.status === 'failed' && result.detail?.trim())?.detail
}

export function analysisHistory(state: DemoState, asset: Asset): AnalysisHistoryEntry[] {
  const fullAccess = canViewPsmConfig(state, asset.psm)
  const entries = new Map<string, AnalysisHistoryEntry>()
  const job = asset.analysis
  const jobBatch = job && state.batches.find(batch => (job.batchId
    ? batch.id === job.batchId
    : !!job.taskId && batch.taskId === job.taskId) && batch.items.some(item => item.psm === asset.psm))
  const checks = [asset.lastCheck, ...(asset.checkHistory ?? [])].filter(
    (check): check is AssetCheck => check?.psm === asset.psm,
  )
  for (const batch of state.batches) {
    if (!fullAccess && state.user !== batch.owner) continue
    const current = batch.items.find(i => i.psm === asset.psm)
    if (!current) continue
    for (const item of [current, ...(current.priorAttempts ?? [])]) {
      if (item.linkedBatchId || (item.status === 'reused' && item.check?.status !== 'candidate')) continue
      const id = item.check?.id ?? [batch.id, asset.psm, item.retries].join('/')
      const record = item.check ?? checks.find(check => check.id === id)
      entries.set(id, {
        id, taskId: record?.id ?? batch.id,
        startedAt: item.events?.find(e => e.status === 'queued')?.time ?? (!item.retries ? batch.created : undefined),
        elapsedMinutes: item.elapsedMinutes ?? record?.elapsedMinutes,
        analysisVersion: record?.targetRelease ?? (batch.items.length === 1 ? batch.targetRelease : undefined),
        creator: batch.owner,
        trigger: record?.trigger ?? batch.trigger,
        status: item.status === 'reused' && record ? record.status : item.status,
        ...(analysisStatus(item.status) === 'in-progress' && { stage: intakePhase(item) }),
        error: (item.reason?.trim() ? item.reason : checkError(record)) ?? (item === current && batch === jobBatch &&
          item.status === 'failed' && job?.status === 'failed' ? job.error : undefined),
        taskUrl: taskUrl(item.taskUrl) ?? taskUrl(record?.taskUrl) ??
          (item === current && batch === jobBatch ? taskUrl(job?.taskUrl) : undefined),
      })
    }
  }
  for (const check of checks) {
    if (entries.has(check.id)) continue
    const origin = state.batches.find(b => check.id.startsWith(b.id + '/' + asset.psm + '/'))
    if (!fullAccess && origin?.owner !== state.user) continue
    entries.set(check.id, {
      id: check.id, taskId: check.id, elapsedMinutes: check.elapsedMinutes,
      startedAt: check.events?.find(e => e.status === 'queued')?.time,
      analysisVersion: check.targetRelease, creator: origin?.owner,
      trigger: check.trigger, status: check.status, error: checkError(check), taskUrl: taskUrl(check.taskUrl),
    })
  }
  // Some old workspaces retain the job but no longer have the corresponding batch.
  const jobId = job?.taskId ?? job?.batchId
  let standaloneId: string | undefined
  if (job && !jobBatch && (jobId || (job.error && !entries.size))) {
    const task = job.taskId ? state.tasks.find(t => t.id === job.taskId) : undefined
    if (fullAccess || (task && task.owner === state.user)) {
      const matching = checks.find(check => check.id === jobId || (job.batchId &&
        check.id.startsWith(job.batchId + '/' + asset.psm + '/') &&
        (check.status === job.status || (job.status === 'ready' && savedCheck(check, check.effectiveVersion)))))
      const existing = matching && entries.get(matching.id)
      if (existing) {
        if (job.status === 'failed') existing.error ??= job.error
        existing.taskUrl ??= taskUrl(job.taskUrl)
      } else {
        standaloneId = jobId ?? ''
        entries.set(standaloneId, { id: standaloneId, taskId: jobId, status: job.status,
          creator: task?.owner, trigger: job.trigger, elapsedMinutes: job.elapsedMinutes, error: job.error, taskUrl: taskUrl(job.taskUrl) })
      }
    }
  }
  function timestamp(row: AnalysisHistoryEntry) {
    const at = row.startedAt ?? checks.find(c => c.id === row.id)?.checkedAt ?? (row.id === standaloneId ? asset.updated : undefined)
    if (!at) return 0
    const local = /^\d{4}-\d{2}-\d{2}[ T]\d{2}:\d{2}(?::\d{2})?$/.test(at)
    return Date.parse(local ? at.replace(' ', 'T') + '+08:00' : at) || 0
  }
  return Array.from(entries.values()).sort((a, b) => timestamp(b) - timestamp(a))
}
