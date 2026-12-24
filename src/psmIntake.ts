import {
  previousGateway,
  releaseMaterials,
  upgradeDemoSnapshot,
} from './baselineFixtures'
import { activeJob, hasActiveAsset } from './jobs'
import { D, G, L, R } from './scenarios'
import type {
  Asset,
  AssetVersion,
  BatchItem,
  DemoState,
  IntakeAccessRequest,
  User,
} from './types'

import { directoryMetadata, directoryObject, validPsm } from './psmDirectory'
export {
  directoryNodes,
  directoryObject,
  intakeExample,
  intakeServiceTree,
  isBusinessPsm,
  searchServices,
  servicesInNode,
} from './psmDirectory'
export type { DirectoryEntry } from './psmDirectory'

// Required by older snapshot records when the demo has no source revision.
export const placeholderServiceCode = 'd73e119'
export const serviceCode: Record<string, string> = {
  [G]: 'a84c2f1',
  [D]: '6bc19ae',
  [L]: 'bf13d04',
  [R]: '37bb2ad',
}
export const bitsIntakePrefix = 'bits-intake:'
export function newSubmissionKey() {
  return bitsIntakePrefix + (globalThis.crypto?.randomUUID?.() ?? Date.now() + '-' + Math.random().toString(36).slice(2))
}

export function intakeAccessRequest(
  state: DemoState,
  psm: string,
  owner = state.user,
) {
  return state.intakeAccess?.find((r) => r.psm === psm && r.owner === owner)
}
// Legacy approval data protects detailed records and maintenance only.
// Directory lookup and preheating no longer require an approval.
export function hasAnalysisAccess(
  state: DemoState,
  psm: string,
  owner = state.user,
) {
  const gated =
    directoryMetadata(psm)?.configApproval ||
    state.intakeAccess?.some((r) => r.psm === psm)
  return !gated || intakeAccessRequest(state, psm, owner)?.status === 'approved'
}
export function usableBaseline(a?: Asset) {
  return (
    !!a &&
    hasActiveAsset(a) &&
    (a.status === 'ready' || a.analysis?.kind === 'refresh')
  )
}
export function useAccessRequest(
  state: DemoState,
  psm: string,
  owner = state.user,
) {
  return state.useAccess?.find((r) => r.psm === psm && r.owner === owner)
}
export function hasUseAccess(s: DemoState, psm: string, owner = s.user) {
  const gated =
    directoryMetadata(psm)?.useApproval ||
    s.useAccess?.some((r) => r.psm === psm)
  return (
    !gated ||
    useAccessRequest(s, psm, owner)?.status === 'approved' ||
    (s.grants ?? []).includes(owner + '@' + psm)
  )
}
export function canViewPsmConfig(s: DemoState, psm: string, owner = s.user) {
  return hasAnalysisAccess(s, psm, owner) && hasUseAccess(s, psm, owner)
}
export function missingPsmPermissions(state: DemoState, psm: string, usageOnly = false) {
  const missing: { scope: 'config' | 'use'; request?: IntakeAccessRequest }[] = []
  if (!usageOnly && !hasAnalysisAccess(state, psm)) {
    missing.push({ scope: 'config', request: intakeAccessRequest(state, psm) })
  }
  if (!hasUseAccess(state, psm)) {
    missing.push({ scope: 'use', request: useAccessRequest(state, psm) })
  }
  return missing
}
type UseAccessAction = 'intake' | 'retry' | 'permission' | 'progress'
export function psmUseAccess(
  s: DemoState,
  psm: string,
): { usable: boolean; reason?: string; action?: UseAccessAction } {
  const candidate = classifyIntake(s, psm)
  if (
    candidate.kind === 'invalid' ||
    candidate.kind === 'unsupported' ||
    candidate.kind === 'unknown'
  )
    return { usable: false, reason: candidate.reason }
  if (!hasUseAccess(s, psm))
    return {
      usable: false,
      reason: '当前身份缺少服务资源的使用权限。',
      action: 'permission',
    }
  switch (candidate.kind) {
    case 'reuse':
      return { usable: true }
    case 'processing':
      return { usable: false, reason: '接入任务尚在运行。', action: 'progress' }
    case 'failed':
      return { usable: false, reason: candidate.reason, action: 'retry' }
    default:
      return {
        usable: false,
        reason:
          s.assets.find((a) => a.psm === psm)?.status === 'stale'
            ? '基础运行条件有变化，需检查更新。'
            : '此服务尚未完成接入。',
        action: 'intake',
      }
  }
}
export interface IntakeCandidate {
  psm: string
  kind:
    | 'reuse'
    | 'analyze'
    | 'unsupported'
    | 'unknown'
    | 'invalid'
    | 'processing'
    | 'failed'
  reason?: string
  batchId?: string
  phase?: 'queued' | 'analyzing' | 'checking'
}

export function classifyIntake(s: DemoState, psm: string): IntakeCandidate {
  if (!validPsm(psm))
    return { psm, kind: 'invalid', reason: 'PSM 格式错误，请检查各段名称。' }
  const entry = directoryObject(s, psm)
  if (!entry)
    return {
      psm,
      kind: 'unknown',
      reason: '服务目录中没有这个对象，请核对完整 PSM。',
    }
  if (entry.kind === 'dependency')
    return {
      psm,
      kind: 'unsupported',
      reason: entry.type + ' 依赖组件随业务服务分析，无需单独接入。',
    }
  const a = s.assets.find((a) => a.psm === psm)
  if (usableBaseline(a))
    return {
      psm,
      kind: 'reuse',
      reason: '已有可用基准 ' + a!.version + '，可直接复用。',
    }
  const job = a?.analysis
  const batch =
    (job?.batchId && s.batches.find((b) => b.id === job.batchId)) ||
    s.batches.find(
      (b) =>
        b.status === 'running' &&
        b.items.some(
          (i) =>
            i.psm === psm &&
            ['queued', 'analyzing', 'checking'].includes(i.status),
        ),
    )
  const item = batch?.items.find((i) => i.psm === psm)
  const batchId = batch?.owner === s.user ? batch.id : undefined
  if (
    activeJob(job) ||
    a?.status === 'analyzing' ||
    (batch?.status === 'running' &&
      item &&
      ['queued', 'analyzing', 'checking'].includes(item.status))
  ) {
    const phase =
      item?.status === 'checking' ||
      item?.status === 'analyzing' ||
      item?.status === 'queued'
        ? item.status
        : job?.status === 'queued'
          ? 'queued'
          : job && a?.status === 'pending'
            ? 'checking'
            : 'analyzing'
    return {
      psm,
      kind: 'processing',
      phase,
      batchId,
      reason: job?.stage ?? '已有接入任务正在处理这个服务。',
    }
  }
  if (a?.status === 'failed' || job?.status === 'failed')
    return {
      psm,
      kind: 'failed',
      batchId,
      reason:
        item?.reason ??
        job?.error ??
        a?.lastCheck?.reason ??
        a?.history[0]?.text ??
        '上次接入检查失败，请查看详情并单独重试。',
    }
  return { psm, kind: 'analyze' }
}

export function isIntakeOnboarded(candidate: IntakeCandidate) {
  return candidate.kind === 'reuse'
}

export function isIntakeSelectable(candidate: IntakeCandidate) {
  return candidate.kind === 'analyze' || candidate.kind === 'failed'
}

export function splitPsmInput(raw: string | string[]) {
  return (Array.isArray(raw) ? raw.join('\n') : raw)
    .split(/[\s,，;；、]+/)
    .filter(Boolean)
}

function intakeEntries(s: DemoState, raw: string | string[]) {
  const parts = splitPsmInput(raw)
  const unique = [...new Set(parts)]
  return {
    entries: unique.map((psm) => classifyIntake(s, psm)),
    duplicates: parts.length - unique.length,
  }
}

export function parseIntake(s: DemoState, raw: string | string[]) {
  const { entries, duplicates } = intakeEntries(s, raw)
  return {
    candidates: entries.filter((c) => c.kind !== 'invalid'),
    duplicates,
    invalid: entries.filter((c) => c.kind === 'invalid').map((c) => c.psm),
  }
}

export function prepareBulkIntake(state: DemoState, raw: string) {
  const { entries, duplicates } = intakeEntries(state, raw)
  const psms: string[] = []
  const remaining: string[] = []
  const ready: string[] = []
  const processing: string[] = []
  for (const entry of entries) {
    if (isIntakeSelectable(entry)) psms.push(entry.psm)
    else if (entry.kind === 'reuse') ready.push(entry.psm)
    else if (entry.kind === 'processing') processing.push(entry.psm)
    else remaining.push(entry.psm)
  }
  return { psms, ready, processing, remaining, duplicates }
}

export function intakePhase(item: BatchItem) {
  if (item.status === 'failed') return item.failedStage ?? '分析失败'
  if (item.status === 'reused') return '复用已有资产'
  if (item.status === 'saved') return '检查通过，已保存'
  return (
    item.stage ??
    {
      queued: '等待执行',
      analyzing: '分析服务依赖',
      checking: '检查基础运行条件',
    }[item.status]
  )
}
type AccessList = 'intakeAccess' | 'useAccess'
function apply(s: DemoState, psm: string, now: string, list: AccessList, forConfig = false) {
  const existing = s[list]?.find((r) => r.owner === s.user && r.psm === psm)
  if (existing && existing.status !== 'rejected') return existing.id
  const needed =
    directoryObject(s, psm)?.kind === 'service' &&
    (list === 'intakeAccess'
      ? !hasAnalysisAccess(s, psm)
      : !hasUseAccess(s, psm))
  if (!needed) throw Error('当前账号无需申请这项权限。')
  const prefix = list === 'intakeAccess' ? 'PSM-' : 'USE-'
  const request: IntakeAccessRequest = {
    ...(forConfig ? { forConfig: true } : {}),
    id: prefix + (++s.sequence).toString().padStart(4, '0'),
    psm,
    owner: s.user,
    created: now,
    status: 'pending',
  }
  ;(s[list] ??= []).unshift(request)
  return request.id
}
function decide(
  s: DemoState,
  id: string,
  answer: 'approved' | 'rejected',
  now: string,
  list: AccessList,
) {
  const r = s[list]?.find((r) => r.id === id && r.owner === s.user)
  if (!r) throw Error('当前身份没有这条权限申请。')
  if (r.status === answer) return
  if (r.status !== 'pending') throw Error('该申请已完成审批。')
  r.status = answer
  r.decidedAt = now
  // The approval changes eligibility only. Analysis still needs an explicit submission.
  if (answer === 'approved') {
    const use = list === 'useAccess'
    s.notices.unshift({
      id: (use ? 'notice-use-' : 'notice-intake-') + r.id,
      ...(use ? { useAccessId: r.id } : { intakeAccessId: r.id }),
      text: '飞书通知（模拟）· ' + r.psm + (use ? ' 的使用权限已通过' : r.forConfig ? ' 的配置查看权限已通过' : ' 的分析权限已通过'),
      read: false,
    })
  }
}

export function approvedIntakeRequest(state: DemoState, id: string) {
  return state.intakeAccess?.find(
    (request) => request.id === id && request.owner === state.user && request.status === 'approved',
  )
}
export const applyForIntake = (s: DemoState, psm: string, now: string, forConfig = false) =>
  apply(s, psm, now, 'intakeAccess', forConfig)
export const applyForUse = (s: DemoState, psm: string, now: string) =>
  apply(s, psm, now, 'useAccess')
export const decideIntake = (
  s: DemoState,
  id: string,
  answer: 'approved' | 'rejected',
  now: string,
) => decide(s, id, answer, now, 'intakeAccess')
export const decideUse = (
  s: DemoState,
  id: string,
  answer: 'approved' | 'rejected',
  now: string,
) => decide(s, id, answer, now, 'useAccess')
export function baselineVersion(a: Asset): AssetVersion {
  if (a.psm === previousGateway.psm && a.version === previousGateway.version)
    return structuredClone(previousGateway)
  const check = [a.lastCheck, ...(a.checkHistory ?? [])].find(
    (c) =>
      c?.effectiveVersion === a.version &&
      (c.status === 'published' || c.status === 'unchanged'),
  )
  const seed = a.psm === G && a.version === 'v1.4.2'
  return {
    psm: a.psm,
    version: a.version,
    code: serviceCode[a.psm] ?? placeholderServiceCode,
    components: [...a.components],
    config: { ...(seed ? { health_timeout_ms: 2500 } : {}), ...a.config },
    ...releaseMaterials(a.psm, a.version),
    ...(check?.targetRelease && { runtimeVersion: check.targetRelease }),
    checkedAt: check?.checkedAt ?? (seed ? '2026-12-01 10:42' : undefined),
    checks: structuredClone(
      check?.checks ??
        (seed
          ? [
              {
                name: '服务启动和健康探针',
                status: 'passed' as const,
                detail: 'GET /health/ready 在 2500 ms 内返回 HTTP 200。',
              },
            ]
          : []),
    ),
  }
}
export function rememberVersion(a: Asset) {
  if (!a.version || a.version === '—') return
  if (!Array.isArray(a.versions)) a.versions = []
  const i = a.versions.findIndex(
    (v) => v?.psm === a.psm && v.version === a.version,
  )
  if (i === -1) a.versions.unshift(baselineVersion(a))
  else if (
    !intactRelease(a.versions[i], a.psm) &&
    a.lastCheck?.effectiveVersion === a.version &&
    ['unchanged', 'published'].includes(a.lastCheck.status)
  ) {
    // A completed check supplies the current baseline even when an old archive was incomplete.
    a.versions[i] = baselineVersion(a)
  }
}
const stringList = (value: unknown): value is string[] =>
  Array.isArray(value) && value.every((item) => typeof item === 'string')

function intactRelease(
  v: AssetVersion | undefined,
  psm: string,
): v is AssetVersion {
  return (
    !!v &&
    v.psm === psm &&
    typeof v.version === 'string' &&
    !!v.version.trim() &&
    v.version !== '—' &&
    v.version.toLowerCase() !== 'latest' &&
    typeof v.code === 'string' &&
    !!v.code.trim() &&
    stringList(v.components) &&
    !!v.config &&
    typeof v.config === 'object' &&
    !Array.isArray(v.config) &&
    stringList(v.data) &&
    stringList(v.mocks) &&
    stringList(v.traffic) &&
    Array.isArray(v.checks) &&
    !v.checks.some((e) => !e || e.status === 'failed')
  )
}

export function assetVersions(a?: Asset): AssetVersion[] {
  if (!a) return []
  const recorded = Array.isArray(a.versions) ? a.versions : []
  const versions = new Map<string, AssetVersion>()
  for (const v of recorded) {
    if (intactRelease(v, a.psm) && !versions.has(v.version))
      versions.set(v.version, upgradeDemoSnapshot(v))
  }
  // Before archived snapshots were recorded, the active asset held the
  // current baseline. An incomplete archived snapshot is not a verified release.
  if (
    hasActiveAsset(a) &&
    stringList(a.components) &&
    !recorded.some((v) => v?.psm === a.psm && v.version === a.version)
  ) {
    const current = baselineVersion(a)
    if (intactRelease(current, a.psm)) versions.set(a.version, current)
  }
  // The original seed predates version archives and has one known predecessor.
  if (!a.versions && a.psm === G && a.version === 'v1.4.2')
    versions.set(previousGateway.version, structuredClone(previousGateway))
  const current = versions.get(a.version)
  if (current) versions.delete(a.version)
  return current ? [current, ...versions.values()] : [...versions.values()]
}
export function seedGatewayHistory(a: Asset, at: string) {
  a.versions = [
    { ...baselineVersion(a), checkedAt: at },
    structuredClone(previousGateway),
  ]
}
