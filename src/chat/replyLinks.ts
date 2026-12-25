import { isBitsDetailHref } from '../bitsEntityLinks'
import { assetDirectoryRows } from '../platform/catalog'
import { hasUseAccess, directoryObject } from '../psmIntake'
import type { ChatTurn, DemoState, Task } from '../types'
import { archivedReportDetails } from './reportDetails'

export type ReplyLink = ChatTurn['links'][number]
const assetLink = (psm: string): ReplyLink => ({ label: psm, path: 'assets/' + psm })
const instanceLink = (id: string): ReplyLink => ({
  label: '在 Bits 查看实例',
  path: 'instances/' + id,
})
const templateLink = (id: string): ReplyLink => ({
  label: '查看模板 ' + id,
  path: 'templates/' + id,
})
const attemptLink = (psm: string, batchId: string): ReplyLink => ({
  label: psm + ' · 查看状态',
  path: 'assets/' + psm + '?attempt=' + batchId,
})

function completedSteps(turn: ChatTurn) {
  return turn.parts.flatMap((part) =>
    part.kind === 'work' ? part.steps.slice(0, part.completed) : [],
  )
}
function savedPsms(turn: ChatTurn) {
  return new Set(
    completedSteps(turn).flatMap((step) =>
      step.tools
        .filter((tool) => tool.name === '保存 PSM 环境资产' && tool.status === 'success')
        .map((tool) => tool.input),
    ),
  )
}

// Capture references before another request can change the run or publish a newer baseline.
export function captureReplyLinks(
  task: Task,
  state: DemoState,
  turn: ChatTurn,
): ReplyLink[] {
  if (turn.role !== 'assistant') return []
  if (state.user !== task.owner) state = { ...state, user: task.owner }
  const paths = turn.paths
  const text = turn.parts.flatMap((p) => (p.kind === 'text' ? [p.text] : [])).join('\n')
  const batch = state.batches.find((b) => b.owner === task.owner && b.id === task.batchId)
  const catalogAsset = (psm: string) => state.assets.some((a) => a.psm === psm)
  const visibleDetails = (psms: string[]) => {
    const rows = assetDirectoryRows(state)
    return [...new Set(psms)]
      .filter((psm) => hasUseAccess(state, psm) && rows.some((row) => row.item.psm === psm))
      .map(assetLink)
  }
  const template = (id?: string) =>
    state.templates.find(
      (tm) => tm.id === id && (tm.visibility === 'Public' || tm.owner === task.owner),
    )

  if (/缺少.*使用权限|不能使用.*申请/.test(text)) {
    const denied = new Set(text.match(/[\w-]+(?:\.[\w-]+){2,}/g) ?? [])
    const requests = [...denied].filter(psm => directoryObject(state, psm)?.kind === 'service' && !hasUseAccess(state, psm))
    if (requests.length) return requests.map(psm => ({ label: psm + ' · 使用权限', path: 'assets/use@' + psm }))
  }
  if (paths.includes('reports/psm-onboarding.md')) {
    if (!batch) return []
    const question = task.turns?.find((t) => t.id === turn.replyTo && t.role === 'user')
    const request =
      question?.parts.flatMap((p) => (p.kind === 'text' ? [p.text] : [])).join('\n') ?? ''
    const singlePsm = (value: string) => {
      const tokens = new Set(value.match(/[\w-]+(?:\.[\w-]+){2,}/g))
      const named = batch.items.filter((item) => tokens.has(item.psm))
      return named.length === 1 ? named[0].psm : undefined
    }
    const psm = singlePsm(text) ?? singlePsm(request) ?? batch.items.find((item) => item.status === 'failed')?.psm
    return psm ? [attemptLink(psm, batch.id)] : []
  }
  if (
    paths.includes('reports/asset-check.md') ||
    paths.includes('reports/access-check.md')
  ) {
    const check = task.assetCheck
    if (
      check &&
      ['unchanged', 'published'].includes(check.status) &&
      catalogAsset(check.psm) &&
      hasUseAccess(state, check.psm)
    )
      return [assetLink(check.psm)]
    if (batch?.items.length) return [attemptLink(batch.items[0].psm, batch.id)]
    return visibleDetails(task.targetPsms)
  }
  if (
    paths.includes('reports/template-definition.md') ||
    paths.includes('reports/template-check.md')
  ) {
    if (task.definitionRequest && task.definitionRequest.stage !== 'saved') return []
    return task.templateId && template(task.templateId) ? [templateLink(task.templateId)] : []
  }
  const sb = task.sandbox
  const query = task.turns?.find((t) => t.id === turn.replyTo)?.parts
    .flatMap((part) => part.kind === 'text' ? [part.text] : []).join(' ') ?? ''
  const wantsData = /(?:回读|落库|写入|数据真的)/.test(query) && Array.isArray(sb?.saveRows)
  if (
    sb &&
    (paths.some((path) =>
      /^(reports\/environment\.md|results\/|payloads\/|evidence\/|preparation-plan\.yaml|combo\/)/.test(path),
    ) || text.includes(sb.id) || text.includes(sb.lane) || wantsData)
  ) {
    const root = instanceLink(sb.id)
    const tab = (name: string, label: string) => ({ path: root.path + '?tab=' + name, label })
    if (task.repair?.stage === 'verified' || task.repair?.decision === 'local-route')
      return [tab('Traffic', '查看流量配置'), tab('Data', '查看数据材料')]
    if (task.repair?.firstTrace && task.repair.stage === 'needs-input')
      return [tab('Traffic', '查看流量配置')]
    if (task.caseId === 6 && task.evidence.some((e) => e.name === '跨服务联调') && !wantsData)
      return [tab('Traffic', '查看 Router 联调路由')]
    if (task.variant === 'startup-blocked' && sb.readiness === 'not-ready')
      return [root]
    if (wantsData)
      return [tab('Data', '查看数据材料')]
    const saved = savedPsms(turn)
    const referenced = sb.services.map(svc => svc.psm).filter(psm => saved.has(psm) || task.pinnedPsm?.psm === psm)
    return [root, ...visibleDetails(referenced)]
  }
  if (task.templateId && template(task.templateId) && text.includes('Bits 模板详情'))
    return [templateLink(task.templateId)]
  const saved = savedPsms(turn)
  if (saved.size)
    return visibleDetails([...saved])
  const named = [...new Set(text.match(/[\w-]+(?:\.[\w-]+){2,}/g) ?? [])].filter(
    catalogAsset,
  )
  if (
    named.length &&
    /(?:资产|PSM).{0,15}(?:权限|检查|保存)|(?:缺少|无法|不能|没有).{0,26}(?:权限|启动|配置)|基础环境资产已自动保存/.test(
      text,
    )
  )
    return visibleDetails(named)
  return []
}

function historicalReferences(task: Task, turn: ChatTurn, state: DemoState): ReplyLink[] {
  const files = (turn.fileIds ?? []).flatMap((id) => state.turnFiles?.[id] ?? [])
  const receipt = files.find((f) => f.path === 'results/sandbox.json')
  if (!receipt) {
    const report = files.find(
      (f) => turn.paths.includes(f.path) && f.path.startsWith('reports/'),
    )
    if (
      !report ||
      (report.path === 'reports/template-definition.md' &&
        report.revisionLabel !== '维护者已保存')
    )
      return []
    const body = archivedReportDetails(report, state, task.owner).body
    const links: ReplyLink[] = []
    for (const match of body.matchAll(
      /^- \[([^\]]+)\]\((#\/bits\/(?:instances|templates|assets)\/[^\s)]+)\)$/gm,
    )) {
      if (!isBitsDetailHref(match[2])) continue
      const path = decodeURIComponent(match[2].slice('#/bits/'.length))
      links.push({
        label: match[1],
        path,
        secondary: report.path.includes('template') && path.startsWith('assets/'),
      })
    }
    return report.path === 'reports/asset-check.md' ? links.reverse() : links
  }
  try {
    const saved = JSON.parse(receipt.body)
    if (typeof saved?.id !== 'string') return []
    const original = [
      task,
      ...state.tasks.filter((t) => t.id !== task.id && t.owner === task.owner),
    ]
      .flatMap((t) => [t.sandbox, ...(t.priorSandboxes ?? [])])
      .find((sb) => sb?.id === saved.id)
    if (!original) return []
    const links = [instanceLink(saved.id)]
    if (!completedSteps(turn).length) return links
    const ref = saved.template_ref ?? original.templateRef
    if (
      ref?.id &&
      state.templates.some(
        (t) => t.id === ref.id && (t.owner === task.owner || t.visibility === 'Public'),
      )
    )
      links.push({ ...templateLink(ref.id), secondary: true })
    const newlySaved = savedPsms(turn)
    for (const svc of Array.isArray(saved.services) ? saved.services : []) {
      if (!svc || !state.assets.some((a) => a.psm === svc.psm)) continue
      if (!hasUseAccess(state, svc.psm) || !newlySaved.has(svc.psm)) continue
      links.push(assetLink(svc.psm))
    }
    return links
  } catch {
    return []
  }
}

export function linksForReply(task: Task, turn: ChatTurn, state: DemoState): ReplyLink[] {
  if (turn.role !== 'assistant' || task.owner !== state.user) return []
  if (turn.live) return task.sandbox?.status === 'running' ? [instanceLink(task.sandbox.id)] : []
  const references = turn.entityLinks ?? historicalReferences(task, turn, state)
  const links: ReplyLink[] = []
  for (let link of [...turn.links, ...references]) {
    const [section, target] = link.path.split('/')
    if (section === 'instances' && target?.includes('?')) {
      const [id, query] = target.split('?')
      const params = new URLSearchParams(query)
      if (params.has('logId') || ['logs', 'spec'].includes(params.get('tab')?.toLowerCase() ?? '') || params.get('drawer') === 'issues') link = instanceLink(id)
      else if (params.get('tab') === 'Mock') link = { ...link, label: '查看 Mock 规则' }
      else if (params.get('tab') === 'Data') link = { ...link, label: '查看数据材料' }
    }
    if (section === 'templates' && task.templateSnapshot?.environment && target === task.templateId)
      link = { ...link, label: '查看业务环境' }
    if (section === 'assets') {
      const legacy = /^([\w-]+(?:\.[\w-]+){2,})@[\w.-]+$/.exec(target)
      if (legacy) link = { ...link, ...assetLink(legacy[1]) }
      if (target?.includes('?') && /查看报错|分析记录|查看分析进度/.test(link.label))
        link = { ...link, label: target.split('?')[0] + ' · 查看状态' }
    }
    // Bits represents a single-service intake as a PSM attempt, not a batch detail page.
    if (section === 'records') {
      const permission = /^permission@([\w-]+)@([\w.-]+)$/.exec(target)
      if (permission) link = { ...link, path: attemptLink(permission[2], permission[1]).path }
      const batch = state.batches.find((b) => b.id === target && b.owner === task.owner)
      if (batch?.items.length === 1) link = attemptLink(batch.items[0].psm, batch.id)
    }
    if (links.some((other) => other.path === link.path)) continue
    if (
      section === 'assets' &&
      target &&
      !target.includes('?') &&
      [...turn.links, ...references].some(r => r.path.startsWith(link.path + '?'))
    )
      continue
    if (
      section === 'instances' &&
      links.some((other) => other.path.split('?')[0] === link.path)
    )
      continue
    if (!link.secondary) links.push(link)
  }
  return links
}

export function groupReplyLinks(links: ReplyLink[]) {
  const main: ReplyLink[] = [],
    more: ReplyLink[] = []
  let assetShown = false
  for (const link of links) {
    const isAsset = link.path.startsWith('assets/')
    if (link.secondary || (isAsset && assetShown)) more.push(link)
    else {
      main.push(link)
      if (isAsset) assetShown = true
    }
  }
  return { main, more }
}
