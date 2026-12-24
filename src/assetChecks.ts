import { isDeliveryReleaseRepair, profileField, releaseProfile } from './releaseScan'
import type {
  Asset,
  AssetCheck,
  Batch,
  BatchItem,
  DemoState,
  Task,
} from './types'
import { recordPsmEvent, touchAssetActivity } from './assetActivity'
import { D, step, tool } from './scenarios'
import { templateRefPolicies } from './templateDefinition'

export function planAssetCheck(
  s: DemoState,
  b: Batch,
  it: BatchItem,
  a: Asset,
): AssetCheck {
  const kind =
    b.change === 'health-timeout'
      ? 'modify'
      : b.kind === 'refresh' || a.version !== '—'
        ? 'refresh'
        : 'create'
  const field =
    b.change === 'delivery-tcc' ? profileField : kind === 'modify'
      ? 'health_timeout_ms'
      : kind === 'refresh' && a.psm === D && a.analysis?.sourceChanged
        ? 'retry_budget'
        : ''
  const wanted = b.targetRelease ? releaseProfile(b.targetRelease) : field === 'health_timeout_ms' ? 3500 : 2
  const previous = field ? a.config?.[field] : undefined
  const changed = field && previous !== wanted
  const pinned = new Map<string, string>()
  for (const t of s.tasks) {
    for (const sb of [...(t.priorSandboxes ?? []), t.sandbox]) {
      if (sb?.status !== 'running') continue
      const ref = sb.services.find((r) => r.psm === it.psm)
      if (ref) pinned.set(sb.id, ref.version)
    }
  }
  return {
    id: b.id + '/' + it.psm + '/' + it.retries,
    psm: it.psm,
    kind,
    status: 'checking',
    trigger: b.trigger,
    ...(b.targetRelease && { targetRelease: b.targetRelease }),
    previousVersion: a.version,
    effectiveVersion: a.version,
    checks: [],
    changes: changed
      ? [
          {
            field: field === profileField ? field : 'startup.' + field,
            before: previous === undefined ? '未设置' : String(previous),
            after: String(wanted),
          },
        ]
      : [],
    pinnedInstances: [...pinned].map(([id, version]) => ({ id, version })),
    templateRefs: s.templates.flatMap((t) => {
      const r = templateRefPolicies(t).find((ref) => ref.psm === it.psm)
      return r && (t.visibility === 'Public' || t.owner === b.owner)
        ? [{ id: t.id, assetVersion: r.version }]
        : []
    }),
  }
}
export function completeAssetCheck(a: Asset, it: BatchItem, at: string, candidate = false) {
  const c = it.check
  if (!c) return
  c.status =
    it.status === 'failed'
      ? 'failed'
      : candidate ? 'candidate'
      : c.previousVersion === a.version
        ? 'unchanged'
        : 'published'
  c.effectiveVersion = a.version
  c.checkedAt = at
  c.elapsedMinutes = it.elapsedMinutes
  const outcome = c.status === 'failed' ? (it.failedStage ?? '分析未完成')
    : candidate ? '候选配置检查通过，等待发布确认' : c.status === 'unchanged' ? '检查通过，沿用 ' + a.version : '已保存基准 ' + a.version
  recordPsmEvent(it, outcome, it.reason)
  c.events = structuredClone(it.events)
  if (it.reason) c.reason = it.reason
  c.checks =
    it.status === 'failed'
      ? [
          {
            name: it.failedStage ?? '配置读取',
            status: 'failed',
            detail: it.reason ?? '检查未完成。',
          },
          {
            name: '启动与健康探针',
            status: 'skipped',
            detail: '缺少必要配置。',
          },
        ]
      : [
          {
            name: '服务启动与探针',
            status: 'passed',
            detail:
              '基于 ' +
              a.psm +
              ' 的基础配置启动，GET /health/ready 返回 HTTP 200。',
          },
          {
            name: '初始化',
            status: 'passed',
            detail: '基础配置与初始化检查通过。',
          },
          {
            name: '额外业务接口',
            status: 'skipped',
            detail: '本轮只检查 PSM 基础运行条件。',
          },
        ]
  if (c.targetRelease && it.status !== 'failed') {
    c.checks.unshift({ name: '基础 TCC', status: 'passed', detail: c.targetRelease + ' 已加载 bootstrap_profile = ' + releaseProfile(c.targetRelease) + '。' })
  }
  touchAssetActivity(a)
  if (candidate) return
  a.lastCheck = structuredClone(c)
  a.checkHistory ??= []
  if (!a.checkHistory.some((h) => h.id === c.id))
    a.checkHistory.unshift(structuredClone(c))
}
export function assetCheckSummary(c: AssetCheck) {
  if (c.status === 'failed')
    return (
      c.psm +
      ' 基础资产检查未完成。' +
      (c.reason ?? '') +
      (c.effectiveVersion === '—'
        ? '当前没有可用版本。'
        : '此前有效版本仍为 ' + c.effectiveVersion + '。')
    )
  if (c.status === 'checking')
    return '正在核对 ' + c.psm + ' 的基础配置与服务启动条件。'
  if (isDeliveryReleaseRepair(c)) {
    if (c.status === 'candidate') return '已为 Delivery ' + c.targetRelease + ' 补齐基础 TCC，启动和就绪探针均已通过。Latest 仍为 ' + c.previousVersion + '。确认发布这个公共基准吗？'
    if (c.status === 'published') return '已发布 ' + c.effectiveVersion + ' 并更新 Latest，适用于 Delivery ' + c.targetRelease + '。后续任务可直接使用，现有实例继续使用创建时的基准。'
  }
  if (c.status === 'candidate') {
    const delta = c.changes.map(d => {
      const label = d.field === 'startup.retry_budget' ? '启动重试次数' : d.field === 'startup.health_timeout_ms' ? '启动探针超时（ms）' : d.field
      return label + '从' + d.before + '改为 ' + d.after
    }).join('、')
    return c.psm + ' 的候选配置已通过启动检查，' + delta + '。当前有效基准仍为 ' + c.previousVersion
      + '。发布后，下次使用 Latest 创建实例会采用新配置，已有实例和固定版本引用继续使用原基准。确认发布吗？'
  }
  if (c.status === 'unchanged')
    return (
      c.psm +
      ' 的基础配置与已生效版本一致，启动检查通过。继续使用 ' +
      c.effectiveVersion +
      '，本次没有发布新版本。'
    )
  const changed = c.changes
    .map((k) => {
      const field =
        k.field === 'startup.health_timeout_ms'
          ? '启动探针超时'
          : k.field === 'startup.retry_budget'
            ? '启动重试次数'
            : k.field
      return (
        field +
        '调整为 ' +
        k.after +
        (k.field === 'startup.health_timeout_ms' ? ' ms' : '')
      )
    })
    .join('、')
  return (
    c.psm +
    ' 的基础资产已通过启动检查，' +
    (c.previousVersion === '—'
      ? '首次保存 ' + c.effectiveVersion
      : '版本从 ' + c.previousVersion + ' 更新到 ' + c.effectiveVersion) +
    '。' +
    (changed ? changed + '。' : '') +
    '新任务直接使用该服务时可采用新版，已有实例和固定版本引用继续使用旧基准。引用 Latest 的模板下次创建实例时采用新版。'
  )
}
export function applyAssetCheck(t: Task, c: AssetCheck) {
  t.assetCheck = structuredClone(c)
  const delta = c.changes.map(
    (d) => d.field + '：' + d.before + ' → ' + d.after,
  )
  t.steps = [
    step(
      '读取当前基础资产',
      '确认 PSM 与已有有效版本。',
      tool('读取有效版本', '0.5s', c.psm, c.previousVersion),
    ),
    {
      ...step(
        '核对候选配置',
        '比较需要检查的基础运行内容。',
        tool(
          '比较配置',
          '0.8s',
          c.psm,
          delta.join('\n') ||
            (c.status === 'published'
              ? '基础来源有变更，无逐字段差异记录。'
              : '未发现已记录的配置字段差异。'),
        ),
      ),
      ...(delta.length ? { diff: delta } : {}),
    },
    step(
      '检查启动结果及版本',
      '以实际检查结果决定是否保存有效版本。',
      tool(
        '读取检查记录',
        '1.2s',
        c.id,
        c.status === 'checking' ? '等待后台检查结束' : assetCheckSummary(c),
        c.status === 'failed',
      ),
    ),
  ]
  t.intro =
    '我会检查 ' +
    c.psm +
    ' 的实际配置差异和启动结果，目前固定的有效资产为 ' +
    c.previousVersion +
    '。'
  if (isDeliveryReleaseRepair(c)) {
    t.intro = '自动扫描发现 Delivery ' + c.targetRelease + ' 缺少启动用的 bootstrap_profile。我会用你提供的值补齐候选配置，再检查服务能否启动。'
    t.steps[1].title = '补齐基础 TCC'
  }
  if (c.status !== 'checking') {
    t.evidence = structuredClone(c.checks)
    t.result = assetCheckSummary(c)
  }
}
