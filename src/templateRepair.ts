import { D, G, step, tool } from './scenarios'
import type {
  DemoState,
  Evidence,
  Sandbox,
  Service,
  Task,
  Template,
  TemplateRepair,
} from './types'

export const repairTemplateId = 'flux_save_route'
const routeFile = 'payloads/traffic/save-route.yaml'
const oldMock = 'POST /v1/agents/save · legacy-save-stub'
const dataFile = 'task/data/save-regression.json'
const endpoint = 'POST /v1/agents/save'
const stage = {
  instance: '核对原实例和运行服务',
  first: '核对保存请求与写入记录',
  diagnose: '查看请求实际走向',
  patch: '在本实例修正保存路由',
  retest: '在原实例复验保存接口',
}
const prompts = {
  allow: '正常保存应走 Delivery，请修复。',
  retain: '保留旧 Mock，仅检查服务启动。',
  hold: '保留现场，等业务确认。',
  inspect: '查看保存请求的证据。',
}
export function repairSuggestions(t: Task): string[] {
  return t.repair?.stage === 'needs-input' ? [prompts.allow, prompts.retain] : []
}

const isRepairTemplate = (t: Template) => t.demoScenario === 'save-route' || !!t.repairBaseline
export function prepareRepairFixture(s: DemoState, refs: Service[], now: string) {
  const previous = s.templates.find(isRepairTemplate)
  if (previous) return previous
  let id = repairTemplateId
  for (let i = 1; s.templates.some((t) => t.id === id); i++) id = repairTemplateId + '_demo' + i
  const t: Template = {
    id, name: 'Flux 保存联调', owner: '业务 POC', visibility: 'Public', updated: now, refs,
    demoScenario: 'save-route',
    definition: { id, name: 'Flux 保存联调', visibility: 'Public', refs: refs.map(({psm}) => ({ psm, version: 'latest' })) },
    checked: false,
  }
  s.templates.push(t)
  return t
}

const toolStep = (
  title: string,
  detail: string,
  name: string,
  input: string,
  output: string,
  error = false,
) => step(title, detail, tool(name, '1.2s', input, output, error))
function fixingSteps() {
  return [
    {
      ...toolStep(
        stage.patch,
        '仅修改当前实例的调用路径，另行保存回归材料。',
        '更新任务路由',
        routeFile,
        '正常保存 → 同泳道 Delivery。',
      ),
      diff: [
        '− POST /v1/agents/save → legacy-save-stub',
        '+ POST /v1/agents/save → 同泳道 Delivery',
        '+ 按同一业务键回读保存结果',
      ],
    },
    toolStep(
      stage.retest,
      '核对请求与回读的同一个业务键。',
      '请求、链路与数据库回读',
      endpoint,
      'HTTP 200 · Delivery 调用 1 次 · legacy-save-stub 命中 0 次 · 对应记录 1 条',
    ),
  ]
}
export function setupRepairTask(t: Task, mode: TemplateRepair['mode']) {
  const tm = t.templateSnapshot
  t.repair = {
    mode, stage: 'preparing', templateId: tm?.id ?? t.sandbox?.templateRef?.id ?? '', routeFile, mockRule: oldMock, temporaryData: dataFile, reuse: 'task-only',
  }
  t.title = '排查保存接口的调用路径'
  t.prompt = mode === 'manual'
    ? '怎么保存接口返回 200，但 Delivery 没有收到请求？帮我看下这个实例。'
    : '怎么保存接口返回 200，但 Delivery 没有收到请求？正常保存要写进 Delivery，帮我修好再测。'
  t.intro = '我先查这笔请求的 Gateway 日志、Delivery 调用和写入记录。'
  t.duration = mode === 'manual' ? '18.6s' : '23.4s'
  t.steps = [
    toolStep(stage.instance, '核对本次联调的实例和服务。', '读取实例服务', t.sandbox?.id ?? '', 'Gateway、Delivery'),
    toolStep(stage.first, '对照下游调用和同一业务键的保存结果。', '读取请求日志', endpoint, '按日志 ID 核对响应与写入'),
    toolStep(stage.diagnose, '核对实际返回响应的规则。', '读取实例路由与 Mock', routeFile, '检查请求的实际处理方'),
  ]
  if (mode === 'auto') t.steps.push(...fixingSteps())
  t.result = ''
}
const ev = (
  name: string,
  status: Evidence['status'],
  detail: string,
): Evidence => ({ name, status, detail })
// The old Mock belongs to this debugging session, never to a reusable template.
export function prepareRouteReplay(sb: Sandbox) {
  if (readSaveRoute(sb)) return
  sb.mocks.push(oldMock)
  sb.traffic = [...(sb.traffic ?? []), endpoint + ' → legacy-save-stub']
  invokeSave(sb, nextTrace(sb, 'first'))
}

function routeToDelivery(sb: Sandbox) {
  sb.mocks = sb.mocks.filter((mock) => mock !== oldMock)
  sb.traffic = [...(sb.traffic ?? []).filter((route) => !route.startsWith(endpoint + ' → ')),
    endpoint + ' → ' + sb.lane + ' / ' + D]
}

// The request handler and debugger read the same instance-local routing table.
export function readSaveRoute(sb: Sandbox) {
  const mock = sb.mocks.includes(oldMock)
  const forwardsToDelivery = sb.traffic?.includes(endpoint + ' → ' + sb.lane + ' / ' + D)
  if (mock || forwardsToDelivery) return { mock, deliveredTo: forwardsToDelivery ? D : undefined }
}
// The simulated save writes only to this instance's store.
export function invokeSave(sb: Sandbox, logId?: string, key = 'save-regression/' + sb.lane, defaultDelivery = false) {
  sb.observedAt = new Date().toISOString()
  const servicesReady = [G, D].every((p) =>
    sb.services.some((svc) => svc.psm === p && (svc.ready === true || (defaultDelivery && svc.ready !== false && sb.readiness === 'ready'))),
  )
  const routing = readSaveRoute(sb) ?? (defaultDelivery ? { mock: false, deliveredTo: D } : undefined)
  const mock = routing?.mock === true
  const delivered =
    sb.status === 'running' &&
    servicesReady &&
    !mock &&
    routing?.deliveredTo === D
  const rows = (sb.saveRows ??= [])
  if (delivered && !rows.includes(key)) rows.push(key)
  const http = servicesReady && (mock || delivered) ? 200 : 503
  const rowCount = rows.filter((entry) => entry === key).length
  const route = mock && servicesReady ? 'mock=legacy-save-stub' : delivered ? 'upstream=' + D : 'upstream unavailable'
  const logs = (sb.serviceLogs ??= [])
  logs.push({
    source: G,
    time: sb.observedAt,
    id: logId,
    level: http >= 500 ? 'ERROR' : 'INFO',
    message: [endpoint, http, route].join(' '),
  })
  if (delivered) {
    logs.push({
      source: D,
      time: sb.observedAt,
      id: logId,
      level: 'INFO',
      message: 'save key=' + key + ' rows=' + rowCount,
    })
  }
  return {
    http,
    deliveryCalls: Number(delivered),
    mockHits: Number(servicesReady && mock),
    rows: rowCount,
  }
}
function observedSave(sb: Sandbox, requested?: string) {
  const logs = sb.serviceLogs ?? []
  const gateway = [...logs].reverse().find(log => log.source === G &&
    log.id && (!requested || log.id === requested) && log.message.startsWith(endpoint + ' '))
  if (!gateway?.id) return
  const delivery = logs.filter(log => log.source === D && log.id === gateway.id && log.message.startsWith('save key='))
  return { id: gateway.id, probe: {
    http: Number(gateway.message.slice(endpoint.length + 1).split(' ')[0]),
    deliveryCalls: delivery.length,
    mockHits: Number(gateway.message.includes('mock=legacy-save-stub')),
    rows: Number(/\brows=(\d+)/.exec(delivery.at(-1)?.message ?? '')?.[1] ?? 0),
  } }
}
function passedSave(p: ReturnType<typeof invokeSave>) {
  return (
    p.http === 200 && p.deliveryCalls === 1 && p.mockHits === 0 && p.rows === 1
  )
}
function saveObservation(p: ReturnType<typeof invokeSave>) {
  return (
    'HTTP ' +
    p.http +
    ' · Delivery 调用 ' +
    p.deliveryCalls +
    ' 次 · 旧 Mock 命中 ' +
    p.mockHits +
    ' 次 · 回读 ' +
    p.rows +
    ' 行。'
  )
}
function nextTrace(sb: Sandbox, phase: string) {
  const base = 'trace-save-' + phase + '-' + sb.id
  const count = sb.serviceLogs?.filter(row => row.source === G && (row.id === base || row.id?.startsWith(base + '-'))).length ?? 0
  return count ? base + '-' + (count + 1) : base
}
function verification(t: Task) {
  const r = t.repair!, sb = t.sandbox!
  const logId = nextTrace(sb, 'ok')
  const probe = invokeSave(sb, logId)
  if (!passedSave(probe)) {
    t.status = 'blocked'
    r.stage = 'blocked'
    t.result = '保存复验尚未通过。' + saveObservation(probe)
  } else {
    r.stage = 'verified'
    r.verificationTrace = logId
    t.status = 'completed'
    t.evidence = [
      ev('正常保存接口', 'passed', logId + ' · ' + saveObservation(probe)),
      ev('保存记录', 'passed', '按业务键 save-regression/' + sb.lane + ' 回读到 1 条记录。'),
    ]
    t.result = r.decision === 'local-route'
      ? '已在原实例修复保存路由。复验时 Delivery 收到 1 次请求，同一业务键回读到 1 条记录。'
      : '这次重放已到达 Delivery，同一业务键回读到 1 条记录。要定位之前那笔请求，请提供当时的日志 ID。'
  }
  t.record.push(t.result)
}

export function advanceRepair(t: Task) {
  const r = t.repair!, st = t.steps[t.progress - 1]?.title
  if (st === stage.instance || st === '按模板固定版本创建实例') {
    if (!t.sandbox) {
      t.status = 'blocked'
      r.stage = 'blocked'
      t.result ||= '请提供这笔请求所在的实例和日志 ID。'
      return
    }
    if (t.sandbox.status !== 'running') {
      t.status = 'blocked'
      r.stage = 'blocked'
      t.result = '原实例已回收。请指定当前正在联调的实例。'
      return
    }
    if (![G, D].every(psm => t.sandbox!.services.some(service => service.psm === psm && service.ready))) {
      t.status = 'blocked'
      r.stage = 'blocked'
      t.result = '原实例的 Gateway 或 Delivery 尚未就绪，当前无法重放保存请求。'
      return
    }
    t.evidence = [ev('服务就绪', 'passed', 'Gateway、Delivery 已就绪。')]
  } else if (st === stage.first || st === '发送保存请求并回读数据') {
    const sb = t.sandbox!
    const observation = observedSave(sb, r.requestedTrace)
    if (!observation) {
      t.status = 'blocked'
      r.stage = 'blocked'
      t.result = '原实例没有对应的保存请求记录。请核对实例和日志 ID。'
      return
    }
    const {id, probe} = observation
    if (!probe.mockHits) {
      const passed = passedSave(probe)
      t.status = passed ? 'completed' : 'blocked'
      r.stage = passed ? 'verified' : 'blocked'
      if (passed) r.verificationTrace = id
      t.evidence = [ev('已记录的保存请求', passed ? 'passed' : 'failed', id + ' · ' + saveObservation(probe))]
      t.result = '在原实例查到 ' + id + '。' + saveObservation(probe) +
        (passed && !r.requestedTrace ? '如果指的是另一笔请求，请提供它的日志 ID。' : '')
      return
    }
    r.firstTrace = id
    r.stage = 'diagnosed'
    t.evidence = [ev('首轮保存', 'failed', r.firstTrace + ' · ' + saveObservation(probe))]
    t.firstEvidence = structuredClone(t.evidence)
    t.record.push(t.evidence[0].detail)
  } else if (st === stage.diagnose) {
    if (!t.sandbox!.mocks.includes(oldMock)) {
      verification(t)
    } else if (r.mode === 'manual') {
      r.stage = 'needs-input'
      t.status = 'waiting'
      t.result = 'HTTP 200 来自本实例的 legacy-save-stub，Delivery 调用和写入均为 0。' +
        '\n\n建议将 `POST /v1/agents/save` 从旧 Mock 切到同泳道 Delivery，再用同一业务键复验。只调整当前实例，团队模板和 PSM 基准保持不变。' +
        '\n\n这次正常保存应该由同泳道的 Delivery 处理，还是要保留 Mock 做服务启动检查？'
    } else {
      r.stage = 'verifying'
      t.messages.push({ role: 'assistant', afterStep: t.progress,
        text: '已定位到实例内的 legacy-save-stub。我会移除这条拦截规则，让保存请求走同泳道的 Delivery，再按同一业务键复验。' })
    }
  } else if (st === stage.patch) {
    const sb = t.sandbox!
    routeToDelivery(sb)
    if (!sb.data.includes(dataFile)) sb.data.push(dataFile)
    r.decision = 'local-route'
    r.stage = 'verifying'
    t.record.push('已更新 ' + sb.id + ' 的保存路由。')
  } else if (st === stage.retest) {
    verification(t)
  } else {
    // Retired publication steps may still exist in a locally saved, in-flight replay.
    t.steps = t.steps.slice(0, t.progress - 1)
    t.progress = t.steps.length
    t.status = r.verificationTrace ? 'completed' : 'blocked'
    r.stage = r.verificationTrace ? 'verified' : 'blocked'
    t.result = r.verificationTrace ? '原实例的正常保存已复验通过，任务路由仅在该实例生效。' : '请通过原实例核对实际保存结果。'
  }
}

export function repairCommand(
  t: Task,
  q: string,
  isPositive: (text: string, pattern: RegExp) => boolean,
): boolean {
  const r = t.repair
  if (!r) return false
  const say = (msg: string, report = false) => {
    t.messages.push(
      { role: 'user', text: q },
      { role: 'assistant', text: msg, files: report ? ['reports/environment.md'] : [] },
    )
    return true
  }
  if (q === prompts.inspect || /查看.{0,12}保存请求.{0,6}证据/.test(q)) {
    return say(
      (r.firstTrace
        ? '首轮 ' +
          r.firstTrace +
          '：HTTP 200，但 Delivery 调用 0 次、落库 0 行。'
        : '本次未记录失败请求。') +
        (r.verificationTrace
          ? '复验 ' +
            r.verificationTrace +
            '：真实保存路由到达 Delivery，回读 1 行。'
          : '尚未取得保存接口通过证据。') +
        (t.sandbox ? '核验实例为 ' + t.sandbox.id + '。' : ''),
    )
  }
  const affirm = (action: RegExp) =>
    isPositive(q, action) &&
    !(q.match(/[^，,。；;！？!?\n]+/g) ?? []).some(
      (c) =>
        action.test(c) &&
        /不应|不该|不宜|不必|不用|无需|不要|不保留|不更新|不发布|不走|不去|取消|仅讨论|先别|请勿|暂不/.test(
          c,
        ),
    )
  const restricted =
    q === prompts.retain ||
    affirm(/保留(?:原|旧)?\s*Mock.{0,16}(?:只|标记|缩小)/i)
  const allow =
    q === prompts.allow ||
    affirm(/(?:正常保存|正常请求).{0,20}(?:应|走|访问|使用).{0,16}Delivery/i)
  if (r.stage === 'needs-input') {
    if (t.sandbox?.status !== 'running')
      return say('原实例已回收，无法继续本次保存链路复验。')
    if (restricted) {
      r.decision = 'retain-mock'
      r.stage = 'task-only'
      r.reuse = 'task-only'
      t.status = 'completed'
      t.evidence = [
        ...t.evidence.filter((e) => e.name === '服务就绪'),
        ev(
          '真实保存',
          'skipped',
          '用户要求保留原 Mock；首轮未到达 Delivery，本次仅验收服务启动。',
        ),
      ]
      t.result =
        '已保留旧 Mock，仅交付 Gateway、Delivery 服务健康检查。真实保存仍未验证，PSM 和团队模板均未改变。'
      return say(t.result,true)
    }
    if (allow) {
      r.decision = 'local-route'
      r.stage = 'verifying'
      t.status = 'running'
      t.steps.push(...fixingSteps())
      return true
    }
    if (q === prompts.hold || affirm(/保留现场|等待业务确认/))
      return say('已保留当前实例和首轮证据。正常保存仍待业务方确认。')
    if (/旧 Mock|正常保存|保留现场|路由|等业务|暂不修复/.test(q))
      return say(
        '正常保存是否应由 Delivery 处理仍待确认。当前规则与共享模板均未修改。',
      )
  }
  if (/(更新|发布|提交).{0,15}(模板|组合路由)|只保留在这个任务/.test(q))
    return say('这条保存路由属于当前实例。团队模板保存的是 PSM 引用；本次路由和回归数据保留在任务内。')
  return false
}

export function repairApiReply(
  t: Task,
  q: string,
  positive: (s: string, p: RegExp) => boolean,
) {
  if (
    !t.repair ||
    !/(?:正常保存|保存接口|保存测试|POST\s+\/v1\/agents\/save)/i.test(q) ||
    !/(?:运行|执行|测试|发起|复跑|重跑|复测|预期|请求.{0,5}通过)/.test(q) ||
    /团队模板|更新.*模板|新建|新模板|旧 Mock 只|应走|应访问|保留旧|用.*模板/.test(
      q,
    )
  )
    return
  const sb = t.sandbox,
    r = t.repair
  if (!sb || sb.status !== 'running')
    return '当前没有可调用的原实例，未执行保存请求。'
  if (!positive(q, /执行|测试|运行|发起|重跑|复跑|复测/))
    return r.verificationTrace
      ? '原有复验证据表明 Delivery 收到 1 次请求，回读 1 行。本次未发送新请求。'
      : '本次未发送新请求。保存用例仍需原实例的调用与回读证据。'
  if (sb.mocks.includes(oldMock)) {
    const p = invokeSave(sb, nextTrace(sb, 'replay'))
    return (
      '当前实例仍加载旧保存 Mock。' + saveObservation(p) + '正常保存未通过。'
    )
  }
  if (!r.verificationTrace)
    return '本次路由正在调整，原实例尚未完成保存和数据回读复验。'
  const p = invokeSave(sb, nextTrace(sb, 'replay'))
  return (
    '已沿原实例 ' + sb.id + ' 的业务泳道重跑同一回归用例。' + saveObservation(p)
  )
}
