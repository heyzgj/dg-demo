import { changeProbePrompt } from '../psmDetailPrompts'
import { retryAnalysis } from './coldStart'
import { confirmFirstRun, repairFirstRun } from '../devGround'
import { instanceSuggestions } from './instanceLookup'
import { definitionSuggestions } from '../templateDefinition'
import { skillReplies } from '../skillEntry'
import {
  currentEvidence,
  pendingTestSuggestions,
  testAnswer,
  testGuidance,
  usableEnvironment,
} from './handoff'
import {
  iamForTask,
  iamHelp,
  iamPermissionEligible,
  scopedRequest,
  tccBlocked,
} from '../permissions'
import { workspaceAnswer } from '../taskWorkspace'
import { repairSuggestions } from '../templateRepair'
import { assetCheckSummary } from '../assetChecks'
import type { DemoState, Evidence, Task } from '../types'
import {
  filesForTask,
  isDaily,
  isStartupFailure,
  recoveryGuidance,
} from './runFiles'
export { filesForTask } from './runFiles'
export type { RunFile } from './runFiles'

export interface ArtifactReply {
  text: string
  files: string[]
  evidence?: Evidence
}
const blockedRecheck = '重新检查当前实例的服务状态。'
const submitIam = '帮我代为申请真实 IAM 调用权限。'
const checkIam = '查看真实 IAM 权限申请进度。'
const retryIam = '重新申请真实 IAM 调用权限。'
const templateProgress = '模板检查到哪一步了？'
const assetChanges = '这次资产检查有什么变化？'

function iamSuggestions(t: Task, s: DemoState): string[] {
  if (!t.sandbox || !iamPermissionEligible(t, t.sandbox.id)) return []
  const request = iamForTask(t, s)
  if (request?.status === 'approved') return []
  if (request?.status === 'pending') return [checkIam]
  return [
    request?.status === 'rejected' ? retryIam : submitIam,
    ...(t.branch === 'other' ? [] : ['先继续其他验证。']),
    '我同意改用 Mock 验证。',
  ]
}

export function replySuggestions(t: Task, s: DemoState): string[] {
  if (t.coldStart) return t.status === 'blocked' ? [retryAnalysis] : ['查看分析进度。', '先列出验证步骤。']
  const instance = instanceSuggestions(t, s)
  if (instance) return instance
  if (t.status === 'running') return []
  if (t.pendingFirstRun) return [confirmFirstRun, '暂不验证。']
  if (t.branch === 'inspect-save' && t.sandbox?.status === 'running' && t.firstEvidence?.some(e => e.status === 'failed'))
    return [repairFirstRun]
  if (t.pendingPsmChange) return [changeProbePrompt, '暂不修改。']
  const definition = definitionSuggestions(t)
  if (definition) return definition
  const skill = skillReplies(t, s)
  if (skill) return skill
  if (!t.prompt) {
    if (t.turns?.length || t.messages.length || t.prelude?.length) return []
    return [
      '帮我把 Gateway 和 Delivery 拉起来，后面我要联调保存接口。',
      '修一下智能体保存失败后的重试逻辑，验证 IAM 超时场景。',
    ]
  }
  if (t.sandbox?.status === 'reclaimed') return []
  if (t.caseId === 7) return iamSuggestions(t, s)
  if (t.repair) return repairSuggestions(t)
  if (t.caseId === 9) {
    return t.assetCheck?.status === 'candidate' && t.status === 'waiting'
      ? ['确认发布 ' + t.assetCheck.psm + ' 的新基准。'] : []
  }
  if (isStartupFailure(t) && t.status === 'blocked') return [blockedRecheck]
  if (t.caseId === 3 && !t.templateId && !t.draft) {
    const batch = s.batches.find(b => b.id === t.batchId && b.owner === t.owner)
    if (!batch) return t.status === 'waiting' ? ['确认范围，提交批量分析。'] : []
    const item = batch.items.find(tccBlocked)
    if (item) {
      const request = scopedRequest(s, batch, item.psm)
      if (!request) return ['帮我代为申请 ' + item.psm + ' 的 TCC 读取权限。']
      if (request.status === 'rejected') return ['重新申请 ' + item.psm + ' 的 TCC 读取权限。']
      return ['查看 ' + item.psm + ' 的权限申请进度。']
    }
    return []
  }
  if (!t.sandbox || t.status !== 'completed' || t.sandbox.saveValidation || t.caseId === 5) return []
  return pendingTestSuggestions(t, s).slice(0, 2)
}

export function artifactAnswer(
  t: Task,
  s: DemoState,
  q: string,
): ArtifactReply | undefined {
  const workspace = workspaceAnswer(t, s, q)
  if (workspace) return { text: workspace, files: [] }
  const test = testAnswer(t, q, s)
  if (test) return test
  const all = filesForTask(t, s),
    sb = t.sandbox
  const reply = (text: string, paths: string[] = []): ArtifactReply => ({
    text,
    files: paths.filter((p) => all.some((f) => f.path === p)),
  })
  const main = all.find((f) => f.primary)
  if (t.caseId === 9 && (q === assetChanges || /实际检查了什么/.test(q))) {
    const batch = s.batches.find(
      (b) => b.id === t.batchId && b.owner === t.owner,
    )
    const check =
      t.assetCheck ??
      batch?.items.find((item) => item.psm === t.targetPsms[0])?.check
    const result = check
      ? assetCheckSummary(check)
      : t.status === 'blocked'
        ? t.result || t.intro
        : '这次记录没有保留可核对的版本差异。你可以在 Bits 的资产详情重新检查。'
    return reply(result, main ? [main.path] : [])
  }
  if (
    t.templateId &&
    !sb &&
    (q === templateProgress ||
      /^查看当前执行进度/.test(q) ||
      /模板.*(?:进度|查完了吗|检查结果)/.test(q))
  ) {
    const template = s.templates.find(
      (item) =>
        item.id === t.templateId &&
        (item.owner === t.owner || item.visibility === 'Public'),
    )
    const headline = template?.checked
      ? '模板 ' + template.id + ' 已保存，可以用这个 ID 准备环境。'
      : t.definitionRequest?.message || t.result || '当前没有已保存的模板定义。'
    return reply(headline)
  }
  const nextQuestion =
    /(?:接下来|下一步|现在|本次|这次|还|可以|能).{0,7}(?:测试|验证|测)(?:什么|哪些)|(?:接下来|下一步|现在).{0,6}(?:干什么|做什么|该怎么做|需要我做什么)/.test(
      q,
    )
  if (nextQuestion && t.repair) {
    if (sb?.status === 'reclaimed')
      return reply(
        '这个实例已回收，结果保存在任务报告里。再次验证需要新建实例。',
        main ? [main.path] : [],
      )
    if (t.status === 'running')
      return reply(
        '我正在' +
          (t.steps[t.progress]?.title ?? '整理检查结果') +
          '，结束后会在这里回复。',
      )
    return reply(t.result, main ? [main.path] : [])
  }
  if (nextQuestion && sb) {
    let next: string
    if (sb.status === 'reclaimed')
      next = '实例已回收，报告和证据仍在任务文件中。要再测一次，可以新建环境。'
    else if (t.caseId === 7 && iamHelp(t, s)) next = iamHelp(t, s)
    else if (usableEnvironment(t))
      next =
        testGuidance(t, s) || '这轮约定的验证已完成。结果和证据在本轮报告里。'
    else if (isStartupFailure(t) && sb.readiness === 'not-ready')
      next = recoveryGuidance(t)
    else if (t.status === 'running')
      next =
        '我正在' +
        (t.steps[t.progress]?.title ?? '整理验证结果') +
        '，你可以等这轮结果。'
    else next = t.result || '本轮仍有检查待完成，报告中列出了已执行的项目。'
    return reply(next, main ? [main.path] : [])
  }
  if (/^查看当前执行进度[。？?]?(?:\n|$)/.test(q)) {
    const step = t.steps[t.progress]
    if (t.status === 'running')
      return reply(
        '已完成 ' +
          t.progress +
          '/' +
          t.steps.length +
          ' 项操作。' +
          (step ? '当前正在' + step.title + '。' : '正在汇总记录。'),
      )
    if (sb?.status === 'reclaimed')
      return reply('本次测试已结束，实例已回收。', main ? [main.path] : [])
    if (t.caseId === 7 && iamHelp(t, s))
      return reply(iamHelp(t, s), main ? [main.path] : [])
    const status =
      t.status === 'waiting' && t.caseId === 3 && !t.batchId
        ? t.intro
        : t.result || t.intro || '还没有开始执行。'
    return reply(status, main ? [main.path] : [])
  }
  if (
    /(?:看|给|发|打开|交付).{0,14}(?:报告|交付记录)|(?:报告|交付记录).{0,9}(?:发给|看看|打开)/.test(
      q,
    )
  )
    return reply(
      main ? '这是本次的' + main.title + '。' : '当前任务还没有生成交付报告。',
      main ? [main.path] : [],
    )
  if (
    /(?:查看|看|什么|申请).{0,12}权限|权限申请信息/.test(q) &&
    t.status !== 'running' &&
    (t.status === 'blocked' || t.caseId === 7)
  ) {
    const paths = main ? [main.path] : []
    if (t.caseId === 7) {
      const help = iamHelp(t, s)
      if (help) return reply(help, paths)
      if (sb?.status === 'reclaimed')
        return reply('该实例已回收。回收前的 IAM 证据保存在环境记录中。', paths)
      if (t.branch === 'mock')
        return reply(
          '本次已按你确认的范围验证 IAM Mock。真实下游调用未执行。',
          paths,
        )
    }
    return reply(
      '当前任务缺少必要资源的访问权限。请按检查记录中标明的资源和权限补齐授权，然后重新核验。',
      paths,
    )
  }
  if (
    /哪些.*(?:PSM|服务).*(?:接入|完成)|接入.*结果|查看候选服务/.test(q) &&
    t.caseId === 3
  ) {
    const batch = s.batches.find((b) => b.id === t.batchId)
    if (!batch && t.status === 'running' && !t.progress)
      return reply('正在读取服务树。候选清单整理完成后可以确认接入范围。')
    if (!batch)
      return reply(
        '本次候选范围是 ' +
          t.targetPsms.join('、') +
          '。确认后会复用已有有效资产，并分别分析其余服务。',
        ['reports/psm-onboarding.md'],
      )
    const pending = batch.items.filter(
      (it) => !['reused', 'saved'].includes(it.status),
    )
    return reply(
      pending.length
        ? '还有 ' +
            pending.length +
            ' 个服务尚未完成。\n\n' +
            pending
              .map(
                (it) =>
                  '- `' + it.psm + '`：' + (it.reason ?? '分析仍在进行中。'),
              )
              .join('\n')
        : '这次接入范围内的服务均已具备有效资产。',
      ['reports/psm-onboarding.md'],
    )
  }
  if (
    /实际检查了什么|检查了哪些|把验证证据|(?:核验|测试|验证)(?:结果|证据).{0,6}(?:看看|给我)/.test(
      q,
    )
  ) {
    const lines = currentEvidence(t, s).map(
      (e) => '- ' + e.name + '：' + e.detail,
    )
    return reply(
      lines.length
        ? (sb?.status === 'reclaimed'
            ? '实例已回收，以下是回收前最后的核验记录。\n\n'
            : '') + lines.join('\n')
        : t.record.join('\n') || '当前记录中还没有业务验证结果。',
      ['results/readiness.yaml', ...(!sb && main ? [main.path] : [])],
    )
  }
  if (!sb) return
  if (
    /(?:如何|怎么).{0,5}(?:使用|访问|调用|接入).{0,10}(?:环境|实例|泳道)|泳道怎么用|怎么用这个泳道/.test(
      q,
    )
  )
    return reply(
      sb.status === 'reclaimed'
        ? '该实例已经回收。原泳道保留在交付记录里。'
        : sb.readiness === 'not-ready' || sb.readiness === 'unknown'
          ? '实例已分配泳道 `' +
            sb.lane +
            '`。当前尚未满足整体就绪条件，请先核对服务状态。'
          : (t.caseId === 7 && ['blocked', 'waiting'].includes(t.status)
              ? '真实 IAM 调用仍待授权。'
              : '') +
            '调用目标仍是原业务 PSM。将调用方的业务 env 设置为 `' +
            sb.lane +
            '`，再通过服务发现请求所需服务。当前实例为 `' +
            sb.id +
            '`。',
      ['results/sandbox.json'],
    )
  if (/创建(?:时的)?(?:原始)?请求|创建参数|原始请求体|创建 payload/i.test(q)) {
    const config = t.startupMode === 'config'
    return reply(
      config
        ? '本次按配置 ID `' +
            (t.configId ?? t.templateId ?? 'flux_ai') +
            '` 直接创建，由服务端完成配置内的初始化。实例回执记录了实际分配的泳道。'
        : '本次以文件方式提交服务清单，并使用 deferred 启动。下面是模拟保存的创建输入；后续的数据、流量和 Mock 分别应用。',
      config
        ? ['preparation-plan.yaml', 'results/sandbox.json']
        : ['payloads/sandbox-create.json', 'results/sandbox.json'],
    )
  }
  if (
    /启动方式|启动模式|自动初始化|谁.{0,8}(?:启动|注入)|是否.{0,6}deferred/i.test(
      q,
    )
  ) {
    return reply(
      t.startupMode === 'config'
        ? '这次完整复用了配置。服务端依次处理 traffic、data、mock 并放行业务服务，Agent 读取初始化回执、核对每个服务的实际状态。'
        : '这次使用 deferred 路径。Agent 依据准备计划核对资源、处理所需材料，再核验各服务的实际启动状态。',
      ['preparation-plan.yaml', 'results/startup.yaml'],
    )
  }
  const materials = all.filter((f) =>
    /^payloads\/(data|mock|traffic)\//.test(f.path),
  )
  if (
    /(?:注入|采用|使用|加载).{0,12}(?:哪些|什么).{0,6}(?:材料|数据|流量|Mock)|材料(?:清单|明细)|列出.*材料/i.test(
      q,
    )
  ) {
    const groups = ['data', 'traffic', 'mock']
      .map(
        (kind) =>
          [
            kind,
            materials.filter((f) => f.path.startsWith('payloads/' + kind + '/'))
              .length,
          ] as const,
      )
      .filter(([, count]) => count)
    return reply(
      groups.length
        ? (sb.status === 'reclaimed'
            ? '归档的材料记录显示，本次使用了 '
            : '本次使用了 ') +
            groups
              .map(
                ([type, n]) =>
                  n +
                  ' 份 ' +
                  {
                    data: '数据材料',
                    traffic: '统一流量配置',
                    mock: 'Mock 规则',
                  }[type],
              )
              .join('、') +
            '。\n\n' +
            (isDaily(t)
              ? '数据包含智能体身份、工作区、预置的操作记录和短 TTL 缓存样本。预置记录只用于构造测试起点。'
              : '详细路径和实际目标在准备计划与注入记录中，可以打开单个文件查看内容。')
        : '这个实例没有记录额外的任务材料。',
      ['preparation-plan.yaml', 'results/injection.yaml'],
    )
  }
  if (
    /(?:数据|mysql).{0,13}(?:真的|确实|实际|写入|落库|生效|回读)|(?:回读|查一下).{0,8}(?:数据|mysql)/i.test(
      q,
    )
  ) {
    if (sb.status === 'reclaimed' || sb.readiness === 'not-ready')
      return reply(
        sb.status === 'reclaimed'
          ? '实例已回收，无法读取当前数据库。以下是回收前保存的材料回执和启动检查。'
          : '当前实例无法完成新的数据核验。我保留了已有的材料回执与启动状态。',
        ['results/injection.yaml', 'results/startup.yaml'],
      )
    if (sb.readiness === 'unknown')
      return reply(
        '实例仍在启动。当前能查看初始化回执，服务就绪后可以执行数据回读。',
        ['results/injection.yaml', 'results/sandbox.json'],
      )
    if (Array.isArray(sb.saveRows)) {
      const rows = [...new Set(sb.saveRows)]
      return reply(rows.length
        ? '当前实例的保存记录有 ' + rows.length + ' 条，业务键为 ' + rows.map((key) => '`' + key + '`').join('、') + '。'
        : '当前实例尚无业务保存记录。')
    }
    const initial = t.evidence.find((e) => e.name === '初始化数据回读')
    return reply(initial
      ? '初始化时的回读记录：' + initial.detail + '。当前还没有业务保存的回读结果。'
      : '这轮没有业务保存记录的回读结果。', ['results/injection.yaml'])
  }
  if (
    /(?:看|展示|打开).{0,15}(?:MySQL|数据|Mock|流量).{0,8}(?:文件|内容)/i.test(
      q,
    )
  ) {
    const kind = /Mock/i.test(q) ? 'mock' : /流量/.test(q) ? 'traffic' : 'data'
    const f = materials.find((f) => f.path.startsWith('payloads/' + kind + '/'))
    return reply(
      f
        ? '这份文件是本次采用的材料副本。可以查看完整正文和目标。'
        : '当前实例没有记录这一类材料。',
      f ? [f.path] : [],
    )
  }
  return undefined
}
