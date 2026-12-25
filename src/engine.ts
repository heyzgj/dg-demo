import { submitBusiness, editBusinessInfo, type BusinessRequest } from './businessEnvironment'
import { advanceEnvironment, createGroup, environmentPrompt, environmentVersions, findEnvironment, initialEnvironment, members, updateEnvironment, type UpdateRequest } from './environment'
import { expandPreviewDemo, installPreviewDemo, restorePreviewFailureMessage } from './previewDemo'
import { isTemplateCreateExample, readVersionedSkillPrompt, templateDetailUsePrompt, templateIdFromUsePrompt, withoutSkillInstall } from './templateSkillPrompts'
import { savedVersionRule } from './templateVersionRule'
import { TemplateConflict, templateFromInput, templateBuilds, type TemplateInput } from './templateCreation'
import { instanceCreateInput } from './instanceCreateInput'
import { demoAnalysisTasks, includeGatewayChecks, restoreDemoAnalysisTriggers } from './baselineFixtures'
import { nextDeliveryRelease, profileField, releaseProfile, queueReleasedBuild, advanceReleaseScan } from './releaseScan'
import { checkCache, deploySaveService, firstSaveValidation, fixedBuild, prepareSaveValidation, saveResultText, verifySave } from './taskValidation'
import { canMaintainPsm, changeProbePrompt, parsePsmDetailPrompt, pinnedBaseline, psmUsePrompt } from './psmDetailPrompts'
import {
  definitionRefs, templateRefTable, templateResultLinks, templateServiceList, isSavedTemplate, parseTemplateDefinition, resolveDefinition,
  reviewDefinition, reviewTemplateServices, templateAssetChoices, templateDefinitionPrompt, templateVisibilityLabel, readTemplateCommand, validTemplateId,
} from './templateDefinition'
import { runIsolatedCheck } from './isolatedChecks'
import { checkRouterPath } from './routerCheck'
import { currentEvidence, testAnswer } from './chat/handoff'
import { startDemoClock } from './platform/runtimeDemoState'
import { templateDetailReply, templateMaintenancePrompt } from './chat/templateDetailReply'
import { environmentOnly, isDailyStarter, saveCheckPrompt, skillDecision } from './skillEntry'
import { teamSkillReply } from './skillTeam'
import { instanceDetailReply, isInstancePrompt } from './chat/instanceLookup'
import {
  advanceRepair,
  prepareRouteReplay,
  prepareRepairFixture,
  repairApiReply,
  repairCommand,
  setupRepairTask,
} from './templateRepair'
import {
  applyAssetCheck,
  completeAssetCheck,
  planAssetCheck,
} from './assetChecks'
import { reclamationPath, runDirectory } from './taskWorkspace'
import { recordAssetActivity, recordPsmEvent, touchAssetActivity } from './assetActivity'
import { catalogKey, taskCatalog } from './taskCatalog'
import { directoryObject, requiresTccRead } from './psmDirectory'
import { bitsIntakePrefix, applyForIntake, applyForUse, assetVersions, classifyIntake, isIntakeSelectable, decideIntake, decideUse, hasUseAccess, psmUseAccess, hasAnalysisAccess, isBusinessPsm, rememberVersion, seedGatewayHistory, serviceCode, usableBaseline } from './psmIntake'
import { useSyncExternalStore } from 'react'
import {
  appendText,
  beginResponse,
  initializeTurns,
  sealResponse,
  syncTurns,
  upgradeCurrentHandoff,
} from './turnModel'
import { artifactAnswer } from './chat/artifacts'
import { analysisReply, continueAfterAnalysis, retryAnalysis, startAnalysis, updateAnalysisNotice } from './chat/coldStart'
import { confirmFirstRun, matchesExample, exampleCommand, firstRunPlan, firstRunPrompt, repairFirstRun, retryExample, routingExample } from './devGround'
import {
  applicationReceipt,
  iamForTask,
  iamHelp,
  iamLinks,
  iamPermissionEligible,
  iamPermissionPath,
  iamReceipt,
  submitIamPermission,
  permissionHelp,
  permissionLinks,
  permissionPath,
  scopedRequest,
  submitPermission,
  tccBlocked,
} from './permissions'
import {
  fluxServices,
  fluxData,
  fluxMocks,
  fluxTraffic,
  fluxScript,
  okRuntime,
  blockedRuntime,
} from './flux'
import {
  activeJob,
  beginItem,
  hasActiveAsset,
} from './jobs'
import {
  D,
  G,
  L,
  R,
  scenarios,
  script,
  serviceTree,
  step,
  tool,
} from './scenarios'
import type {
  Asset,
  AssetVersion,
  BatchItem,
  Batch,
  CaseId,
  DemoState,
  Evidence,
  IamRequest,
  PermissionRequest,
  Sandbox,
  Service,
  Task,
  Template,
  TemplateDraft,
  TemplateServiceRef,
  TemplateDefinition,
  User,
  Visibility,
  VariantId,
} from './types'
export { hasActiveAsset } from './jobs'
export { scenarios, serviceTree }
export type * from './types'

const key = 'sandbox.studio.demo.v2'
const initialTime = '2026-12-01 10:42'
const stamp = () =>
  new Date(Date.now()).toLocaleString('sv-SE', { timeZone: 'Asia/Shanghai' }).slice(0, 16)
const names: Record<string, string> = {
  [G]: '业务 API 网关与请求鉴权入口。',
  [D]: '智能体保存、分发与交付服务。',
  [L]: '飞书消息代理与工作空间事件转发。',
  [R]: '跨服务路由和实例选择。',
}
const baseVersions: Record<string, string> = {
  [G]: 'v1.4.2',
  [D]: 'v1.0.0',
  [L]: 'v1.2.0',
  [R]: 'v1.1.0',
}
const codeVersions = serviceCode
const allPsms = (xs: string[]) => [
  ...new Set(
    xs
      .map((s) => s.trim())
      .filter(isBusinessPsm),
  ),
]
const nextVersion = (version: string) =>
  version.replace(/\d+$/, (n) => String(Number(n) + 1))
export const visibleTemplates = (s: DemoState) =>
  s.templates.filter((t) => t.visibility === 'Public' || t.owner === s.user)
export const hasConflict = (psms: string[]) =>
  psms.includes(D) && (psms.includes(L) || psms.includes(R))
const lacksTcc = (s: DemoState, p: string, user: User = s.user) =>
  requiresTccRead(p) && !s.grants?.includes(user + '@' + p)
const ok = (s: DemoState, p: string) => usableBaseline(s.assets.find(a => a.psm === p))
export { ok as canUseAsset }
function asset(psm: string, status: Asset['status'] = 'ready'): Asset {
  const slug = psm.split('.').at(-1)!
  const version = baseVersions[psm] ?? 'v1.0.0'
  const components =
    psm === G
      ? ['Redis', 'TCC', 'HTTP']
      : psm === D
        ? ['MySQL', 'TCC', 'RPC']
        : psm === L
          ? ['HTTP', 'TCC']
          : ['MySQL', 'Redis']
  const text = {
    ready: '试运行及依赖检查通过，已保存有效资产。',
    stale: '检测到主干配置发生变化，等待检查更新。',
    analyzing: '正在分析服务依赖。',
    pending: '尚未接入，等待提交首次分析。',
    failed: '无法读取必要的 TCC 配置。',
  }[status]
  return {
    psm,
    status,
    version:
      status === 'failed' || status === 'pending' || status === 'analyzing'
        ? '—'
        : version,
    repo: 'flux/' + slug.replaceAll('_', '-'),
    description: names[psm] ?? slug + ' 的基础运行条件、资源依赖及初始化配置。',
    components,
    updated: initialTime,
    history: [{ time: initialTime, text }],
  }
}
function putAsset(s: DemoState, p: string, refresh = false, actor?: User) {
  let a = s.assets.find((a) => a.psm === p)
  if (!a) {
    a = asset(p, 'pending')
    a.createdBy = actor
    a.history = []
    s.assets.push(a)
  } else if (a.status === 'ready' && !refresh) return
  const previous = a.version
  if (previous === '—' && actor) a.createdBy ??= actor
  if (previous !== '—') rememberVersion(a)
  a.version =
    previous === '—'
      ? (baseVersions[p] ?? 'v1.0.0')
      : refresh
        ? nextVersion([previous, ...(a.versions ?? []).map(v => v.version)].sort((x,y) => x.localeCompare(y, 'en', { numeric: true })).at(-1)!)
        : previous
  a.status = 'ready'
  recordAssetActivity(a, refresh
    ? '主干启动配置已更新，试运行通过。' + previous + ' → ' + a.version
    : '依赖、配置和启动检查通过，已保存 ' + a.version + '。', actor)
}
function refs(s: DemoState, psms: string[]): Service[] {
  return psms.map((psm) => ({
    psm,
    version:
      s.assets.find((a) => a.psm === psm && a.version !== '—')?.version ??
      baseVersions[psm] ??
      'v1.0.0',
    code: codeVersions[psm] ?? 'd73e119',
  }))
}
function makeTemplate(s: DemoState, d: TemplateDraft, owner: User): Template {
  return {
    id: d.id,
    name: d.name,
    owner,
    visibility: d.visibility,
    refs: refs(s, d.psms),
    definition: { id: d.id, name: d.name, visibility: d.visibility,
      refs: refs(s, d.psms).map(({psm,version}) => ({psm,version})) },
    checked: true,
    updated: stamp(),
  }
}
function ensureContext(s: DemoState): Template | undefined {
  const existing = s.templates.find((t) => t.id === 'flux_ai_baseline') ?? s.templates.find((t) => t.id === 'flux_ai')
  if (existing)
    return visibleTemplates(s).find((t) => t.id === existing.id && isSavedTemplate(t))
  // These standalone scenarios start from a workspace with a previously checked template.
  ;[G, D, L].forEach((p) => putAsset(s, p))
  const t = makeTemplate(
    s,
    {
      id: 'flux_ai_baseline',
      name: 'Flux AI 基线',
      visibility: 'Public',
      psms: [G, D, L],
      resolved: true,
    },
    '业务 POC',
  )
  s.templates.push(t)
  return t
}
function uid(s: DemoState, user: User) {
  return (
    (user === 'RD A' ? 'a' : user === 'RD B' ? 'b' : 'p') +
    (++s.sequence).toString().padStart(2, '0')
  )
}
function entry(
  s: DemoState,
  id: CaseId,
  opts: {
    owner?: User
    token?: string
    branch?: string
    psms?: string[]
    prompt?: string
    template?: Template
    historical?: boolean
  } = {},
): Task {
  const def = scenarios[id - 1],
    owner = opts.owner ?? def.owner,
    token = opts.token ?? uid(s, owner),
    lane = 'sandbox-flux-' + token
  const psms =
    opts.psms ??
    (id === 3 ? serviceTree : id === 6 ? [G, D, L, R] : id === 9 ? [D] : [G, D])
  const missing = psms.filter((p) => !ok(s, p))
  const record = script(id, lane, psms, missing, opts.branch)
  if (id === 4 && !opts.historical && opts.branch !== 'inspect-save') {
    const repair = script(5, lane, psms, [])
    record.steps.push(...repair.steps)
    record.result = repair.result
    record.duration = '44.2s'
  }
  if (
    (id === 1 || id === 2) &&
    missing.length &&
    (missing.length !== 1 || missing[0] !== D)
  )
    record.intro =
      '我会先检查已有资产，并对缺少有效定义的服务补充依赖分析和启动检查。'
  return {
    id: 'task-flux-' + token,
    caseId: id,
    startupMode:
      opts.template && opts.psms?.length === opts.template.refs.length
        ? 'config'
        : 'deferred',
    configId: opts.template?.id,
    owner,
    title: def.title,
    prompt: opts.prompt ?? def.prompt,
    ...record,
    status: 'running',
    progress: 0,
    evidence: [],
    messages: [],
    created: stamp(),
    promptTime: new Date().toLocaleTimeString('en-GB', {
      hour: '2-digit',
      minute: '2-digit',
      timeZone: 'Asia/Shanghai',
    }),
    targetPsms: [...psms],
    record: [],
    branch: opts.branch,
    templateId: opts.template?.id,
    templateSnapshot: opts.template
      ? structuredClone(opts.template)
      : undefined,
  }
}
function laneFor(t: Task) {
  return t.sandbox?.lane ?? 'sandbox-' + (t.runId ?? t.id).replace(/^task-/, '')
}
function instance(s: DemoState, t: Task, baselines?: AssetVersion[]): Sandbox {
  const lane = laneFor(t),
    slug = lane.replace('sandbox-', '')
  const tmpl =
    t.templateSnapshot ?? s.templates.find((x) => x.id === t.templateId)
  const services: Service[] = baselines
    ? baselines.map(({ psm, version, code, runtimeVersion }) => ({ psm, version, code, runtimeVersion, deployedVersion: runtimeVersion, ready: true, phase: 'ready' }))
    : refs(s, t.targetPsms).map((r) => ({
    ...r,
    ...tmpl?.refs.find((p) => p.psm === r.psm),
  }))
  const traffic = services.map((svc) => svc.psm + ' → ' + lane + ' · same-lane')
  for (const svc of services) {
    const a = s.assets.find((a) => a.psm === svc.psm)
    a?.history.unshift({
      time: stamp(),
      text: '实例 sbx-' + slug + ' 使用资产 ' + svc.version + ' · ' + t.owner,
    })
  }
  const sb: Sandbox = {
    id: 'sbx-' + slug,
    creationConfigRaw: instanceCreateInput(t, services),
    lane,
    status: 'running',
    readiness: 'ready',
    startupPath: t.startupMode ?? 'deferred',
    services,
    db: 'db_' + slug.replaceAll('-', '_'),
    baselines,
    data: [...new Set(baselines ? baselines.flatMap((b) => b.data) : ['base/seed.sql'])],
    mocks: [...new Set((baselines ?? []).flatMap((b) => b.mocks))],
    traffic: [...new Set([...traffic, ...(baselines ?? []).flatMap((b) => b.traffic)])],
    templateRef: tmpl ? { id: tmpl.id, ...(tmpl.environment && {version:'v'+tmpl.environment.version}) } : undefined,
    checks: ['依赖连通性通过', '启动配置已加载', '服务健康检查通过'],
    created: s.schemaVersion ? new Date().toISOString() : stamp(),
  }
  if (tmpl?.environment) {
    sb.db = baselines?.flatMap(v => v.resourceDefinitions ?? []).find(r => r.kind === 'MySQL')?.name ?? ''
    sb.creationConfigRaw = JSON.stringify({environment:tmpl.id,version:tmpl.environment.version,
      services:services.map(svc=>svc.psm),files:tmpl.environment.files.map(f=>f.path)},null,2)
  }
  if (tmpl) {
    const shared = s.templates.find((x) => x.id === tmpl.id)
    if (shared) {
      shared.usages ??= []
      if (!shared.usages.some((u) => u.sandboxId === sb.id))
        shared.usages.unshift({
          taskId: t.id,
          owner: t.owner,
          sandboxId: sb.id,
          lane: sb.lane,
          created: sb.created,
          refs: structuredClone(sb.services),
          status: sb.status,
        })
    }
  }
  return sb
}
const ev = (
  name: string,
  status: Evidence['status'],
  detail: string,
): Evidence => ({ name, status, detail })
const byTask = (s: DemoState, id: string) => {
  const t = s.tasks.find((t) => t.id === id)
  if (!t) throw Error('任务不存在')
  return t
}
function addTask(s: DemoState, t: Task) {
  s.tasks.unshift(t)
  s.activeTaskId = t.id
  return t.id
}
function validationInstance(s: DemoState, t: Task) {
  const pinned: AssetVersion[] = []
  for (const psm of t.targetPsms) {
    const policy = t.templateSnapshot?.definition?.refs.find(r => r.psm === psm)
    const version = policy?.version && policy.version.toLowerCase() !== 'latest' ? policy.version
      : (!policy && t.templateSnapshot?.refs.find(r => r.psm === psm)?.version) || s.assets.find(a => a.psm === psm)?.version
    const resolved = pinnedBaseline(s, t.owner, psm, version ?? '')
    if (!resolved.snapshot) {
      t.status = 'blocked'
      t.result = resolved.error ?? psm + ' 暂无有效基准。'
      t.evidence = [ev('基准与使用权限', 'failed', t.result)]
      return
    }
    pinned.push(resolved.snapshot)
  }
  const sb = instance(s, t, pinned)
  for (const service of sb.services) {
    const version = service.runtimeVersion ?? okRuntime[service.psm]
    if (version) service.deployedVersion = version
  }
  return sb
}
function completeRepair(s: DemoState, t: Task) {
  const sb = t.sandbox!
  if (!sb.saveValidation?.receipts.length) {
    firstSaveValidation(t)
    if (t.status === 'blocked') return
  }
  deploySaveService(sb, fixedBuild)
  verifySave(t)
  for (const related of s.tasks)
    if (related.owner === t.owner && related.sandbox?.id === sb.id && related.id !== t.id)
      related.sandbox = structuredClone(sb)
}
function finish(s: DemoState, t: Task) {
  t.status = 'completed'
  if (t.branch === 'agent-template' && t.draft) {
    const d = t.draft
    t.definitionRequest = {
      definition: { ...defaultDefinition(s, d.visibility, d.id, d.psms,t.owner), name: d.name },
      stage: 'review', message: '',
    }
    delete t.draft
    reviewRequestedTemplate(s, t)
    return
  }
  if (t.caseId === 3) {
    const batch = s.batches.find((b) => b.id === t.batchId)
    if (batch) t.result = batchResult(s, batch)
    return
  }
  if (t.caseId === 9) {
    const b = s.batches.find((b) => b.id === t.batchId)
    const it = b?.items.find((i) => i.psm === t.targetPsms[0])
    if (it?.check && it.check.status !== 'checking') {
      applyAssetCheck(t, it.check)
      t.status = it.check.status === 'failed' ? 'blocked' : it.check.status === 'candidate' ? 'waiting' : 'completed'
      if (it.check.status === 'candidate' && !canMaintainPsm(s.assets.find(a => a.psm === it.psm), t.owner)) {
        t.status = 'blocked'
        t.result += ' 请由该资产的维护者确认发布。'
      }
    } else {
      t.status = 'blocked'
      t.result =
        it?.reason ??
        '本次没有可核对的配置差异及最终检查记录。请重新检查该 PSM。'
    }
    t.record.push(t.result)
    return
  }
  if (!t.sandbox && t.templateSnapshot?.definition && t.caseId === 1) {
    const tm = t.templateSnapshot
    const shared = s.templates.find((item) => item.id === tm.id)
    const resolved = resolveTemplateRun(s, tm, t.owner)
    const hiddenLegacyTemplate = shared?.visibility === 'Private' && shared.owner !== t.owner && templateIdFromUsePrompt(t.prompt) !== tm.id
    if (!shared || hiddenLegacyTemplate || !resolved.ok) {
      t.status = 'blocked'
      t.result = '没有创建 Sandbox。' + (!resolved.ok ? resolved.reason : '当前身份无法访问此模板。')
      t.evidence = [ev('模板引用与使用权限', 'failed', t.result)]
      return
    }
    tm.refs = resolved.versions.map(({ psm, version, code }) => ({ psm, version, code }))
    t.sandbox = instance(s, t, resolved.versions)
    const sb = t.sandbox
    const routed = sb.services.every((svc) => sb.traffic?.some((route) => route.startsWith(svc.psm + ' → ' + sb.lane)))
    const ready = sb.services.every((svc) => svc.ready)
    const combination = ev('实例组合检查', routed && ready ? 'passed' : 'failed',
      sb.id + ' · 同泳道路由 ' + (routed ? '可解析' : '缺失') + '；服务探针' + (ready ? '通过' : '未通过') + '。')
    t.evidence = [combination, ev('业务 API 验证', 'skipped', '此步骤仅检查实例的组合运行条件。')]
    if (!routed || !ready) {
      sb.readiness = 'not-ready'
      t.status = 'blocked'
      t.result = combination.detail
    } else {
      sb.checks.push(combination.detail)
      t.result = (tm.environment ? '已按环境 '+tm.name+' v'+tm.environment.version : '已按模板 ' + tm.id) + ' 创建实例，并核验同泳道路由与服务探针。泳道为 ' + sb.lane + '。'
    }
    const usage = shared.usages?.find((u) => u.sandboxId === sb.id)
    if (usage) usage.evidence = structuredClone(t.evidence)
    if (t.skillCheck === 'save' && t.status === 'completed') {
      const observed = testAnswer(t, saveCheckPrompt, s)
      if (observed?.evidence) recordObservation(t, observed.evidence)
      t.result = observed?.text ?? t.result
    }
    t.record.push(t.result)
    return
  }
  if (!t.sandbox && t.pinnedPsm) {
    const { psm, version } = t.pinnedPsm
    const resolved = pinnedBaseline(s, t.owner, psm, version)
    if (!resolved.snapshot) {
      t.status = 'blocked'
      t.result = '没有创建 Sandbox。' + resolved.error
      t.evidence = [ev('环境配置与使用权限', 'failed', t.result)]
      return
    }
    t.sandbox = instance(s, t, [resolved.snapshot])
    t.result = psm + ' 已按 ' + resolved.snapshot.version + ' 启动，就绪检查通过。可以在泳道 ' +
      t.sandbox.lane + ' 开始 API 测试。'
  }
  if (!t.sandbox && (t.caseId === 1 || t.caseId === 2)) {
    const requested = t.branch === 'bits-versioned' && readVersionedSkillPrompt(t.prompt)
    if (requested && requested.kind === 'sandbox') {
      const resolved = resolveServicePackages(s, t.owner, requested.refs)
      if (!resolved.ok) {
        t.status = 'blocked'
        t.result = resolved.reason
        return
      }
      t.sandbox = instance(s, t, resolved.versions)
      t.result = '指定服务已就绪，可以在泳道 ' + t.sandbox.lane + ' 开始测试。\n\n' +
        t.sandbox.services.map(svc => '- `' + svc.psm + '` · ' + svc.deployedVersion).join('\n')
    } else t.sandbox = validationInstance(s, t)
    if (!t.sandbox) return
  }
  if (t.caseId === 6 && !t.sandbox) {
    t.sandbox = validationInstance(s, t)
    if (!t.sandbox) return
    if (t.demoKey === 'case-6') t.sandbox.mocks.push('router.resolve · fixture')
  }
  t.sandbox ??= instance(s, t)
  const sb = t.sandbox
  switch (t.caseId) {
    case 1:
    case 2:
      t.evidence = [
        ev(
          '服务健康检查',
          'passed',
          '所有已部署服务的 /health/ready 返回 HTTP 200。',
        ),
        ev(
          '业务 API 验证',
          'skipped',
          '当前任务仅准备环境，业务请求尚未执行。',
        ),
      ]
      if (t.caseId === 2) {
        const check = checkCache(t)
        t.evidence = [t.evidence[0], check]
        t.result = check.detail
        if (check.status === 'failed') t.status = 'blocked'
      }
      break
    case 4:
      if (t.branch === 'verify-iam') {
        sb.data.push('agents/fixture_42.sql')
        sb.mocks = ['iam.authorize · timeout_once / timeout_always']
        t.evidence = [
          ev('正常保存', 'passed', 'HTTP 200 · retries=0'),
          ev('超时后重试', 'passed', 'HTTP 200 · retries=1 · mock_hits=1'),
          ev('达到重试上限', 'passed', 'HTTP 504 · retries=2 · 未重复保存'),
          ev('真实 IAM 集成', 'skipped', '超时条件来自实例内的 Mock。'),
        ]
      } else if (t.branch === 'inspect-save') {
        verifySave(t)
        t.firstEvidence = structuredClone(t.evidence)
        t.steps[2].tools[0].output = t.result
      } else if (t.branch === 'snapshot') firstSaveValidation(t)
      else completeRepair(s, t)
      break
    case 5:
      completeRepair(s, t)
      break
    case 6: {
      if (!sb.services.some(svc => svc.psm === R)) {
        const version = s.assets.find(a => a.psm === R)?.version
        const router = pinnedBaseline(s, t.owner, R, version ?? '')
        if (!router.snapshot) {
          t.status = 'blocked'
          t.result = router.error ?? 'Router 尚无可用基准。'
          t.evidence = [ev('Router 基准', 'failed', t.result)]
          return
        }
        sb.services.push({ psm: R, version: router.snapshot.version, code: router.snapshot.code,
          runtimeVersion: router.snapshot.runtimeVersion, ready: true, phase: 'ready' })
        sb.baselines?.push(router.snapshot)
      }
      const intercepted = sb.mocks.some(rule => rule.includes('router.resolve'))
      sb.mocks = sb.mocks.filter(rule => !rule.includes('router.resolve'))
      if (!sb.data.includes('router/routes.sql')) sb.data.push('router/routes.sql')
      sb.routerRoute = {target: R, lane: sb.lane}
      sb.traffic = [...new Set([...(sb.traffic ?? []), 'router.resolve → ' + sb.lane + ' · ' + R])]
      const observation = checkRouterPath(sb)
      t.evidence = [observation]
      t.result = observation.detail
      if (observation.status === 'failed') t.status = 'blocked'
      const routeStep = t.steps.find(s => s.title === '检查并调整调用路径')
      if (routeStep) {
        routeStep.tools[0].output = intercepted ? 'router.resolve 的实例 Mock 会截获调用。' : 'router.resolve 没有启用的实例 Mock。'
        routeStep.tools[0].status = intercepted ? 'error' : 'success'
        routeStep.diff = [...(intercepted ? ['− router.resolve 实例 Mock'] : []),
          '+ router.resolve → ' + R + ' · ' + sb.lane, '+ router/routes.sql']
      }
      t.steps.at(-1)!.tools[0].output = observation.detail
      break
    }
    case 7:
      if (t.branch === 'authorized') {
        const r = iamForTask(t, s)
        if (
          !r ||
          r.status !== 'approved' ||
          r.verification !== 'running' ||
          t.iamVerificationId !== r.id ||
          sb.status !== 'running'
        ) {
          t.status = 'blocked'
          t.result = '原实例没有与本轮验证关联的审批记录，真实 IAM 调用未执行。'
          break
        }
        r.verification = 'succeeded'
        const callId = sb.id + '-iam-' + r.id
        ;(sb.serviceLogs ??= []).push({ source: D, time: new Date().toISOString(), id: callId, level: 'INFO',
          message: 'iam.authorize:invoke permission=' + r.id + ' mock_hits=0 HTTP 200' })
        t.evidence = [
          ...t.evidence.filter((e) => !e.name.includes('IAM')),
          ev(
            '真实 IAM 集成（模拟真实调用路径）',
            'passed',
            r.id +
              ' · ' +
              sb.id +
              ' · iam.authorize:invoke · mock_hits=0 · HTTP 200 · LogID ' + callId,
          ),
        ]
        t.result = iamReceipt(r)
        t.record.push(r.id + ' · 在原实例 ' + sb.id + ' 复验通过。')
      }
      if (t.branch === 'mock')
        t.evidence = [
          ev('IAM Mock 行为', 'passed', 'HTTP 200 · Mock 命中 1 次'),
          ev(
            '真实 IAM 集成',
            'skipped',
            '用户已确认调整验证范围，真实调用未执行。',
          ),
        ]
      if (t.branch === 'other')
        t.evidence = [
          ev('本地数据读写', 'passed', '写入与读取结果一致'),
          ev('真实 IAM 集成', 'skipped', '等待下游权限。'),
        ]
      break
    case 8: {
      const observation = runIsolatedCheck(t,t.title,true)
      t.evidence = [observation]
      t.steps.at(-1)!.tools[0].output = observation.detail
      t.result = observation.detail
      if (observation.status !== 'passed') t.status = 'blocked'
      break
    }
  }
  if (t.skillCheck === 'save') {
    const observed = testAnswer(t, saveCheckPrompt, s)
    if (observed?.evidence) recordObservation(t, observed.evidence)
    t.result = observed?.text ?? '未取得保存接口验证结果。'
  }
  t.record.push(sb.id + ' · 实例检查已保存')
}
function completeDeliveryStartup(a: Asset, item: BatchItem) {
  const key = D + '.startup'
  if (a.psm !== D || a.config?.[key]) return
  recordPsmEvent(item, '启动检查', 'GET /health/ready → 503，缺少 ' + key)
  a.config = { ...a.config, [key]: 'demo' }
  recordPsmEvent(item, '补齐启动配置', key + '=demo')
}
function advance(s: DemoState, t: Task, animate = false) {
  if (t.coldStart) {
    continueAfterAnalysis(s, t)
    if (t.coldStart) return
  }
  if (t.status !== 'running') return
  const evidenceBefore = t.evidence
  const readinessBefore = t.sandbox?.readiness
  const sandboxBefore = t.sandbox?.id
  advanceStep(s, t, animate)
  // Preloaded examples have no recorded observation time. Stamp only new runs.
  if (
    s.schemaVersion &&
    t.sandbox?.status === 'running' &&
    (t.evidence !== evidenceBefore || t.sandbox.readiness !== readinessBefore || t.sandbox.id !== sandboxBefore)
  ) {
    t.sandbox.observedAt = new Date().toISOString()
    const freshInstance = sandboxBefore !== t.sandbox.id
    if (freshInstance || t.sandbox.waitingForFirstReady) {
      if (t.sandbox.readiness === 'ready') {
        t.sandbox.firstReadyAt ??= t.sandbox.observedAt
        delete t.sandbox.waitingForFirstReady
      } else t.sandbox.waitingForFirstReady = true
    }
  }
}
function advanceStep(s: DemoState, t: Task, animate: boolean) {
  if (
    ((t.caseId === 3 && t.progress === 2) ||
      (t.caseId === 9 && t.progress === t.steps.length - 1)) &&
    s.batches.find((b) => b.id === t.batchId)?.status === 'running'
  )
    return
  const current = t.steps[t.progress]
  if (!current) {
    finish(s, t)
    return
  }
  if (
    animate &&
    !current.parallel &&
    (t.toolProgress ?? 0) + 1 < current.tools.length
  ) {
    t.toolProgress = (t.toolProgress ?? 0) + 1
    return
  }
  t.toolProgress = 0
  t.progress++
  if (t.repair) {
    if (t.branch === 'inspect-route' && !t.sandbox && t.repair.stage === 'preparing') {
      t.sandbox = validationInstance(s, t)
      if (!t.sandbox) return
      prepareRouteReplay(t.sandbox)
      current.tools[0].input = t.sandbox.id
    }
    const before = t.repair.firstTrace
    advanceRepair(t)
    if (t.sandbox)
      for (const other of s.tasks)
        if (other.id !== t.id && other.sandbox?.id === t.sandbox.id) other.sandbox = structuredClone(t.sandbox)
    if (!before && t.repair.firstTrace && t.liveTurn) {
      const replyTo = t.liveTurn.replyTo
      sealResponse(t, s, false)
      appendText(
        t,
        s,
        'assistant',
        '首轮保存检查失败。接口返回 HTTP 200，但 Delivery 没有收到请求，数据库没有新增记录。',
        ['reports/environment.md'],
        replyTo,
      )
      beginResponse(t, replyTo, t.progress)
    }
    return
  }
  if (t.variant === 'startup-blocked' || t.variant === 'daily-success') {
    fluxProgress(s, t)
    return
  }
  for (const output of current.tools.filter(tool => tool.name === '保存 PSM 环境资产')) {
    const psm = output.input
    if (ok(s,psm)) continue
    if (lacksTcc(s,psm,t.owner)) {
      t.status = 'blocked'
      t.result = psm + ' 缺少必要的配置读取权限，未保存基准。'
      return
    }
    const a = s.assets.find(asset => asset.psm === psm) ?? asset(psm,'pending')
    if (!s.assets.includes(a)) s.assets.push(a)
    const at = stamp()
    const item: BatchItem = { psm, retries: 0, status: 'checking' }
    const batch: Batch = { id: t.runId ?? t.id, trigger: 'maintainer', owner: t.owner, created: at, tick: 0, items: [item], status: 'completed' }
    item.check = planAssetCheck(s,batch,item,a)
    completeDeliveryStartup(a, item)
    putAsset(s, psm, false, t.owner)
    item.status = 'saved'
    completeAssetCheck(a,item,at)
    rememberVersion(a)
    t.record.push(psm + ' ' + a.version + ' 启动检查通过，已保存环境资产。')
  }
  if (t.caseId === 2 && current.title === '创建并检查 Sandbox') {
    t.sandbox ??= validationInstance(s, t)
    if (!t.sandbox) return
    t.messages.push({ role: 'assistant', afterStep: t.progress, text: '实例已就绪。我会读三次同一个 Key，检查过期后是否回源，以及回填后能否再次命中。' })
  }
  if (t.caseId === 3 && !t.branch && t.progress === 1 && !t.batchId) {
    t.status = 'waiting'
    t.intro =
      '识别到 ' +
      t.targetPsms.length +
      ' 个候选 PSM，其中 ' +
      (t.intakeReusePsms ?? t.targetPsms.filter((p) => ok(s, p))).length +
      ' 个将直接复用已有资产，其余服务会在本轮检查。请确认接入范围。'
    return
  }
  if (t.caseId === 7 && t.progress === 1 && !t.branch) {
    t.status = 'blocked'
    t.sandbox = instance(s, t)
    t.evidence = [
      ev('真实 IAM 集成', 'skipped', '缺少 iam.authorize:invoke 授权。'),
    ]
    return
  }
  if (t.caseId === 4 && t.branch !== 'verify-iam' && t.progress === 2) {
    t.sandbox ??= validationInstance(s, t)
    if (!t.sandbox) return
    prepareSaveValidation(t.sandbox)
    t.messages.push({ role: 'assistant', afterStep: t.progress,
      text: 'Gateway 和 Delivery 已在泳道 `' + t.sandbox.lane + '` 就绪。我开始验证 IAM 超时时的保存行为。' })
  }
  if (t.caseId === 4 && t.progress === 3 && t.branch !== 'snapshot' && t.branch !== 'verify-iam' && t.branch !== 'inspect-save') {
    firstSaveValidation(t)
    current.tools[0].output = t.evidence[0].detail
    if (t.status === 'blocked') return
  }
  if ((t.caseId === 4 && t.progress === 4) || (t.caseId === 5 && t.progress === 1)) {
    t.messages.push({ role: 'assistant', afterStep: t.progress,
      text: '复现了。IAM 超时时，保存接口返回通用错误，数据仍是待保存。我会修正错误处理，在这个实例重新提交同一笔数据。' })
  }
  if ((t.caseId === 4 || t.caseId === 5) && current.title === '更新环境内服务版本' && t.sandbox) {
    if (!t.sandbox.saveValidation?.receipts.length) firstSaveValidation(t)
    deploySaveService(t.sandbox, fixedBuild)
    t.record.push(t.sandbox.id + ' · Delivery 2c8d6a1 → ' + fixedBuild)
  }
  if (t.progress === t.steps.length) finish(s, t)
}
// The demo analyzer can prepare the default baseline only. For a branch
// it must also match a known build. Fixed refs already pin a published asset.
function canPreanalyze({ psm, version, serviceVersion }: TemplateServiceRef) {
  if (version !== 'latest' || !serviceVersion || serviceVersion.rule.kind === 'fixed') return false
  const { resolved, rule } = serviceVersion
  if (!resolved) return rule.kind === 'online'
  return !!resolved.scmVersion && resolved.scmVersion === okRuntime[psm]
}

// New intake batches run two services at once. Ready assets consume no worker.
function scheduleIntake(s: DemoState, batch: Batch) {
  let slots = 2 - batch.items.filter(it => ['analyzing','checking'].includes(it.status)).length
  for (const it of batch.items) {
    if (it.status !== 'queued' || it.linkedBatchId || slots <= 0) continue
    const a = s.assets.find(a => a.psm === it.psm)
    const job = a?.analysis
    if (!a || !job || job.batchId !== batch.id) continue
    slots--
    const checks = it.psm === L
    it.status = checks ? 'checking' : 'analyzing'
    it.stage = checks ? '检查基础运行条件' : it.psm === R && it.retries > 0 ? '补齐服务启动配置' : '分析服务依赖'
    job.status = 'checking'
    job.stage = it.stage
    recordPsmEvent(it, it.stage)
    if (a.status !== 'ready') a.status = checks ? 'pending' : 'analyzing'
    touchAssetActivity(a)
  }
}
function formBatch(
  s: DemoState,
  psms: string[],
  owner: User,
  kind: 'create' | 'refresh' = 'create',
  intakeReusePsms?: string[],
  intakeKey?: string,
  retryPsms: string[] = [],
  trigger: Batch['trigger'] = 'maintainer',
): Batch {
  const names = allPsms(psms)
  if (!names.length) throw Error('请选择至少一个业务 PSM。')
  const items: Batch['items'] = names.map((psm) => ({
    psm,
    ...(intakeReusePsms && requiresTccRead(psm)
      ? { requiresTccApproval: true }
      : {}),
    status:
      kind === 'create' &&
      ok(s, psm) &&
      (!intakeReusePsms || intakeReusePsms.includes(psm)) &&
      (intakeKey || !lacksTcc(s, psm, owner))
        ? 'reused'
        : 'queued',
    retries: retryPsms.includes(psm) ? 1 : 0,
    elapsedMinutes: 0,
    totalMinutes: 0,
  }))
  const b: Batch = {
    intakeKey,
    trigger,
    id: 'batch-' + uid(s, owner),
    kind,
    owner,
    created: stamp(),
    status: 'running',
    tick: 0,
    items,
  }
  s.batches.unshift(b)
  for (const item of items) {
    if (item.status !== 'queued') continue
    const a = s.assets.find(a => a.psm === item.psm)
    if (a && hasActiveAsset(a) && (item.requiresTccApproval || lacksTcc(s,item.psm,owner))) {
      // This identity cannot recheck TCC. The previous baseline remains published.
      item.status = 'failed'
      item.failedStage = '读取 TCC 配置'
      item.reason = '缺少 TCC 配置读取权限。'
      item.suggestion = '申请配置读取权限。'
      item.check = planAssetCheck(s,b,item,a)
      completeAssetCheck(a,item,stamp())
      continue
    }
    beginItem(s,b,item,p => asset(p,'pending'))
  }
  if (intakeKey) scheduleIntake(s,b)
  return b
}
function batchResult(s: DemoState, batch: Batch) {
  const ready = batch.items.filter(item => item.status === 'saved' || item.status === 'reused').length
  const problems = batch.items.filter(item => item.status === 'failed' && !tccBlocked(item))
    .map(item => item.psm + '：' + (item.reason ?? '检查未通过。'))
  return [
    '本次 ' + batch.items.length + ' 个 PSM 中，' + ready + ' 个已可使用。',
    ...problems, permissionHelp(s, batch),
  ].filter(Boolean).join('\n\n')
}
function bindBatchThread(s: DemoState, b: Batch) {
  if (b.taskId && b.confirmationTurnId) return
  for (const t of s.tasks) {
    if (t.owner !== b.owner) continue
    const receipt = t.turns?.find(
      (turn) =>
        turn.role === 'assistant' &&
        turn.links.some((link) => link.path === 'records/' + b.id),
    )
    if (!receipt && t.batchId !== b.id) continue
    b.taskId = t.id
    b.confirmationTurnId = receipt?.replyTo ?? t.liveTurn?.replyTo
    return
  }
}
function permissionNotice(
  s: DemoState,
  r: PermissionRequest,
  text: string,
  report = false,
  except?: string,
) {
  const batch = s.batches.find((b) => b.id === r.batchId && b.owner === r.owner)
  if (!batch) return
  const targets = new Map<string, string | undefined>()
  if (batch.taskId) targets.set(batch.taskId, batch.confirmationTurnId)
  if (r.taskId) targets.set(r.taskId, r.turnId)
  for (const [id, replyTo] of targets) {
    const t = s.tasks.find((x) => x.id === id && x.owner === r.owner)
    if (!t || t.id === except) continue
    initializeTurns(t, s)
    const resume = t.liveTurn
    if (resume) sealResponse(t, s, t.status !== 'running')
    const source = batchSource(t, batch, text)
    const paths = report ? ['reports/psm-onboarding.md'] : []
    const turn = appendText(t, s, 'assistant', text, paths, replyTo, source)
    turn.links = [
      { label: '在 Bits 查看权限申请', path: permissionPath(batch.id, r.psm) },
      { label: '查看本次接入记录', path: 'records/' + batch.id },
    ]
    t.messages.push({ role: 'assistant', text, files: paths })
    t.chatCursor = t.messages.length
    if (resume && t.status === 'running') beginResponse(t, resume.replyTo)
  }
}
function completePermissionRetries(s: DemoState, b: Batch) {
  for (const r of s.permissionRequests ?? []) {
    if (
      r.owner !== b.owner ||
      r.batchId !== b.id ||
      r.retryStatus !== 'running'
    )
      continue
    const item = b.items.find((it) => it.psm === r.psm)
    if (!item || !['saved', 'reused', 'failed'].includes(item.status)) continue
    r.retryStatus = item.status === 'failed' ? 'failed' : 'succeeded'
    const ready = b.items.filter(
      (it) => it.status === 'saved' || it.status === 'reused',
    ).length
    const result =
      r.retryStatus === 'succeeded'
        ? '自动重试已通过，服务环境资产已可复用。'
        : '自动重试未通过：' + (item.reason ?? '请查看接入记录。')
    permissionNotice(
      s,
      r,
      r.psm +
        ' 的 TCC 读取权限已获批（' +
        r.id +
        '）。' +
        result +
        '本批次目前已完成 ' +
        ready +
        '/' +
        b.items.length +
        ' 个 PSM。',
      true,
    )
  }
}
function requestPermission(
  s: DemoState,
  batchId: string,
  psm: string,
  origin?: { taskId: string; turnId: string },
) {
  const b = s.batches.find((x) => x.id === batchId && x.owner === s.user)
  if (b) bindBatchThread(s, b)
  const { request, created } = submitPermission(
    s,
    batchId,
    psm,
    origin ? 'agent' : 'manual',
    stamp(),
    origin,
  )
  if (created)
    permissionNotice(
      s,
      request,
      applicationReceipt(request),
      false,
      origin?.taskId,
    )
  return request
}
function retryItem(s: DemoState, batch: Batch, item: Batch['items'][number]) {
  const { priorAttempts = [], ...previous } = item
  item.priorAttempts = [...priorAttempts, structuredClone(previous)]
  item.status = 'queued'
  item.elapsedMinutes = 0
  delete item.check
  delete item.reason
  delete item.failedStage
  delete item.suggestion
  delete item.stage
  beginItem(s, batch, item, (p) => asset(p, 'pending'))
  item.retries++
  batch.status = 'running'
  if (batch.intakeKey) scheduleIntake(s,batch)
}
function reviewPermission(
  s: DemoState,
  id: string,
  decision: 'approved' | 'rejected',
) {
  const r = s.permissionRequests?.find((r) => r.id === id && r.owner === s.user)
  if (!r) throw Error('当前身份没有这条权限申请。')
  if (r.status === decision) return
  if (r.status !== 'pending') throw Error('这条申请已完成审批。')
  const b = s.batches.find((b) => b.id === r.batchId && b.owner === s.user)
  const item = b?.items.find((it) => it.psm === r.psm)
  if (!b || !item) throw Error('原接入批次或受阻服务不存在。')
  r.status = decision
  r.decidedAt = stamp()
  if (decision === 'approved') {
    r.retryStatus = 'running'
    if (item.status === 'failed') retryItem(s, b, item)
  }
  const text = applicationReceipt(r)
  permissionNotice(s, r, text)
  s.notices.unshift({
    id: 'notice-' + r.id + '-' + decision,
    text,
    batchId: b.id,
    read: false,
  })
  if (decision === 'approved' && b.status === 'completed')
    completePermissionRetries(s, b)
}
function batchTick(s: DemoState, b: Batch) {
  if (b.status !== 'running') return
  b.tick++
  if (b.releaseScan) {
    advanceReleaseScan(s, b, stamp())
    return
  }
  if (b.intakeKey) scheduleIntake(s,b)
  for (const item of b.items) {
    if (['reused', 'saved', 'failed'].includes(item.status)) continue
    const denied =
      (item.requiresTccApproval || lacksTcc(s, item.psm, b.owner)) &&
      scopedRequest(s, b, item.psm)?.status !== 'approved'
    if (item.linkedBatchId) {
      const original = s.batches
        .find((other) => other.id === item.linkedBatchId)
        ?.items.find((x) => x.psm === item.psm)
      if (
        original &&
        item.recheckAfterLinked &&
        ['saved', 'reused', 'failed'].includes(original.status)
      ) {
        delete item.recheckAfterLinked
        delete item.linkedBatchId
        delete item.check
        beginItem(s, b, item, (p) => asset(p, 'pending'))
        continue
      }
      if (
        original &&
        ['saved', 'reused', 'failed'].includes(original.status) &&
        requiresTccRead(item.psm)
      ) {
        if (denied) {
          item.status = 'failed'
          item.reason = '缺少 TCC 配置读取权限。'
          continue
        }
        if (original.status === 'failed') {
          delete item.linkedBatchId
          beginItem(s, b, item, (p) => asset(p, 'pending'))
          continue
        }
      }
      if (original) {
        item.elapsedMinutes = original.elapsedMinutes
        item.status = original.status === 'saved' ? 'reused' : original.status
        item.reason = original.reason
        item.stage = original.stage
        item.failedStage = original.failedStage
        item.suggestion = original.suggestion
        if (
          original.check &&
          ['saved', 'reused', 'failed'].includes(original.status)
        )
          item.check = structuredClone(original.check)
        continue
      }
      delete item.linkedBatchId
    }
    if (b.intakeKey && item.status === 'queued') continue
    const a = s.assets.find((a) => a.psm === item.psm)
    if (!a) {
      beginItem(s, b, item, (p) => asset(p, 'pending'))
      continue
    }
    const job = a.analysis
    if (!job || job.batchId !== b.id) {
      beginItem(s, b, item, (p) => asset(p, 'pending'))
      continue
    }
    if (!item.check || item.check.status !== 'checking')
      item.check = planAssetCheck(s, b, item, a)
    item.elapsedMinutes = Math.min(
      job.totalMinutes,
      (item.elapsedMinutes ?? 0) + 2,
    )
    job.elapsedMinutes = item.elapsedMinutes
    job.status = 'checking'
    const progress = job.elapsedMinutes / job.totalMinutes
    const previousStage = job.stage
    const previousStatus = item.status
    const checking = progress >= 0.58 || (b.intakeKey && item.psm === L)
    item.status = checking ? 'checking' : 'analyzing'
    if (a.status !== 'ready') a.status = checking ? 'pending' : 'analyzing'
    job.stage = progress >= 0.82 ? '试运行并检查服务就绪' : checking ? '检查基础运行条件'
      : b.intakeKey && item.psm === R && item.retries > 0 ? '从服务仓库补齐启动配置'
      : progress < 0.28 ? '分析服务依赖' : '准备基础数据与配置'
    item.stage = job.stage
    const missingBootstrap = b.intakeKey && item.psm === R && job.kind === 'create' && item.retries === 0 && !a.config?.router_bootstrap
    if ((denied && progress >= 0.55) || (missingBootstrap && progress >= 0.58)) {
      item.status = 'failed'
      job.status = 'failed'
      item.failedStage = denied ? '读取 TCC 配置' : '检查基础运行条件'
      item.stage = job.stage = item.failedStage
      item.reason = job.error = denied ? '缺少 TCC 配置读取权限。' : '缺少必要启动配置 router_bootstrap。'
      item.suggestion = denied ? '申请配置读取权限。' : '单独重试 Router，Agent 将从服务仓库补齐启动配置并重跑检查。'
      if (a.status !== 'ready') a.status = 'failed'
      recordAssetActivity(a, item.reason, b.owner)
      completeAssetCheck(a, item, stamp())
    } else if (progress >= 1) {
      const refresh =
        job.kind === 'refresh' &&
        a.version !== '—' &&
        (b.change === 'delivery-tcc' ? !!b.targetRelease : b.change === 'health-timeout'
          ? a.config?.health_timeout_ms !== 3500
          : job.sourceChanged)
      const candidate = !!(refresh && b.reviewBeforePublish && item.check?.changes.length)
      if (candidate) {
        a.status = 'ready'
      } else if (job.kind === 'refresh' && a.version !== '—' && (!refresh || (b.reviewBeforePublish && !item.check?.changes.length))) {
        a.status = 'ready'
        recordAssetActivity(a, '检查通过，源配置与有效资产相同，继续使用 ' + a.version + '。', b.owner)
      } else {
        if (b.coldStart && job.kind === 'create') completeDeliveryStartup(a, item)
        putAsset(s, item.psm, !!refresh, b.owner)
      }
      if (refresh && !candidate && (!b.reviewBeforePublish || item.check?.changes.length)) {
        a.config ??= {}
        if (b.change === 'health-timeout') {
          a.config.health_timeout_ms = 3500
          recordAssetActivity(a, 'Agent 已将启动健康探针调整为 3500ms · ' + a.version, b.owner)
        } else if (item.psm === D) a.config.retry_budget = 2
      }
      if (b.intakeKey && item.psm === R && item.retries > 0 && job.kind === 'create') {
        a.config ??= {}
        a.config.router_bootstrap = 'sandbox-local'
        recordAssetActivity(a, '已从服务仓库补齐 router_bootstrap，并通过启动检查。', b.owner)
      }
      item.status = candidate ? 'reused' : 'saved'
      job.status = 'ready'
      completeAssetCheck(a, item, stamp(), candidate)
      rememberVersion(a)
      job.stage = candidate ? '候选配置已检查，等待发布确认' :
        item.check?.status === 'unchanged'
          ? '检查通过，沿用原有效版本'
          : '服务就绪，已保存有效资产'
    } else if (job.stage !== previousStage || item.status !== previousStatus) {
      recordPsmEvent(item, job.stage)
      touchAssetActivity(a)
    }
  }
  if (
    b.items.every((it) => ['reused', 'saved', 'failed'].includes(it.status))
  ) {
    b.status = 'completed'
    for (const t of s.tasks) {
      if (t.caseId === 3 && t.batchId === b.id && t.status === 'completed') {
        t.result = batchResult(s, b)
        t.record.push('接入任务已重新检查 · ' + t.result)
      }
    }
    const notifyViaAgent = b.coldStart && s.tasks.some(t =>
      t.status === 'running' && t.coldStart?.jobs.some(job => job.batchId === b.id))
    if (!notifyViaAgent) {
      const failed = b.items.filter(i => i.status === 'failed').length
      const total = b.items.length
      const fromBits = b.intakeKey?.startsWith(bitsIntakePrefix)
      const text = fromBits && total === 1
        ? b.items[0].psm + (failed ? ' 分析失败' : ' 分析完成')
        : fromBits && failed
          ? '批量分析完成 · ' + (total - failed) + ' 个成功，' + failed + ' 个失败'
          : '批量分析已完成 · ' + (total - failed) + '/' + total + ' 个服务可复用'
      s.notices.unshift({
        id: 'notice-' + b.id + '-' + b.tick, text, batchId: b.id, read: false,
        ...(fromBits && failed > 0 && { failed: true }),
      })
    }
  }
  completePermissionRetries(s, b)
}
function initialize(resetDemoClock = false): DemoState {
  const s: DemoState = {
    runtimeDemo: { startedAt: startDemoClock(resetDemoClock) },
    user: 'RD A',
    tasks: [],
    activeTaskId: 'task-flux-a01',
    assets: [
      asset(G),
      asset('flux.ai.restricted_service'),
      asset(L, 'stale'),
      asset(R, 'pending'),
      asset('flux.ai.audit', 'failed'),
      asset('flux.ai.preview', 'analyzing'),
    ],
    templates: [],
    batches: [],
    notices: [],
    sequence: 10,
  }
  const current = entry(s, 1, { token: 'a01' })
  current.promptTime = '10:42'
  current.created = initialTime
  while (current.status === 'running') advance(s, current)
  const daily = entry(s, 4, {
    token: 'a02',
    historical: true,
    branch: 'snapshot',
  })
  daily.templateId = 'flux_ai_baseline'
  daily.templateSnapshot = makeTemplate(
    s,
    {
      id: 'flux_ai_baseline',
      name: 'Flux AI 基线',
      psms: [G, D, L],
      visibility: 'Public',
      resolved: true,
    },
    '业务 POC',
  )
  daily.promptTime = '09:18'
  daily.created = '2026-12-01 09:18'
  while (daily.status === 'running') advance(s, daily)
  const perm = entry(s, 7, { token: 'a03' })
  perm.promptTime = '16:32'
  perm.created = '2026-11-30 16:32'
  advance(s, perm)
  const mysql = entry(s, 8, { token: 'a04', branch: 'mysql' })
  mysql.promptTime = '14:06'
  mysql.created = '2026-11-30 14:06'
  while (mysql.status === 'running') advance(s, mysql)
  const cache = entry(s, 2, { token: 'b01' })
  cache.promptTime = '11:05'
  cache.created = '2026-11-30 11:05'
  while (cache.status === 'running') advance(s, cache)
  s.tasks = [current, daily, perm, mysql, cache]
  const starter = makeTemplate(
    s,
    {
      id: 'flux_gateway',
      name: 'Gateway 基础验证',
      psms: [G],
      visibility: 'Public',
    },
    '业务 POC',
  )
  const priv = makeTemplate(
    s,
    {
      id: 'cache_lab',
      name: '缓存失效实验',
      psms: [G, D],
      visibility: 'Private',
    },
    'RD A',
  )
  starter.definition = { id: starter.id, name: starter.name, description: '验证 Gateway 的启动和路由',
    visibility: starter.visibility, refs: [{psm:G, version:'latest'}] }
  ;[starter, priv].forEach((t) => (t.updated = initialTime))
  const fluxTemplate = structuredClone(daily.templateSnapshot!)
  fluxTemplate.updated = initialTime
  fluxTemplate.needsRefresh = true
  s.templates = [fluxTemplate, starter, priv]
  updateSeedTemplateServices(s)
  const delivery = s.assets.find((a) => a.psm === D)!
  delivery.updated = initialTime
  delete delivery.updatedAtMs
  delivery.history.forEach((h) => (h.time = initialTime))
  s.assets.sort((a, b) =>
    serviceTree.indexOf(a.psm) < 0
      ? 1
      : serviceTree.indexOf(b.psm) < 0
        ? -1
        : serviceTree.indexOf(a.psm) - serviceTree.indexOf(b.psm),
  )
  s.batches.push({
    ...demoAnalysisTasks.preview,
    owner: '业务 POC',
    status: 'running',
    created: initialTime,
    tick: -14,
    items: [{ psm: 'flux.ai.preview', status: 'queued', retries: 0 }],
  })
  const handoff = startVariant(s, 'daily-success', 'a00')
  const presentation = byTask(s, handoff)
  presentation.created = initialTime
  presentation.promptTime = '10:42'
  fast(s, presentation)
  // The seeded runs belong at their scenario dates even when the demo is opened later.
  for (const task of s.tasks) {
    if (task.sandbox) task.sandbox.created = task.created
  }
  migrate(s)
  // Historical runs retain the baseline pinned when those runs were created.
  // The current PSM catalog is a new intake workspace.
  s.assets = s.assets.map(a => [D,L,R].includes(a.psm) ? asset(a.psm, 'pending') : a)
  const gateway = s.assets.find(a => a.psm === G)!
  const restricted = s.assets.find(a => a.psm === 'flux.ai.restricted_service')!
  restricted.createdBy = '业务 POC'
  restricted.lastCheck = {
    id: 'demo-restricted-publish', psm: restricted.psm, kind: 'create', status: 'published',
    checkedAt: initialTime, previousVersion: '—', effectiveVersion: restricted.version,
    changes: [], checks: [], pinnedInstances: [], templateRefs: [],
  }
  gateway.createdBy = '业务 POC'
  s.assets.find(a => a.psm === 'flux.ai.preview')!.createdBy = '业务 POC'
  s.assets.find(a => a.psm === 'flux.ai.audit')!.createdBy = 'RD A'
  const purposes: Record<string, string> = {
    flux_ai_baseline: '联调保存、交付和飞书消息通知',
    flux_version_mix: '验证不同版本的服务能否协同工作',
    cache_lab: '验证缓存失效后能否读取最新数据',
  }
  for (const t of s.templates) {
    if (t.definition && purposes[t.id]) t.definition.description = purposes[t.id]
  }
  seedGatewayHistory(gateway, initialTime)
  includeGatewayChecks(gateway)
  return s
}
function upgradeWorkspace(s: DemoState) {
  s.permissionRequests ??= []
  for (const b of s.batches) {
    bindBatchThread(s, b)
    const t = s.tasks.find((t) => t.owner === b.owner && t.id === b.taskId)
    const help = permissionHelp(s, b)
    const links = permissionLinks(s, b)
    if (
      !t ||
      !help ||
      !links.length ||
      t.turns?.some((turn) =>
        turn.links.some((link) =>
          links.some((offer) => offer.path === link.path),
        ),
      )
    )
      continue
    const resume = t.liveTurn
    if (resume) sealResponse(t, s, t.status !== 'running')
    const addition = appendText(
      t,
      s,
      'assistant',
      help,
      [],
      b.confirmationTurnId,
    )
    addition.links = links
    if (resume && t.status === 'running') beginResponse(t, resume.replyTo)
  }
  for (const t of s.tasks) upgradeCurrentHandoff(t, s)
  s.schemaVersion = 4
}
function upgradeIamWorkspace(s: DemoState) {
  s.iamRequests ??= []
  for (const t of s.tasks) {
    if (t.caseId !== 7 || !t.sandbox) continue
    if (
      t.branch === 'authorized' &&
      t.status === 'running' &&
      !iamForTask(t, s)
    ) {
      t.steps = t.steps.slice(0, t.progress)
      delete t.branch
      t.status = 'blocked'
      t.result =
        '原实例的历史运行没有保存权限申请单。新的真实 IAM 调用需要重新申请。'
      if (t.liveTurn) sealResponse(t, s, true)
    }
    const links = iamLinks(t, s)
    if (
      !links.length ||
      t.turns?.some((turn) =>
        turn.links.some((link) => link.path === links[0].path),
      )
    )
      continue
    const receipt = t.turns
      ?.slice()
      .reverse()
      .find(
        (turn) =>
          turn.role === 'assistant' &&
          turn.parts.some((part) => part.kind === 'work') &&
          turn.paths.includes('reports/environment.md'),
      )
    const addition = appendText(
      t,
      s,
      'assistant',
      iamHelp(t, s),
      [],
      receipt?.replyTo,
    )
    addition.links = links
  }
  s.schemaVersion = 5
}
function addDetailExamples(s: DemoState) {
  const starter = s.templates.find(tm => tm.id === 'flux_gateway' && tm.owner === '业务 POC')
  if (starter && !starter.definition && starter.updated === initialTime && starter.refs.length === 1 && starter.refs[0].psm === G) {
    starter.definition = {
      id: starter.id, name: starter.name, description: '验证 Gateway 的启动和路由',
      visibility: starter.visibility, refs: [{ psm: G, version: 'latest' }],
    }
  }
  // Seed the same recorded run used by the chat demo, without selecting it for the user.
  const source = s.templates.find(tm => tm.id === 'flux_ai_baseline') ?? s.templates.find(tm => tm.id === 'flux_ai')
  if (source?.visibility === 'Public' && source.checked && !s.tasks.some(t => t.variant === 'startup-blocked')) {
    const { user, activeTaskId } = s
    const t = byTask(s, startVariant(s, 'startup-blocked', 'startup-01'))
    t.created = '2026-12-01 10:13'
    t.promptTime = '10:13'
    fast(s, t)
    if (t.sandbox) {
      t.sandbox.created = t.created
      t.sandbox.observedAt = '2026-12-01 10:34'
      for (const line of t.sandbox.serviceLogs ?? []) line.time = t.sandbox.observedAt
      const usage = source.usages?.find(u => u.sandboxId === t.sandbox!.id)
      if (usage) usage.created = t.created
    }
    initializeTurns(t, s)
    s.user = user
    s.activeTaskId = activeTaskId
  }
  s.schemaVersion = 7
}
function migrateDetailWorkspace(s: DemoState) {
  if ((s.schemaVersion ?? 0) >= 2) {
    if (s.schemaVersion === 2) syncTurns(s)
    if ((s.schemaVersion ?? 0) < 4) upgradeWorkspace(s)
    if ((s.schemaVersion ?? 0) < 5) upgradeIamWorkspace(s)
    if ((s.schemaVersion ?? 0) < 6) for (const t of s.tasks) upgradeCurrentHandoff(t, s)
    addDetailExamples(s)
    return
  }
  for (const b of s.batches)
    if (b.status === 'running')
      for (const item of b.items) {
        if (!['failed', 'reused', 'saved'].includes(item.status))
          beginItem(s, b, item, (p) => asset(p, 'pending'))
      }
  for (const t of s.tasks) {
    if (
      t.id !== 'task-flux-a04' &&
      !t.demoKey &&
      (!t.branch || ['snapshot', 'mysql', 'redis', 'iam'].includes(t.branch)) &&
      (t.prompt === scenarios[t.caseId - 1].prompt ||
        [
          'task-flux-a01',
          'task-flux-a02',
          'task-flux-a03',
          'task-flux-a04',
          'task-flux-b01',
        ].includes(t.id))
    )
      t.demoKey = 'case-' + t.caseId
    if (t.sandbox) {
      t.sandbox.readiness ??= 'ready'
      t.sandbox.startupPath ??= t.startupMode ?? 'deferred'
    }
  }
  const preview = s.assets.find(
    (a) =>
      a.psm === 'flux.ai.preview' && a.analysis?.batchId === 'batch-flux-08',
  )
  if (preview?.analysis && activeJob(preview.analysis)) {
    preview.status = 'analyzing'
    preview.analysis.status = 'checking'
    preview.analysis.stage = '分析依赖和启动参数'
    preview.analysis.elapsedMinutes = 2
    const item = s.batches
      .find((b) => b.id === 'batch-flux-08')
      ?.items.find((i) => i.psm === preview.psm)
    if (item) {
      item.status = 'analyzing'
      item.elapsedMinutes = 2
    }
  }
  syncTurns(s)
  upgradeWorkspace(s)
  upgradeIamWorkspace(s)
  addDetailExamples(s)
}
function migrate(s: DemoState) {
  if ((s.schemaVersion ?? 0) >= 13) return
  if ((s.schemaVersion ?? 0) < 10) {
    if ((s.schemaVersion ?? 0) < 9) migrateThroughTemplateRefs(s)
    installVersionShowcase(s)
  }
  if ((s.schemaVersion ?? 0) < 11) installPreviewDemo(s)
  if ((s.schemaVersion ?? 0) < 12) expandPreviewDemo(s)
  restorePreviewFailureMessage(s)
  s.runtimeDemo ??= { startedAt: startDemoClock() }
  s.runtimeDemo.previewCreatedAt ??= new Date().toISOString()
  s.schemaVersion = 13
}
function migrateThroughTemplateRefs(s: DemoState) {
  if (s.schemaVersion === 8) return upgradeTemplateRefs(s)
  if ((s.schemaVersion ?? 0) < 7) migrateDetailWorkspace(s)
  const psm = 'flux.ai.audit'
  const batchId = demoAnalysisTasks.audit.id
  const original = asset(psm, 'failed')
  const saved = s.assets.find((a) => a.psm === psm)
  const originalFields = Object.keys(original) as (keyof Asset)[]
  // A pre-existing failure can belong to anyone. Only attach an owner to our unchanged demo example.
  const untouchedExample = saved && Object.keys(saved).length === originalFields.length &&
    originalFields.every((field) => JSON.stringify(saved[field]) === JSON.stringify(original[field]))
  const hasRecord =
    s.batches.some((b) => b.id === batchId || b.items.some((it) => it.psm === psm)) ||
    s.tasks.some((t) => t.assetCheck?.psm === psm || (t.batchId && t.targetPsms?.includes(psm))) ||
    s.permissionRequests?.some((r) => r.psm === psm) ||
    s.useAccess?.some((r) => r.psm === psm) ||
    s.intakeAccess?.some((r) => r.psm === psm) ||
    s.grants?.some((grant) => grant.endsWith('@' + psm))
  if (untouchedExample && !hasRecord) {
    const reason = '缺少 TCC 配置读取权限。'
    const stage = '读取 TCC 配置'
    s.batches.push({
      ...demoAnalysisTasks.audit,
      kind: 'create',
      owner: 'RD A',
      created: initialTime,
      status: 'completed',
      tick: 0,
      items: [{
        psm,
        status: 'failed',
        retries: 0,
        failedStage: stage,
        reason,
        requiresTccApproval: true,
        events: [{ time: initialTime, status: 'failed', stage, detail: reason }],
      }],
    })
  }
  upgradeTemplateRefs(s)
}
function upgradeTemplateRefs(s: DemoState) {
  for (const tm of s.templates) {
    if (!tm.definition && tm.checked)
      tm.definition = { id:tm.id, name:tm.name, visibility:tm.visibility, refs:tm.refs.map(({psm,version}) => ({psm,version})) }
    if (tm.repairBaseline) tm.demoScenario = 'save-route'
    delete tm.repairCandidate
    delete tm.repairBaseline
    delete tm.lastRepairTrial
    delete tm.config
    delete tm.version
    if (tm.analysis && activeJob(tm.analysis)) delete tm.analysis
  }
  for (const t of s.tasks) {
    for (const sb of [t.sandbox, ...(t.priorSandboxes ?? [])])
      if (sb?.templateRef) sb.templateRef = {id: sb.templateRef.id}
    const r = t.repair
    if (r && (r.stage === 'validating-template' || r.stage === 'template-saved')) {
      r.stage = r.verificationTrace ? 'verified' : 'blocked'
      r.reuse = 'task-only'
      t.status = r.verificationTrace ? 'completed' : 'blocked'
      t.steps = t.steps.slice(0,t.progress)
      t.result = r.verificationTrace ? '原实例的正常保存已复验通过。' : '请核对原实例的保存请求记录。'
      if (t.liveTurn) sealResponse(t,s,true)
    }
    if (['draft','template-repair','modify-template'].includes(t.branch ?? '') && t.status === 'running') {
      t.status = 'blocked'
      t.steps = t.steps.slice(0,t.progress)
      t.result = '请指定要调整的 PSM 和基准版本引用。'
      if (t.liveTurn) sealResponse(t,s,true)
    }
  }
  s.schemaVersion = 9
}
type Snapshot = { state: DemoState; nextTick: number; revision: string }
// Template-level version bindings for the bundled demo records.
type SeedService = { psm: string; selector: string; serviceVersion: NonNullable<TemplateServiceRef['serviceVersion']> }
const online = (psm: string): SeedService => ({
  psm, selector: 'SCM Online Latest', serviceVersion: { rule: { kind: 'online' }, resolved: { scmVersion: templateBuilds[psm].online } },
})
const branch = (psm: string, name: string, selector = name): SeedService => ({
  psm, selector, serviceVersion: { rule: { kind: 'branch', name }, resolved: { scmVersion: templateBuilds[psm].branches?.[name] } },
})
const fixed = (psm: string, scmVersion: string): SeedService => ({
  psm, selector: 'SCM 指定版本 ' + scmVersion, serviceVersion: { rule: { kind: 'fixed' }, resolved: { scmVersion } },
})
const versionShowcase = {
  id: 'flux_version_mix', name: 'Flux 多版本联调', services: [
    online(G),
    branch(D, 'feature/delivery/sandbox-regression-verification'),
    fixed(L, '1.0.0.393'),
    { psm: R, selector: 'commit 37bb2ad', serviceVersion: { rule: { kind: 'fixed' }, resolved: { commitSha: '37bb2ad' } } } satisfies SeedService,
  ],
}
const seedTemplateServices = [
  versionShowcase,
  { id: 'flux_gateway', name: 'Gateway 基础验证', services: [fixed(G, '1.0.4.473')] },
  { id: 'flux_ai_baseline', name: 'Flux AI 基线', services: [
    online(G), branch(D, 'feat/demo'), branch(L, 'feat/demo', 'feat/demo · 最新版本'),
  ] },
  { id: 'cache_lab', name: '缓存失效实验', services: [fixed(G, '1.0.4.473'), fixed(D, '1.0.1.2691')] },
]

function installVersionShowcase(s: DemoState) {
  if (s.templates.some(tm => tm.id === versionShowcase.id)) return
  const { id, name, services } = versionShowcase
  const refs = services.map(({psm}) => ({ psm, version: baseVersions[psm], code: codeVersions[psm] }))
  s.templates.unshift({
    id, name, owner: '业务 POC', visibility: 'Public', updated: initialTime, checked: true, refs,
    definition: { id, name, visibility: 'Public', refs: refs.map(({psm, version}, i) => ({
      psm, version, runtimeVersion: services[i].selector, serviceVersion: structuredClone(services[i].serviceVersion),
    })) },
  })
}

function originalServiceExample(tm: Template) {
  const seed = seedTemplateServices.find(example => example.id === tm.id)
  const d = tm.definition
  const privateCache = tm.id === 'cache_lab'
  const visibility = privateCache ? 'Private' : 'Public'
  if (!seed || !d || tm.owner !== (privateCache ? 'RD A' : '业务 POC') || tm.updated !== initialTime ||
      tm.name !== seed.name || d.id !== tm.id || d.name !== seed.name ||
      tm.visibility !== visibility || d.visibility !== visibility ||
      d.description !== (tm.id === 'flux_gateway' ? '验证 Gateway 的启动和路由' : undefined) ||
      d.refs.length !== seed.services.length || tm.refs.length !== seed.services.length) return
  const matches = seed.services.every(({psm}, i) => {
    const policy = d.refs[i], saved = tm.refs[i]
    return policy.psm === psm && policy.version === (tm.id === 'flux_gateway' ? 'latest' : baseVersions[psm]) &&
      saved.psm === psm && saved.version === baseVersions[psm] && saved.code === codeVersions[psm] && saved.runtimeVersion === undefined
  })
  return matches ? seed.services : undefined
}

function updateSeedTemplateServices(s: DemoState) {
  let changed = false
  for (const tm of s.templates) {
    const seed = originalServiceExample(tm)
    if (!seed || !tm.definition) continue
    const refs = tm.definition.refs
    const legacy = refs.every(ref => ref.runtimeVersion === undefined && !ref.serviceVersion)
    if (!legacy && !refs.every((ref, i) => ref.runtimeVersion === seed[i].selector)) continue
    refs.forEach((ref, i) => {
      if (ref.serviceVersion) return
      const { selector, serviceVersion } = seed[i]
      ref.runtimeVersion = selector
      ref.serviceVersion = structuredClone(serviceVersion)
      changed = true
    })
  }
  return changed
}
const listeners = new Set<() => void>()
function read(): Snapshot | undefined {
  try {
    const str = localStorage.getItem(key)
    if (str) {
      const s = JSON.parse(str) as Snapshot
      if (Array.isArray(s.state?.tasks) && s.state.tasks[0]?.steps) {
        const previous = s.state.schemaVersion
        migrate(s.state)
        const templateExamplesUpdated = updateSeedTemplateServices(s.state)
        includeGatewayChecks(s.state.assets.find(a => a.psm === G))
        const analysisTriggersUpdated = restoreDemoAnalysisTriggers(s.state)
        // Older demos stored the running refresh phase in the asset's status.
        // Restore the previously published asset while keeping its task record intact.
        const legacyRefreshes = s.state.assets.filter(asset => asset.status !== 'ready' &&
          asset.analysis?.kind === 'refresh' && hasActiveAsset(asset))
        for (const asset of legacyRefreshes) asset.status = 'ready'
        if (previous !== s.state.schemaVersion || legacyRefreshes.length || templateExamplesUpdated || analysisTriggersUpdated) {
          try {
            localStorage.setItem(key, JSON.stringify(s))
          } catch {
            /* The migrated state remains available in memory. */
          }
        }
        return s
      }
    }
  } catch {
    /* Browser storage can be unavailable. */
  }
}
let snapshot = read() ?? {
  state: initialize(),
  nextTick: Date.now() + 1250,
  revision: '',
}
let storedRevision = snapshot.revision
function currentSnapshot() {
  const persisted = read()
  // If a write exceeded browser storage, a later read can still return the old revision.
  if (persisted && persisted.revision !== storedRevision) {
    storedRevision = persisted.revision
    snapshot = persisted
    listeners.forEach((f) => f())
  }
  return snapshot
}
export function reloadDemoSnapshot() {
  currentSnapshot()
}
function publish(state: DemoState, nextTick: number) {
  snapshot = { state, nextTick, revision: crypto.randomUUID() }
  try {
    localStorage.setItem(key, JSON.stringify(snapshot))
    storedRevision = snapshot.revision
  } catch {
    /* Keep the in-memory demo usable. */
  }
  listeners.forEach((f) => f())
}
function update<T>(operation: (state: DemoState) => T): T {
  currentSnapshot()
  const activeBefore = hasWork(snapshot.state)
  const state = structuredClone(snapshot.state),
    result = operation(state)
  finalizeChatChanges(state)
  publish(state, activeBefore ? snapshot.nextTick : Date.now() + 1250)
  return result
}
const hasWork = (s: DemoState) =>
  s.templates.some(t=>t.environment?.job) || s.assets.some(a=>a.environment?.job) ||
  s.tasks.some((t) => t.status === 'running') ||
  s.batches.some((b) => b.status === 'running')
if (typeof window !== 'undefined') {
  window.addEventListener('storage', (e) => {
    if (e.key === key) currentSnapshot()
  })
  window.setInterval(() => {
    if (Date.now() < snapshot.nextTick || !hasWork(snapshot.state)) return
    const prev = currentSnapshot()
    const elapsed = Date.now() - prev.nextTick
    if (elapsed < 0 || !hasWork(prev.state)) return
    const state = structuredClone(prev.state)
    const ticks = Math.min(60, 1 + Math.floor(elapsed / 1250))
    for (let i = 0; i < ticks && hasWork(state); i++) {
      for (const obj of [...state.templates, ...state.assets]) advanceEnvironment(state,obj)
      for (const batch of state.batches) batchTick(state, batch)
      for (const task of [...state.tasks]) advance(state, task, true)
      finalizeChatChanges(state)
    }
    publish(state, Date.now() + 1250)
  }, 320)
}
export const useDemo = () =>
  useSyncExternalStore(
    (cb) => {
      listeners.add(cb)
      return () => {
        listeners.delete(cb)
      }
    },
    () => snapshot.state,
    () => snapshot.state,
  )
function newBlank(s: DemoState) {
  const t = entry(s, 1, { owner: s.user })
  Object.assign(t, {
    title: '新任务',
    prompt: '',
    intro: '',
    steps: [],
    status: 'idle',
    result: '',
    targetPsms: [],
  })
  return addTask(s, t)
}
function openTemplateMaintenance(s: DemoState, id: string) {
  const thread = newBlank(s)
  return receiveMessage(s, byTask(s,thread), templateMaintenancePrompt(id))
}
function draftTask(s: DemoState, draft: TemplateDraft) {
  return definitionTask(s, { ...defaultDefinition(s, draft.visibility, draft.id, draft.psms), name: draft.name })
}
function isPocIntake(t: Task) {
  if (t.demoKey) return t.demoKey === 'case-3'
  const opening = t.turns?.find((turn) => turn.role === 'user')
  return opening?.parts.some(
    (part) => part.kind === 'text' && part.text === scenarios[2].prompt,
  )
}
function launch(
  s: DemoState,
  id: CaseId,
  owner?: User,
  previous?: Task,
  curated = true,
) {
  const def = scenarios[id - 1]
  s.user = owner ?? def.owner
  // Standalone daily replays start after the first developer saved the shared Delivery baseline.
  if (curated && [2,4,5,9].includes(id)) {
    const a = s.assets.find(a => a.psm === D)
    if (a?.status === 'pending' && a.version === '—' && !a.analysis) {
      const previous = s.tasks.find(run => run.owner === 'RD A' && run.caseId === 1 &&
        run.sandbox?.baselines?.some(base => base.psm === D))
      const baseline = previous?.sandbox?.baselines?.find(base => base.psm === D)
      if (baseline) {
        putAsset(s,D,false,previous!.owner)
        a.version = baseline.version
        a.config = structuredClone(baseline.config)
        a.versions = [structuredClone(baseline)]
      } else if (id === 9) putAsset(s,D,false,s.user)
    }
  }
  const tpl = [4, 5, 6].includes(id) ? ensureContext(s) : undefined
  if ([4, 5, 6].includes(id) && !tpl) {
    const t = entry(s, id, { owner: s.user })
    if (curated) t.demoKey = 'case-' + id
    t.status = 'blocked'
    t.steps = []
    t.result = t.intro =
      '工作空间所关联的模板当前不可用。请检查模板可见范围及首次检查状态，也可以显式提供有权限的 PSM。'
    return addTask(s, t)
  }
  if (id === 8) {
    const parallelGroup = 'parallel-' + (s.sequence + 1)
    const tasks = (['mysql', 'redis', 'iam'] as const).map((branch, i) => {
      const t = entry(s, 8, { owner: s.user, branch })
      t.parallelGroup = parallelGroup
      if (curated) t.demoKey = 'case-8'
      t.title = [
        '验证 MySQL Schema 变更',
        '验证 Redis Key 失效',
        '验证 IAM 接口异常',
      ][i]
      t.prompt =
        def.prompt + '\n本任务负责' + t.title.replace(/^验证/, '') + '。'
      t.sandbox = instance(s, t)
      return t
    })
    s.tasks.unshift(...tasks)
    s.activeTaskId = tasks[0].id
    return tasks[0].id
  }
  const t = entry(s, id, { owner: s.user, template: tpl })
  if (curated) t.demoKey = 'case-' + id
  if (id === 4) {
    const missing = t.targetPsms.filter(p => !ok(s,p))
    const analysis = script(1,laneFor(t),t.targetPsms,missing).steps.filter(st => st.tools.some(op => op.name === '保存 PSM 环境资产'))
    t.steps[0].tools.push(...analysis.flatMap(st => st.tools))
  }
  if (curated && id === 3) {
    // A replay restores its original reuse/analysis choices without rolling back shared Bits assets.
    const origin = previous && isPocIntake(previous) ? previous : undefined
    const oldBatchId = origin?.batchId ?? origin?.lastBatchId
    const oldBatch = oldBatchId && s.batches.find((b) => b.id === oldBatchId)
    const reusable =
      origin?.intakeReusePsms ??
      (oldBatch
        ? oldBatch.items.filter((i) => i.status === 'reused').map((i) => i.psm)
        : undefined)
    t.intakeReusePsms = t.targetPsms.filter(
      (p) =>
        !requiresTccRead(p) &&
        ok(s, p) &&
        (!reusable || reusable.includes(p)),
    )
  }
  if (id === 9 && curated) {
    const a = s.assets.find(asset => asset.psm === D)!
    if (activeJob(a.analysis)) {
      t.status = 'blocked'
      t.steps = []
      t.result = t.intro = 'Delivery 正在检查。检查完成后可以继续处理基础 TCC。'
    } else {
      for (const batch of s.batches.filter(b => b.releaseScan && b.status === 'running'))
        while (batch.status === 'running') batchTick(s, batch)
      const failed = a.lastCheck?.trigger === 'scan' && a.lastCheck.status === 'failed' ? a.lastCheck.targetRelease : undefined
      const build = failed ?? replayDeliveryScan(s, false, true).targetRelease!
      t.prompt = 'Delivery ' + build + ' 启动时缺少基础 TCC。平台研发已定位到 bootstrap_profile，业务侧确认值为 ' +
        releaseProfile(build) + '。请补齐并检查，发布前让我确认。'
      prepareAssetTask(s, t, false, build)
    }
  } else if (id === 9) prepareAssetTask(s, t)
  if (id === 5) {
    const origin =
      previous?.caseId === 4 &&
      previous.evidence.some((e) => e.status === 'failed')
        ? previous
        : s.tasks.find(
            (q) =>
              q.owner === s.user &&
              q.caseId === 4 &&
              q.sandbox?.status === 'running' &&
              q.evidence.some((e) => e.status === 'failed'),
          )
    if (origin?.sandbox?.status === 'running' && origin.sandbox.services.find(v => v.psm === D)?.code !== fixedBuild) {
      t.sourceTaskId = origin.id
      t.sandbox = structuredClone(origin.sandbox)
      t.firstEvidence = structuredClone(origin.firstEvidence ?? origin.evidence)
      t.evidence = structuredClone(t.firstEvidence)
      t.record.push('继续验证 ' + origin.sandbox.id + ' 的首轮失败请求。')
    } else {
      t.sandbox = validationInstance(s, t)
      if (!t.sandbox) return addTask(s,t)
    }
    if (!t.sandbox.saveValidation?.receipts.length) firstSaveValidation(t)
  }
  if (id === 6) prepareRouterTask(s,t)
  return addTask(s, t)
}
function prepareRouterTask(s: DemoState, t: Task) {
  const pinned = new Set(t.sandbox?.services.map(svc => svc.psm))
  const missing = t.targetPsms.filter(psm => !pinned.has(psm) && !ok(s,psm))
  const denied = t.targetPsms.find(psm => !hasUseAccess(s,psm,t.owner))
  if (denied) {
    t.status = 'blocked'
    t.steps = []
    t.result = t.intro = denied + ' 缺少使用权限，请联系服务负责人开通后重试。'
    return
  }
  if (missing.length) t.steps.splice(1,0,...script(1,laneFor(t),missing,missing).steps.slice(1,-1))
}

function createRouteInstance(s: DemoState, t: Task) {
  const tm = t.templateSnapshot
  if (!tm) return
  const def = tm.definition ?? { id: tm.id, name: tm.name, visibility: tm.visibility, refs: tm.refs }
  const allowed = visibleTemplates(s).some((v) => v.id === tm.id)
  const resolved = resolveDefinition(s, def, t.owner)
  if (!allowed || !resolved.ok) {
    t.result = !allowed ? '当前身份无法访问这个模板。' : resolved.ok ? '' : resolved.reason
    return
  }
  const sb = instance(s, t, resolved.versions)
  if (t.demoKey === 'template-api-repair' || t.demoKey === 'template-api-decision') prepareRouteReplay(sb)
  return sb
}

function repairTask(
  s: DemoState,
  kind: 'template-api-repair' | 'template-api-decision',
) {
  for (const psm of [G, D]) if (!ok(s, psm)) putAsset(s, psm)
  const fixture = prepareRepairFixture(s, refs(s, [G, D]), stamp())
  if (
    !isSavedTemplate(fixture) ||
    (fixture.visibility === 'Private' && fixture.owner !== s.user)
  ) {
    const unavailable = entry(s, 1, { owner: s.user })
    Object.assign(unavailable, {
      title: '检查模板访问范围',
      prompt: '使用保存路由模板验证保存接口。',
      status: 'blocked',
      steps: [],
      intro: '无法读取所选模板。',
      result: '请核对模板 ID 和使用权限。',
    })
    return unavailable
  }
  const t = entry(s, 1, {
    owner: s.user,
    psms: fixture.refs.map((ref) => ref.psm),
    template: fixture,
    historical: true,
  })
  t.variant = kind
  t.branch = kind
  t.demoKey = kind
  t.sandbox = createRouteInstance(s, t)
  setupRepairTask(t, kind === 'template-api-decision' ? 'manual' : 'auto')
  return t
}
function startVariant(s: DemoState, kind: VariantId, token?: string) {
  s.user = kind === 'poc-template' ? '业务 POC' : 'RD A'
  if (kind === 'template-api-repair' || kind === 'template-api-decision') {
    const t = repairTask(s, kind)
    t.demoKey = kind
    return addTask(s, t)
  }
  if (kind === 'poc-template') {
    for (const p of fluxServices) if (!ok(s, p)) putAsset(s, p)
    const d = defaultDefinition(s,'Public')
    while (s.templates.some(item => item.id === d.id)) {
      const suffix = Number(d.id.match(/_(\d+)$/)?.[1] ?? '1') + 1
      d.id = 'flux_ai_' + suffix
    }
    const t = definitionTask(s, d, '把 Gateway、Delivery 和 Lark Proxy 保存成 Flux 日常研发环境，团队以后直接用这个。')
    t.title = '为团队创建 Flux 环境模板'
    t.variant = kind
    t.demoKey = kind
    return addTask(s, t)
  }
  const blocked = kind === 'startup-blocked'
  const named = s.templates.find((t) => t.id === 'flux_ai_baseline') ?? s.templates.find((t) => t.id === 'flux_ai')
  if (
    named &&
    (!isSavedTemplate(named) ||
      (named.visibility === 'Private' && named.owner !== s.user))
  ) {
    const t = entry(s, blocked ? 1 : 4, { owner: s.user, historical: true })
    Object.assign(t, {
      title: '检查 Flux 配置可用性',
      variant: kind,
      demoKey: kind,
      status: 'blocked',
      steps: [],
      prompt: '使用已关联的 flux_ai 准备环境。',
      intro:
        '当前身份没有可用的已检查 flux_ai 配置。请确认引用的可见范围与检查状态。',
      result: '',
    })
    return addTask(s, t)
  }
  const tmpl =
    named ??
    makeTemplate(
      s,
      {
        id: 'flux_ai_baseline',
        name: 'Flux AI 基线',
        psms: fluxServices,
        visibility: 'Public',
        resolved: true,
      },
      '业务 POC',
    )
  const t = entry(s, blocked ? 1 : 4, {
    token,
    owner: s.user,
    template: tmpl,
    psms: fluxServices,
    branch: kind,
    historical: true,
  })
  Object.assign(t, fluxScript(blocked), {
    variant: kind,
    demoKey: kind,
    configId: 'flux_ai',
    startupMode: blocked ? 'deferred' : 'config',
  })
  return addTask(s, t)
}
function fluxProgress(s: DemoState, t: Task) {
  const blocked = t.variant === 'startup-blocked'
  if (t.progress === 2) {
    const sb = instance(s, t)
    t.sandbox = sb
    sb.readiness = 'unknown'
    sb.startupPath = t.startupMode
    sb.data = blocked ? [] : [...fluxData]
    sb.mocks = blocked ? [] : [...fluxMocks]
    sb.traffic = [fluxTraffic]
    sb.checks = ['基础设施与容器绑定已确认', '等待实际服务就绪检查']
    for (const svc of sb.services) {
      svc.ready = false
      svc.phase = 'starting'
      svc.runtimeVersion = (blocked ? blockedRuntime : okRuntime)[svc.psm]
    }
    t.record.push(
      '回执 · ' +
        sb.id +
        ' · 业务泳道 ' +
        sb.lane +
        ' · ' +
        sb.startupPath +
        ' 路径。',
    )
  }
  const sb = t.sandbox
  if (!sb || t.progress < 3) return
  if (blocked && t.progress === 3) {
    const observedAt = Date.now()
    t.startupProbeAt = { delivery: observedAt + 15_000, gateway: observedAt + 30_000 }
    sb.readiness = 'not-ready'
    sb.checks = [
      '6 个容器守护进程可访问',
      'Lark Proxy 已就绪',
      'Delivery 注册失败，Gateway 启动超时',
    ]
    for (const svc of sb.services) {
      svc.deployedVersion = svc.runtimeVersion
      svc.ready = svc.psm === L
      svc.phase =
        svc.psm === D
          ? 'failed'
          : svc.psm === L
            ? 'ready'
            : 'starting'
      if (svc.psm === D) {
        svc.error = '服务注册返回 409，保留规则仍占用此 PSM。'
      } else if (svc.psm === G) {
        svc.error = '就绪检查超时，BCC 初始化仍在等待。'
      }
    }
    t.status = 'blocked'
    t.evidence = [
      ev(
        'Delivery 服务注册',
        'failed',
        '409 · 服务注册被同一 PSM 的保留规则拒绝。',
      ),
      ev(
        'Gateway 服务就绪',
        'failed',
        'readiness 超时；观察到 BCC 初始化等待，具体根因未证实。',
      ),
      ev('Lark Proxy 就绪', 'passed', 'ready=true，运行包 1.0.0.372。'),
      ev('业务 API / Mock 命中', 'skipped', '尚未满足完整服务就绪条件。'),
    ]
    t.firstEvidence = structuredClone(t.evidence)
    t.messages.push({
      role: 'assistant',
      afterStep: t.progress,
      text: '实例已经创建，三个服务中只有 Lark Proxy 就绪。Delivery 注册返回 409，Gateway 的 BCC 初始化仍在等待。我保留了原实例。请服务平台负责人处理 Delivery 的注册冲突，Gateway 负责人核对启动日志。有进展后可在此复查原实例。',
    })
    t.record.push('就绪结论 not-ready · 未执行完整业务验证。')
    return
  }
  if (blocked && t.startupRecheck) {
    const requested = t.startupRecheck
    const now = Date.now()
    // Simulate two independent platform recoveries. A chat message only requests a probe.
    t.startupProbeAt ??= { delivery: now + 15_000, gateway: now + 30_000 }
    const readings: string[] = []
    const tools = t.steps[t.progress - 1].tools
    for (const svc of sb.services) {
      const key = svc.psm === D ? 'delivery' : svc.psm === G ? 'gateway' : undefined
      if (!key || !requested[key]) continue
      const ready = now >= t.startupProbeAt[key]
      svc.ready = ready
      if (ready) {
        svc.phase = 'ready'
        delete svc.error
      }
      const message = ready ? (key === 'delivery' ? '注册成功，ready=true' : '启动完成，ready=true')
        : (svc.error ?? svc.phase ?? 'readiness=false')
      const event = tools.find(op => op.name.includes(key === 'delivery' ? 'Delivery' : 'Gateway'))
      if (event) { event.output = message; event.status = ready ? 'success' : 'error' }
      readings.push(svc.psm.split('.').at(-1) + '：' + message)
    }
    delete t.startupRecheck
    const outstanding = sb.services.filter((v) => v.ready !== true)
    if (outstanding.length) {
      sb.readiness = 'not-ready'
      t.status = 'blocked'
      t.evidence = sb.services.map((svc) =>
        ev(
          svc.psm + ' 就绪',
          svc.ready ? 'passed' : 'failed',
          svc.ready ? '原实例 readiness=true' : (svc.phase ?? '等待恢复'),
        ),
      )
      t.evidence.push(ev('业务接口', 'skipped', '必需服务尚未全部就绪。'))
      t.result = '已复查原实例 ' + sb.id + '。' + readings.join('；') + '。'
        + '仍待就绪：' + outstanding.map(svc => svc.psm).join('、') + '。请相应服务负责人继续排查，保存接口尚未验证。'
      sb.checks = t.evidence.map((e) => e.name + ' · ' + e.detail)
      t.record.push(t.result)
      t.messages.push({
        role: 'assistant',
        text: t.result,
        afterStep: t.progress,
      })
      return
    }
    t.result =
      '已在原实例确认三个服务就绪。原来的注册冲突与启动等待记录已保留，业务接口尚未执行。'
  }
  for (const svc of sb.services) {
    svc.ready = true
    svc.phase = 'ready'
    svc.deployedVersion = (blocked ? blockedRuntime : okRuntime)[svc.psm]
  }
  sb.readiness = 'ready'
  if (t.progress !== t.steps.length) return
  t.status = 'completed'
  sb.checks = blocked
    ? ['平台恢复后重新核对注册', '同一实例中 3 个服务实际就绪']
    : [
        '服务端初始化已完成',
        '3 个服务运行包与指定版本一致',
        '12 项数据只读检查已通过',
      ]
  t.evidence = [
    ev(
      '三个服务实际就绪',
      'passed',
      'Gateway、Delivery、Lark Proxy 的服务状态及实际运行包均已核对。',
    ),
  ]
  if (!blocked)
    t.evidence.push(
      ev(
        '初始化数据回读',
        'passed',
        '6 个 SELECT 各 1 行；3 个 Redis GET 非空，TTL 42、41、41 秒。',
      ),
    )
  t.evidence.push(
    ev(
      '业务 API / Mock 命中',
      'skipped',
      '当前仅交付联调环境，未发送业务请求。',
    ),
  )
  t.record.push('环境就绪报告已保存 · ' + sb.id + ' · 业务接口未验证。')
}
function fast(s: DemoState, t: Task) {
  const limit = 50 + (t.coldStart?.jobs.length ?? 0) * 20
  for (let i = 0; i < limit && t.status === 'running'; i++) {
    for (const id of new Set(t.coldStart?.jobs.map(job => job.batchId))) {
      const dependency = s.batches.find(b => b.id === id)
      if (dependency) batchTick(s, dependency)
    }
    const batch = s.batches.find((b) => b.id === t.batchId)
    if (batch) {
      for (const dependency of s.batches) {
        if (batch.items.some((it) => it.linkedBatchId === dependency.id))
          batchTick(s, dependency)
      }
      batchTick(s, batch)
    }
    advance(s, t)
  }
}
function saveVerificationTask(s: DemoState, targets: string[], prompt: string, template?: Template, branch?: 'inspect-save') {
  const preparation = usePSMs(s, targets, prompt, template)
  if (preparation.status === 'blocked') return preparation
  const task = entry(s, 4, { owner: s.user, psms: targets, prompt, template, branch })
  const analysis = preparation.steps.filter(st => st.tools.some(op => op.name === '保存 PSM 环境资产'))
  task.steps[0].tools.push(...analysis.flatMap(st => st.tools))
  return task
}
function resolveServicePackages(
  s: DemoState,
  owner: User,
  refs: (Pick<Service, 'psm' | 'runtimeVersion'> & { pinnedCommit?: string })[],
  baselines?: AssetVersion[],
): { ok: true; versions: AssetVersion[] } | { ok: false; reason: string } {
  const versions: AssetVersion[] = []
  const scoped = s.user === owner ? s : {...s, user: owner}
  for (const {psm, runtimeVersion, pinnedCommit} of refs) {
    if (!baselines) {
      const access = psmUseAccess(scoped, psm)
      if (!access.usable) return {ok: false, reason: psm + '：' + access.reason}
    }
    const recorded = baselines?.filter(ref => ref.psm === psm) ??
      assetVersions(s.assets.find(asset => asset.psm === psm))
    const exact = /^(?:SCM\s*(?:指定)?版本\s*)?(\d+(?:\.\d+)+)$/i.exec(runtimeVersion ?? '')?.[1]
    const match = pinnedCommit ? recorded.find(ref => ref.code === pinnedCommit) : runtimeVersion
      ? recorded.find(ref => exact !== undefined && ref.runtimeVersion === exact)
      : recorded[0]
    if (!match) return {ok: false, reason: psm + ' 的「' + runtimeVersion + '」没有可核对的部署记录。请使用已记录的 SCM 版本，或在已接入 SCM 的 Coding Agent 中运行。'}
    versions.push(structuredClone(match))
  }
  return {ok: true, versions}
}

function resolveTemplateRun(s: DemoState, tm: Template, owner: User) {
  if (tm.environment) return environmentVersions(s,tm,owner)
  const d = tm.definition!
  const resolved = resolveDefinition(s, d, owner)
  if (!resolved.ok || !d.refs.some(ref => ref.runtimeVersion)) return resolved
  const example = originalServiceExample(tm)
  const requested = example && d.refs.every((r, i) => r.runtimeVersion === example[i].selector)
    ? example.map(({psm, serviceVersion: { resolved }}) => ({psm, runtimeVersion: resolved?.scmVersion, pinnedCommit: resolved?.commitSha}))
    : d.refs.map(ref => {
      const binding = ref.serviceVersion?.resolved
      if (!binding?.scmVersion && !binding?.commitSha)
        return ref.serviceVersion?.rule.kind === 'online' ? { psm: ref.psm } : ref
      return { psm: ref.psm, runtimeVersion: binding.scmVersion ?? ref.runtimeVersion,
        pinnedCommit: binding.scmVersion ? undefined : binding.commitSha }
    })
  return resolveServicePackages(s, owner, requested, resolved.versions)
}

function usePSMs(
  s: DemoState,
  psms: string[],
  prompt: string,
  tmpl?: Template,
): Task {
  const valid = allPsms(psms)
  if (tmpl && prompt===environmentPrompt(tmpl.id) && !tmpl.environment) {
    tmpl = {...tmpl,environment:initialEnvironment(s,tmpl)}
  }
  if (tmpl?.environment) {
    const run = entry(s,1,{owner:s.user,psms:members(tmpl),prompt,template:tmpl})
    const env = tmpl.environment
    const resolution = environmentVersions(s,tmpl,s.user)
    run.title = '启动 '+tmpl.name
    if (!resolution.ok) {
      run.status='blocked'
      run.steps=[]
      run.intro=run.result=resolution.reason
      return run
    }
    run.intro='将使用「'+tmpl.name+'」v'+env.version+' 启动独立沙箱，并检查服务与路由。'
    run.steps=[
      step('读取环境配置','核对使用权限与已发布的环境版本。',tool('读取环境','0.5s',tmpl.id,'v'+env.version)),
      step('启动并检查沙箱','检查服务探针和同泳道路由。',tool('创建实例','2.1s',tmpl.id,laneFor(run))),
    ]
    run.result=''
    return run
  }
  if (!valid.length) {
    const t = entry(s,1,{owner:s.user,psms:[],prompt})
    t.status = 'blocked'
    t.steps = []
    t.result = t.intro = '请选择有权限使用的业务 PSM；Redis、RDS、TCC 等资源随服务分析。'
    return t
  }
  const t = entry(s, 1, { owner: s.user, psms: valid, prompt, template: tmpl })
  if (tmpl?.definition) {
    t.title = '使用 ' + tmpl.name + ' 验证环境'
    t.intro = '我会按模板 ' + tmpl.id + ' 的版本策略创建独立实例，并核对实例里的服务和路由。'
    const denied = tmpl.definition.refs.find(({ psm }) => !hasUseAccess(s, psm))
    if (denied) {
      t.status = 'blocked'
      t.steps = []
      t.result = '没有创建 Sandbox。' + denied.psm + '：' + psmUseAccess(s, denied.psm).reason
      return t
    }
    const resolution = resolveTemplateRun(s, tmpl, t.owner)
    // A shared template can reach this workspace before its services have been
    // analyzed. Keep its original selectors and re-resolve them at launch.
    const needsIntake = tmpl.definition.refs.filter(({ psm }) => !ok(s, psm))
    const canPrepare = needsIntake.length > 0 &&
      tmpl.definition.refs.every(({ psm }) => valid.includes(psm)) &&
      needsIntake.every(({ psm, version }) =>
        !lacksTcc(s, psm) &&
        (version === 'latest' || version === baseVersions[psm]) &&
        ['intake', 'retry', 'progress'].includes(psmUseAccess(s, psm).action ?? ''))
    if (!resolution.ok && !canPrepare) {
      t.status = 'blocked'
      t.steps = []
      t.result = '没有创建 Sandbox。' + resolution.reason
      return t
    }
    const preparation = resolution.ok ? [] :
      t.steps.filter(st => st.tools.some(op => op.name === '保存 PSM 环境资产'))
    t.steps = [
      ...preparation,
      step('核对模板定义和使用权限', '从已保存的定义读取静态版本策略。',
        tool('读取模板定义', '0.5s', tmpl.id, definitionRefs(tmpl.definition, resolution.ok ? resolution.versions : []))),
      step('创建实例并检查组合', '在创建时解析每个 PSM 的有效基准，检查同泳道路由与服务探针。',
        tool('创建并核对 Sandbox', '2.1s', tmpl.id, laneFor(t))),
    ]
    t.result = ''
    return t
  }
  const denied = valid.find((p) => lacksTcc(s, p) && !(ok(s,p) && hasUseAccess(s,p)))
  if (denied) {
    markDenied(t, denied)
    return t
  }
  const blocked = valid.find(p => psmUseAccess(s,p).action === 'permission')
  if (blocked) {
    t.status = 'blocked'
    t.steps = []
    t.result = t.intro = blocked + '：' + psmUseAccess(s,blocked).reason
    return t
  }
  const missing = valid.filter((psm) => !ok(s, psm))
  t.result = missing.length
    ? '验证环境已就绪。' +
      missing.join('、') +
      ' 的基础资产已完成分析并保存，各服务已通过实例启动检查。'
    : '验证环境已就绪。已复用所选服务的环境资产并完成实例启动检查。'
  t.title = tmpl
    ? '使用 ' + tmpl.name + ' 验证环境'
    : '准备 ' + valid.map((p) => p.split('.').at(-1)).join('、') + ' 环境'
  if (/核验实际运行版本和必要数据/.test(prompt)) {
    t.steps.push(
      step(
        '核对实际运行版本与基础数据',
        '对照运行包并执行已知基础数据断言。',
        tool(
          '核对版本与数据',
          '1.7s',
          valid.join('、'),
          '声明版本与运行版本一致；初始化样例记录可读。',
        ),
      ),
    )
    t.result =
      '指定服务 ' +
      valid.join('、') +
      ' 的运行版本及必要数据已核验。后续联调可使用实例回执中的泳道 ' +
      laneFor(t) +
      '。业务用例尚未执行。'
  }
  if (tmpl) {
    t.steps = script(1, laneFor(t), valid, []).steps
    t.result =
      '已按模板引用的 PSM 基准准备实例。使用业务 PSM ' +
      valid.join('、') +
      '，携带 X-TT-ENV: ' +
      laneFor(t) +
      ' 经正常服务发现调用。服务就绪检查已通过，业务接口尚未执行。'
    t.intro =
      '已读取 ' +
      tmpl.id +
      ' 的 PSM 引用。我会核对本次实例的实际服务。'
    t.steps.unshift(
      step(
        '核对模板引用版本',
        '重新检查引用及本次组合适用性。',
        tool(
          '读取模板快照',
          '0.5s',
          tmpl.id,
          tmpl.refs.map((x) => x.psm + '@' + x.version).join('\n'),
        ),
      ),
    )
  }
  return t
}
function markDenied(t: Task, p: string) {
  t.title = '检查 ' + p + ' 资源权限'
  t.intro =
    p + ' 缺少启动所需的 TCC 配置读取权限。请联系配置负责人开通后重试。'
  t.steps = [
    step(
      '检查 TCC 资源授权',
      '无法读取必要配置。',
      tool('读取 TCC 配置', '0.6s', p, '403 · tcc.config:read', true),
    ),
  ]
  t.progress = 1
  t.status = 'blocked'
  t.result = t.intro
  t.record.push('TCC 配置访问被拒，未创建实例或保存有效资产。')
}
function replayDeliveryScan(s: DemoState, hasProfile: boolean, completed = false) {
  const a = s.assets.find(asset => asset.psm === D)!
  if (activeJob(a.analysis)) throw Error('Delivery 正在检查，完成后可重播服务发布。')
  // This scene begins after the first intake, independently of the onboarding replay.
  if (a.version === '—') putAsset(s, D, false, '业务 POC')
  const batch = queueReleasedBuild(s, a, nextDeliveryRelease(a, s), hasProfile, stamp())
  if (completed) while (batch.status === 'running') batchTick(s, batch)
  return batch
}
function prepareAssetTask(s: DemoState, t: Task, modify = false, build?: string) {
  const current = s.assets.find(a => a.psm === t.targetPsms[0])
  if (!current || !hasActiveAsset(current) || (modify && !canMaintainPsm(current,t.owner))) {
    t.status = 'blocked'
    t.steps = []
    t.result = t.intro = !current || !hasActiveAsset(current)
      ? t.targetPsms[0] + ' 尚无有效基准。请先接入服务并完成首次分析。'
      : '请由 ' + current.psm + ' 的授权维护者提交配置变更。'
    return
  }
  const b = formBatch(s, t.targetPsms, t.owner, 'refresh')
  b.reviewBeforePublish = true
  if (build) {
    b.change = 'delivery-tcc'
    b.targetRelease = build
  }
  if (modify) b.change = 'health-timeout'
  for (const it of b.items)
    if (
      it.linkedBatchId &&
      s.batches.some(other => other.id === it.linkedBatchId && (other.change !== b.change || !other.reviewBeforePublish))
    )
      it.recheckAfterLinked = true
  t.batchId = b.id
  const it = b.items[0],
    a = s.assets.find((a) => a.psm === it.psm)!
  it.check = planAssetCheck(s, b, it, a)
  applyAssetCheck(t, it.check)
}
function publishCheckedBaseline(s: DemoState, t: Task, q: string) {
  const c = t.assetCheck
  if (!c || !/^确认发布(?:\s+([a-z][\w.]+)\s*的)?新基准[。！!]?$/.test(q)) return
  const named = q.match(/[a-z][\w.]+/)?.[0]
  const reply = (text: string, report = false) => ({
    source: t, text, paths: report ? ['reports/asset-check.md'] : [],
    links: report && c.status === 'published' ? [{ label: c.psm, path: 'assets/' + c.psm }] : [],
  })
  if (named && named !== c.psm) return reply('本次检查的候选配置属于 ' + c.psm + '。')
  if (c.status === 'published') return reply('该基准已保存为 ' + c.effectiveVersion + '。', true)
  const a = s.assets.find(asset => asset.psm === c.psm)
  if (!a || t.owner !== s.user || !hasAnalysisAccess(s,c.psm) || !canMaintainPsm(a,s.user))
    return reply('请由 ' + c.psm + ' 的授权维护者检查并发布。')
  if (c.status !== 'candidate' || t.status !== 'waiting') return reply('当前没有已通过检查且等待发布的候选配置。')
  if (a.version !== c.previousVersion || activeJob(a.analysis) || lacksTcc(s, c.psm) ||
    c.changes.some(d => String(a.config?.[d.field.replace(/^startup\./,'')] ?? '未设置') !== d.before)) {
    t.status = 'blocked'
    c.status = 'failed'
    c.effectiveVersion = a.version
    c.reason = t.result = '基准或检查条件已变化。请重新检查 ' + c.psm + ' 后再发布。'
    return reply(t.result, true)
  }
  putAsset(s, c.psm, true, t.owner)
  a.config ??= {}
  for (const delta of c.changes) a.config[delta.field.replace(/^startup\./,'')] = delta.field === profileField ? delta.after : Number(delta.after)
  c.status = 'published'
  c.effectiveVersion = a.version
  const item = s.batches.find(b => b.id === t.batchId)?.items.find(i => i.psm === c.psm)
  if (item) {
    item.status = 'saved'
    item.check = c
    completeAssetCheck(a, item, stamp())
  } else a.lastCheck = structuredClone(c)
  if (a.analysis?.batchId === t.batchId && a.analysis) a.analysis.stage = '已保存有效基准 ' + a.version
  rememberVersion(a)
  applyAssetCheck(t,c)
  t.status = 'completed'
  t.record.push(t.result)
  return reply(t.result, true)
}
function refreshTask(s: DemoState, p: string) {
  if (!s.assets.some((a) => a.psm === p)) throw Error('资产不存在。')
  const t = entry(s, 9, {
    owner: s.user,
    psms: [p],
    prompt:
      '检查 ' + p + ' 当前主干的基础运行条件。如有变化，更新环境资产并复验。',
  })
  t.title = '检查 ' + p.split('.').at(-1) + ' 资产更新'
  const a = s.assets.find((a) => a.psm === p)!
  if (!hasAnalysisAccess(s,p)) {
    t.status = 'blocked'
    t.steps = []
    t.result = t.intro = '当前账号无权维护 ' + p + ' 的配置。'
    return t
  }
  if (lacksTcc(s, p)) {
    markDenied(t, p)
    const item: Batch['items'][number] = {
      psm: p,
      status: 'failed',
      retries: 0,
      reason: '缺少 TCC 配置读取权限。',
    }
    const probe: Batch = {
      id: 'check-' + t.id,
      trigger: 'maintainer',
      owner: t.owner,
      items: [item],
      kind: 'refresh',
      status: 'completed',
      created: stamp(),
      tick: 0,
    }
    item.check = planAssetCheck(s, probe, item, a)
    completeAssetCheck(a, item, stamp())
    t.assetCheck = structuredClone(item.check)
    t.result =
      '缺少 TCC 配置读取权限。当前基础资产未通过本次检查，未发布新版本。'
    if (!hasActiveAsset(a) && !activeJob(a.analysis)) a.status = 'failed'
    recordAssetActivity(a, '检查更新未完成，当前任务身份缺少 TCC 配置读取权限。', t.owner)
  } else prepareAssetTask(s, t)
  return t
}
function iamNotice(s: DemoState, t: Task, r: IamRequest, text: string) {
  initializeTurns(t, s)
  const resume = t.liveTurn
  if (resume) sealResponse(t, s, t.status !== 'running')
  const turn = appendText(t, s, 'assistant', text, [], r.turnId)
  turn.links = [
    {
      label: '在 Bits 查看真实 IAM 权限申请',
      path: iamPermissionPath(r.taskId, r.instanceId),
    },
  ]
  t.messages.push({ role: 'assistant', text })
  t.chatCursor = t.messages.length
  if (resume && t.status === 'running') beginResponse(t, resume.replyTo)
}
function requestIam(
  s: DemoState,
  t: Task,
  instanceId: string,
  userTurn?: string,
) {
  if (t.owner !== s.user) throw Error('当前身份无权为该任务申请 IAM 权限。')
  initializeTurns(t, s)
  const path = iamPermissionPath(t.id, instanceId)
  const offer = t.turns?.find(
    (v) => v.role === 'assistant' && v.links.some((link) => link.path === path),
  )
  const turnId = userTurn ?? offer?.replyTo ?? t.liveTurn?.replyTo
  const { request, created } = submitIamPermission(
    s,
    t,
    instanceId,
    userTurn ? 'agent' : 'manual',
    stamp(),
    turnId,
  )
  if (created) {
    if (t.status === 'blocked') t.status = 'waiting'
    t.record.push(request.id + ' · 申请实例级 iam.authorize:invoke。')
    if (!userTurn) iamNotice(s, t, request, iamReceipt(request))
  }
  return request
}
function skipIamReason(t: Task, r: IamRequest) {
  if (t.sandbox?.id !== r.instanceId || t.caseId !== 7)
    return '原会话已更换运行范围，未在其他实例继续调用。'
  if (t.sandbox.status === 'reclaimed') return '原实例已回收。'
  if (t.branch === 'mock') return '本次已改为 Mock 验证。'
  return !iamPermissionEligible(t, r.instanceId) ? '原验证范围已变化。' : ''
}
function reviewIam(
  s: DemoState,
  id: string,
  decision: 'approved' | 'rejected',
) {
  const r = s.iamRequests?.find((r) => r.id === id && r.owner === s.user)
  if (!r) throw Error('当前身份没有这条 IAM 权限申请。')
  if (r.status === decision) return
  if (r.status !== 'pending') throw Error('该申请已审批，请查看当前记录。')
  const t = s.tasks.find((t) => t.id === r.taskId && t.owner === r.owner)
  if (!t) throw Error('原 IAM 任务不存在。')
  r.status = decision
  r.decidedAt = stamp()
  if (decision === 'approved') {
    const reason = skipIamReason(t, r)
    if (reason) {
      r.verification = 'skipped'
      r.reason = reason
    } else r.verification = 'running'
  } else if (
    t.sandbox?.id === r.instanceId &&
    t.status === 'waiting' &&
    !t.branch
  ) {
    t.status = 'blocked'
  }
  iamNotice(s, t, r, iamReceipt(r))
}
function syncIamVerification(s: DemoState) {
  for (const r of s.iamRequests ?? []) {
    if (
      r.status === 'rejected' ||
      (r.status === 'approved' && r.verification !== 'running')
    )
      continue
    const t = s.tasks.find((t) => t.id === r.taskId && t.owner === r.owner)
    if (!t) continue
    const reason = skipIamReason(t, r)
    if (r.status === 'pending') {
      if (reason) r.reason = reason
      continue
    }
    if (reason) {
      r.verification = 'skipped'
      r.reason = reason
      iamNotice(s, t, r, iamReceipt(r))
      continue
    }
    if (t.status === 'running') continue
    t.iamVerificationId = r.id
    t.branch = 'authorized'
    t.status = 'running'
    t.toolProgress = 0
    t.steps.push(
      step(
        '复查授权并验证真实下游',
        '复用原实例 ' + r.instanceId + ' 和业务泳道 ' + r.lane + '。',
        tool(
          '复查 IAM 授权',
          '0.6s',
          r.id + ' · iam.authorize:invoke · ' + r.instanceId,
          'granted=true',
        ),
        tool(
          '调用真实下游路径（模拟）',
          '1.1s',
          r.lane + ' · iam.authorize · mock=false',
          'HTTP 200 · downstream=iam · mock_hits=0',
        ),
      ),
    )
    beginResponse(t, r.turnId, t.progress)
  }
}
function doIntervene(
  s: DemoState,
  t: Task,
  decision: 'wait' | 'other' | 'mock',
) {
  if (
    t.owner !== s.user ||
    t.sandbox?.status === 'reclaimed' ||
    t.caseId !== 7 ||
    (!['waiting', 'blocked'].includes(t.status) && t.branch !== 'other')
  )
    return
  const labels = {
    wait: '等待授权后继续。',
    other: '先执行不受影响的独立验证。',
    mock: '我同意将本次范围调整为 Mock 验证。',
  }
  t.messages.push({
    role: 'user',
    text: labels[decision],
    afterStep: t.progress,
  })
  if (decision === 'wait') {
    t.status = 'waiting'
    t.messages.push({
      role: 'assistant',
      text: '已保留现场，任务将在收到授权后继续。',
      afterStep: t.progress,
    })
    return
  }
  t.branch = decision
  t.status = 'running'
  if (decision === 'mock') {
    t.steps.push(
      step(
        '按确认的范围进行 Mock 验证',
        '加载实例级 IAM Mock 并执行请求。',
        tool(
          '执行 Mock 场景',
          '1.4s',
          'iam.authorize mock=true',
          'HTTP 200 · mock_hits=1',
        ),
      ),
    )
    t.sandbox!.mocks = ['iam.authorize · fixture']
    t.result = 'IAM Mock 场景已通过。真实 IAM 集成尚未执行，仍需资源授权。'
  } else {
    t.steps.push(
      step(
        '执行独立验证',
        '检查无需真实 IAM 的本地数据读写。',
        tool(
          '执行数据验证',
          '0.8s',
          'INSERT + SELECT fixture_id=42',
          '数据往返一致',
        ),
      ),
    )
    t.result = '已完成独立的数据读写验证。真实 IAM 集成仍待授权。'
  }
}
function defaultDefinition(
  state: DemoState,
  visibility: Visibility,
  id = 'flux_ai',
  psms = fluxServices,
  owner = state.user,
): TemplateDefinition {
  return {
    id, name: id === 'flux_ai' ? 'Flux 日常研发环境' : id, visibility,
    refs: psms.map(psm => ({ psm, version: 'latest' })),
  }
}

function reviewRequestedTemplate(s: DemoState, t: Task) {
  const req = t.definitionRequest!
  const d = req.definition
  // A free-text request may arrive before its services have finished intake.
  // Only a previously missing version is filled on an explicit recheck.
  if (d.refs.some((ref) => !ref.version)) {
    const assets = templateAssetChoices(s, t.owner)
    for (const ref of d.refs)
      if (!ref.version)
        ref.version =
          assets.find((a) => a.psm === ref.psm)?.currentVersion ?? ''
  }
  const resolved = reviewDefinition(s, d, t.owner, req.original)
  req.duplicateTemplateId = resolved.ok ? undefined : resolved.duplicateTemplateId
  if (resolved.ok) {
    req.stage = 'review'
    req.message = req.fromBits
      ? '「' + d.name + '」包含以下服务：\n\n' + templateServiceList(d) + '\n\n请确认保存这份模板。'
      : '已核对「' +
      d.name +
      '」（`' +
      d.id +
      '`）的服务和版本规则。可见范围为「' +
      templateVisibilityLabel(d.visibility) +
      '」。\n\n' +
      templateRefTable(d) +
      '\n\n请确认是否保存这份模板。'
    t.status = 'waiting'
  } else {
    req.stage = 'blocked'
    req.message = '模板尚未保存。' + resolved.reason
    t.status = 'blocked'
  }
  t.result = req.message
  return resolved
}

function definitionTask(
  s: DemoState,
  d: TemplateDefinition,
  prompt = templateDefinitionPrompt(d),
) {
  const t = entry(s, 3, {
    owner: s.user,
    branch: 'agent-template',
    psms: d.refs.map((r) => r.psm),
    prompt,
  })
  t.definitionRequest = {
    definition: structuredClone(d),
    ...(isTemplateCreateExample(prompt) && { fromBits: true }),
    stage: 'review',
    message: '',
  }
  t.title = '创建环境模板 · ' + (d.name || d.id)
  t.steps = []
  t.intro = ''
  t.duration = ''
  reviewRequestedTemplate(s, t)
  return t
}

function mentionedTemplateRefs(s: DemoState, q: string) {
  const aliases = new Map(s.assets.map(({psm}) => [psm.split('.').at(-1)!.replaceAll('_', ' '), psm]))
  const refs = new Map<string, string>()
  const tokens = /\b[a-z][\w]*(?:\.[a-z][\w]*){2,}\b|\bLark[ _-]Proxy\b|\b[a-z][\w]*\b/gi
  for (const match of q.matchAll(tokens)) {
    const token = match[0].toLowerCase()
    const psm = token.includes('.') ? token : aliases.get(token.replace(/[_-]/g, ' '))
    if (!psm) continue
    const suffix = q.slice(match.index! + match[0].length)
    const policy = /^\s*(?:(?:@|固定(?:使用|到|为|在)?|使用|用|改(?:为|成)|指定)\s*)?(v\d+(?:\.\d+)+|latest)\b/i.exec(suffix)
    refs.set(psm, policy?.[1].toLowerCase() ?? refs.get(psm) ?? 'latest')
  }
  return Array.from(refs, ([psm,version]) => ({psm,version}))
}
function proposalFromChat(s: DemoState, t: Task, q: string) {
  const request = isTemplateCreateExample(q) || /(?:创建|保存|新建|生成)\s*(?:一个)?\s*(?:(?:public|private|公开|仅自己|共享|团队|私有|env)\s*)*(?:环境模板|模板|template)|(?:组合成|组合为|做成).{0,60}(?:模板|template)|(?:保存成|保存为).{0,60}(?:环境|模板)/i.test(q)
  if (!request && !(t.templateIntent && /团队|公开|仅自己|私有|模板|PSM|Gateway|Delivery|Flux|\bID\b/i.test(q))) return
  const wording = t.templateIntent && !request ? t.templateIntent + '，' + q : q
  t.messages.push({role:'user', text:q})
  const ask = (text:string) => {
    t.messages.push({role:'assistant', text})
    return t.id
  }
  if (s.user !== '业务 POC') return ask('请团队维护者确认要保存的服务和版本。你可以直接使用团队已有模板准备环境。')
  const requested = mentionedTemplateRefs(s, wording)
  if (!requested.length && /这(?:三个|些)服务/.test(wording) && t.targetPsms.length === 3)
    requested.push(...t.targetPsms.map(psm => ({psm, version:'latest'})))
  const visibility = /私有|private|仅自己|自己可见/i.test(wording) ? 'Private'
    : isTemplateCreateExample(wording) || /团队|共享|公开|public/i.test(wording) ? 'Public' : undefined
  const id = /(?:叫(?:作|做)?|名为|命名为|(?:Template\s*)?ID\s*[=:：为是]?)\s*[`「“"']?([a-z][\w-]*)/i.exec(wording)?.[1]
    ?? (/Flux\s*日常研发环境/i.test(wording) ? 'flux_ai' : undefined)
  if (!requested.length || !visibility || !id) {
    t.templateIntent = wording
    return ask(!requested.length ? '这份环境模板要包含哪些服务？' :
      !visibility ? '这份模板要公开给团队使用，还是仅自己可见？' : '这份模板使用哪个 Template ID？')
  }
  delete t.templateIntent
  const d = defaultDefinition(s, visibility, id)
  d.refs = requested
  const name = /(?:保存成|保存为)\s*([^，,。？\n]{1,40})/.exec(wording)?.[1]?.trim()
  if (name && !/^模板|template/i.test(name)) d.name = name
  const child = definitionTask(s, d, q)
  child.sourceTaskId = t.id
  return addTask(s, child)
}

function savedTemplateRecord(definition: TemplateDefinition, owner: User, resolved: AssetVersion[]): Template {
  return {
    id: definition.id, name: definition.name, owner, visibility: definition.visibility,
    definition: structuredClone(definition),
    refs: definition.refs.map(({psm, version}) => ({psm, version, code: resolved.find(v => v.psm === psm)?.code ?? ''})),
    updated: stamp(), checked: false,
  }
}

function definitionDialogue(s: DemoState, t: Task, q: string) {
  const req = t.definitionRequest
  if (!req || parseTemplateDefinition(q)) return
  const d = req.definition
  const confirm =
    /^(?:我(?:已|现在)?|请)?(?:确认|同意)(?:将模板\s+([a-z][\w-]*)\s*保存到平台|保存(?:这份|这个|该)?(?:模板|定义)?(?:到平台)?|创建(?:该|这个)?模板)?[。！!]?$/i.exec(
      q,
    )
  const cancel =
    /^(?:暂不|取消|先不|不要)保存(?:模板|这份定义)?[。！!]?$/i.test(q)
  const recheck = /^重新(?:检查|核对)模板定义[。！!]?$/i.test(q)
  const progress =
    /(?:模板|组合).{0,16}(?:进度|检查到|状态|保存了吗)|模板定义.{0,12}通过|本次实际检查了什么/.test(
      q,
    )
  if (req.stage === 'editing' || req.stage === 'review' || req.stage === 'blocked') {
    const refs = mentionedTemplateRefs(s, q)
    const id = /(?:Template\s*)?ID\s*(?:改为|改成|换成|用|为)\s*[`「“"]?([a-z][\w-]*)/i.exec(q)?.[1]
    const policyEdit = refs.length && /固定|Latest|使用.{0,4}v\d/i.test(q)
    if (id || policyEdit) {
      if (id && !req.original) d.id = id
      if (refs.some(ref => !d.refs.some(r => r.psm === ref.psm)))
        return {text:'请指定模板中要调整版本的 PSM。',paths:[],links:[],source:t}
      for (const ref of refs) {
        const selected = d.refs.find(({psm}) => psm === ref.psm)
        if (selected) selected.version = ref.version
      }
      reviewRequestedTemplate(s,t)
      return {text:req.message, paths:[], links:[], source:t}
    }
  }
  if (!confirm && !cancel && !recheck && !progress) return
  const saved = req.stage === 'saved'
  if (confirm?.[1] && confirm[1] !== d.id)
    return {
      text: '这份定义的 Template ID 是 ' + d.id + '，请核对后明确确认该 ID。',
      paths: [],
      links: [],
      source: t,
    }
  if (!saved && (recheck || confirm)) {
    if (!confirm || req.stage === 'review') {
      const resolution = reviewRequestedTemplate(s, t)
      if (confirm && resolution.ok) {
        const tm = savedTemplateRecord(d, t.owner, resolution.versions)
        const prior = req.original && s.templates.find(item => item.id === d.id)
        if (prior) {
          Object.assign(prior, tm)
          recordAssetActivity(prior,'更新 PSM 基准引用',t.owner)
        } else {
          recordAssetActivity(tm, '保存模板定义', t.owner)
          s.templates.unshift(tm)
        }
        req.stage = 'saved'
        req.message = req.fromBits
          ? '已保存环境模板 `' + d.id + '`。可以用它为当前任务准备验证环境。'
          : '已保存「' + d.name + '」（`' + d.id + '`），可见范围为「' + templateVisibilityLabel(d.visibility) +
          '」。以后可以直接说“使用 ' + d.id + ' 准备验证环境”。'
        t.templateId = tm.id
        t.status = 'completed'
      }
    }
  } else if (!saved && cancel) {
    req.stage = 'cancelled'
    req.message = '已取消此次保存。'
    t.status = 'completed'
  }
  t.result = req.message
  return {
    text: req.message,
    paths: saved || progress ? [] : ['reports/template-definition.md'],
    links: templateResultLinks(t),
    source: t,
  }
}
function replayTask(s: DemoState, t: Task) {
  if (
    t.variant === 'template-api-repair' ||
    t.variant === 'template-api-decision'
  )
    return startVariant(s, t.variant)

  const scene = taskCatalog.find((entry) => catalogKey(entry.run) === t.demoKey)
  if (scene) {
    return typeof scene.run === 'number'
      ? launch(s, scene.run, scene.owner, t)
      : startVariant(s, scene.run)
  }
  if (t.variant) return startVariant(s, t.variant)
  if (t.branch === 'bits-versioned') {
    const next = byTask(s, newBlank(s))
    return receiveMessage(s, next, t.prompt)
  }
  if (t.pinnedPsm) return addTask(s, pinnedPsmTask(s, s.user, t.pinnedPsm.psm, t.pinnedPsm.version))
  if (t.definitionRequest) return addTask(s, definitionTask(s, t.definitionRequest.definition, t.definitionRequest.fromBits ? t.prompt : undefined))
  if (isPocIntake(t)) return launch(s, 3, t.owner, t)
  if (t.branch === 'draft' || t.branch === 'agent-template') {
    const saved = visibleTemplates(s).find((x) => x.id === t.templateId)
    const draft =
      t.draft ??
      (saved && {
        id: saved.id + '_' + (s.sequence + 1),
        name: saved.name,
        visibility: saved.visibility,
        psms: saved.refs.map((ref) => ref.psm),
        resolved: true,
      })
    if (draft)
      return addTask(s, draftTask(s, draft))
  }
  if (t.caseId === 9) return addTask(s, refreshTask(s, t.targetPsms[0]))
  if (
    t.caseId === 1 &&
    t.id !== 'task-flux-a01' &&
    t.prompt !== scenarios[0].prompt
  ) {
    const candidates = templateIdFromUsePrompt(t.prompt) ? s.templates : visibleTemplates(s)
    const template = candidates.find(tm => tm.id === t.templateId)
    return addTask(s, usePSMs(s, t.targetPsms, t.prompt, template))
  }
  return launch(s, t.caseId, t.owner, t)
}
function reclaimInstance(s: DemoState, t: Task) {
  if (t.repair?.stage === 'validating-template') {
    const tm = s.templates.find((tm) => tm.id === t.repair!.templateId)
    if (tm?.repairCandidate?.taskId === t.id) delete tm.repairCandidate
    t.repair.stage = 'blocked'
  }
  if (!t.sandbox || t.sandbox.status === 'reclaimed') return
  const id = t.sandbox.id
  const reclaimedAt = new Date().toISOString()
  for (const related of s.tasks) {
    if (related.sandbox?.id !== id) continue
    related.sandbox.status = 'reclaimed'
    if (Object.hasOwn(related.sandbox, 'state')) related.sandbox.state = 'deleted'
    related.sandbox.reclaimedAt = reclaimedAt
    if (related.status === 'running') {
      related.status = 'completed'
      related.result = '实例已回收，执行已结束。尚未完成的业务验证未执行。'
      related.evidence.push(ev('后续业务验证', 'skipped', '运行实例已回收。'))
    }
  }
  t.record.push('实例已回收，任务验证证据已保留。')
}
export const actions = {
  submitBusiness(request: BusinessRequest) {
    return update(s=>submitBusiness(s,request))
  },
  editBusinessInfo(id:string, owner:User, name:string, description:string) {
    return update(s=>editBusinessInfo(s,id,owner,name,description))
  },
  createGroup(input:TemplateInput, description:string, owner:User) {
    return update(s=>{
      if (s.user!==owner) throw Error('当前用户已切换。')
      return createGroup(s,input,description)
    })
  },
  updateEnvironment(id:string,version:number,request:UpdateRequest) {
    return update(s=>updateEnvironment(s,id,version,request))
  },
  finishEnvironment(id:string) {
    return update(s=>{
      const obj=findEnvironment(s,id)
      if (obj?.environment?.job?.owner===s.user) advanceEnvironment(s,obj,true)
    })
  },
  refreshInstanceRecord: reloadDemoSnapshot,
  replayDeliveryRelease(hasProfile: boolean) {
    return update(s => {
      const batch = replayDeliveryScan(s, hasProfile)
      s.user = batch.owner
      return batch.id
    })
  },
  reset() {
    const state = initialize(true)
    publish(state, Date.now() + 1250)
  },
  setUser(user: User) {
    update((s) => {
      s.user = user
      const t = s.tasks.find((t) => t.owner === user)
      if (t) s.activeTaskId = t.id
      else newBlank(s)
    })
  },
  selectTask(id: string) {
    update((s) => {
      const t = byTask(s, id)
      s.user = t.owner
      s.activeTaskId = id
    })
  },
  newTask(initialPrompt?: string) {
    return update(s => {
      const id = newBlank(s)
      if (initialPrompt) byTask(s, id).initialPrompt = initialPrompt
      return id
    })
  },
  startVariant(id: VariantId) {
    return update((s) => startVariant(s, id))
  },
  startCase(id: CaseId) {
    return update((s) =>
      launch(
        s,
        id,
        undefined,
        s.tasks.find((t) => t.id === s.activeTaskId),
      ),
    )
  },
  replay(id: string) {
    return update((s) => replayTask(s, byTask(s, id)))
  },
  fastForward(id: string) {
    update((s) => fast(s, byTask(s, id)))
  },
  reclaim(id: string) {
    update((s) => reclaimInstance(s, byTask(s, id)))
  },
  confirmBatch(id: string) {
    return update((s) =>
      receiveMessage(s, byTask(s, id), '确认范围，提交批量分析。'),
    )
  },
  intervene(id: string, choice: 'wait' | 'authorized' | 'other' | 'mock') {
    const text = {
      wait: '等待授权后继续。',
      authorized: '请复查真实 IAM 的审批进度。',
      other: '先继续其他验证。',
      mock: '我同意改用 Mock 验证。',
    }[choice]
    return update((s) => receiveMessage(s, byTask(s, id), text))
  },
  readNotices(ids?: string[]) {
    update((s) => {
      s.notices.forEach((n) => {
        if (!ids || ids.includes(n.id)) n.read = true
      })
    })
  },
  requestIntakeAccess(psm: string, forConfig = false) {
    return update((s) => applyForIntake(s, psm, stamp(), forConfig))
  },
  reviewIntakeAccess(id: string, decision: 'approved' | 'rejected') {
    update((s) => decideIntake(s, id, decision, stamp()))
  },
  requestUseAccess(psm: string) {
    return update((s) => applyForUse(s, psm, stamp()))
  },
  reviewUseAccess(id: string, decision: 'approved' | 'rejected') {
    update((s) => decideUse(s, id, decision, stamp()))
  },
  startIntakeBatch(
    selectedPsms: string[],
    reusedPsms: string[],
    submissionKey: string,
    owner?: User,
  ) {
    return update((s) => {
      if (owner && s.user !== owner) throw Error('当前身份已切换，请重新选择服务。')
      if (!submissionKey.trim()) throw Error('接入任务缺少提交标识。')
      const previous = s.batches.find(
        (b) => b.owner === s.user && b.intakeKey === submissionKey,
      )
      if (previous) return previous.id
      const requested = allPsms(selectedPsms).map((psm) =>
        classifyIntake(s, psm),
      )
      const analyze = requested.filter(isIntakeSelectable).map((c) => c.psm)
      if (!analyze.length) throw Error('当前没有可以提交分析的服务，请重新核对选择。')
      if (owner && analyze.length !== new Set(selectedPsms.map(p => p.trim())).size)
        throw Error('所选服务的状态已变化，请重新核对后提交。')
      const reuse = allPsms(reusedPsms).filter((p) => classifyIntake(s, p).kind === 'reuse')
      return formBatch(
        s,
        [...reuse, ...analyze],
        s.user,
        'create',
        undefined,
        submissionKey,
        requested.filter((c) => c.kind === 'failed').map((c) => c.psm),
      ).id
    })
  },
  startBatch(psms: string[]) {
    return update((s) => {
      const candidates = [...new Set(psms)].map((p) => classifyIntake(s, p))
      const allowed = candidates.filter(
        (c) =>
          c.kind === 'analyze' ||
          c.kind === 'reuse' ||
          // The older TCC demo starts an explicitly scoped permission workflow per batch.
          (c.kind === 'failed' && requiresTccRead(c.psm)),
      )
      if (allowed.length === 0) {
        if (
          candidates.length === 1 &&
          candidates[0].kind === 'processing' &&
          candidates[0].batchId
        )
          return candidates[0].batchId
        throw Error(
          '没有可提交的业务服务。请检查目录及接入状态。',
        )
      }
      const valid = allowed.map((c) => c.psm)
      const key = valid.some(requiresTccRead)
        ? undefined
        : 'direct-' + (s.sequence + 1)
      return formBatch(s, valid, s.user, 'create', undefined, key).id
    })
  },
  requestIamPermission(taskId: string, instanceId: string) {
    return update((s) => requestIam(s, byTask(s, taskId), instanceId).id)
  },
  reviewIamPermission(id: string, decision: 'approved' | 'rejected') {
    update((s) => reviewIam(s, id, decision))
  },
  requestBatchPermission(batchId: string, psm: string) {
    return update((s) => requestPermission(s, batchId, psm).id)
  },
  reviewBatchPermission(id: string, decision: 'approved' | 'rejected') {
    update((s) => reviewPermission(s, id, decision))
  },
  authorizeBatch(id: string, p: string) {
    update((s) => {
      const b = s.batches.find((b) => b.id === id && b.owner === s.user)
      const request = b && scopedRequest(s, b, p)
      if (!request) throw Error('请先提交该服务的权限申请。')
      reviewPermission(s, request.id, 'approved')
    })
  },
  retryFailedIntake(psm: string) {
    return update((s) => {
      const c = classifyIntake(s, psm)
      if (c.kind === 'processing' && c.batchId) return c.batchId
      if (c.kind !== 'failed') throw Error('该服务目前没有可重试的失败接入项。')
      const origin = s.batches.find(
        (b) => b.id === c.batchId && b.owner === s.user,
      )
      const item = origin?.items.find(
        (i) => i.psm === psm && i.status === 'failed',
      )
      if (origin && item) {
        if (
          !tccBlocked(item) ||
          scopedRequest(s, origin, psm)?.status === 'approved'
        )
          retryItem(s, origin, item)
        return origin.id
      }
      return formBatch(s, [psm], s.user, 'create', undefined, 'retry-' + (s.sequence + 1), [psm]).id
    })
  },
  retryBatch(id: string, p: string) {
    update((s) => {
      const b = s.batches.find((b) => b.id === id && b.owner === s.user)
      const it = b?.items.find((i) => i.psm === p)
      if (b && it?.status === 'failed') retryItem(s, b, it)
    })
  },
  refreshAsset(p: string) {
    return update((s) => {
      const current = s.assets.find((a) => a.psm === p)
      if (!current) throw Error('资产不存在。')
      if (!hasAnalysisAccess(s, p))
        throw Error('当前账号无权维护该服务的配置。')
      if (activeJob(current.analysis) && current.analysis?.batchId)
        return current.analysis.batchId
      return formBatch(s, [p], s.user, 'refresh').id
    })
  },
  fastForwardBatch(id: string) {
    update((s) => {
      const b = s.batches.find((b) => b.id === id)
      if (b)
        for (
          let i = 0;
          i < Math.max(60, 25 * b.items.length) && b.status === 'running';
          i++
        ) {
          for (const job of s.batches)
            if (
              job.id === id ||
              b.items.some((it) => it.linkedBatchId === job.id)
            )
              batchTick(s, job)
        }
    })
  },
  fastForwardJob(type: 'asset' | 'template', id: string) {
    update((s) => {
      if (type === 'asset') {
        const a = s.assets.find((a) => a.psm === id),
          b = s.batches.find((b) => b.id === a?.analysis?.batchId)
        if (b)
          for (let i = 0; i < 40 && activeJob(a?.analysis); i++) batchTick(s, b)
      }
    })
  },
  modifyAsset(p: string) {
    return update((s) => {
      if (!hasAnalysisAccess(s, p))
        throw Error('当前账号无权维护该服务的配置。')
      if (lacksTcc(s, p)) return addTask(s, refreshTask(s, p))
      if (!s.assets.some((a) => a.psm === p)) throw Error('资产不存在。')
      const t = entry(s, 9, { owner: s.user, psms: [p] })
      t.title = '调整 ' + p.split('.').at(-1) + ' 启动检查'
      t.prompt =
        '将 ' + p + ' 的基础健康检查超时调整为 3500ms，试运行后保存资产。'
      t.branch = 'modify-asset'
      prepareAssetTask(s, t, true)
      return addTask(s, t)
    })
  },
  useAsset(p: string) {
    return update((s) =>
      addTask(s, usePSMs(s, [p], '使用 ' + p + ' 准备独立验证环境。')),
    )
  },
  useTemplate(id: string) {
    return update((s) => {
      const t = visibleTemplates(s).find((t) => t.id === id)
      if (!t) throw Error('当前身份无法使用此模板。')
      if (!isSavedTemplate(t)) throw Error('尚无可用的模板定义。')
      return addTask(
        s,
        usePSMs(
          s,
          t.refs.map((r) => r.psm),
          '使用模板 ' + id + ' 准备验证环境。',
          t,
        ),
      )
    })
  },
  startTemplateFix(d: TemplateDraft) {
    return update(s => addTask(s, draftTask(s, d)))
  },
  queueTemplate(d: TemplateDraft) {
    return update((s) =>
      addTask(
        s,
        definitionTask(s, {
          ...defaultDefinition(s, d.visibility, d.id, d.psms),
          name: d.name,
        }),
      ),
    )
  },
  createBitsTemplate(input: TemplateInput, owner?: User) {
    return update(s => {
      if (owner && s.user !== owner) throw Error('当前身份已切换，请重新创建模板。')
      const definition = templateFromInput(s, input)
      const resolution = reviewTemplateServices(s, definition, s.user)
      if (!resolution.ok) {
        const existing = s.templates.find(item => item.id === resolution.duplicateTemplateId)
        if (existing) throw new TemplateConflict('configuration', existing.id, existing.name, resolution.reason)
        throw Error(resolution.reason)
      }
      const template = savedTemplateRecord(definition, s.user, resolution.versions)
      recordAssetActivity(template, '保存模板定义', s.user)
      s.templates.unshift(template)
      return template.id
    })
  },
  // Save and enqueue independently. A failed analysis leaves the definition
  // intact, and a launch can join a running job or prepare missing assets.
  preanalyzeBitsTemplate(id: string, owner: User) {
    return update(s => {
      if (owner !== s.user) return 0
      const template = s.templates.find(t => t.id === id && t.owner === owner)
      if (!template?.definition) return 0
      const key = bitsIntakePrefix + 'template:' + id
      if (s.batches.some(b => b.intakeKey === key && b.owner === owner)) return 0
      const candidates = template.definition.refs
        .filter(canPreanalyze)
        .map(ref => classifyIntake(s, ref.psm))
        .filter(isIntakeSelectable)
      if (!candidates.length) return 0
      const retry = candidates.filter(c => c.kind === 'failed').map(c => c.psm)
      const psms = candidates.map(c => c.psm)
      return formBatch(s, psms, owner, 'create', undefined, key, retry, 'scan').items.length
    })
  },
  saveTemplate(d: TemplateDraft) {
    return update((s) =>
      addTask(
        s,
        definitionTask(s, {
          ...defaultDefinition(s, d.visibility, d.id, d.psms),
          name: d.name,
        }),
      ),
    )
  },
  queueTemplateUpdate(id: string, draft?: TemplateDraft) {
    return update(s => draft ? addTask(s, draftTask(s, draft)) : openTemplateMaintenance(s,id))
  },
  retryTemplate(id: string) {
    return update(s => openTemplateMaintenance(s,id))
  },
  repairTemplate(id: string) {
    return update(s => openTemplateMaintenance(s,id))
  },
  setVisibility(id: string, v: Visibility) {
    update((s) => {
      const t = s.templates.find((t) => t.id === id && t.owner === s.user)
      if (!t) throw Error('仅模板创建者可以修改可见范围。')
      if (t.visibility === v) return
      if (t.definition && v === 'Public' && s.user !== '业务 POC')
        throw Error('公开模板需要由业务 POC 确认。')
      t.visibility = v
      if (t.definition) t.definition.visibility = v
      if (t.analysis?.draft) t.analysis.draft.visibility = v
      recordAssetActivity(
        t,
        '将可见范围改为「' + templateVisibilityLabel(v) + '」。',
        s.user,
      )
    })
  },
  modifyTemplate(id: string) {
    return update(s => openTemplateMaintenance(s,id))
  },
  createAgentTemplate(id: string, v: Visibility = 'Public') {
    return update((s) =>
      receiveMessage(
        s,
        byTask(s, id),
        '把 Gateway、Delivery 和 Lark Proxy 保存成 Flux 日常研发环境，可见范围为「' +
          templateVisibilityLabel(v) + '」。',
      ),
    )
  },
  send(id: string, raw: string) {
    return update((s) => receiveMessage(s, byTask(s, id), raw.trim()))
  },
}
function finalizeChatChanges(s: DemoState) {
  for (const t of s.tasks) {
    if (t.coldStart) continueAfterAnalysis(s, t)
    updateAnalysisNotice(s, t)
    const sb = t.sandbox
    if (!sb?.templateRef) continue
    const u = s.templates
      .find((v) => v.id === sb.templateRef!.id)
      ?.usages?.find((v) => v.sandboxId === sb.id)
    if (u) {
      u.status = sb.status
      if (t.evidence.length) u.evidence = structuredClone(currentEvidence(t, s))
    }
  }
  syncTurns(s)
  syncIamVerification(s)
  for (const original of [...s.tasks]) {
    let t = original
    while (t.status !== 'running' && t.queue?.length) {
      const next = t.queue.shift()!
      const active = s.activeTaskId,
        viewer = s.user
      try {
        s.user = t.owner
        executeTurn(s, t, next.text, next.turnId)
      } finally {
        s.user = viewer
        s.activeTaskId = active
      }
      t = byTask(s, t.id)
    }
    startAnalysis(s, t, psms => {
      const retry = psms.filter(psm => s.assets.some(a => a.psm === psm && a.status === 'failed'))
      // The Router integration scenario already includes its bootstrap configuration.
      const key = t.caseId === 6 ? undefined : 'agent-' + (t.runId ?? t.id)
      return formBatch(s, psms, t.owner, 'create', undefined, key, retry)
    })
  }
}
const confirmsBatch = (q: string) =>
  positive(q, /确认范围|提交(?:批量|接入)|开始(?:批量|接入)/)
function batchSource(t: Task, batch: Batch, text: string): Task {
  return {
    ...t,
    caseId: 3,
    branch: undefined,
    variant: undefined,
    batchId: batch.id,
    templateId: undefined,
    draft: undefined,
    status: 'completed',
    targetPsms: batch.items.map((i) => i.psm),
    result: text,
  }
}
function batchThreadContext(t: Task, s: DemoState, q: string) {
  const id = t.batchId ?? t.lastBatchId
  const batch = s.batches.find((b) => b.id === id && b.owner === t.owner)
  if (
    !batch ||
    (!confirmsBatch(q) &&
      !/哪些.*(?:PSM|服务).*(?:接入|完成)|接入.*(?:结果|进度)|(?:为什么|哪些|哪项).*(?:失败|未完成|没完成)/.test(
        q,
      ))
  )
    return
  const done = batch.items.filter((i) =>
    ['saved', 'reused', 'failed'].includes(i.status),
  ).length
  const ahead = batch.items.filter(
    (i) => !['saved', 'reused'].includes(i.status),
  )
  let text = confirmsBatch(q)
    ? '批量分析 ' +
      batch.id +
      ' 已提交。' +
      (batch.status === 'running'
        ? '当前已处理 ' + done + '/' + batch.items.length + ' 项。'
        : batchResult(s, batch))
    : ahead.length
      ? '尚有 ' +
        ahead.length +
        ' 个服务未完成接入。\n\n' +
        ahead
          .filter(i => !tccBlocked(i))
          .map((i) => '- `' + i.psm + '` · ' + (i.reason ?? '后台处理中'))
          .join('\n')
      : '全部 ' + batch.items.length + ' 个服务已完成接入。'
  const help = permissionHelp(s, batch)
  if (help && !text.includes(help)) text += '\n\n' + help
  return {
    text,
    source: batchSource(t, batch, text),
    paths: ['reports/psm-onboarding.md'],
    links: [
      { label: '在 Bits 查看本次接入', path: 'records/' + batch.id },
      ...permissionLinks(s, batch),
    ],
  }
}
function iamConversation(t: Task, s: DemoState, raw: string, turnId: string) {
  const q = raw.split('\n\n上下文 · ')[0]
  if (/^复测已授权的\s*IAM\s*调用路径[。.]?$/i.test(q.trim())) return
  const requestId = /\bIAM-\d+\b/i.exec(q)?.[0]?.toUpperCase()
  const r =
    requestId &&
    s.iamRequests?.find((r) => r.id === requestId && r.owner === s.user)
  const simple = (
    text: string,
    links: { label: string; path: string }[] = [],
    paths: string[] = [],
  ) => ({ text, source: t, paths, links })
  if (requestId && !r) return simple('当前身份没有这条 IAM 权限申请。')
  if (
    r &&
    (r.taskId !== t.id ||
      r.instanceId !== t.sandbox?.id ||
      iamForTask(t, s)?.id !== r.id)
  ) {
    return simple(iamReceipt(r), [
      {
        label: '在 Bits 查看原实例的权限申请',
        path: iamPermissionPath(r.taskId, r.instanceId),
      },
    ])
  }
  if (t.caseId !== 7 || !t.sandbox || /TCC|batch-|\.audit/i.test(q)) return
  if (!requestId && !/申请|审批|授权|权限/.test(q)) return
  const current = iamForTask(t, s)
  if (!current && !iamPermissionEligible(t, t.sandbox.id)) return
  const applyAction =
    /(?:代(?:我|为我|为)?申请|(?:帮(?:我|忙)|替我|给我|为我|请你|麻烦你).{0,14}申请|重新申请|再次申请|重新提交.{0,8}申请|(?:提交|发起|办理).{0,8}申请|^(?:请|我要|我想|直接|那就)?申请(?:.{0,25}(?:IAM|权限)|一下|[。！!]?$))/i
  const apply =
    positive(q, applyAction) &&
    !(q.match(/[^，。！？,!?；;\n]+/g) ?? []).some(
      (clause) =>
        applyAction.test(clause) &&
        /别|不要|不用|无需|先不|暂不|请勿|不必|不(?:代|帮|替|为|再).{0,16}申请|查询|查看|进度/.test(
          clause,
        ),
    )
  if (
    !apply &&
    positive(
      q,
      /(?:同意|改用|改为|切换到).{0,10}mock|(?:继续|执行|运行).{0,8}(?:其他|其余).{0,4}验证/i,
    )
  )
    return
  if (
    apply &&
    (iamPermissionEligible(t, t.sandbox.id) ||
      (current && current.status !== 'rejected'))
  ) {
    requestIam(s, t, t.sandbox.id, turnId)
  } else if (positive(q, /等待授权/) && t.status === 'blocked') {
    t.status = 'waiting'
  }
  return simple(iamHelp(t, s), iamLinks(t, s), ['reports/environment.md'])
}
function permissionConversation(
  t: Task,
  s: DemoState,
  raw: string,
  turnId: string,
) {
  const q = raw.split('\n\n上下文 · ')[0]
  const namedRequest = /\bTCC-\d+\b/i.exec(q)?.[0]?.toUpperCase()
  if (
    !namedRequest &&
    (!/申请|审批|权限|授权/.test(q) || /真实\s*IAM|iam\.authorize/i.test(q))
  )
    return
  if (t.caseId === 7 && !/TCC|batch-|\.audit/i.test(q) && !namedRequest) return
  const namedBatch = /\bbatch-[a-z0-9-]+/i.exec(q)?.[0]
  const request =
    namedRequest &&
    s.permissionRequests?.find(
      (r) => r.id === namedRequest && r.owner === s.user,
    )
  const inaccessible = {
    text: '当前身份没有对应批次或权限申请的访问记录。',
    source: t,
    paths: [] as string[],
    links: [] as { label: string; path: string }[],
  }
  if (namedRequest && !request) return inaccessible
  const batchId =
    namedBatch ??
    (request ? request.batchId : undefined) ??
    t.batchId ??
    t.lastBatchId
  const b = s.batches.find((b) => b.id === batchId && b.owner === s.user)
  if (!b) return namedBatch ? inaccessible : undefined
  if (request && request.batchId !== b.id) return inaccessible
  const candidates = b.items.filter(
    (it) => tccBlocked(it) || scopedRequest(s, b, it.psm),
  )
  if (!candidates.length) return
  const psms = [
    ...new Set(q.match(/\b[a-z][a-z0-9_]*(?:\.[a-z][a-z0-9_]*){2,}\b/gi) ?? []),
  ]
  const psm = psms.length === 1 ? psms[0] : request ? request.psm : undefined
  const target = psm
    ? candidates.find((it) => it.psm === psm)
    : candidates.length === 1
      ? candidates[0]
      : undefined
  let text: string
  let links = permissionLinks(s, b)
  if (!target || psms.length > 1) {
    text =
      '请指定这一次要处理的服务。当前批次可查看的 TCC 申请范围为 ' +
      candidates.map((it) => it.psm).join('、') +
      '。'
  } else {
    const apply = positive(
      q,
      /代(?:我|为我|为)?申请|帮(?:我|忙).{0,14}申请|替我.{0,8}申请|重新申请|再次申请|重新提交.{0,8}申请|(?:提交|发起).{0,8}申请|^申请.{0,25}(?:TCC|读取权限)/i,
    )
    const wantsSubmit =
      apply &&
      !/不要|先别|请勿|暂不|不必|不用|无需|先不|暂时别|不想|拒绝|查询|查看|进度|怎么|如何|是否|是不是|可不可以|能不能|不要重复/.test(
        q,
      )
    const r = wantsSubmit
      ? requestPermission(s, b.id, target.psm, { taskId: t.id, turnId })
      : scopedRequest(s, b, target.psm)
    text = r
      ? applicationReceipt(r)
      : permissionHelp(s, { ...b, items: [target] })
    links = [
      {
        label: r ? '在 Bits 查看权限申请' : '在 Bits 自行申请 TCC 读取权限',
        path: permissionPath(b.id, target.psm),
      },
    ]
  }
  return { text, source: batchSource(t, b, text), paths: [] as string[], links }
}
function recordObservation(t: Task, observation: Evidence) {
  t.evidence = t.evidence.filter((entry) => entry.name !== observation.name)
  t.evidence.push(observation)
  t.record.push(observation.name + ' · ' + observation.detail)
  if (t.sandbox?.status === 'running')
    t.sandbox.observedAt = new Date().toISOString()
}
function receiveMessage(s: DemoState, t: Task, message: string) {
  const q = withoutSkillInstall(message.replaceAll('\r\n', '\n'))
  if (t.owner !== s.user && (t.pendingPsmChange || /^确认发布/.test(q) || parsePsmDetailPrompt(q))) throw Error('请在当前身份的会话中使用或维护 PSM。')
  const plain = q.split('\n\n上下文 · ')[0].trim()
  const versionedRequest = readVersionedSkillPrompt(plain)
  if (t.owner !== s.user && versionedRequest) throw Error('请在当前身份自己的会话中使用 Sandbox Skill。')
  if (t.owner !== s.user && isInstancePrompt(q)) throw Error('请在当前身份的会话中操作实例。')
  if (!q) return t.id
  delete t.initialPrompt
  if (t.owner !== s.user && (t.definitionRequest || /模板|template/i.test(q)))
    throw Error('请在当前身份自己的会话中审阅和确认模板。')
  if (t.owner !== s.user && /TCC|IAM-|审批|权限|授权|申请/i.test(q))
    throw Error('请在当前身份的会话中办理权限申请。')
  s.user = t.owner
  s.activeTaskId = t.id
  initializeTurns(t, s)
  const resume = t.liveTurn
  if (resume) sealResponse(t, s, t.status !== 'running')
  const user = appendText(t, s, 'user', message)
  if (t.coldStart && t.status === 'blocked' && plain === retryAnalysis) {
    executeTurn(s, t, t.prompt, user.id)
    return t.id
  }
  if (versionedRequest && t.status !== 'running') {
    executeTurn(s, t, q, user.id)
    return t.id
  }
  const api = !versionedRequest && repairApiReply(t, q, positive)
  if (api) {
    appendText(t, s, 'assistant', api, ['reports/environment.md'], user.id)
    t.messages.push(
      { role: 'user', text: q },
      { role: 'assistant', text: api, files: ['reports/environment.md'] },
    )
    t.chatCursor = t.messages.length
    if (resume && t.status === 'running') beginResponse(t, resume.replyTo)
    return t.id
  }
  const command = readTemplateCommand(plain)
  const problem = command && 'error' in command ? command.error : undefined
  if (problem && t.definitionRequest?.stage === 'review') {
    t.definitionRequest.stage = 'blocked'
    t.definitionRequest.message = t.result = problem
    t.status = 'blocked'
  }
  const batch = versionedRequest ? undefined :
    (problem
      ? { text: problem, paths: [], links: [], source: t }
      : undefined) ??
    analysisReply(s, t, plain) ??
    publishCheckedBaseline(s, t, plain) ??
    instanceDetailReply(t, s, plain) ??
    templateDetailReply(s, t, plain) ??
    definitionDialogue(s, t, plain) ??
    teamSkillReply(t, s, plain, isDailyStarter(q.trim())) ??
    iamConversation(t, s, q, user.id) ??
    permissionConversation(t, s, q, user.id) ??
    batchThreadContext(t, s, q)
  if (batch) {
    const reply = appendText(
      t,
      s,
      'assistant',
      batch.text,
      batch.paths,
      user.id,
      batch.source,
    )
    reply.links = batch.links
    t.messages.push(
      { role: 'user', text: q },
      { role: 'assistant', text: batch.text, files: reply.paths },
    )
    t.chatCursor = t.messages.length
    if (resume && t.status === 'running') beginResponse(t, resume.replyTo)
    return t.id
  }
  if (t.status === 'running') {
    const read = versionedRequest ? undefined : artifactAnswer(t, s, q)
    if (read?.evidence) recordObservation(t, read.evidence)
    const progress = /进度|还要多久|执行到哪|现在.*状态|当前.*状态/.test(q)
    let response = read?.text
    if (!response && progress)
      response =
        '当前正在' +
        (t.steps[t.progress]?.title ?? '汇总执行记录') +
        '，已完成 ' +
        t.progress +
        '/' +
        t.steps.length +
        ' 项操作。'
    if (!response) {
      ;(t.queue ??= []).push({ text: q, turnId: user.id })
      response = '已收到，当前执行结束后我会继续处理这条消息。'
    }
    appendText(t, s, 'assistant', response, read?.files, user.id)
    t.messages.push(
      { role: 'user', text: q },
      { role: 'assistant', text: response },
    )
    t.chatCursor = t.messages.length
    if (!t.coldStart) beginResponse(t, resume?.replyTo)
  } else executeTurn(s, t, q, user.id)
  return t.id
}
function handleSkillEntry(
  s: DemoState,
  t: Task,
  q: string,
  decision: NonNullable<ReturnType<typeof skillDecision>>,
): string {
  const respond = (message: string, files: string[] = []) => {
    t.messages.push(
      { role: 'user', text: q },
      { role: 'assistant', text: message, files },
    )
    if (!t.prompt && t.skillIntake)
      t.title =
        t.skillIntake.mode === 'first' ? '首次接入 Sandbox' : '日常研发验证'
    return t.id
  }
  if (decision.kind === 'reply') return respond(decision.text, decision.files)
  if (decision.kind === 'delegate') return sendMessage(s, t, decision.command)
  if (decision.kind === 'intake') {
    const next = entry(s, 3, { owner: t.owner, psms: decision.psms, prompt: q })
    const source = decision.tree ? 'Flux 服务树' : '你提供的 PSM 清单'
    next.title = '确认团队接入范围'
    next.intro =
      '我会先核对' + source + '，列出可复用和待分析的服务，等你确认后再提交。'
    next.intakeReusePsms = decision.psms.filter((p) => ok(s, p))
    next.steps[0] = step(
      '核对接入范围',
      '逐项检查已有基础资产，待你确认后再提交。',
      tool('读取候选服务', '0.8s', source, decision.psms.join('\n')),
    )
    next.steps[1].tools[0].input = decision.psms.join('\n')
    return addTask(s, next)
  }
  if (decision.kind === 'check') {
    if (decision.goal === 'readiness') {
      const sb = t.sandbox!
      const detail = lifecycle(sb)
      recordObservation(
        t,
        ev(
          '服务健康探针',
          sb.readiness === 'ready'
            ? 'passed'
            : sb.readiness === 'not-ready'
              ? 'failed'
              : 'skipped',
          detail,
        ),
      )
      return respond(detail, ['reports/environment.md'])
    }
    if (decision.goal === 'retry') {
      const sb = t.sandbox!
      if (sb.readiness !== 'ready' || sb.status !== 'running')
        return respond('原实例尚不能接收保存请求。请先核对服务的就绪状态。')
      if (sb.saveValidation && sb.services.find(v => v.psm === D)?.code === fixedBuild) {
        verifySave(t)
        return respond(saveResultText(t), ['reports/environment.md'])
      }
      const next = entry(s,4,{owner:t.owner, psms:sb.services.map(v => v.psm), prompt:q})
      next.sandbox = structuredClone(sb)
      next.templateId = t.templateId
      next.templateSnapshot = t.templateSnapshot
      next.intro = '我会在泳道 `' + sb.lane + '` 复现超时，修复后用同一笔待保存数据复验。'
      return addTask(s,next)
    }
    const command = saveCheckPrompt
    if (t.repair) {
      const verified = repairApiReply(t, command, positive)
      if (verified) return respond(verified, ['reports/environment.md'])
    }
    const observed = testAnswer(t, command, s)
    if (observed?.evidence) recordObservation(t, observed.evidence)
    return respond(
      observed?.text ?? '当前实例缺少这项检查所需的材料，尚未取得验证结果。',
      observed?.files,
    )
  }
  const blocked = decision.psms.find(p => psmUseAccess(s,p).action === 'permission')
  if (blocked)
    return addTask(s, usePSMs(s, decision.psms, q, decision.template))
  if (decision.goal === 'retry') {
    if (decision.psms.some(p => !fluxServices.includes(p)) || (decision.template && ![G,D].every(p => decision.psms.includes(p))))
      return respond('这次保存验证需要 Gateway 和 Delivery。请提供包含这两个服务的模板或直接指定服务。')
    return addTask(s, saveVerificationTask(s, [...new Set([...decision.psms, G, D])], q, decision.template))
  }
  const next = usePSMs(s, decision.psms, q, decision.template)
  if (decision.goal === 'save' && next.status === 'running') {
    next.skillCheck = 'save'
    next.title = '验证正常保存'
    next.intro =
      '我会先核对引用资产、实际运行版本和服务就绪状态，再从 Gateway 发送一次保存请求，按同一业务键回读 Delivery 的记录。'
    next.steps.push(
      step(
        '验证正常保存',
        '核对同一请求的接口响应和写入记录。',
        tool(
          '调用 Gateway 并回读 Delivery',
          '1.2s',
          'POST /v1/agents/save',
          'HTTP 200 · saved=true · 同一业务键回读 1 条记录',
        ),
      ),
    )
  }
  return addTask(s, next)
}
function pinnedPsmTask(s: DemoState, owner: User, psm: string, version: string) {
  if (version === 'latest' && !ok(s, psm) && isBusinessPsm(psm))
    return usePSMs(s, [psm], psmUsePrompt(psm))
  const next = entry(s, 1, { owner, psms: [psm], prompt: psmUsePrompt(psm, version) })
  next.pinnedPsm = { psm, version }
  next.title = '使用 ' + psm + (version === 'latest' ? '' : ' · ' + version)
  const resolved = pinnedBaseline(s, owner, psm, version)
  if (!resolved.snapshot) {
    next.status = 'blocked'
    next.steps = []
    next.result = next.intro = '没有创建 Sandbox。' + resolved.error
  } else {
    const config = version === 'latest' ? '当前可用配置' : version
    next.intro = '我会按' + config + '准备 ' + psm + '，并检查服务是否就绪。'
    next.steps = [step('创建实例', '加载服务需要的资源及材料。', tool('读取环境配置', '0.6s', psm, resolved.snapshot.version))]
    next.result = ''
  }
  return next
}
function psmDetailDialogue(s: DemoState, t: Task, q: string) {
  const cmd = parsePsmDetailPrompt(q)
  const psm = cmd?.psm ?? t.pendingPsmChange
  if (!psm) return
  const respond = (text: string) => {
    t.messages.push({ role: 'user', text: q }, { role: 'assistant', text })
    return t.id
  }
  if (cmd?.kind === 'verify') {
    delete t.pendingPsmChange
    const next = usePSMs(s, [psm], q)
    if (next.status === 'running')
      next.intro = `我会在沙箱里启动 ${psm}，验证当前分支的改动。请告诉我要测试的接口、输入和预期结果。`
    return addTask(s, next)
  }
  if (cmd?.kind === 'use') {
    delete t.pendingPsmChange
    return addTask(s, pinnedPsmTask(s, t.owner, psm, cmd.version))
  }
  const asset = s.assets.find(a => a.psm === psm)
  if (!canMaintainPsm(asset, t.owner) || psmUseAccess({ ...s, user: t.owner }, psm).action === 'permission') {
    delete t.pendingPsmChange
    return respond('当前身份没有 ' + psm + ' 的维护权限。请由资产维护者发起检查或变更。')
  }
  if (cmd?.kind === 'check') {
    delete t.pendingPsmChange
    return addTask(s, refreshTask(s, psm))
  }
  if (cmd?.kind === 'modify') {
    t.pendingPsmChange = psm
    return respond('要把 ' + psm + ' 的哪个配置改成什么值？')
  }
  if (/^(暂不修改|取消修改)[。！]?$/.test(q)) {
    delete t.pendingPsmChange
    return respond('已取消此次资产变更。')
  }
  if (q === changeProbePrompt || /^(?:请)?(?:将|把)?(?:启动|健康)(?:探针|检查)超时(?:设为|改为|调整为)\s*3500\s*(?:ms|毫秒)[。！]?$/i.test(q)) {
    delete t.pendingPsmChange
    const next = entry(s, 9, { owner: t.owner, psms: [psm], prompt: q, branch: 'modify-asset' })
    next.title = '调整 ' + psm + ' 启动探针'
    next.intro = '我会试运行 3500 ms 的探针配置，通过后请你确认是否发布。'
    prepareAssetTask(s, next, true)
    return addTask(s, next)
  }
  if (/配置|超时|探针|毫秒|ms/i.test(q)) return respond('此演示支持将启动探针超时设为 3500 ms。尚未提交变更。')
  delete t.pendingPsmChange
}
function versionedSkillDialogue(s: DemoState, t: Task, text: string) {
  const incoming = readVersionedSkillPrompt(text)
  const pending = t.templateIntent && readVersionedSkillPrompt(t.templateIntent)
  const templateId = /^(?:(?:模板\s*)?ID\s*[:：]?\s*|名为\s*)?([a-z][\w-]*)[。.]?$/i.exec(text)?.[1]
  const request = incoming ?? (templateId && pending ? pending : undefined)
  if (!request) return

  const respond = (answer: string) => {
    t.messages.push({role: 'user', text}, {role: 'assistant', text: answer})
    if (!t.prompt) t.title = request.kind === 'template' ? '创建环境模板' : '按服务版本创建 Sandbox'
    return t.id
  }
  if (incoming) delete t.templateIntent
  if ('error' in request) return respond(request.error!)
  const services = request.refs.map(ref => '- `' + ref.psm + '` · ' + ref.runtimeVersion).join('\n')
  const missing = request.refs.filter(ref => request.kind === 'template'
    ? directoryObject(s, ref.psm)?.kind !== 'service'
    : !s.assets.some(asset => asset.psm === ref.psm))
  if (missing.length) {
    const source = request.kind === 'template' ? '服务目录中的' : '已接入的'
    return respond(services + '\n\n当前工作空间找不到 ' + missing.map(ref => '`' + ref.psm + '`').join('、') + '。请换成' + source + ' PSM，再发送指令。')
  }
  if (request.kind === 'sandbox') {
    const resolved = resolveServicePackages(s, t.owner, request.refs)
    if (!resolved.ok) return respond(services + '\n\n尚未创建 Sandbox。' + resolved.reason)
    const next = usePSMs(s, request.refs.map(ref => ref.psm), text)
    next.branch = 'bits-versioned'
    next.intro = '已核对服务版本，正在准备独立环境。\n\n' + services
    return addTask(s, next)
  }
  if (s.user !== '业务 POC') return respond(services + '\n\n请让团队维护者确认并保存这份环境模板。')
  if (!templateId || !validTemplateId(templateId)) {
    t.templateIntent = incoming ? text : t.templateIntent
    return respond(services + '\n\n这份模板使用哪个模板 ID？请以小写字母开头，例如 `flux_dev`。')
  }
  const prompt = t.templateIntent!
  delete t.templateIntent
  const d = defaultDefinition(s, 'Public', templateId)
  d.refs = request.refs.map(ref => {
    const rule = savedVersionRule(ref.runtimeVersion)
    return { ...ref, version: 'latest', ...(rule && { serviceVersion: { rule } }) }
  })
  return addTask(s, definitionTask(s, d, prompt))
}

function templateUseDialogue(s: DemoState, t: Task, text: string) {
  const group = visibleTemplates(s).find(tm=>text===environmentPrompt(tm.id))
  if (group) return addTask(s,usePSMs(s,members(group),text,group))
  const id = templateIdFromUsePrompt(text)
  if (!id) return
  const template = s.templates.find(tm => tm.id === id && isSavedTemplate(tm))
  if (!template) {
    t.messages.push({ role: 'user', text }, { role: 'assistant', text: `未找到可用的环境模板 ${id}。请核对模板 ID。` })
    return t.id
  }
  const next = usePSMs(s, template.refs.map(ref => ref.psm), text, template)
  if (next.status === 'running' && text === templateDetailUsePrompt(id))
    next.intro = `我会按团队模板 ${id} 指定的服务和版本启动沙箱。请告诉我这次要跑的回归用例和预期结果。`
  return addTask(s, next)
}

function devGroundDialogue(s: DemoState, t: Task, text: string) {
  const reply = (message: string) => {
    t.messages.push({ role: 'user', text }, { role: 'assistant', text: message })
    return t.id
  }
  if (text === firstRunPrompt) {
    if (!t.prompt) t.title = '首次验证 · 保存重试'
    t.pendingFirstRun = true
    return reply(firstRunPlan(s))
  }
  const confirmed = t.pendingFirstRun && (text === confirmFirstRun ||
    /^(可以|好的?|嗯|行|跑一下|开始|确认|执行|开始验证|验证一下)([，, ]*(跑一下|开始验证|开始吧|执行吧))?[。！!]*$/.test(text))
  if (t.pendingFirstRun && /^(取消|暂时?不|不用|先不|不要)/.test(text)) {
    delete t.pendingFirstRun
    return reply('已暂停，尚未创建实例或修改代码。')
  }
  if (confirmed || matchesExample(text, retryExample)) {
    delete t.pendingFirstRun
    const check = saveVerificationTask(s, [G, D], exampleCommand(retryExample), undefined, 'inspect-save')
    if (check.status === 'blocked') return addTask(s, check)
    check.title = '验证保存重试'
    check.intro = '我会先模拟 IAM 超时，再恢复鉴权，核对同一笔请求的写入次数，并用另一笔正常请求做对照。'
    check.steps[2].title = '验证保存重试'
    check.steps[2].detail = '依次检查鉴权超时、恢复后重试和正常保存，按业务键回读写入记录。'
    return addTask(s, check)
  }
  if (matchesExample(text, routingExample)) {
    delete t.pendingFirstRun
    // Use the real workspace's availability and permissions. Curated replays seed
    // shared assets, which would overwrite an in-flight preheat from Bits.
    const next = usePSMs(s, [G, D], text)
    if (next.status === 'blocked') return addTask(s, next)
    const jobs = next.steps.filter(step => step.tools.some(tool => tool.name === '保存 PSM 环境资产'))
    setupRepairTask(next, 'manual')
    next.steps.unshift(...jobs)
    next.branch = 'inspect-route'
    next.intro = '我会在独立实例复现这次保存，对照 Gateway 响应、Delivery 调用和数据库回读，先定位原因。'
    next.prompt = text
    return addTask(s, next)
  }
  if (t.branch === 'inspect-save' && (text === repairFirstRun || /^(请|帮我)?(修一下|修复|修好)(再(跑一遍|验证|复验))?[。！!]*$/.test(text))) {
    if (t.sandbox?.status !== 'running' || !t.firstEvidence?.some(e => e.status === 'failed'))
      return reply('没有可复验的原实例或失败记录，请先重新验证。')
    const next = entry(s, 5, { owner: t.owner, prompt: text, psms: t.targetPsms })
    next.sandbox = structuredClone(t.sandbox)
    next.firstEvidence = structuredClone(t.firstEvidence)
    next.evidence = structuredClone(t.firstEvidence)
    next.title = '修复并复验保存重试'
    next.intro = '我会在原实例更新 Delivery，用新的待保存数据重复三组检查。团队配置保持不变。'
    return addTask(s, next)
  }
}

function executeTurn(s: DemoState, t: Task, q: string, replyTo: string) {
  const beforeStatus = t.status,
    previousStep = t.progress,
    beforeMessages = t.messages.length
  const oldBatch = t.batchId ?? t.lastBatchId,
    chatTitle = t.title
  const plain = q.split('\n\n上下文 · ')[0].trim()
  const bitsAction = devGroundDialogue(s, t, plain) ?? versionedSkillDialogue(s, t, plain) ?? templateUseDialogue(s, t, plain) ??
    (isTemplateCreateExample(plain) ? proposalFromChat(s, t, plain) : undefined)
  const detailAction = bitsAction ?? psmDetailDialogue(s, t, q)
  const proposal = parseTemplateDefinition(q)
  const decision = proposal || detailAction ? undefined : skillDecision(t, s, q)
  const id = detailAction ?? (proposal ? addTask(s, definitionTask(s, proposal, q))
    : decision ? handleSkillEntry(s, t, q, decision) : sendMessage(s, t, q))
  if (beforeStatus === 'waiting' && t.caseId === 3 && t.batchId) {
    const submitted = s.batches.find(
      (b) => b.id === t.batchId && b.owner === t.owner,
    )
    if (submitted && !submitted.confirmationTurnId) {
      submitted.taskId = t.id
      submitted.confirmationTurnId = replyTo
    }
  }
  let current = t
  if (id !== t.id) {
    const child = byTask(s, id)
    current = {
      ...child,
      id: t.id,
      runId: child.id,
      priorSandboxes:
        t.sandbox && t.sandbox.id !== child.sandbox?.id
          ? [
              ...(t.priorSandboxes ?? []),
              {
                ...structuredClone(t.sandbox),
                observedChecks: structuredClone(currentEvidence(t, s)),
              },
            ]
          : t.priorSandboxes,
      runTitle: child.title,
      title: t.prompt ? chatTitle : child.title,
      turns: t.turns,
      turnNext: t.turnNext,
      queue: t.queue,
      sourceTaskId: t.sourceTaskId,
      parallelGroup: t.parallelGroup ?? child.parallelGroup,
      demoKey: t.demoKey,
      lastBatchId: oldBatch,
      intakeReusePsms: t.intakeReusePsms ?? child.intakeReusePsms,
      chatCursor: 0,
    }
    s.tasks = s.tasks
      .filter((x) => x.id !== id)
      .map((x) => (x.id === t.id ? current : x))
    if (!s.tasks.some((x) => x.id === t.id)) s.tasks.unshift(current)
    for (const tm of s.templates)
      if (tm.analysis?.taskId === id) tm.analysis.taskId = t.id
    s.activeTaskId = t.id
  }
  const fresh =
    id !== t.id || (beforeStatus === 'idle' && current.status !== 'idle')
  const messages = (
    fresh ? current.messages : current.messages.slice(beforeMessages)
  ).filter((m) => m.role === 'assistant')
  if (current.status === 'running') {
    const ack =
      !fresh && current.caseId === 3 && current.batchId
        ? '已确认接入范围，后台分析任务为 `' + current.batchId + '`。'
        : ''
    beginResponse(
      current,
      replyTo,
      fresh ? 0 : previousStep,
      fresh ? current.intro : ack,
      current.messages.length,
    )
  } else if (fresh) {
    beginResponse(current, replyTo, 0, current.intro, 0)
    sealResponse(current, s, true)
  } else if (messages.length) {
    for (const m of messages)
      appendText(current, s, 'assistant', m.text, m.files ?? [], replyTo)
  } else
    appendText(
      current,
      s,
      'assistant',
      current.result || '已记录本次操作。',
      [],
      replyTo,
    )
  current.chatCursor = current.messages.length
}
function identify(message: string): CaseId | undefined {
  if (/批量|服务树|团队接入/.test(message)) return 3
  if (/刷新|检查.{0,100}更新|更新.*基础配置|(?:更新|检查).{0,8}(?:公共|共享)基准/.test(message)) return 9
  if (/并行|多个任务|三个任务/.test(message)) return 8
  if (/真实\s*IAM|IAM(?:\s*的)?\s*真实/i.test(message)) return 7
  if (/(?:新增|增加|加上|加一个|还需要).{0,15}(?:Router|路由服务)|Router.{0,18}(?:加进|加入|拉起|一起联调)|路由冲突/i.test(message)) return 6
  if (/复验|定位.*失败|排查.*重试/.test(message)) return 5
  if (/重试|保存失败/.test(message)) return 4
  if (/缓存|redis/i.test(message)) return 2
  if (/准备.*环境|验证环境|拉起来?|联调|sandbox|沙箱|泳道/i.test(message)) return 1
}
// Only explicit, positive user clauses may change the running demo.
function question(text: string) {
  return /[?？]|(?:吗|么|呢)(?:[，,。!！]|$)|是否|是不是|有没有|能不能|能否|会不会|可不可以|怎么|如何|为什么|什么情况|何时|什么时候/.test(
    text,
  )
}
function positive(text: string, action: RegExp) {
  // Standalone question tags qualify the preceding request (e.g. “回收实例，可以吗？”).
  if (
    /[，,]\s*(?:可以|行|好|对|可行|这样)(?:吗|么|不行|不可以)[?？。]?\s*$/.test(
      text,
    )
  )
    return false
  const clauses = (text.match(/[^，,。；;！？!?\n]+[?？]?/g) ?? [])
    .map((c) => c.trim())
    .filter((c) => action.test(c))
  const withheld =
    /(?:不(?:要|想|愿|同意|允许|打算|需要?|必|改|回收|提交|执行|启动|开始|进行|做|验证|等待|确认|切换|就绪|能|准备)|没(?:有|恢复|释放|授权|同意|完成|就绪)|还没|尚未|未(?:经|能|曾|恢复|就绪|释放|授权|完成)|无法|待恢复|需恢复|尚不|暂不|先不|请勿|取消|暂缓|暂时别|先别|别(?:回收|提交|改)|如果|假如|假设|若是|万一|等到|之前|考虑|可能|建议|不确定)/
  return (
    clauses.length > 0 && !clauses.some((c) => question(c) || withheld.test(c))
  )
}
function lifecycle(sb: Sandbox) {
  if (sb.status === 'reclaimed')
    return '实例 ' + sb.id + ' 已回收，服务当前不可调用。'
  const ready = sb.services.filter(
    (svc) =>
      svc.ready === true ||
      (svc.ready === undefined && sb.readiness === 'ready'),
  ).length
  const state = sb.readiness ?? 'unknown'
  return (
    '实例 ' +
    sb.id +
    ' 的生命周期为 running，业务泳道为 ' +
    sb.lane +
    '。服务就绪 ' +
    ready +
    '/' +
    sb.services.length +
    '，整体可用性为 ' +
    state +
    '。'
  )
}
function sendMessage(s: DemoState, t: Task, q: string): string {
  if (!q || t.status === 'running') return t.id
  const intent = q.split('\n\n上下文 · ')[0].trim()
  const spoken = () => t.messages.push({ role: 'user', text: q })
  const answer = (text: string) => {
    t.messages.push({ role: 'assistant', text })
    return t.id
  }
  const prepareOnly = environmentOnly(intent)
  if (t.repair && !prepareOnly && repairCommand(t, intent, positive)) return t.id
  const saveSymptom = /(?:保存|接口).{0,35}(?:200|成功).{0,32}Delivery.{0,12}(?:没|未)/i.test(intent)
  const traceId = intent.match(/\btrace-[\w-]+/i)?.[0]
  const requestedInstance = intent.match(/\bsbx-[a-z0-9_-]+\b/i)?.[0]
  if (saveSymptom || (t.pendingRouteLookup && (requestedInstance || traceId))) {
    const source = requestedInstance
      ? s.tasks.find(item => item.owner === t.owner && item.sandbox?.id === requestedInstance)
      : traceId && !t.sandbox ? s.tasks.find(item => item.owner === t.owner && item.sandbox?.serviceLogs?.some(log => log.id === traceId)) : t
    const sb = source?.sandbox
    if (!sb || sb.status !== 'running' || !sb.serviceLogs?.some(log => log.source === G && log.id && log.message.startsWith('POST /v1/agents/save '))) {
      t.pendingRouteLookup = saveSymptom ? q : t.pendingRouteLookup
      spoken()
      return answer(sb?.status === 'reclaimed' ? '原实例已回收。请提供当前请求的实例和日志 ID。'
        : sb ? '当前实例没有这笔保存请求的路由记录。请提供当时的日志 ID。'
        : '请提供这笔保存请求所在的实例和日志 ID，我会核对 Gateway 的响应与 Delivery 的调用记录。')
    }
    const wording = t.pendingRouteLookup ?? intent
    delete t.pendingRouteLookup
    const next = entry(s, 1, {owner:t.owner, psms:sb.services.map(service => service.psm), template:source?.templateSnapshot})
    next.sandbox = sb
    setupRepairTask(next, /正常保存.{0,18}(?:要|应|走).{0,12}Delivery/i.test(wording) ? 'auto' : 'manual')
    next.repair!.requestedTrace = (wording + ' ' + intent).match(/\btrace-[\w-]+/i)?.[0]
    next.prompt = q
    return addTask(s, next)
  }
  if (t.variant === 'startup-blocked' && t.status === 'blocked') {
    if (!t.sandbox || t.sandbox.status === 'reclaimed') {
      spoken()
      return answer('没有可继续核验的运行实例，请重新准备有权限使用的环境。')
    }
    const sb = t.sandbox,
      gw = sb.services.find((v) => v.psm === G),
      delivery = sb.services.find((v) => v.psm === D)
    const released = positive(
      intent,
      /已(?:经)?释放.*保留规则|保留规则.*已(?:经)?释放/,
    )
    const restored = positive(
      intent,
      /(?:Gateway|网关).{0,18}(?:已(?:经)?(?:恢复|就绪)|恢复(?:正常|了|完成)|ready\s*=\s*true)/i,
    )
    const probe = positive(intent, /复[验查]|重新检查|检查.*(?:当前|原)实例的?服务状态/)
    if (probe || (released && !delivery?.ready) || (restored && !gw?.ready)) {
      const namedD = /Delivery|交付服务/i.test(intent)
      const namedG = /Gateway|网关/i.test(intent)
      const both = !namedD && !namedG && !released && !restored
      const verifyD = !delivery?.ready && (both || namedD || released)
      const verifyG = !gw?.ready && (both || namedG || restored)
      if (!verifyD && !verifyG) {
        spoken()
        return answer('所选服务已就绪。可复查其余尚未就绪的服务。')
      }
      t.startupRecheck = { delivery: verifyD, gateway: verifyG }
      t.messages.push({ role: 'user', text: q, afterStep: t.progress })
      t.status = 'running'
      t.steps.push(
        step(
          '在原实例复查服务',
          '读取原实例当前的服务注册与就绪回执。',
          ...(verifyD
            ? [
                tool(
                  '重试 Delivery 注册并检查就绪',
                  '1.8s',
                  sb.id,
                  '等待读取注册回执。',
                ),
              ]
            : []),
          ...(verifyG
            ? [
                tool(
                  '复查 Gateway 启动及就绪',
                  '1.3s',
                  sb.id,
                  '等待读取就绪探针。',
                ),
              ]
            : []),
        ),
      )
      return t.id
    }
    if (
      /重[新试]|复[查验]|已就绪服务|保留现场|保留规则|(?:Gateway|网关).*恢复|下一步|怎么办|怎么处理/.test(
        intent,
      )
    ) {
      spoken()
      const ready = sb.services
        .filter((svc) => svc.ready)
        .map((svc) => svc.psm.split('.').at(-1))
        .join('、')
      return answer(
        '当前可用：' +
          ready +
          '。' +
          (!delivery?.ready
            ? 'Delivery 注册仍返回 409，需要平台处理保留规则。'
            : '') +
          (!gw?.ready
            ? 'Gateway 仍在启动，需平台确认 BCC 等待原因和恢复状态。'
            : '') +
          '任一服务有新进展都可以单独复查，业务接口仍未验证。',
      )
    }
  }
  const artifactReply = artifactAnswer(t, s, q)
  if (artifactReply) {
    spoken()
    t.messages.push({
      role: 'assistant',
      text: artifactReply.text,
      files: artifactReply.files,
    })
    if (artifactReply.evidence) recordObservation(t, artifactReply.evidence)
    return t.id
  }
  if (
    t.caseId === 7 &&
    (['blocked', 'waiting'].includes(t.status) || t.branch === 'other')
  ) {
    if (positive(intent, /(?:同意|改用|切换到|改为).{0,12}mock/i)) {
      doIntervene(s, t, 'mock')
      return t.id
    }
    if (positive(intent, /(?:继续|执行|运行).{0,8}(?:其他|其余).{0,4}验证/)) {
      doIntervene(s, t, 'other')
      return t.id
    }
    if (positive(intent, /等待授权/)) {
      doIntervene(s, t, 'wait')
      return t.id
    }
    if (/Mock|授权|其他验证|其余验证|真实.*IAM/i.test(intent)) {
      spoken()
      return answer('真实 IAM 验证仍待授权。当前范围和证据已保留。')
    }
  }
  if (
    t.caseId === 3 &&
    !t.branch &&
    t.status === 'waiting' &&
    /确认|提交|开始/.test(intent)
  ) {
    spoken()
    if (!positive(intent, /提交|开始(?:接入|分析)|确认(?:范围|候选|接入|$)/))
      return answer('批量接入仍在等待确认，尚未提交后台分析。')
    t.batchId = formBatch(
      s,
      t.targetPsms,
      t.owner,
      'create',
      t.intakeReusePsms,
    ).id
    t.status = 'running'
    return t.id
  }
  if (t.sandbox && /回收|销毁/.test(intent)) {
    spoken()
    if (
      !positive(
        intent.replace(/销毁/g, '回收'),
        /(?:^|请|帮我|直接|现在|立即|确认|同意|可以|需要|希望|想|把.{1,18})回收(?:当前|本|这个|该|此|实例|环境|沙箱|Sandbox|吧|一下|即可|就好|它|$)/i,
      )
    )
      return answer(lifecycle(t.sandbox))
    const alreadyReleased = t.sandbox.status === 'reclaimed'
    reclaimInstance(s, t)
    t.messages.push({
      role: 'assistant',
      text:
        (alreadyReleased ? '此前已回收 ' : '已回收 ') +
        '`' +
        t.sandbox.id +
        '`。该泳道的服务、临时数据和 Mock 已释放，容器内未导出的文件随实例释放。' +
        '\n\n已保存的准备材料、报告和验证证据仍在 `' +
        runDirectory(t) +
        '`，可以在右侧文件树查看或下载。' +
        (t.parallelGroup ? '其他并行任务的实例和文件保持各自的状态。' : ''),
      files: [reclamationPath],
    })
    return t.id
  }
  const targetConfig =
    /config[-_ ]?id\s*(?:[=：:]|为|是)?\s*[`「“"']?([a-z0-9_.-]+)/i.exec(
      intent,
    )?.[1]
  if (targetConfig && targetConfig !== 'flux_ai') {
    spoken()
    return answer(
      '本地演示没有这个 config-id 的资源和材料清单。请提供已知配置 flux_ai，或给出明确的 PSM 和必要材料。',
    )
  }
  if (
    (question(intent) ||
      !positive(
        intent,
        /创建|准备|接入|修改|刷新|检查.{0,20}更新|执行|运行|开始|验证/,
      )) &&
    /(?:不要|不想|暂不|怎么|如何|是否|有没有|能否).{0,12}(?:创建|准备|接入|修改|刷新|执行|运行|启动|验证)/.test(
      intent,
    )
  ) {
    spoken()
    return answer(
      t.sandbox
        ? lifecycle(t.sandbox)
        : '当前任务没有启动新的执行。可以提供明确的操作、PSM 或配置引用。',
    )
  }
  const alias: Record<string, string> = {
    gateway: G, delivery: D, 'lark proxy': L, router: R,
  }
  const tokensWithServices = intent.match(/\b[a-z][\w-]*(?:\.[a-z][\w-]*){2,}\b|\b(?:Gateway|Delivery|Lark[ _-]Proxy|Router)\b/gi) ?? []
  const proposal = proposalFromChat(s, t, intent)
  if (proposal) return proposal
  const mentions = [...new Set(tokensWithServices.map((token) =>
    alias[token.toLowerCase().replace(/[_-]/g, ' ')] ?? token,
  ))]
  if (mentions.length && mentions.every(p=>!isBusinessPsm(p))) {
    spoken()
    return answer('这些对象属于服务依赖。请提供需要接入或创建环境的业务 PSM。')
  }
  const explicitTemplate = q.match(
    /(?:使用|基于|复用|读取)\s*(?:Env\s*Template|Template|环境模板|模板)\s*(?:ID\s*[=:：为]?\s*)?[`「“"']?([a-z][\w.-]*)/i,
  )?.[1]
  const tokens: string[] = q.match(/[a-zA-Z0-9_.-]+/g) ?? []
  const named = s.templates.find((x) => tokens.includes(x.id))
  const tm = visibleTemplates(s).find((x) =>
    explicitTemplate ? x.id === explicitTemplate : x.id === named?.id,
  )
  if (!targetConfig && tm && !isSavedTemplate(tm)) {
    spoken()
    return answer('尚无可使用的模板定义。请核对模板 ID 或提供本次需要的 PSM。')
  }
  if (!targetConfig && (explicitTemplate || named) && !tm) {
    spoken()
    return answer(
      '当前身份没有可使用的对应模板。请检查 Template ID 或指定有权限访问的 PSM。',
    )
  }
  const health = /健康探针|健康检查|\/health(?:\/ready)?/i.test(intent)
  const business = !prepareOnly && !/重试|IAM.{0,8}超时|缓存|过期/i.test(intent) &&
    /(?:运行|执行|开始|验证|测试).*(?:API|保存)|POST\s+\/v1\/agents\/save/i.test(
      intent,
    )
  if (
    t.sandbox &&
    (health || business) &&
    (!mentions.length || health || /在(?:当前|这个|同一)/.test(intent))
  ) {
    const unknown = mentions.find(
      (p) => !t.sandbox!.services.some((svc) => svc.psm === p),
    )
    if (unknown) {
      spoken()
      return answer(unknown + ' 没有部署在当前实例中，未执行对应检查。')
    }
    spoken()
    const sb = t.sandbox
    if (!positive(intent, /运行|执行|开始|验证|检查|测试|探测|发送/))
      return answer(lifecycle(sb))
    if (sb.status === 'reclaimed') return answer(lifecycle(sb))
    if (health) {
      const observation = ev(
        '服务健康探针',
        sb.readiness === 'ready'
          ? 'passed'
          : sb.readiness === 'not-ready'
            ? 'failed'
            : 'skipped',
        lifecycle(sb) + ' 本次仅查询服务状态。',
      )
      t.evidence = t.evidence
        .filter((e) => e.name !== observation.name)
        .concat(observation)
      t.record.push(observation.detail)
      return answer(observation.detail)
    }
    if (sb.readiness !== 'ready')
      return answer(lifecycle(sb) + ' 当前未执行新的业务请求。')
    const savePath = /POST\s+\/v1\/agents\/save(?:\b|$)/i.test(intent)
    const saveGoal =
      /正常保存(?:场景|业务|用例|API|测试)|预期.{0,20}(?:200|成功|已保存|写入)/i.test(
        intent,
      )
    const saveServices = [G, D].every((p) =>
      sb.services.some((svc) => svc.psm === p),
    )
    if (!saveServices || !saveGoal || (!savePath && !/正常保存/.test(intent)))
      return answer(
        '请提供要验证的接口、输入和预期响应或业务断言。当前实例部署 ' +
          sb.services.map((svc) => svc.psm).join('、') +
          '，此次没有执行业务写入。',
      )
    const result = testAnswer(t, saveCheckPrompt, s)
    if (result?.evidence) recordObservation(t, result.evidence)
    return answer(result?.text ?? '当前实例无法执行保存验证。')
  }
  if (
    t.sandbox &&
    /状态|详情|生命周期|就绪了吗|泳道|日志|结果|证据/.test(intent) &&
    !mentions.length &&
    !tm &&
    !targetConfig
  ) {
    spoken()
    return answer(
      lifecycle(t.sandbox) +
        (t.evidence.length
          ? ' 已记录 ' +
            t.evidence
              .map(
                (e) =>
                  e.name +
                  ' · ' +
                  { passed: '通过', failed: '失败', skipped: '未执行' }[
                    e.status
                  ],
              )
              .join('，') +
            '。'
          : ''),
    )
  }
  const requested = prepareOnly || /为.{1,180}准备独立验证环境/.test(q) ? 1 : identify(q)
  if (prepareOnly) delete t.pendingCacheScope
  const completeCacheScope = t.pendingCacheScope && (mentions.length || tm) && (!requested || requested === 1 || requested === 2)
  const kind = completeCacheScope ? 2 : requested
  let next: Task | undefined
  if (targetConfig) {
    if (!positive(intent, /创建|准备|拉起|使用/)) {
      spoken()
      return answer(
        'config-id flux_ai 引用已提供的配置清单。完整复用配置时采用 config 路径，服务端负责初始化。',
      )
    }
    if (/覆盖|移除|裁剪|替换|新增服务/.test(intent)) {
      spoken()
      return answer(
        '存在配置覆盖时需要 deferred 路径。请提供要调整的具体资源、数据或流量材料。',
      )
    }
    next = entry(s, 4, {
      owner: t.owner,
      psms: fluxServices,
      branch: 'daily-success',
      historical: true,
    })
    Object.assign(next, fluxScript(false), {
      title: '使用 flux_ai 配置准备环境',
      prompt: q,
      variant: 'daily-success',
      startupMode: 'config',
      configId: 'flux_ai',
    })
  } else if (kind === 2) {
    const targets = tm?.refs.map(ref => ref.psm) ?? (mentions.length ? allPsms(mentions) : t.targetPsms)
    if (!targets.length) {
      t.pendingCacheScope = q
      spoken()
      return answer('要测哪个服务或模板的缓存？我会在它的独立实例检查过期后能否回源和重新加载。')
    }
    if (!targets.includes(G)) {
      spoken()
      return answer('请提供 ' + targets.join('、') + ' 的缓存 Key、回源入口和预期值，我才能验证这条链路。')
    }
    const prompt = t.pendingCacheScope ?? q
    delete t.pendingCacheScope
    const current = t.sandbox
    if (current?.status === 'running' && targets.every(p => current.services.some(v => v.psm === p)) &&
      (!tm || tm.id === current.templateRef?.id)) {
      spoken()
      if (current.readiness !== 'ready') return answer('当前实例尚未就绪，缓存请求还不能执行。')
      const measured = checkCache(t)
      recordObservation(t,measured)
      t.messages.push({role:'assistant',text:measured.detail,files:['reports/environment.md']})
      return t.id
    }
    const gate = usePSMs(s,targets,prompt,tm)
    next = gate.status === 'blocked' ? gate : entry(s,2,{owner:t.owner,psms:targets,prompt,template:tm})
  } else if (kind === 4 && t.sandbox?.status === 'running' &&
    !tm && mentions.every(psm => t.sandbox!.services.some(v => v.psm === psm)) &&
    [G,D].every(psm => t.sandbox!.services.some(v => v.psm === psm))) {
    return handleSkillEntry(s,t,q,{kind:'check',goal:'retry'})
  } else if (tm && (!kind || kind === 1))
    next = usePSMs(
      s,
      tm.refs.map((r) => r.psm),
      q,
      tm,
    )
  else if (kind === 4 && (mentions.length || tm)) {
    if (tm && ![G,D].every(p => tm.refs.some(ref => ref.psm === p))) {
      spoken()
      return answer('这个模板没有包含完整的 Gateway、Delivery 保存链路。请提供包含这两个服务的模板或直接指定 PSM。')
    }
    const selected = mentions.length ? allPsms(mentions) : [G,D]
    if (!selected.every((p) => fluxServices.includes(p))) {
      spoken()
      return answer(
        '已保留所选 PSM ' +
          selected.join('、') +
          '。现有材料没有它在 Flux 保存链路中的接口或调用证据，请提供接口或相关上下文后再执行异常验证。',
      )
    }
    const targets = [...new Set([...selected, G, D])]
    next = saveVerificationTask(s, targets, q, tm)
  } else if (kind === 6 || kind === 8) {
    const unknown = mentions.find(psm => ![G, D, L, R].includes(psm))
    if (unknown) {
      spoken()
      return answer('请提供 ' + unknown + ' 在本次任务中的调用关系和验证目标。')
    }
    if (kind === 6 && t.sandbox) {
      const sb = t.sandbox
      if (sb.status !== 'running' || sb.readiness !== 'ready' || ![G,D].every(psm => sb.services.some(v => v.psm === psm))) {
        spoken()
        return answer('这条联调链路需要可用的 Gateway 和 Delivery。请确认要使用的环境。')
      }
      const targets = [...new Set([...sb.services.map(v => v.psm), R])]
      next = entry(s, 6, { owner: t.owner, psms: targets, prompt: q, template: t.templateSnapshot })
      next.sandbox = sb
      next.templateId = t.templateId
      prepareRouterTask(s,next)
      return addTask(s,next)
    }
    if (kind === 6 && !tm && !/flux_ai/.test(intent) && !mentions.includes(R) && !t.targetPsms.some(p => p === G || p === D)) {
      spoken()
      return answer('要把 Router 加到哪个环境？请提供模板名或 Gateway 和 Delivery 所在的实例。')
    }
    if (kind === 8 && ![/MySQL/i,/Redis/i,/IAM/i].every(part => part.test(intent))) {
      spoken()
      return answer('这几个任务分别验证什么？请提供各自的服务和预期结果。')
    }
    if (kind === 6 && tm) {
      const names = [...new Set([...tm.refs.map(ref => ref.psm), R])]
      if (![G,D].every(psm => names.includes(psm))) {
        spoken()
        return answer('所选模板缺少 Gateway 或 Delivery。请确认要联调的上游服务。')
      }
      next = entry(s,6,{owner:t.owner, psms:names, prompt:q, template:tm})
      prepareRouterTask(s,next)
      return addTask(s,next)
    }
    return launch(s,kind,t.owner,t,false)
  } else if (kind === 9) {
    const psm = mentions[0] ?? t.targetPsms.find((p) => p === D) ?? D
    if (!s.assets.some((a) => a.psm === psm)) {
      spoken()
      return answer(
        '没有找到 ' +
          psm +
          ' 的基础资产。请先通过 PSM 接入或创建验证环境完成首次分析。',
      )
    }
    next = refreshTask(s, psm)
  } else if (mentions.length && (!kind || kind === 1)) {
    const valid = allPsms(mentions)
    if (!valid.length) {
      spoken()
      return answer('当前身份无法接入所引用的服务，请检查 PSM 和访问权限。')
    }
    next = usePSMs(s, valid, q)
  } else if (kind) {
    if (kind === 1 && t.targetPsms.length) next = usePSMs(s, t.targetPsms, q)
    else if (kind === 1) {
      spoken()
      return answer('请提供要使用的 PSM 或 Template ID，例如 flux.ai.gateway。')
    } else {
      const launched = launch(s, kind, t.owner, t, false)
      next = byTask(s, launched)
      next.prompt = q
      if (t.status !== 'idle') return launched
      s.tasks = s.tasks.filter((x) => x.id !== launched)
    }
  }
  if (next) {
    if (t.status === 'idle') {
      const token = t.id.replace('task-flux-', '')
      next.steps = next.steps.map((st) => ({
        ...st,
        tools: st.tools.map((tool) => ({
          ...tool,
          input: tool.input.replace(laneFor(next!), 'sandbox-flux-' + token),
        })),
      }))
      const assignedLane = laneFor(next)
      next.id = t.id
      next.result = next.result.replaceAll(assignedLane, laneFor(next))
      const prelude = [...(t.prelude ?? []), ...t.messages]
      Object.assign(t, next, { prelude })
      s.activeTaskId = t.id
      return t.id
    }
    return addTask(s, next)
  }
  spoken()
  if (/你好|hello|帮助|能做什么/i.test(q))
    return answer(
      '可以提供一个 PSM 或环境模板来准备 Sandbox，也可以指定缓存失效、IAM 重试或资产检查更新等研发目标。',
    )
  return answer(
    '请补充本次验证目标，以及要使用的 PSM、Template ID 或当前任务的环境引用。我可以据此准备环境或查看执行记录。',
  )
}
