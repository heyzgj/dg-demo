import { checkCache, normalSave, saveResultText, verifySave } from '../taskValidation'
import { runIsolatedCheck } from '../isolatedChecks'
import { checkRouterPath } from '../routerCheck'
import { iamForTask, iamHelp } from '../permissions'
import { D, G, L, R } from '../scenarios'
import { fluxMocks } from '../flux'
import type { DemoState, Evidence, Task } from '../types'

const savePassed = '正常保存通过。接口返回 HTTP 200，同一请求只写入 1 条记录。'
const checks = {
  save: {
    prompt: '测试一次正常保存，核对响应和写入记录。',
    next: '可以从 Gateway 调用 `POST /v1/agents/save`，检查 Delivery 是否返回 HTTP 200，并核对同一个请求只写入一条记录。',
    name: '正常保存 API',
    detail:
      '通过 Gateway 发送一条带测试幂等键的 POST /v1/agents/save。Delivery 返回 HTTP 200、saved=true；按该键回读得到 1 条保存记录。',
  },
  cache: {
    prompt: '测试 Redis Key 到期前后是否命中。',
    next: '可以给测试 Key 重新设置短 TTL，对比到期前的命中和到期后的 cache_miss。',
    name: '缓存失效复测',
    detail: '',
  },
  retry: {
    prompt: '复测 IAM 超时一次后的保存重试。',
    next: '可以用 IAM 超时 Mock 复跑保存请求，检查首次超时后只重试一次，以及最终的保存记录是否唯一。',
    name: 'IAM 超时一次复测',
    detail:
      'POST /v1/agents/save 命中 timeout_once 一次，第二次 IAM 调用返回成功。响应 HTTP 200，retries=1，幂等键对应的保存记录为 1 条。',
  },
  route: {
    prompt: '复测 Gateway 到 Router 的同泳道调用。',
    next: '可以从 Gateway 发起一次经过 Delivery 的 router.resolve，检查三个服务的调用泳道和旧 Mock 的命中次数。',
    name: '同泳道路由复测',
    detail:
      'Gateway → Delivery → Router 调用返回 HTTP 200，三个服务均命中本次泳道，旧 router.resolve Mock 的命中次数为 0。',
  },
  larkMock: {
    prompt: '测试 Lark Proxy 的 HTTP Mock 是否命中。',
    next: '也可以通过 Lark Proxy 运行 open-message 样例，核对返回值与 HTTP Mock 的命中记录。',
    name: 'Lark Proxy HTTP Mock 命中',
    detail:
      '通过 Lark Proxy 请求 GET /fixtures/open-message。返回 HTTP 200、sample=open-message；fsopen.http.json 中的规则命中 1 次。',
  },
  mysql: {
    prompt: '测试 retry_count 字段的写入和回读。',
    next: '可以对独立数据库中的样本记录写入 retry_count=1，再按主键读回，核对迁移后的字段。',
    name: 'retry_count 字段复测',
    detail:
      '向隔离库中的 agents 样本行写入 retry_count=1，按该行主键 SELECT 返回 1 条记录，retry_count 为 1。',
  },
  iamError: {
    prompt: '复测 IAM 异常时的错误处理。',
    next: '可以重放 IAM 错误 Mock，检查业务调用是否返回预期错误，同时核对真实下游的调用次数。',
    name: 'IAM 错误处理复测',
    detail:
      '实例内的 iam.authorize 错误 Mock 命中 1 次。业务响应符合预期的 IAM 异常分支，真实 IAM 下游调用次数为 0。',
  },
  iamMock: {
    prompt: '复测已确认的 IAM Mock 场景。',
    next: '可以再次调用已确认范围内的 IAM Mock，核对响应和命中次数。',
    name: 'IAM Mock 调用复测',
    detail:
      '当前泳道的 iam.authorize fixture 命中 1 次，响应 HTTP 200，真实 IAM 下游调用次数为 0。',
  },
  iamAuthorized: {
    prompt: '复测已授权的 IAM 调用路径。',
    next: '可以用本次已授权身份再次调用 iam.authorize，检查返回码并确认调用没有经过 Mock。',
    name: '已授权 IAM 调用复测',
    detail:
      '使用本次已授权的调用身份复查 iam.authorize:invoke，再调用 IAM 路径。HTTP 200、mock_hits=0。',
  },
  localData: {
    prompt: '验证本地样本的写入和回读。',
    next: '可以继续在本实例的隔离库写入一条测试样本并按主键回读。',
    name: '本地样本读写复测',
    detail:
      '在当前 Sandbox 的隔离库中写入一条测试样本。按相同主键 SELECT 返回 1 行，字段值与写入值一致。本次没有调用 IAM。',
  },
  probe: {
    prompt: '逐个检查当前服务的就绪探针。',
    next: '可以先逐个测试当前服务的就绪探针，再提供要测的业务接口、输入和预期结果。',
    name: '服务就绪探针复测',
    detail: '',
  },
} as const

export function usableEnvironment(t: Task) {
  const sb = t.sandbox
  return (
    !!sb &&
    sb.status === 'running' &&
    t.status === 'completed' &&
    (sb.readiness === 'ready' ||
      (sb.readiness === undefined &&
        t.evidence.some((e) => e.status === 'passed'))) &&
    sb.services.length > 0 &&
    sb.services.every((s) => s.ready !== false) &&
    !t.evidence.some((e) => e.status === 'failed') &&
    t.caseId !== 3 &&
    t.caseId !== 9 &&
    !t.draft
  )
}
type Check = keyof typeof checks
function availableChecks(t: Task, s?: DemoState): Check[] {
  if (!usableEnvironment(t)) return []
  const sb = t.sandbox!
  const psms = sb.services.map((s) => s.psm)
  const contains = (...services: string[]) =>
    services.every((p) => psms.includes(p))
  if (t.caseId === 8) {
    if (t.branch === 'mysql') return ['mysql']
    if (t.branch === 'iam') return ['iamError']
    if (t.branch === 'redis') return ['cache']
  }
  if (t.caseId === 7) {
    if (t.branch === 'authorized') {
      const request = s && iamForTask(t, s)
      return !s ||
        (request?.status === 'approved' && request.verification === 'succeeded')
        ? ['iamAuthorized']
        : []
    }
    if (t.branch === 'mock') return ['iamMock']
    if (t.branch === 'other') return ['localData']
    return ['probe']
  }
  if (t.caseId === 6 && contains(G, D, R)) return ['route', 'save']
  if (t.caseId === 2 && sb.data.some((d) => d.includes('TTL'))) return ['cache']
  if (contains(G, D)) {
    if (sb.saveValidation) return ['retry', 'save']
    if (sb.mocks.some((m) => /iam\.authorize.*timeout/.test(m)))
      return ['retry', 'save']
    if (contains(L) && sb.mocks.includes(fluxMocks[1]))
      return ['save', 'larkMock']
    return ['save']
  }
  return ['probe']
}
const originalAssertions: Partial<Record<Check, string[]>> = {
  save: ['正常保存'],
  cache: ['缓存过期后重新加载'],
  retry: ['依赖恢复后重试','IAM 超时后重试', '超时后重试'],
  route: ['跨服务联调'],
  iamMock: ['IAM Mock 行为'],
  iamAuthorized: ['真实 IAM 集成（模拟真实调用路径）'],
  localData: ['本地数据读写'],
}
function checked(t: Task, key: Check) {
  const names = [checks[key].name, ...(originalAssertions[key] ?? [])]
  if (
    t.caseId === 8 &&
    ((key === 'cache' && t.branch === 'redis') ||
      (key === 'mysql' && t.branch === 'mysql') ||
      (key === 'iamError' && t.branch === 'iam'))
  )
    names.push(t.title)
  return t.evidence.some((e) => e.status === 'passed' && names.includes(e.name))
}
function remainingChecks(t: Task, s?: DemoState) {
  return availableChecks(t, s).filter((key) => !checked(t, key))
}
export function pendingTestSuggestions(t: Task, s?: DemoState) {
  return remainingChecks(t, s).map((key) => checks[key].prompt)
}
export function testSuggestions(t: Task, s?: DemoState) {
  const available = availableChecks(t, s)
  return [
    ...available.filter((k) => !checked(t, k)),
    ...available.filter((k) => checked(t, k)),
  ].map((k) => checks[k].prompt)
}
export function testGuidance(t: Task, s?: DemoState) {
  if (t.repair) return ''
  const remaining = remainingChecks(t, s)
  if (!remaining.length)
    return usableEnvironment(t)
      ? '本轮约定的检查已完成。代码、数据或规则变更后，可以在原泳道复验受影响的用例。'
      : ''
  return checks[remaining[0]].next.replace(/^也可以/, '可以')
}

export function verifiedOutcome(
  t: Task,
): { text: string; label: string } | undefined {
  const passed = t.evidence.filter((e) => e.status === 'passed')
  if (t.branch === 'inspect-save' && t.evidence.some(e => e.status === 'failed'))
    return { label: '保存重试验证未通过', text: saveResultText(t) }
  if (t.sandbox?.saveValidation && passed.some(e => e.name === '依赖恢复后重试'))
    return { label: '三组保存用例通过', text: saveResultText(t) }
  const cache = passed.find(e => e.name === '缓存过期后重新加载')
  if (cache) return { label: '缓存过期后重新加载通过', text: '缓存过期后可以正常重新加载。' + cache.detail }
  const latest = [...passed]
    .reverse()
    .find((e) => Object.values(checks).some((c) => c.name === e.name))
  if (latest) {
    const name = latest.name === checks.save.name ? '正常保存' : latest.name
    return {
      label: name + '通过',
      text:
        latest.name === checks.save.name
          ? savePassed
          : name + '已通过。' + latest.detail,
    }
  }
  const saveTests = passed.filter((e) =>
    ['正常保存', 'IAM 超时后重试', '超时后重试', '达到重试上限'].includes(
      e.name,
    ),
  )
  if (saveTests.length && !t.evidence.some((e) => e.status === 'failed')) {
    return {
      label: saveTests.length + ' 项保存用例通过',
      text:
        saveTests.map((e) => e.name).join('、') +
        '均已通过。' +
        (t.evidence.some(
          (e) => e.status === 'skipped' && e.name.includes('真实 IAM'),
        )
          ? '超时场景使用实例内的 Mock，真实 IAM 集成未执行。'
          : ''),
    }
  }
  if (
    t.caseId === 7 &&
    t.branch === 'mock' &&
    passed.some((e) => e.name === 'IAM Mock 行为')
  )
    return {
      label: 'IAM Mock 通过',
      text: 'IAM Mock 验证通过，规则命中 1 次。真实 IAM 调用未执行。',
    }
  if (
    t.caseId === 7 &&
    t.branch === 'other' &&
    passed.some((e) => e.name === '本地数据读写')
  )
    return {
      label: '本地数据读写通过',
      text: '本地样本读写通过。真实 IAM 调用仍待授权。',
    }
  const scenario = passed.find(
    (e) => e.name === '跨服务联调' || (t.caseId === 8 && e.name === t.title),
  )
  if (scenario)
    return {
      label: scenario.name + '通过',
      text: scenario.name + '已通过。' + scenario.detail,
    }
}
export function changeScope(t: Task) {
  if (
    t.caseId === 6 &&
    t.evidence.some((e) => e.name === '跨服务联调' && e.status === 'passed')
  )
    return '路由和初始化数据仅在本次任务中调整，团队模板和 PSM 基础资产保持原版本。'
  if (
    (t.caseId === 4 || t.caseId === 5) && t.branch !== 'inspect-save' &&
    t.firstEvidence?.some((e) => e.status === 'failed') &&
    t.evidence.some((e) => ['依赖恢复后重试','达到重试上限'].includes(e.name) && e.status === 'passed')
  ) {
    const code = t.sandbox?.services.find((s) => s.psm === D)?.code
    return (
      '重试修复' +
      (code ? '（Delivery `' + code + '`）' : '') +
      '只更新了本次实例，团队模板和 PSM 基础资产保持原版本。'
    )
  }
  return ''
}
export function handoffSummary(t: Task, base: string) {
  // A failed assertion is still a complete check and its comparison belongs in the conversation.
  if (t.branch === 'inspect-save' && t.status === 'completed' && t.sandbox?.saveValidation?.lastVerification)
    return saveResultText(t)
  if (t.repair || !usableEnvironment(t)) return base
  const sb = t.sandbox!
  if (sb.saveValidation && t.evidence.some(e => e.name === '依赖恢复后重试')) return saveResultText(t)
  if (sb.cacheValidation && t.caseId === 2)
    return '缓存过期后可以正常重新加载。' + (t.evidence.find(e => e.name === '缓存过期后重新加载')?.detail ?? '')
  if (sb.templateRef?.version && t.templateSnapshot?.environment && !verifiedOutcome(t)) {
    const env = t.templateSnapshot
    const services = sb.services.map(s => '`' + s.psm + '`').join('、')
    return [
      '已用业务环境「' + env.name + '」' + sb.templateRef.version + ' 启动独立实例 `' + sb.id + '`。',
      services + ' 已就绪，服务探针和路由检查通过。尚未发送业务请求。',
      testGuidance(t),
      '业务泳道 `' + sb.lane + '`。',
    ].filter(Boolean).join('\n\n')
  }
  const deployment = sb.services.map((s) => '`' + s.psm + '`').join('、')
  const daily = t.variant === 'daily-success'
  const recovered = t.variant === 'startup-blocked'
  if (t.caseId === 7 && t.branch === 'authorized') return base
  let evidence = base
  if (recovered)
    evidence =
      '原实例复验通过，三个服务的注册状态和实际运行包均已核对。业务接口还没有执行。'
  else if (daily)
    evidence =
      'Gateway、Delivery 和 Lark Proxy 都已就绪。本轮还没有发送业务请求。'
  else if (sb.baselines && sb.templateRef)
    evidence = '模板 `' + sb.templateRef.id + '` 的引用已在本实例解析。同泳道路由和服务探针检查通过，业务接口待测。'
  else if (t.caseId === 2)
    evidence =
      '已复用基础资产，启动检查通过，实例内已准备短 TTL 的缓存样本。缓存过期后的行为待测。'
  else if (t.caseId === 1) {
    const saved = t.steps.flatMap(st => st.tools.filter(op => op.name === '保存 PSM 环境资产').map(op => op.input))
    const reused = sb.services.filter(s => !saved.includes(s.psm)).map(s => s.psm)
    evidence = [
      ...(reused.length ? [reused.join('、') + ' 已复用已有基准。'] : []),
      ...(saved.length ? [saved.map(psm => psm + ' ' + sb.services.find(s => s.psm === psm)?.version).join('、') +
        ' 已通过启动检查并保存，其他有权限的任务可以复用。'] : []),
    ].join('')
    if (!verifiedOutcome(t) && [G,D].every(psm => sb.services.some(v => v.psm === psm))) {
      return 'Gateway 和 Delivery 已就绪。' + evidence + '\n\n业务泳道 `' + sb.lane +
        '`。把客户端的业务 env 设为该泳道，就可以通过 Gateway 调用 `POST /v1/agents/save`；也可以让我直接测试。'
    }
  }
  const outcome = verifiedOutcome(t)
  if (outcome)
    return [
      outcome.text,
      changeScope(t),
      remainingChecks(t).length ? testGuidance(t) : '',
    ]
      .filter(Boolean)
      .join('\n\n')
  const context = daily
    ? '泳道 `' + sb.lane + '`。'
    : '泳道 `' + sb.lane + '` · ' + deployment + '。'
  const target =
    t.caseId === 2
      ? '缓存失效测试环境'
      : sb.services.some((service) => service.psm === G) &&
          sb.services.some((service) => service.psm === D)
        ? '保存接口的联调环境'
        : '服务联调环境'
  return (
    target +
    '已就绪，可以开始测试。' +
    evidence +
    '\n\n' +
    testGuidance(t) +
    '\n\n' +
    context
  )
}

export function testAnswer(t: Task, text: string, s: DemoState) {
  const query = text
    .split('\n')[0]
    .trim()
    .replace(/[。？?！!]$/, '')
  const requested = (Object.keys(checks) as Check[]).find(
    (k) => checks[k].prompt.slice(0, -1) === query,
  )
  if (!requested || t.status === 'running') return
  const sb = t.sandbox
  if (!sb || !availableChecks(t, s).includes(requested)) {
    if (
      requested === 'iamAuthorized' &&
      t.caseId === 7 &&
      sb?.status === 'running'
    )
      return {
        text:
          iamHelp(t, s) || '当前实例未通过这项真实 IAM 调用的审批与授权复查。',
        files: ['reports/environment.md'],
      }
    return {
      text:
        sb?.status === 'reclaimed'
          ? '该实例已经回收，无法执行这项测试。'
          : '本次实例及验证范围还不满足这项测试的条件。可以先查看当前服务和检查记录。',
      files: [],
    }
  }
  if (requested === 'save') {
    const evidence = normalSave(sb)
    const next = { ...t, evidence: [...t.evidence, evidence] }
    return { evidence, text: (evidence.status === 'passed' ? '正常保存通过。' : '正常保存未通过。') + evidence.detail +
      (remainingChecks(next, s).length ? '\n\n' + testGuidance(next, s) : ''), files: ['reports/environment.md'] }
  }
  if (requested === 'retry' && sb.saveValidation) {
    verifySave(t)
    return { text: saveResultText(t), files: ['reports/environment.md'] }
  }
  if (requested === 'cache' && sb.cacheValidation) {
    const evidence = checkCache(t)
    return { text: evidence.detail, evidence, files: ['reports/environment.md'] }
  }
  if (t.caseId === 8 && ['mysql', 'cache', 'iamError'].includes(requested)) {
    const evidence = runIsolatedCheck(t, checks[requested].name)
    return { evidence, text: evidence.detail, files: ['reports/environment.md'] }
  }
  if (requested === 'route') {
    const evidence = checkRouterPath(sb)
    return { text: evidence.detail, files: ['reports/environment.md'], evidence }
  }
  let detail: string = checks[requested].detail
  if (requested === 'cache') {
    const fixture = sb.data.find((d) => /TTL \d+s/.test(d)) ?? ''
    const ttl = fixture.match(/TTL (\d+)s/)?.[1]
    if (!ttl)
      return {
        text: '没有找到本次实例的短 TTL 测试材料。请先确认样本 Key。',
        files: ['results/injection.yaml'],
      }
    const key = fixture.split(' · ')[0]
    detail =
      '在本实例重新设置测试 Key `' +
      key +
      '`，TTL 为 ' +
      ttl +
      ' 秒。到期前 GET 命中样本值；推进模拟时间至到期后，GET 返回空，结果为 cache_miss。'
  } else if (requested === 'probe')
    detail = sb.services
      .map((s) => s.psm + ' · GET /health/ready → HTTP 200')
      .join('\n')
  const evidence: Evidence = {
    name: checks[requested].name,
    status: 'passed',
    detail,
  }
  const next = { ...t, evidence: [...t.evidence, evidence] }
  return {
    text:
      (checks[requested].name + '通过。' + detail) +
      (remainingChecks(next, s).length ? '\n\n' + testGuidance(next, s) : ''),
    files: ['reports/environment.md'],
    evidence,
  }
}

// A later scoped business check supersedes the original blanket "not executed" row.
export function currentEvidence(t: Task, s?: DemoState): Evidence[] {
  const approved = t.caseId === 7 && s ? iamForTask(t, s) : undefined
  const evidence = t.evidence.map((e) => {
    if (
      approved?.status !== 'approved' ||
      e.status !== 'skipped' ||
      e.name !== '真实 IAM 集成'
    )
      return e
    if (approved.verification === 'skipped')
      return {
        ...e,
        detail:
          approved.reason || '审批已通过，本轮没有执行新的真实 IAM 调用。',
      }
    if (approved.verification !== 'succeeded')
      return { ...e, detail: '审批已通过，正在等待原实例复验结果。' }
    return e
  })
  const business = evidence.some(
    (e) =>
      e.status === 'passed' &&
      [
        checks.save.name,
        checks.retry.name,
        checks.route.name,
        checks.iamMock.name,
        checks.iamAuthorized.name,
        checks.iamError.name,
      ].some((n) => n === e.name),
  )
  const mock = evidence.some(
    (e) => e.status === 'passed' && e.name === checks.larkMock.name,
  )
  return evidence.flatMap((e) => {
    if (business && e.status === 'skipped' && e.name === '业务 API 验证')
      return []
    if (
      (business || mock) &&
      e.status === 'skipped' &&
      e.name === '业务 API / Mock 命中'
    ) {
      if (!business)
        return [
          {
            name: '业务 API 验证',
            status: 'skipped',
            detail: '本轮验证了指定的 HTTP Mock，业务保存接口仍待测试。',
          },
        ]
      return mock
        ? []
        : [
            {
              name: 'HTTP Mock 命中',
              status: 'skipped',
              detail: '本轮未对 HTTP Mock 的命中次数执行断言。',
            },
          ]
    }
    return [e]
  })
}
