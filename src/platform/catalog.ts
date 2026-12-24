import { isSavedTemplate } from '../templateDefinition'
import { activeJob } from '../jobs'
import { canViewPsmConfig } from '../psmIntake'
import { latestPsmAttempts } from './psmAttempts'
import { analysisHistory, analysisStatus, analysisStatusLabels, psmAnalysis, type AnalysisStatusKind } from './psmAnalysis'
import type { Asset, DemoState, Template } from '../types'

const labels = {
  ready: '可用',
  processing: '处理中',
  attention: '需处理',
} as const

type Kind = keyof typeof labels
export type Availability = { kind: Kind; label: string; note?: string }
export const catalogFilters: [string, string][] = [
  ['all', '全部状态'],
  ['ready', labels.ready],
  ['processing', labels.processing],
  ['attention', labels.attention],
]
export const assetFilters: [string, string][] = [['all', '全部状态'], ...Object.entries(analysisStatusLabels).filter(([key]) => key !== 'unknown')]

function availability(kind: Kind, note?: string): Availability {
  return { kind, label: labels[kind], note }
}

export type AssetDirectoryRow = {
  item: Asset
  analysisStatus: AnalysisStatusKind
  updatedAtMs: number
  batchId?: string
  recordOnly?: boolean
}

function recordedAnalysis(asset: Asset) {
  return asset.history?.find((h) =>
    /^(提交了 PSM 接入分析|提交了基础资产更新检查|试运行及依赖检查通过)/.test(
      h.text,
    ),
  )
}
export function assetAvailability(asset: Asset, state: DemoState) {
  const result = psmAnalysis(state, asset)
  return { ...result, note: result.refresh ?? result.error }
}
export function assetDirectoryRows(state: DemoState): AssetDirectoryRow[] {
  const attempts = latestPsmAttempts(state)
  const assets = new Map(state.assets.map((a) => [a.psm, a]))
  const rows: AssetDirectoryRow[] = []
  const psms = new Set([...assets.keys(), ...attempts.keys()])
  for (const psm of psms) {
    const attempt = attempts.get(psm)
    const stored = assets.get(psm)
    if (!stored && (!attempt || attempt.batch.owner !== state.user)) continue
    // Older workspaces may retain the intake record without an asset or repository.
    const item: Asset = stored ?? {
      psm,
      status: 'pending',
      version: '—',
      repo: '',
      description: '',
      components: [],
      updated: attempt!.batch.created,
      history: [],
    }
    if (item.status === 'pending' && !attempt && !item.analysis && !item.createdBy &&
        !item.lastCheck && !item.checkHistory?.length && !recordedAnalysis(item) &&
        (!item.version || item.version === '—')) continue
    // A viewer's own older attempt must never shadow a newer, restricted job.
    // Only expose the aggregate status here, never the private log or error.
    const latest = canViewPsmConfig(state, psm) ? analysisHistory(state, item)[0]?.status
      : attempt?.item.status ?? item.analysis?.status ?? item.lastCheck?.status ?? item.checkHistory?.[0]?.status
    rows.push({
      item,
      analysisStatus: analysisStatus(latest ?? attempt?.item.status ?? item.analysis?.status),
      updatedAtMs: updatedTime(item),
      recordOnly: !stored,
      batchId:
        attempt?.batch.owner === state.user ? attempt.batch.id : undefined,
    })
  }
  return rows.sort(
    (a, b) =>
      b.updatedAtMs - a.updatedAtMs ||
      (attempts.get(a.item.psm)?.rank ?? state.batches.length) -
        (attempts.get(b.item.psm)?.rank ?? state.batches.length) ||
      a.item.psm.localeCompare(b.item.psm),
  )
}

export function templateAvailability(template: Template): Availability {
  const job = template.analysis
  if (isSavedTemplate(template)) {
    if (template.definition) return availability('ready', '定义已保存')
    if (template.repairCandidate || activeJob(job))
      return availability('ready', '复检中，沿用 ' + template.version)
    if (job?.status === 'failed')
      return availability('ready', '组合检查失败，沿用 ' + template.version)
    return availability(
      'ready',
      template.needsRefresh ? '引用的 PSM 有更新' : undefined,
    )
  }
  if (activeJob(job)) return availability('processing', job?.stage)
  return availability('attention', job?.stage ?? '等待组合检查')
}

type Dated = { updated: string; updatedAtMs?: number }
export function updatedTime(object: Dated): number {
  if (Number.isFinite(object.updatedAtMs)) return object.updatedAtMs!
  const wallTime = /^(\d{4}-\d{2}-\d{2}) (\d{2}:\d{2}(?::\d{2})?)$/.exec(
    object.updated,
  )
  const ms = Date.parse(
    wallTime ? wallTime[1] + 'T' + wallTime[2] + '+08:00' : object.updated,
  )
  return Number.isFinite(ms) ? ms : 0
}

const localTime = new Intl.DateTimeFormat('sv-SE', {
  timeZone: 'Asia/Shanghai',
  year: 'numeric',
  month: '2-digit',
  day: '2-digit',
  hour: '2-digit',
  minute: '2-digit',
})
export function updatedLabel(object: Dated | number): string {
  const value = typeof object === 'number' ? object : updatedTime(object)
  return value ? localTime.format(value).slice(5) : '—'
}
