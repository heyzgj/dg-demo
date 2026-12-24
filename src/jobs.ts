import { recordAssetActivity, recordPsmEvent } from './assetActivity'
import type {
AnalysisJob,
Asset,
Batch,
BatchItem,
DemoState,
Template,
TemplateDraft,
User,
} from './types'
export const hasActiveAsset = (asset: Asset) =>
  asset.version !== '—' &&
  !!asset.version &&
  (asset.status === 'ready' ||
    asset.status === 'stale' ||
    asset.analysis?.kind === 'refresh')
export const activeJob = (job?: AnalysisJob) =>
  job?.status === 'queued' || job?.status === 'checking'
export function simulatedJob(
  key: string,
  kind: AnalysisJob['kind'],
): AnalysisJob {
  const sum = [...key].reduce((n, c) => n + c.charCodeAt(0), 0)
  return {
    kind,
    status: 'queued',
    stage: '已提交，等待分析',
    elapsedMinutes: 0,
    totalMinutes: 10 + (sum % 31),
  }
}
export function beginItem(
  s: DemoState,
  b: Batch,
  it: BatchItem,
  create: (p: string) => Asset,
) {
  let a = s.assets.find((a) => a.psm === it.psm)
  if (!a) {
    a = create(it.psm)
    a.createdBy = b.owner
    a.history = []
    s.assets.push(a)
  } else if (!a.analysis && !a.lastCheck && !a.checkHistory?.length && a.status === 'pending' &&
      a.version === '—' && !s.batches.some(other => other !== b && other.items.some(i =>
        i.psm === it.psm && i.status !== 'reused' && !i.linkedBatchId))) {
    // The service directory can contain an untouched placeholder before first intake.
    a.createdBy ??= b.owner
  }
  if (activeJob(a.analysis) && a.analysis!.batchId !== b.id) {
    it.linkedBatchId = a.analysis!.batchId
    it.totalMinutes = a.analysis!.totalMinutes
    return
  }
  const job = simulatedJob(
    it.psm,
    b.kind === 'refresh' || hasActiveAsset(a) ? 'refresh' : 'create',
  )
  const sourceChanged =
    a.status === 'stale' ||
    (a.psm === 'flux.ai.delivery' && a.config?.retry_budget !== 2)
  a.analysis = { ...job, batchId: b.id, trigger: b.trigger, sourceChanged }
  a.status = hasActiveAsset(a) && job.kind === 'refresh' ? 'ready' : 'pending'
  recordAssetActivity(a, job.kind === 'refresh' ? '提交了基础资产更新检查。' : '提交了 PSM 接入分析。', b.owner)
  it.totalMinutes = job.totalMinutes
  it.elapsedMinutes = 0
  it.status = 'queued'
  it.events = []
  recordPsmEvent(it, job.stage)
  delete it.reason
  delete it.linkedBatchId
}
