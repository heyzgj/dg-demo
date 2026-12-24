import type {
  AssetCheck,
  Batch,
  BatchItemState,
  DemoState,
  Evidence,
  Task,
} from '../types'
import { permissionLinks, scopedRequest, tccBlocked, applicationReceipt } from '../permissions'
import {
  intakeReportAsset,
  reportDetails,
  reportReferenceLink,
  sandboxEntities,
} from './reportDetails'
import type { RunFile } from './runFiles'

export const cell = (text: string) =>
  text.replaceAll('|', '／').replaceAll('\n', ' ')
export function evidenceList(
  checks: Evidence[],
  empty = '尚未取得业务验证结果。',
) {
  if (!checks.length) return empty
  const status = { passed: '通过', failed: '失败', skipped: '未执行' }
  return [
    '| 核验项 | 结果 | 证据 |',
    '| --- | --- | --- |',
    ...checks.map(
      (e) =>
        '| ' +
        cell(e.name) +
        ' | ' +
        status[e.status] +
        ' | ' +
        cell(e.detail) +
        ' |',
    ),
  ].join('\n')
}
function report(
  path: string,
  title: string,
  revisionLabel: string,
  body: string[],
): RunFile {
  return {
    path: 'reports/' + path + '.md',
    title,
    revisionLabel,
    body: body.join('\n').trimEnd() + '\n',
    primary: true,
  }
}
const intakeStatus: Record<BatchItemState, string> = {
  reused: '复用已有资产',
  queued: '等待分析',
  analyzing: '分析中',
  checking: '启动复核中',
  saved: '已保存资产',
  failed: '接入受阻',
}
export function intakeReport(t: Task, s: DemoState, b?: Batch): RunFile {
  const items = b?.items ?? []
  const total = b ? items.length : t.targetPsms.length
  const saved = items.filter((it) => it.status === 'saved').length
  const reuse = items.filter((it) => it.status === 'reused').length
  const failed = items.filter((it) => it.status === 'failed').length
  const waiting = total - saved - reuse - failed
  const tally = saved + reuse + '/' + total + ' 个服务可复用'
  const lines = [
    '# PSM 接入记录',
    '',
    b
      ? tally +
        '。本批新增 ' +
        saved +
        ' 个资产，复用 ' +
        reuse +
        ' 个已有资产。' +
        (failed ? '另有 ' + failed + ' 个接入受阻。' : '') +
        (waiting ? '还有 ' + waiting + ' 个等待分析或核验。' : '')
      : '已识别 ' +
        total +
        ' 个候选服务，等待你确认接入范围。确认后将复用已有资产，并为其余服务提交分析。',
    ...(b ? ['', '批次 `' + b.id + '` · ' + b.owner] : []),
    '',
    '| PSM | 接入状态 | 说明 |',
    '| --- | --- | --- |',
  ]
  if (b) {
    for (const it of items) {
      const version = it.check?.effectiveVersion
      const detail =
        it.reason ||
        (version
          ? '资产 ' + version
          : it.status === 'reused'
            ? '已有可复用版本'
            : it.status === 'saved'
              ? '已通过分析并入库'
              : '等待本批次检查结果')
      lines.push(
        '| ' +
          it.psm +
          ' | ' +
          intakeStatus[it.status] +
          ' | ' +
          cell(detail) +
          ' |',
      )
    }
    const help = items.filter(tccBlocked).map(item => {
      const request = scopedRequest(s,b,item.psm)
      return request ? applicationReceipt(request) : item.psm + ' 获批后可单独重试，其余服务可继续使用。'
    }).join('\n')
    if (help || failed || waiting)
      lines.push('', '## 下一步', '', help || (failed
        ? '处理表中受阻的服务后，可单独重试。'
        : '分析仍在后台进行，结果会更新到这次接入记录。'))
    for (const link of permissionLinks(s, b))
      lines.push('', '[' + link.label + '](#/bits/' + link.path + ')')
    if (b.owner === t.owner)
      lines.push(
        ...reportDetails(s, t.owner, {
          assets: items
            .filter((it) => ['saved', 'reused', 'failed'].includes(it.status))
            .map((it) =>
              intakeReportAsset(
                s,
                t.owner,
                it.psm,
                b.id,
                it.status === 'failed',
              ),
            ),
        }),
      )
  } else
    for (const psm of t.targetPsms)
      lines.push(
        '| ' +
          psm +
          ' | 待确认 | ' +
          (t.intakeReusePsms?.includes(psm) ? '可复用已有资产' : '确认后检查') +
          ' |',
      )
  return report(
    'psm-onboarding',
    '服务接入记录',
    b ? tally : '待确认接入范围',
    lines,
  )
}

export function assetCheckReport(
  check: AssetCheck,
  demo: DemoState,
  t: Task,
): RunFile {
  const { psm, previousVersion: before, effectiveVersion: after } = check
  const first = check.kind === 'create'
  const existing = !!before && before !== '—'
  const released = !!after && after !== '—'
  const state = {
    checking: '检查中',
    candidate: '候选配置待确认',
    unchanged: '沿用 ' + after,
    failed: '检查未通过',
    published: '已发布 ' + after,
  }[check.status]
  const verdict =
    check.status === 'checking'
      ? psm +
        ' 正在' +
        (first
          ? '进行首次环境检查。'
          : '检查' +
            (before ? '已发布的 ' + before : '当前资产') +
            ' 是否需要更新。')
      : check.status === 'failed'
        ? psm +
          ' 本次检查未通过。' +
          (check.reason ?? '请先查看未通过的检查项。') +
          (released ? ' 当前可用版本为 ' + after + '。' : '当前没有可用版本。')
        : check.status === 'candidate'
          ? psm + ' 的候选配置已通过启动检查。当前有效基准仍为 ' + before + '，等待授权维护者确认发布。'
        : check.status === 'unchanged'
          ? psm + ' 复查完成，配置没有变化，继续使用 ' + after + '。'
          : psm +
            (first ? ' 已完成首次环境检查，发布 ' : ' 已通过检查并发布 ') +
            after +
            '。'
  const lines = [
    '# PSM 环境资产检查',
    '',
    verdict,
    '',
    '检查记录 `' +
      check.id +
      '`' +
      (check.checkedAt ? ' · ' + check.checkedAt : ''),
    '',
    ...(check.targetRelease ? ['- 目标服务版本：' + check.targetRelease] : []),
    '- 检查前版本：' + (existing ? before : '无'),
    (check.status === 'checking'
      ? '- 提交检查时的生效版本：'
      : '- 检查结束时的生效版本：') + (released ? after : '尚未发布'),
    ...reportDetails(demo, t.owner, { assets: [{ psm }] }),
  ]
  if (check.changes.length)
    lines.push(
      '',
      '## ' + (check.status === 'published' ? '已发布的变更' : check.status === 'candidate' ? '候选配置变更' : '待核验的变更'),
      '',
      '| 配置项 | 原值 | 新值 |',
      '| --- | --- | --- |',
      ...check.changes.map(
        (c) =>
          '| ' +
          cell(c.field) +
          ' | ' +
          cell(c.before) +
          ' | ' +
          cell(c.after) +
          ' |',
      ),
    )
  lines.push(
    '',
    '## 检查证据',
    '',
    evidenceList(check.checks, '尚未取得检查结果。'),
  )
  if (check.templateRefs.length || check.pinnedInstances.length) {
    lines.push('', '## 现有引用', '')
    for (const ref of check.templateRefs) {
      const label =
        reportReferenceLink(demo, t.owner, 'templates', ref.id) ??
        '模板 `' + ref.id + '`'
      lines.push(
        '- ' + label + ' 引用 ' + ref.assetVersion + '。',
      )
    }
    for (const inst of check.pinnedInstances) {
      const label =
        reportReferenceLink(demo, t.owner, 'instances', inst.id) ??
        '实例 `' + inst.id + '`'
      lines.push('- ' + label + ' 固定使用 ' + inst.version + '。')
    }
    if (check.status === 'published' && before && before !== after)
      lines.push(
        '',
        '采用 Latest 的模板下次创建实例时会使用新基准。已有实例和固定版本引用保留原基准。',
      )
  }
  return report('asset-check', '资产检查记录', state, lines)
}
export function templateRepairReport(t: Task, state: DemoState): RunFile {
  const r = t.repair!
  const sb = t.sandbox
  const retained = r.decision === 'retain-mock'
  const verified = !!r.verificationTrace
  const conclusion = r.stage === 'blocked' && t.result ? t.result : retained
    ? '已保留旧 Mock，仅核对服务启动。真实保存未验证。'
    : verified
      ? '正常保存已到达 Delivery，使用同一业务键回读到 1 条记录。'
      : r.firstTrace
        ? 'HTTP 200 由旧 Mock 返回，Delivery 未收到调用，数据库没有新增记录。'
        : t.result || '正在核对保存请求经过的服务和实际写入。'
  const lines = ['# 保存接口诊断与复验', '', conclusion]
  if (sb) lines.push('', '实例 `' + sb.id + '` · 泳道 `' + sb.lane + '`' +
    (sb.status === 'reclaimed' ? '（已回收）' : ''))
  if (r.firstTrace || verified) {
    lines.push('', '## 请求记录', '')
    lines.push(evidenceList([...(t.firstEvidence ?? []), ...(verified ? t.evidence : [])]))
  }
  if (r.stage === 'needs-input')
    lines.push('', '请确认正常保存应走同泳道 Delivery，还是保留 Mock 做启动检查。')
  if (r.decision === 'local-route')
    lines.push('', '本实例的保存路由：Gateway → 同泳道 Delivery。配置见 `' + r.routeFile + '`。')
  if (sb) lines.push(...reportDetails(state, t.owner, { instances: [sb.id] }))
  return report('environment', '保存接口诊断与复验', sb?.status === 'reclaimed' ? '已回收' :
    retained ? '仅核对启动' : verified ? '复验通过' : r.stage === 'needs-input' ? '待确认' :
    r.stage === 'blocked' ? '受阻' : '排查中', lines)
}
