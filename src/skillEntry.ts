import { isBusinessPsm, psmUseAccess } from './psmIntake'
import { isSavedTemplate } from './templateDefinition'
import { verifyChangesPrompt } from './templateSkillPrompts'
import { D, G, serviceTree } from './scenarios'
import { dailyTeamChoices, serviceWork } from './skillTeam'
import { verifiedOutcome } from './chat/handoff'
import type { DemoState, SkillIntake, Task, Template } from './types'

const firstPrefix = '使用 BAE Sandbox Skill，为当前项目准备一套可复用的研发验证环境。我想验证'
const firstEnding = '。请先查找项目已有的环境配置，补齐缺失条件并试运行。完成后，告诉我哪些检查通过了、在哪里查看配置，以及下次如何复用这套环境。'
const previousFirstPrefix = '使用 BAE Sandbox Skill，为当前项目准备一套可复用的研发验证环境，验证目标是'
const dailyPrefix = '使用 BAE Sandbox Skill，基于项目已有环境配置，为本次代码变更准备验证环境，重点验证'
const dailyEnding = '，并返回验证结果。'
export const skillPrompts = {
  first: firstPrefix + '【业务场景或接口】' + firstEnding,
  daily: verifyChangesPrompt(),
}
const previousFirstStarters = [previousFirstPrefix + '【业务场景或接口】。', '我想用 Sandbox Skill 准备测试环境。你需要我提供哪些信息？', '我第一次用 Sandbox Skill。可以带我接入吗？']
const dailyStarters = [
  skillPrompts.daily,
  '请用 Sandbox Skill 为当前分支创建隔离的业务仿真环境。结合本次代码改动选择需要的 TCE 服务、中间件和版本。先与我确认验证目标和缺少的信息。准备测试数据，配置沙箱内的请求路由，验证主要流程和异常场景。完成后返回实例链接、预期结果、实际结果和未验证的内容。',
  '使用 BAE Sandbox Skill 验证我本次的代码变更。请结合当前任务和代码差异确定验证范围，复用项目已有的环境配置运行相关检查。如果改动引入了问题，请定位原因，修复后再跑一次。最后告诉我验证结论、对应的证据，以及还有哪些问题需要处理。',
  dailyPrefix + '【验证目标】' + dailyEnding,
  '用 Sandbox Skill 帮我看看，当前任务能复用哪个环境，接下来可以测什么？',
  '请用 Sandbox Skill 继续我当前的任务。先核对已有上下文和待办，再推进下一步。',
  '请用 Sandbox Skill 继续当前研发任务。先核对已有环境和验证目标，再执行这次需要的检查。',
]
export const isDailyStarter = (text: string) =>
  dailyStarters.includes(text)
const personal = '我想为自己的研发任务准备环境。'
const team = '我要帮团队批量接入服务。'
const selectServices = '使用 flux.ai.gateway 和 flux.ai.delivery。'
const selectTree = '从 Flux 服务树导入候选服务。'
const selectList = '只接入 flux.ai.gateway 和 flux.ai.delivery。'
const readiness = '先检查服务是否就绪。'
export const saveCheckPrompt = '测试一次正常保存，核对响应和写入记录。'
const saveGoal = '验证正常保存，同一请求应该只写入一条记录。'
const customGoal = '我想验证另一个业务接口。'
const idleScope = '当前对话还没有可用的环境引用。'
type Goal = NonNullable<SkillIntake['goal']>
type Decision =
  | { kind: 'reply'; text: string; files?: string[] }
  | { kind: 'intake'; psms: string[]; tree: boolean }
  | { kind: 'prepare'; psms: string[]; template?: Template; goal: Goal }
  | { kind: 'check'; goal: Goal }
  | { kind: 'delegate'; command: string }

export function skillEntryMode(text: string): SkillIntake['mode'] | undefined {
  if (
    /^请使用 Sandbox Skill，为.+创建 Sandbox[，。]/i.test(text) ||
    text.startsWith(firstPrefix) || text.startsWith(previousFirstPrefix) || previousFirstStarters.some(prompt => text.includes(prompt)) ||
    /(?:首次接入|第一次(?:使用|用)|初次使用).{0,12}(?:Sandbox|沙箱)|(?:Sandbox|沙箱).{0,10}首次接入/i.test(
      text,
    )
  )
    return 'first'
  if (
    text.startsWith(dailyPrefix) || dailyStarters.some(prompt => text.includes(prompt)) ||
    /(?:Sandbox|沙箱).{0,10}日常使用|日常使用.{0,12}(?:Sandbox|沙箱)/i.test(
      text,
    )
  )
    return 'daily'
}
export function environmentOnly(text: string) {
  const positive = text.replace(/(?:别|不要|不能|不想)只(?:准备|启动|拉起)/g, '')
  return /(?:只|仅)(?:需要|用|要)?(?:帮我)?(?:准备|启动|拉起).{0,28}(?:环境|服务|Sandbox)|(?:业务(?:接口|请求|测试)|接口测试).{0,8}(?:稍后|之后|先不|暂不|先别)|(?:暂不|先别|先不|不要)(?:发(?:送)?业务请求|测(?:试)?(?:业务|接口|缓存|重试))|(?:稍后|后面|等会).{0,7}(?:我自己|我再|我来|我要)(?:测|验证|联调)/i.test(positive)
}
function userGoal(text: string): Goal | undefined {
  if (environmentOnly(text)) return 'readiness'
  if (/超时.{0,12}重试|重试.{0,12}超时/.test(text)) return 'retry'
  if (/正常保存|agents\/save|保存.{0,6}(?:落库|写入)/i.test(text)) return 'save'
  if (/健康|探针|就绪|只.{0,5}启动|能否启动|准备.{0,10}环境/.test(text))
    return 'readiness'
}
const refs = (psms: string[]) => psms.map((p) => '`' + p + '`').join('、')
const isLive = (t: Task) => t.sandbox?.status === 'running'
const visible = (tm: Template, t: Task) =>
  tm.visibility === 'Public' || tm.owner === t.owner
function knownGoalText(goal: Goal) {
  return {
    readiness: '服务启动与就绪状态',
    save: '正常保存是否只写入一条记录',
    retry: 'IAM 超时后的保存重试',
  }[goal]
}
function binding(s: DemoState, t: Task, flow: SkillIntake) {
  const template =
    flow.templateId &&
    s.templates.find(
      (tm) => tm.id === flow.templateId && visible(tm, t) && isSavedTemplate(tm),
    )
  const contextPsms =
    t.sandbox?.status === 'running'
      ? t.sandbox.services.map((v) => v.psm)
      : t.sandbox || t.caseId === 3 || t.caseId === 9 || flow.mode === 'first'
        ? []
        : t.targetPsms
  // An explicit empty list means that the last selected reference was rejected.
  // Do not silently fall back to an older, otherwise usable environment.
  const psms =
    flow.psms ??
    (template
      ? template.refs.map((r) => r.psm)
      : flow.templateId
        ? []
        : contextPsms)
  return { template: template || undefined, psms }
}
export function skillReplies(t: Task, s: DemoState): string[] | undefined {
  const flow = t.skillIntake
  if (!flow) return
  const teamChoices = dailyTeamChoices(t, s)
  if (teamChoices) return teamChoices
  if (flow.mode === 'first' && !flow.audience) return [personal, team]
  if (flow.audience === 'team') return [selectTree, selectList]
  const { psms } = binding(s, t, flow)
  if (!psms.length) {
    if (
      flow.mode === 'daily' &&
      !flow.goal &&
      flow.psms === undefined &&
      !flow.templateId &&
      t.sandbox?.status !== 'reclaimed'
    )
      return [saveGoal, readiness]
    const tm = s.templates.find((tm) => isSavedTemplate(tm) && visible(tm, t))
    return [selectServices, ...(tm ? ['使用模板 ' + tm.id + '。'] : [])]
  }
  return [
    readiness,
    ...([G, D].every((p) => psms.includes(p)) ? [saveGoal] : [customGoal]),
  ]
}

// Intake only handles a conversation that explicitly entered the Skill. The regular
// agent remains responsible for operational commands, authorization, and execution.
export function skillDecision(
  t: Task,
  s: DemoState,
  raw: string,
): Decision | undefined {
  const text = raw.split('\n\n上下文 · ')[0].trim()
  const mode = skillEntryMode(text)
  if (!mode && !t.skillIntake) return
  const flow = mode ? ({ mode } as SkillIntake) : t.skillIntake!
  t.skillIntake = flow
  if (flow.teamView) delete flow.teamView
  const reply = (message: string, files?: string[]): Decision => ({
    kind: 'reply',
    text: message,
    files,
  })
  const launch = (d: Decision) => {
    delete t.skillIntake
    return d
  }
  // Omit the generic starter itself when parsing a goal or a service choice.
  const prefix = [firstPrefix, previousFirstPrefix, dailyPrefix].find(prefix => text.startsWith(prefix))
  const starter = [skillPrompts.first, ...previousFirstStarters, ...dailyStarters]
    .find(prompt => text.includes(prompt))
  const request = starter ? text.replace(starter, '').trim()
    : prefix ? text.slice(prefix.length).replace(firstEnding, '').replace(dailyEnding, '').replace(/[【】]/g, '').replace(/[。\s]+$/, '').trim()
    : text
  if (
    !mode &&
    /(?:给我|打开|查看|发给).{0,6}(?:报告|证据)|查询.{0,6}进度/.test(request)
  )
    return { kind: 'delegate', command: raw }
  if (!mode && /取消接入|退出引导|停止引导/.test(request))
    return launch(reply('已结束这次引导。'))
  if (
    !mode &&
    /回收|销毁|申请.*权限|权限申请|重新检查当前实例|平台已释放|模拟审批/.test(
      request,
    )
  )
    return launch({ kind: 'delegate', command: text })
  if (
    !mode &&
    /(?:先别|请勿|不要|暂不|不想|取消).{0,12}(?:创建|验证|准备|接入|使用|启动|提交|分析)|(?:如果|假如|假设).{0,20}(?:准备|创建|验证|启动|接入)/.test(
      request,
    )
  )
    return reply('我会保留目前的上下文。等你明确要使用的服务和操作后再继续。')
  const mentions = [
    ...new Set(raw.match(/\b[a-z][\w]*(?:\.[a-z][\w]*){2,}\b/gi) ?? []),
  ]
  const templateId = raw.match(
    /(?:模板|template)(?:\s*ID)?\s*[=：:为]?\s*[`「“"']?([a-z][\w.-]*)/i,
  )?.[1]
  if (request === serviceWork) {
    flow.audience = 'personal'
    return reply(
      '这次要验证哪个服务的什么行为？可以给我 PSM、模板或当前任务的接口和预期结果。',
    )
  }
  const goal = userGoal(request)
  if (goal) flow.goal = goal
  if (/团队|批量|服务树|\bPOC\b/i.test(request)) flow.audience = 'team'
  else if (
    /自己的|研发|个人|我是\s*RD|我想先试|我只想/.test(request) ||
    (mode === 'first' && (mentions.length || templateId))
  )
    flow.audience = 'personal'
  if (
    flow.mode === 'first' &&
    !flow.audience &&
    (mentions.length || templateId || goal)
  )
    flow.audience = 'personal'
  if (templateId) {
    const tm = s.templates.find((x) => x.id === templateId && visible(x, t))
    if (!tm || !isSavedTemplate(tm)) {
      flow.psms = []
      delete flow.templateId
      return reply(
        '没有找到当前身份可以使用的已保存模板 `' +
          templateId +
          '`。请提供可用的模板 ID 或具体 PSM。',
      )
    }
    flow.templateId = tm.id
    delete flow.psms
  }
  if (mentions.length) {
    const unsupported = mentions.filter((psm) => !isBusinessPsm(psm))
    if (unsupported.length === mentions.length)
      return reply(refs(unsupported) + ' 是依赖资源。请提供要接入或使用的业务服务 PSM。')
    const business = mentions.filter(isBusinessPsm)
    const denied = flow.audience === 'team' ? [] : business.filter(psm => psmUseAccess(s, psm).action === 'permission')
    if (denied.length) {
      flow.psms = []
      delete flow.templateId
      return reply('当前身份不能使用 ' + refs(denied) + '。请先申请该服务所需权限，或提供其他可用服务。')
    }
    flow.psms = business
    if (!templateId) delete flow.templateId
  }
  if (prefix && request && !goal && flow.audience !== 'team' && !starter)
    return reply('「' + request + '」还没有对应的演示用例。可以指定服务就绪检查、正常保存或 IAM 超时重试。')
  if (flow.mode === 'first' && !flow.audience)
    return reply(
      'Sandbox 可以为你的任务准备独立环境，也能先把团队服务接成可复用资产。你想验证自己手上的服务，还是为团队批量接入？',
    )
  if (flow.audience === 'team') {
    const tree = /Flux.{0,12}服务树|服务树.{0,8}Flux/i.test(request)
    if (!tree && !flow.psms?.length)
      return reply(
        '先给我一个服务树节点，或粘贴要接入的 PSM 清单。我会先列出已有资产和待分析服务，等你确认范围。',
      )
    return launch({
      kind: 'intake',
      psms: tree ? [...serviceTree] : flow.psms!,
      tree,
    })
  }
  const { psms, template } = binding(s, t, flow)
  if (
    !mode &&
    /(?:订单|支付|另一个业务接口|另一个接口|其他接口)|(?:POST|GET|PUT|DELETE)\s+\/(?!v1\/agents\/save|health)/i.test(
      request,
    ) &&
    !goal
  ) {
    delete flow.goal
    return reply(
      '要测这个接口，请给出服务、请求路径、测试输入和预期结果。当前演示可直接执行服务就绪检查或 Flux 保存用例。',
    )
  }
  if (flow.mode === 'first' && !psms.length)
    return reply(
      '告诉我这次要用的 PSM 或模板 ID。我会先查已有资产，只分析缺少的服务。',
    )
  const current = t.sandbox
  if (!flow.psms && !flow.templateId && current?.status === 'reclaimed')
    return reply(
      '上次的实例 `' +
        current.id +
        '` 已回收。要继续验证，请指定这次重新准备的 PSM 或模板。',
    )
  if (mode === 'daily' && !request && !flow.goal) {
    if (isLive(t)) {
      if (
        t.status === 'blocked' ||
        t.status === 'waiting' ||
        current?.readiness === 'not-ready'
      )
        return launch(
          reply(
            '已核对原实例 `' +
              current!.id +
              '`。' +
              (t.result || t.intro) +
              ' 我会沿用这个实例和已记录的检查继续处理。',
            ['reports/environment.md'],
          ),
        )
      const lastCheck = verifiedOutcome(t)?.label
      const recorded = lastCheck
        ? '此前已确认' + lastCheck + '。'
        : t.evidence.some(
              (e) => e.status === 'skipped' && /业务 API|业务接口/.test(e.name),
            )
          ? '此前已核验服务启动，业务请求还没有执行。'
          : ''
      return reply(
        '我核对了当前实例 `' +
          current!.id +
          '`。' +
          refs(psms) +
          ' 在泳道 `' +
          current!.lane +
          '` 上运行。' +
          recorded +
          '这次想复查已有结果，还是验证新行为？',
        ['reports/environment.md'],
      )
    }
    if (psms.length)
      return reply(
        '这段对话已有 ' + refs(psms) + ' 的服务引用。你这次想验证什么行为？',
      )
    if (starter === skillPrompts.daily)
      return reply('我会在沙箱里验证当前分支的代码改动。请告诉我相关的 PSM 或模板 ID，以及这次要验证的行为和预期结果。')
    return reply(
      '这次要验证哪个行为？' +
        idleScope +
        ' 你也可以直接给我目标和对应的 PSM 或模板。',
    )
  }
  if (!psms.length)
    return reply(
      flow.goal
        ? '要验证' +
            knownGoalText(flow.goal) +
            '，我还需要这条链路的 PSM 或模板 ID。'
        : idleScope + ' 请告诉我要验证的行为和对应服务。',
    )
  if (flow.mode === 'daily' && !flow.goal)
    return reply(
      '已定位 ' +
        refs(psms) +
        '。请告诉我要检查的接口或运行条件，以及怎样算通过。',
    )
  const selectedGoal = flow.goal ?? 'readiness'
  if (
    (selectedGoal === 'save' || selectedGoal === 'retry') &&
    ![G, D].every((p) => psms.includes(p))
  )
    return reply(
      '这项保存检查需要 Gateway 和 Delivery。当前范围为 ' +
        refs(psms) +
        '。请补充缺少的服务，或改为检查当前服务的就绪状态。',
    )
  const same =
    isLive(t) &&
    current!.services.length === psms.length &&
    psms.every((p) => current!.services.some((v) => v.psm === p)) &&
    (!template ||
      current!.templateRef?.id === template.id)
  if (same) return launch({ kind: 'check', goal: selectedGoal })
  return launch({ kind: 'prepare', psms, template, goal: selectedGoal })
}
