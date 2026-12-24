import { intakePhase, usableBaseline } from '../psmIntake'
import { appendText, beginResponse } from '../turnModel'
import type { Batch, DemoState, Step, Task } from '../types'

export const retryAnalysis = '重试分析并继续原任务。'
const savesBaseline = (step: Step) => step.tools.some(tool => tool.name === '保存 PSM 环境资产')

function trackedServices(state: DemoState, task: Task) {
  return (task.coldStart?.jobs ?? []).map(({ psm, batchId }) => {
    const batch = state.batches.find(b => b.id === batchId)
    const item = batch?.items.find(i => i.psm === psm)
    const asset = state.assets.find(a => a.psm === psm)
    // Only the submitter can follow a private batch link. Other users see the PSM's own history.
    const path = 'assets/' + psm + (batch?.owner === task.owner ? '?attempt=' + batchId : '?tab=analysis')
    const failed = !item || item.status === 'failed'
    const done = !item || failed || item.status === 'saved' || item.status === 'reused'
    const error = item?.reason ?? (failed ? '未找到有效的分析结果。' : undefined)
    const link = { label: psm + ' · 查看状态', path }
    return { psm, item, asset, done, error, link }
  })
}

export function startAnalysis(
  state: DemoState,
  task: Task,
  submit: (psms: string[]) => Batch,
) {
  if (task.status !== 'running' || task.coldStart || !task.liveTurn || task.progress) return
  const needed = task.steps.flatMap(step => step.tools)
    .filter(tool => tool.name === '保存 PSM 环境资产')
    .map(tool => tool.input)
  if (!needed.length) return

  const jobs: NonNullable<Task['coldStart']>['jobs'] = []
  const pending: string[] = []
  for (const psm of new Set(needed)) {
    const asset = state.assets.find(a => a.psm === psm)
    if (usableBaseline(asset)) continue
    const existing = state.batches.find(b => b.status === 'running' && b.id === asset?.analysis?.batchId)
    if (existing) jobs.push({ psm, batchId: existing.id })
    else pending.push(psm)
  }
  if (pending.length) {
    const batch = submit(pending)
    batch.coldStart = true
    batch.taskId = task.id
    for (const item of batch.items) jobs.push({ psm: item.psm, batchId: batch.id })
  }
  if (!jobs.length) return

  const { replyTo, intro } = task.liveTurn
  delete task.liveTurn
  task.coldStart = { jobs, replyTo }
  const names = jobs.map(job => '`' + job.psm + '`').join('、')
  const goal = task.caseId === 2
    ? '我会验证缓存过期后能否回源并重新加载。\n\n'
    : intro && !/首次分析|补充依赖分析/.test(intro) ? intro + '\n\n' : ''
  const receipt = appendText(task, state, 'assistant',
    goal + '我正在后台分析 ' + names + ' 的依赖和启动配置。预热可能需要较长时间，你可以先处理其他任务。' +
    '我会通过飞书通知你（模拟）。预热成功后，我会继续准备沙箱，遇到问题会保留进度。',
    ['preparation-plan.yaml'], replyTo)
  task.coldStart.receiptId = receipt.id
  receipt.links = trackedServices(state, task).map(row => row.link)
}

export function analysisReply(state: DemoState, task: Task, query: string) {
  if (!task.coldStart || task.status !== 'running') return
  const rows = trackedServices(state, task)
  if (/进度|还要多久|到哪|当前.*状态|分析.{0,6}(?:完|好|结果)/.test(query)) {
    const text = rows.map(({ psm, error, item }) => '- `' + psm + '` · ' +
      (error ?? intakePhase(item!)) + (item?.elapsedMinutes ? '，已用 ' + item.elapsedMinutes + ' 分钟' : '')).join('\n')
    return { text, source: task, links: rows.map(row => row.link), paths: [] }
  }
  if (/计划|步骤|验证思路|准备做什么|怎么测|验证范围|(?:列出|梳理|设计).{0,6}测试用例/.test(query)) {
    const checks = task.steps.filter(step => !savesBaseline(step)).map(step => '- ' + step.title + '。' + step.detail)
    const text = '这次涉及 ' + task.targetPsms.join('、') + '。分析通过后，我会按以下步骤继续。\n\n' + checks.join('\n')
    return { text, source: task, links: [], paths: ['preparation-plan.yaml'] }
  }
}

// The task keeps its original run, target versions and reply anchor, even after the user switches threads.
export function continueAfterAnalysis(state: DemoState, task: Task) {
  if (!task.coldStart || task.status !== 'running') return
  const rows = trackedServices(state, task)
  if (!rows.every(row => row.done)) return
  const failed = rows.filter(row => row.error || !usableBaseline(row.asset))
  const { replyTo, receiptId } = task.coldStart
  const service = rows.length === 1 ? rows[0].psm : rows.length + ' 个服务'
  state.notices.unshift({
    id: 'notice-analysis-' + receiptId, read: false,
    analysis: {
      taskId: task.id,
      failurePath: failed[0]?.link.path,
      progress: {
        runId: task.runId ?? task.id,
        subject: task.runTitle ?? task.title,
        target: (failed[0] ?? rows[0]).link.path,
        service,
        phase: failed.length ? 'blocked' : 'starting',
        detail: failed.length
          ? failed[0].psm + ' ' + (failed[0].error ?? '没有生成可用配置。')
          : service + ' 预热完成。Agent 正在继续原任务，无需重复提交。',
      },
    },
    text: '飞书通知（模拟）· ' + (failed.length
      ? failed[0].psm + ' 分析失败，回到任务查看原因。'
      : service + ' 分析完成，已继续「' + (task.runTitle ?? task.title) + '」。'),
  })
  if (failed.length) {
    task.status = 'blocked'
    task.result = failed.map(row => row.psm + ' 分析失败。' + (row.error ?? '没有生成可用配置。')).join('\n') +
      '\n\n依赖该服务的操作已暂停。' +
      (failed.some(row => row.error?.includes('router_bootstrap'))
        ? '请联系服务维护人补齐启动配置，再回到此会话重试。演示中重试会模拟已补齐。'
        : '请先处理失败原因，再回到此会话重试。')
    const reply = appendText(task, state, 'assistant', task.result, [], replyTo)
    reply.status = 'blocked'
    reply.links = failed.map(row => row.link)
    return
  }

  delete task.coldStart
  // These operations were completed by the background workers. Keep their evidence without replaying them.
  task.steps.forEach((step, index) => {
    if (savesBaseline(step)) task.progress = index + 1
  })
  for (const { psm, asset } of rows) task.record.push(psm + ' ' + asset!.version + ' 启动检查通过。')
  beginResponse(task, replyTo, 0, service + ' 分析完成，正在继续原任务。')
}

// Keep a single message for the originating run. Later tasks in this conversation
// must not change the receipt unless they explicitly retest the same instance.
export function updateAnalysisNotice(state: DemoState, task: Task) {
  const decision = task.repair?.stage === 'needs-input'
  if (task.coldStart || (!decision && task.status !== 'completed' && task.status !== 'blocked')) return
  const index = state.notices.findIndex(n => {
    const p = n.analysis?.progress
    if (!p || n.analysis?.taskId !== task.id) return false
    return (p.phase === 'starting' && p.runId === (task.runId ?? task.id)) ||
      (p.phase === 'issue' && (task.caseId === 5 || task.repair?.stage === 'verified') &&
        !!p.instanceId && p.instanceId === task.sandbox?.id)
  })
  if (index < 0) return
  const [notice] = state.notices.splice(index, 1)
  const progress = notice.analysis!.progress!
  const sb = task.sandbox
  const failed = task.evidence.find(e => e.status === 'failed')
  const businessChecked = task.evidence.some(e => e.status === 'passed' &&
    !['服务健康检查', '服务就绪', '实例组合检查'].includes(e.name))
  progress.instanceId = sb?.id
  progress.phase = task.status === 'blocked' || !sb || sb.readiness !== 'ready' ? 'blocked'
    : failed || decision ? 'issue' : businessChecked ? 'checked' : 'ready'
  progress.detail = progress.phase === 'ready'
    ? '沙箱已就绪。可以进入实例核对资源和配置，继续验证业务场景。'
    : decision ? '保存返回 200，但旧 Mock 拦截了请求。Delivery 调用和数据写入均为 0，请确认是否切换路由。'
    : progress.phase === 'checked' && sb?.saveValidation?.lastVerification
      ? '修复后，3 项验证通过。鉴权超时未写入，恢复后重试同一笔只写入 1 条记录。'
      : task.result || failed?.detail || '请回到原会话查看执行记录。'
  notice.failed = progress.phase === 'blocked' || progress.phase === 'issue'
  notice.read = false
  notice.text = '飞书通知（模拟）· ' + progress.service + ' 分析完成，' +
    ({ ready: '沙箱已就绪', blocked: '任务受阻', issue: '验证发现问题', checked: '验证完成' } as const)[progress.phase] + '。'
  state.notices.unshift(notice)
}
