import {
  permissionHelp,
  permissionLinks,
  scopedRequest,
  tccBlocked,
} from './permissions'
import type { Batch, ChatTurn, DemoState, Task, Template } from './types'

export const teamWork = '继续跟进我的服务接入和模板。'
export const serviceWork = '这次我想验证一个服务。'
const listTemplates = '查看我维护的模板和检查进度。'
const listBatch = '查看我最近的接入批次。'
const newIntake = '我要帮团队批量接入服务。'

type TeamReply = Pick<ChatTurn, 'links' | 'paths'> & {
  text: string
  source: Task
}

export function dailyTeamChoices(t: Task, s: DemoState): string[] | undefined {
  const flow = t.skillIntake
  if (flow?.mode !== 'daily' || !flow.teamView) return
  if (flow.teamView === 'choose') return [teamWork, serviceWork]
  const batch = s.batches.find(
    (b) =>
      b.id === t.lastBatchId && b.owner === t.owner && b.kind !== 'refresh',
  )
  const permission =
    batch?.items.flatMap((it) => {
      const req = scopedRequest(s, batch, it.psm)
      if (!tccBlocked(it) && !req) return []
      if (!req) return ['帮我代为申请 ' + it.psm + ' 的 TCC 读取权限。']
      if (req.status === 'rejected')
        return ['重新申请 ' + it.psm + ' 的 TCC 读取权限。']
      return ['查看 ' + it.psm + ' 的权限申请进度。']
    }) ?? []
  return [...permission, listTemplates, listBatch, newIntake, serviceWork]
}
function batchProgress(b: Batch) {
  const usable = b.items.filter(
    (it) => it.status === 'saved' || it.status === 'reused',
  ).length
  const failed = b.items.filter((it) => it.status === 'failed')
  const remaining = b.items.length - usable - failed.length
  const blockers = failed
    .map((it) => it.psm + '：' + (it.reason ?? '检查未通过'))
    .join('；')
  return (
    '批次 `' +
    b.id +
    '` 目前有 ' +
    usable +
    '/' +
    b.items.length +
    ' 个服务可复用。' +
    (remaining ? '仍有 ' + remaining + ' 个排队或检查中。' : '') +
    (failed.length ? '受阻 ' + failed.length + ' 个。' + blockers : '')
  )
}
function templateStatus(tm: Template) {
  if (tm.definition) return '`' + tm.id + '` 已保存，引用 ' + tm.definition.refs.length + ' 个 PSM。'
  return '`' + tm.id + '` · ' + tm.refs.length + ' 个 PSM。'
}
export function teamSkillReply(
  t: Task,
  s: DemoState,
  q: string,
  starter: boolean,
): TeamReply | undefined {
  const flow = t.skillIntake
  const activeIntake =
    t.caseId === 3 &&
    !!t.prompt &&
    !t.sandbox &&
    !t.templateId &&
    !t.draft &&
    !t.branch
  const activeTemplate =
    !!t.prompt && !t.sandbox && !!(t.templateId ?? t.draft?.id ?? t.definitionRequest?.definition.id)
  const blankPoc = t.owner === '业务 POC' && !t.prompt
  const askedForTeam =
    flow?.mode === 'daily' &&
    (q === teamWork ||
      /继续.{0,8}(?:团队接入|批量接入|接入进度|接入和模板)/.test(q))
  const askedForTemplates =
    flow?.mode === 'daily' &&
    (q === listTemplates ||
      /查看.{0,10}(?:我的|我维护的|团队)?模板.{0,6}(?:进度|状态)?/.test(q))
  const askedForBatch =
    flow?.mode === 'daily' &&
    (q === listBatch || /查看.{0,10}(?:接入批次|批次进度)/.test(q))
  if (
    !(starter && (activeIntake || activeTemplate || blankPoc)) &&
    !askedForTeam &&
    !askedForTemplates &&
    !askedForBatch
  )
    return
  const reply = (
    text: string,
    links: ChatTurn['links'] = [],
    paths: string[] = [],
  ): TeamReply => ({ text, links, paths, source: t })
  if (starter && blankPoc && !activeIntake && !activeTemplate) {
    t.title = '跟进 Sandbox 任务'
    t.skillIntake = { mode: 'daily', teamView: 'choose' }
    return reply('这次想继续跟进团队的服务接入和模板，还是验证某个服务？')
  }
  if (starter && t.definitionRequest) {
    const req = t.definitionRequest
    const tm = req.stage === 'saved' && s.templates.find((item) => item.id === req.definition.id)
    return reply(tm ? templateStatus(tm) : req.message,
      tm ? [{ label: '在 Bits 查看模板详情', path: 'templates/' + tm.id }] : [],
      ['reports/template-definition.md'])
  }
  if (starter && activeTemplate) {
    delete t.skillIntake
    const id = t.templateId ?? t.draft!.id
    const tm = s.templates.find(
      (x) => x.id === id && (x.owner === t.owner || x.visibility === 'Public'),
    )
    if (!tm) return reply('当前身份无法读取这份模板。请核对 Template ID。')
    return reply(templateStatus(tm), [{ label: '在 Bits 查看模板详情', path:'templates/' + tm.id }])

  }
  if (starter && activeIntake && !t.batchId) {
    delete t.skillIntake
    return reply(
      t.status === 'waiting'
        ? '已核对本次范围，共 ' +
            t.targetPsms.length +
            ' 个候选 PSM。还在等你确认，确认后才会提交批量分析。'
        : '正在核对本次候选服务。进度和范围会回到这段对话。',
      [],
      t.status === 'waiting' ? ['reports/psm-onboarding.md'] : [],
    )
  }
  if (starter) delete t.skillIntake
  else t.skillIntake = { mode: 'daily', teamView: 'records' }
  const owned = s.batches.filter(
    (b) => b.owner === t.owner && b.kind !== 'refresh',
  )
  const batch = starter
    ? owned.find((b) => b.id === t.batchId)
    : (owned.find((b) => b.id === t.lastBatchId) ?? owned[0])
  const templates = s.templates.filter((tm) => tm.owner === t.owner)
  const paragraphs: string[] = [],
    links: ChatTurn['links'] = []
  if (!askedForTemplates) {
    if (batch) {
      if (!activeIntake) t.lastBatchId = batch.id
      paragraphs.push(batchProgress(batch))
      const help = permissionHelp(s, batch)
      if (help) paragraphs.push(help)
      links.push(
        { label: '在 Bits 查看接入详情', path: 'records/' + batch.id },
        ...permissionLinks(s, batch),
      )
    } else
      paragraphs.push(
        '当前身份还没有可查看的接入批次。可以从服务树或 PSM 清单开始接入。',
      )
  }
  if (askedForTemplates || askedForTeam) {
    paragraphs.push(
      templates.length
        ? '你维护的模板：\n' + templates.map(templateStatus).join('\n')
        : '当前身份还没有维护中的团队模板。',
    )
    for (const tm of templates)
      links.push({ label: '查看模板 ' + tm.id, path: 'templates/' + tm.id })
  }
  return reply(
    paragraphs.join('\n\n'),
    links,
    activeIntake && batch ? ['reports/psm-onboarding.md'] : [],
  )
}
