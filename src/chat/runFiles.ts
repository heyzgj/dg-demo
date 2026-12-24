import {readSaveRoute} from '../templateRepair'
import { cacheResource, iamRule, saveResultText } from '../taskValidation'
import { templateRefTable, templateServiceList, templateVisibilityLabel } from '../templateDefinition'
import { iamForTask, iamHelp, iamLinks } from '../permissions'
import {
  currentEvidence,
  changeScope,
  testGuidance,
  usableEnvironment,
  verifiedOutcome,
} from './handoff'
import { reclamationFile } from '../taskWorkspace'
import { instanceCreateInput } from '../instanceCreateInput'
import type { DemoState, Task } from '../types'
import {
  assetCheckReport,
  evidenceList,
  intakeReport,
  templateRepairReport,
} from './reports'
import { fluxData, fluxMocks, fluxTraffic } from '../flux'
import { baselineMaterials, type MaterialCategory } from '../platform/baselineData'
import { reportDetails, sandboxEntities } from './reportDetails'

export interface RunFile {
  path: string
  title: string
  body: string
  primary?: boolean
  revisionLabel?: string
}
type Json = string | number | boolean | null | Json[] | { [key: string]: Json }
type Material = RunFile & { kind: 'data' | 'mock' | 'traffic'; target: string }

const q = (value: string) => JSON.stringify(value)
const scalar = (v: Json): string =>
  typeof v === 'string' ? q(v) : JSON.stringify(v)
function yaml(value: Json, indent = 0): string {
  const pad = ' '.repeat(indent)
  if (value === null || typeof value !== 'object') return pad + scalar(value)
  if (Array.isArray(value))
    return value.length
      ? value
          .map((v) => {
            const inner = yaml(v, indent + 2).slice(indent + 2)
            return pad + '- ' + inner
          })
          .join('\n')
      : pad + '[]'
  return Object.entries(value)
    .map(([k, v]) => {
      if (v === null || typeof v !== 'object' || !Object.keys(v).length)
        return pad + k + ': ' + scalar(v)
      return pad + k + ':\n' + yaml(v, indent + 2)
    })
    .join('\n')
}
function file(
  path: string,
  title: string,
  body: string | Json,
  primary = false,
  revisionLabel?: string,
): RunFile {
  const text =
    typeof body === 'string'
      ? body
      : path.endsWith('.json')
        ? JSON.stringify(body, null, 2)
        : yaml(body)
  return { path, title, body: text.trimEnd() + '\n', primary, revisionLabel }
}
const psmGateway = 'flux.ai.gateway'
const isDaily = (t: Task) =>
  t.branch === 'daily-success' || t.variant === 'daily-success'
const isStartupFailure = (t: Task) =>
  t.branch === 'startup-blocked' || t.variant === 'startup-blocked'
const isBatch = (t: Task) =>
  t.caseId === 3 && !t.draft && !t.branch && !t.templateId
const isTemplate = (t: Task) =>
  !!t.draft ||
  [
    'agent-template',
    'modify-template',
    'template-repair',
    'poc-template',
    'draft',
  ].includes(t.branch ?? '') ||
  t.variant === 'poc-template'

function materialFiles(t: Task): Material[] {
  const sb = t.sandbox
  if (!sb) return []
  const configRun = isDaily(t)
  const gateway =
    sb.services.find((s) => s.psm === psmGateway)?.psm ??
    sb.services[0]?.psm ??
    psmGateway
  const records: Material[] = []
  const add = (
    kind: Material['kind'],
    path: string,
    title: string,
    body: Json | string,
    target: string,
  ) => records.push({ ...file(path, title, body), kind, target })
  if (configRun) {
    const names = [
      'agent-identity-0',
      'agent-identity-1',
      'agent-workspace-0',
      'agent-workspace-1',
      'operation-failed',
      'operation-succeeded',
    ]
    names.forEach((name, i) => {
      const table =
        i < 2 ? 'agent_identity' : i < 4 ? 'agent_workspace' : 'agent_operation'
      const id = 'demo-' + name
      const target = {
        environment: 'demo',
        kind: 'mysql_database',
        name: sb.db,
      }
      const verbs = ['execute', 'query']
      const sql = [
        'INSERT INTO ' +
          table +
          " (id, fixture_label) VALUES ('" +
          id +
          "', '" +
          name +
          "') ON DUPLICATE KEY UPDATE fixture_label=VALUES(fixture_label)",
        'SELECT id, fixture_label FROM ' + table + " WHERE id = '" + id + "'",
      ]
      add(
        'data',
        fluxData[i],
        name,
        {
          schema_version: 'middleware-cli-command-set/v1',
          material_label: name,
          owner_psm: gateway,
          conflict_policy: 'upsert-test-row',
          target,
          dependencies: i > 1 ? [names[i % 2]] : [],
          commands: verbs.map((verb, n) => ({
            sequence: n + 1,
            phase: n === 0 ? 'load' : 'verify',
            verb: ['mysql', verb, sb.db],
            args: [sql[n]],
            declared_api_path: '/v1/mysql/' + sb.db + '/' + verb,
            execution_target: target,
            ...(n ? { expect: { result: 'non-empty' } } : {}),
          })),
        },
        sb.db,
      )
    })
    const redisTarget = {
      environment: 'demo',
      kind: 'redis_instance',
      name: 'demo.redis.gateway',
    }
    const redisCommands = ['allowed', 'denied', 'expired'].flatMap(
      (state, i) => {
        const key = 'demo:iam:' + state
        return [
          ['SET', key, state, 'EX', '60'],
          ['GET', key],
          ['TTL', key],
        ].map((args, n) => ({
          sequence: i * 3 + n + 1,
          phase: n === 0 ? 'load' : 'verify',
          verb: ['redis', 'command', redisTarget.name],
          args,
          declared_api_path: '/v1/redis/' + redisTarget.name + '/commands',
          execution_target: redisTarget,
          ...(n ? { expect: { result: 'non-empty' } } : {}),
        }))
      },
    )
    add(
      'data',
      fluxData[6],
      'IAM 缓存样本',
      {
        schema_version: 'middleware-cli-command-set/v1',
        material_label: 'iam-cache-states',
        owner_psm: gateway,
        target: redisTarget,
        commands: redisCommands,
      },
      redisTarget.name,
    )
    for (const [i, name] of ['workspace-profile', 'open-message'].entries()) {
      const host = i === 0 ? 'paas-gw.byted.org' : 'fsopen.bytedance.net'
      add(
        'mock',
        fluxMocks[i],
        name,
        {
          [host]: [
            {
              name,
              method: 'GET',
              path: '/fixtures/' + name,
              response: { status: 200, body: { sample: name } },
            },
          ],
        },
        host,
      )
    }
    add(
      'traffic',
      fluxTraffic,
      '统一流量配置',
      {
        schema_version: 1,
        ingress_routes: [{ target_psm: gateway, route: 'same_lane' }],
        mockrule: { http: [] },
        middlewares: {},
        tcc: {
          'flux.ai.delivery': { startup: 'demo' },
          'flux.ai.lark_proxy': { mode: 'fixture' },
        },
      },
      '当前实例',
    )
    return records
  }
  if (sb.saveValidation)
    add('data', 'payloads/data/' + gateway + '/pending-save.json', '待保存数据', {
      owner_psm: gateway, target: cacheResource(sb),
      commands: [{ args: ['SET', sb.saveValidation.key, 'pending'] }, { args: ['GET', sb.saveValidation.key] }],
    }, cacheResource(sb))
  const baselinePaths = new Set<string>()
  for (const snapshot of sb.baselines ?? []) {
    const categories: [MaterialCategory, Material['kind'], string[]][] = [
      ['Data', 'data', sb.data], ['Mock', 'mock', sb.mocks], ['Traffic', 'traffic', sb.traffic ?? []],
    ]
    for (const [category, kind, selected] of categories) {
      for (const row of baselineMaterials(snapshot, category)) {
        if (!selected.includes(row.file) || baselinePaths.has(row.file)) continue
        baselinePaths.add(row.file)
        if (row.raw) add(kind, row.file, row.name, row.raw, row.target)
      }
    }
  }
  for (const [i, d] of sb.data.entries()) {
    if (baselinePaths.has(d)) continue
    const base = d.split('/').at(-1) ?? ''
    const sql = base.endsWith('.sql')
    const fallback = d.startsWith('ALTER')
      ? 'schema-change.sql'
      : d.includes('TTL')
        ? 'cache-fixture.json'
        : 'seed-' + (i + 1) + '.json'
    const path =
      d === t.repair?.temporaryData
        ? d
        : 'payloads/data/' + gateway + '/' + (sql ? base : fallback)
    if (records.some((r) => r.path === path)) continue
    let body: Json | string
    if (d.startsWith('ALTER'))
      body = '-- 本次隔离实例的 Schema 变更\n' + d + ';'
    else if (d.includes('TTL')) {
      const key = d.split(' · ')[0],
        ttl = Number(d.match(/TTL (\d+)/)?.[1] ?? 5)
      body = {
        schema_version: 1,
        material_label: 'cache-fixture',
        target: { kind: 'redis_instance', name: sb.id + '-redis' },
        commands: [
          { phase: 'load', args: ['SET', key, sb.cacheValidation?.origin ?? 'demo', 'EX', String(ttl)] },
          { phase: 'verify', args: ['TTL', key] },
        ],
      }
    } else if (d === t.repair?.temporaryData) {
      body = {
        scope: 'task',
        endpoint: 'POST /v1/agents/save',
        match_by: 'business_key',
        expected_saved_rows: 1,
        source: '保存回归用例',
      }
    } else if (sql)
      body =
        '-- ' +
        d +
        ' · 演示种子数据\n-- 目标数据库 ' +
        sb.db +
        "\nINSERT INTO sandbox_fixture (fixture_key, scenario)\nVALUES ('fixture-" +
        (i + 1) +
        "', '" +
        base.replace(/\.sql$/, '').replaceAll("'", "''") +
        "');"
    else body = { source: d, target: sb.db, scope: 'task' }
    add('data', path, d, body, d.includes('TTL') ? sb.id + '-redis' : sb.db)
  }
  sb.mocks.forEach((m, i) => {
    if (m === iamRule && sb.saveValidation) {
      add('mock', 'payloads/mock/iam-authorize.json', iamRule, { name: iamRule, operation: 'iam.authorize',
        scope: sb.lane, response: sb.saveValidation.rule }, sb.id)
      return
    }
    if (baselinePaths.has(m)) return
    if (m === t.repair?.mockRule) return // This rule lives in the template route file below.
    if (m === t.repair?.temporaryMock) {
      add(
        'mock',
        m,
        '本任务 IAM 超时模拟',
        {
          scope: 'task',
          operation: 'iam.authorize',
          behavior: 'timeout_once',
          match: { scenario: 'fault-injection' },
        },
        sb.id,
      )
      return
    }
    add(
      'mock',
      'payloads/mock/' + gateway + '/rule-' + (i + 1) + '.json',
      m,
      {
        schema_version: 1,
        rules: [
          {
            name: 'fixture-' + (i + 1),
            method: m.split(/\s|:/)[0],
            behavior: m.includes('timeout')
              ? { type: 'delay', milliseconds: 2000 }
              : { type: 'fixture', description: m },
          },
        ],
      },
      sb.id,
    )
  })
  const route = readSaveRoute(sb)
  if (t.repair && route) {
    const legacy = route.mock
    add(
      'traffic',
      t.repair.routeFile,
      '正常保存路由',
      {
        ...(t.repair.templateId ? { template_id:t.repair.templateId } : {}),
        sandbox_id: sb.id,
        route: {
          method: 'POST',
          path: '/v1/agents/save',
          target: legacy
            ? { mock: 'legacy-save-stub' }
            : { service: 'flux.ai.delivery', lane: sb.lane },
        },
      },
      sb.id,
    )
    return records
  }
  const remainingTraffic = sb.traffic?.filter(path => !baselinePaths.has(path)) ?? []
  if (remainingTraffic.length)
    add(
      'traffic',
      isStartupFailure(t) ? fluxTraffic : 'payloads/traffic/config.json',
      '统一流量配置',
      {
        schema_version: 1,
        ingress_routes: remainingTraffic.filter(route => !/\.(json|yaml)$/.test(route)).map(route => ({ route })),
        mockrule: { http: [], rpc: [] },
        tcc: {},
      },
      sb.id,
    )
  return records
}

// Older immutable attachments may predate revision labels. Read only the saved
// opening verdict so archived evidence cannot be mistaken for the current state.
export function revisionForFile(f: RunFile) {
  if (f.revisionLabel || f.path !== 'reports/environment.md')
    return f.revisionLabel
  const verdict = f.body.split(/\n\s*\n/)[1] ?? ''
  if (verdict.includes('已回收')) return '实例已回收'
  if (/尚未就绪|未就绪/.test(verdict)) {
    const count = verdict.match(/\d+\/\d+/)?.[0]
    return '启动受阻' + (count ? ' · ' + count + ' 就绪' : '')
  }
  if (verdict.includes('环境已就绪')) return '环境已就绪'
  if (/等待|待授权|需为本实例/.test(verdict)) return '待确认或授权'
}
function environmentRevision(t: Task, state: DemoState) {
  const sb = t.sandbox!
  if (sb.status === 'reclaimed') return '实例已回收'
  const count =
    sb.services.filter((s) => s.ready ?? sb.readiness !== 'not-ready').length +
    '/' +
    sb.services.length
  if (sb.readiness === 'not-ready') return '启动受阻 · ' + count + ' 就绪'
  const request = t.caseId === 7 ? iamForTask(t, state) : undefined
  if (request) {
    if (request.verification === 'succeeded') return '真实 IAM 复验通过'
    if (request.status === 'pending') return '等待 IAM 审批'
    if (request.verification === 'running') return '真实 IAM 复验中'
    if (request.status === 'rejected') return 'IAM 申请未获批'
  }
  if (t.caseId === 7 && (t.status === 'blocked' || t.status === 'waiting'))
    return '待 IAM 授权'
  const failedCheck = t.evidence.find((e) => e.status === 'failed')
  if (failedCheck) return failedCheck.name + '未通过'
  if (t.status === 'blocked' || t.status === 'waiting') return '等待确认'
  const outcome = verifiedOutcome(t)
  if (outcome) return outcome.label
  return (
    (isStartupFailure(t) ? '原实例恢复' : '启动完成') + ' · ' + count + ' 就绪'
  )
}

export function recoveryGuidance(t: Task) {
  const unresolved =
    t.sandbox?.services.filter((service) => service.ready === false) ?? []
  return unresolved.map(service => {
    if (service.psm === 'flux.ai.delivery') return '请平台研发检查 Delivery 的注册保留规则。'
    if (service.psm === psmGateway) return '请 Gateway 负责人检查启动日志中的 BCC 等待原因。'
    return '请服务负责人检查 ' + service.psm + ' 的就绪状态。'
  }).join('') + '有进展后，在原实例重新检查服务状态。'
}
function envReport(t: Task, materials: Material[], demo: DemoState) {
  const sb = t.sandbox!
  if (sb.saveValidation?.receipts.length) {
    const results = sb.saveValidation.receipts
    const fixed = t.evidence.some(e => e.name === '依赖恢复后重试')
    const verification = sb.saveValidation.lastVerification
    const rows = fixed ? (verification ? results.filter(r => verification.includes(r.logId)) : results.slice(-3)) : results.slice(0, 1)
    return ['# 保存接口验证报告', '', sb.status === 'reclaimed' ? '实例已回收，以下为验证时的记录。' : '',
      fixed ? saveResultText(t) : t.firstEvidence?.[0]?.detail,
      '', '验证目标：' + t.prompt.split('\n')[0],
      ...(fixed && t.branch !== 'inspect-save' ? ['', 'Delivery 的超时分支改为返回可重试错误并保留待保存状态。原部署 `' +
        results[0].build + '`，复验部署 `' + rows[0].build + '`。'] : []),
      '', '## 运行环境', '', '实例 `' + sb.id + '` · 泳道 `' + sb.lane + '`',
      '', '| 服务 | 基准 | 实际部署版本 |', '| --- | --- | --- |',
      ...sb.services.map(v => '| ' + v.psm + ' | ' + v.version + ' | ' + (v.deployedVersion ?? v.runtimeVersion ?? '未记录') + ' |'),
      '', '## 请求与回读', '', '`POST /v1/agents/save` · IAM 规则 `' + iamRule + '`',
      ...(rows.at(-1)?.at ? ['验证时间 ' + rows.at(-1)!.at] : []),
      '', '| 业务键 | IAM 命中 | HTTP / 错误 | 可重试 | 保存状态 | 数据库成功记录 | LogID |',
      '| --- | --- | --- | --- | --- | --- | --- |',
      ...rows.map(r => '| `' + r.key + '` | ' + (r.rule === 'timeout' ? '超时' : '允许') + ' | ' +
        r.http + (r.error ? ' / ' + r.error : '') + ' | ' + (r.retryable ? '是' : '否') + ' | ' +
        r.before + ' → ' + r.after + ' | ' + r.rows + ' | `' + r.logId + '` |'),
      '', 'Redis `' + cacheResource(sb) + '` · MySQL `' + sb.db + '`',
      '', '[查看逐笔请求与回读](../evidence/save-requests.json)',
      ...reportDetails(demo, t.owner, sandboxEntities(sb))].filter(v => v !== undefined).join('\n')
  }
  if (t.caseId === 2 && sb.cacheValidation) {
    const c = sb.cacheValidation
    return ['# 缓存过期验证报告', '', t.result, '', '实例 `' + sb.id + '` · 泳道 `' + sb.lane + '`',
      '', 'Redis `' + cacheResource(sb) + '` · Key `' + c.key + '` · TTL ' + c.ttl + ' 秒',
      '', '| 服务 | 基准 | 实际部署版本 |', '| --- | --- | --- |',
      ...sb.services.map(v => '| ' + v.psm + ' | ' + v.version + ' | ' + (v.deployedVersion ?? v.runtimeVersion ?? '未记录') + ' |'),
      '', '## 读取记录', '', ...(sb.serviceLogs ?? []).filter(log => log.message.startsWith(c.key + ' elapsed=')).map(log => '- `' + log.message + '`'),
      ...reportDetails(demo, t.owner, sandboxEntities(sb))].join('\n')
  }
  const ready =
    sb.readiness ??
    (t.status === 'blocked' || t.evidence.some((e) => e.status === 'failed')
      ? 'not-ready'
      : 'ready')
  const reclaimed = sb.status === 'reclaimed'
  const evidence = currentEvidence(t, demo)
  const iam = t.caseId === 7
  const request = iam ? iamForTask(t, demo) : undefined
  const failed = evidence.filter((e) => e.status === 'failed')
  const readyCount = sb.services.filter(
    (s) => s.ready ?? ready === 'ready',
  ).length
  const services = sb.services.map(
    (s) =>
      '| ' +
      s.psm +
      ' | ' +
      s.version +
      ' | ' +
      (s.phase ?? (s.ready === false ? '尚未就绪' : 'ready')) +
      ' | ' +
      (s.deployedVersion ?? s.runtimeVersion ?? s.code) +
      ' | ' +
      (s.ready === false ? '未核验' : (s.deployedVersion ?? s.runtimeVersion ?? s.code)) +
      ' |',
  )
  const state = reclaimed
    ? '实例已回收，已结束测试。当前不可调用。'
    : ready !== 'ready'
      ? '环境尚未就绪。当前 ' +
        readyCount +
        '/' +
        sb.services.length +
        ' 个服务就绪，保留原实例供排查。'
      : t.status === 'blocked' || t.status === 'waiting'
        ? '服务已启动，本次验证仍待授权或确认范围。'
        : failed.length
          ? '实例仍在运行。本次验证未通过的检查项为 ' +
            failed.map((e) => e.name).join('、') +
            '。'
          : (verifiedOutcome(t)?.text ??
            (isStartupFailure(t)
              ? '原实例复查完成，环境已就绪。'
              : '环境已就绪。') +
              readyCount +
              '/' +
              sb.services.length +
              ' 个服务可以在本次泳道中测试。')
  const iamScope =
    !iam || reclaimed
      ? ''
      : request?.verification === 'running'
        ? '真实 IAM 调用权限已获批，正在原实例复验。'
        : request?.verification === 'succeeded'
          ? '真实 IAM 调用路径已在原实例通过复验。'
          : t.branch === 'mock'
            ? '本轮仅验证实例内的 IAM Mock。'
            : t.branch === 'other'
              ? '本轮验证独立的数据读写，真实 IAM 调用尚未执行。'
              : request?.status === 'pending'
                ? '服务已启动，真实 IAM 联调正在等待权限审批。'
                : request?.status === 'rejected'
                  ? '权限申请未获批准。服务仍在运行，真实 IAM 调用尚未执行。'
                  : t.status === 'blocked' || t.status === 'waiting'
                    ? '服务已启动。真实 IAM 调用尚未执行，需为本实例开通调用权限。'
                    : ''
  const lines = [
    '# 环境交付记录',
    '',
    iamScope || state,
    '',
    ...(usableEnvironment(t)
      ? [
          [changeScope(t), testGuidance(t, demo)].filter(Boolean).join('\n\n'),
          '',
        ]
      : []),
    t.title + ' · ' + t.owner + ' · 本地模拟',
    '',
    '## 实例与服务',
    '',
    '- 实例：`' + sb.id + '`',
    '- 业务泳道：`' + sb.lane + '`',
    '- 生命周期：' + sb.status,
    (iam && !reclaimed ? '- 服务就绪状态：' : '- 当前可用性：') +
      (reclaimed ? '不可调用' : ready),
    ...(t.configId ? ['- 配置 ID：`' + t.configId + '`'] : []),
    ...(isDaily(t) || isStartupFailure(t)
      ? [
          '- 配置资源：11 项，其中 3 个 TCE 服务、1 个 MySQL、2 个 Redis、2 个 BMQ、2 个 RocketMQ 和 1 个 MongoDB。',
        ]
      : []),
    '- 启动方式：' +
      (t.startupMode === 'config'
        ? 'config · 服务端自动初始化'
        : 'deferred · 依据准备计划执行'),
    '',
    '| 服务 | 引用资产 | ' +
      (reclaimed ? '回收前状态' : '运行状态') +
      ' | 已解析版本 | ' +
      (reclaimed ? '回收前运行版本' : '实际运行版本') +
      ' |',
    '| --- | --- | --- | --- | --- |',
    ...services,
    '',
    reclaimed ? '## 回收前最后一次核验' : '## 最近一次核验',
    '',
    evidenceList(evidence),
  ]
  if (iam) {
    const links = iamLinks(t, demo)
    const help = iamHelp(t, demo)
    lines.push(
      '',
      '## 真实 IAM 联调权限',
      '',
      '- 调用能力：`iam.authorize:invoke`',
      '- 调用身份：实例 `' + sb.id + '` 的 Sandbox 调用身份',
      ...(request
        ? [
            '- 申请来源：' +
              (request.source === 'agent' ? 'Agent 代申请' : 'Bits 自助申请'),
          ]
        : []),
      ...(help ? ['', help] : []),
      ...links.flatMap((link) => [
        '',
        '[' + link.label + '](#/bits/' + link.path + ')',
      ]),
    )
  }
  if (usableEnvironment(t)) {
    lines.push(
      '',
      '## 怎么使用',
      '',
      '调用目标仍为上表中的业务 PSM。将客户端业务 env 设为 `' +
        sb.lane +
        '`，通过服务发现发起请求。',
    )
  } else if (!reclaimed && !iam) {
    lines.push(
      '',
      '## 下一步',
      '',
      ready === 'not-ready'
        ? isStartupFailure(t)
          ? recoveryGuidance(t)
          : '请先恢复未就绪服务，再在同一实例核对注册和就绪状态。'
        : '依据未通过的断言继续排查，并在原实例复验。',
    )
  }
  if (materials.length)
    lines.push(
      '',
      reclaimed ? '## 已归档的材料副本' : '## 采用材料',
      '',
      ...materials.map((m) => '- `' + m.path + '` · ' + m.title),
    )
  if (isDaily(t))
    lines.push(
      '',
      '## 核验范围',
      '',
      '服务端按完整配置应用材料。MySQL 和 Redis 的读数只代表取样时刻，短 TTL 缓存会自然到期。外部业务入口的连通性需要单独核验。',
    )
  if (isStartupFailure(t))
    lines.push(
      '',
      '## 材料范围',
      '',
      '本次采用统一流量配置。12 份可选的场景数据未载入。',
    )
  lines.push(...reportDetails(demo, t.owner, sandboxEntities(sb)))
  return lines.join('\n')
}

export function filesForTask(t: Task, state: DemoState): RunFile[] {
  const available: RunFile[] = []
  const receipt = reclamationFile(t)
  if (receipt) available.push(receipt)
  const ended = ['completed', 'blocked', 'waiting'].includes(t.status)
  if (!t.prompt || t.status === 'idle') return available
  const operations = t.steps.slice(0, t.progress)
  const details = operations
    .map(
      (st) =>
        '### ' +
        st.title +
        '\n\n' +
        st.detail +
        '\n\n' +
        st.tools
          .map((x) => '- ' + x.name + '：' + x.output.replaceAll('\n', '；'))
          .join('\n'),
    )
    .join('\n\n')
  if (t.definitionRequest) {
    const { definition, stage, message, fromBits } = t.definitionRequest
    const body = ['# 环境模板定义', '',
      definition.name + '（`' + definition.id + '`）' + (fromBits ? '' : ' · ' + templateVisibilityLabel(definition.visibility)),
      '维护者：' + t.owner, '', fromBits ? templateServiceList(definition) : templateRefTable(definition), '',
      stage === 'saved' ? '已保存。使用 ' + definition.id + ' 准备验证环境。' :
        stage === 'review' ? '待确认保存。' : message,
      ...reportDetails(state, t.owner, {
        templates: stage === 'saved' ? [definition.id] : [],
      }),
    ].join('\n')
    return [...available, file('reports/template-definition.md', '环境模板定义', body, true,
      stage === 'saved' ? '维护者已保存' : stage === 'review' ? '待维护者确认' : '未保存')]
  }
  if (!t.repair && isTemplate(t)) {
    // Keep an old turn's attachment intact. Present-day template work uses its saved references.
    const tm = t.templateSnapshot ?? state.templates.find(x => x.id === t.templateId && (x.owner === t.owner || x.visibility === 'Public'))
    if (ended && tm && tm.definition) available.push(file('reports/template-definition.md', '环境模板定义',
      ['# 环境模板定义', '', tm.name + '（`' + tm.id + '`） · ' + templateVisibilityLabel(tm.visibility),
        '', templateRefTable(tm.definition), ...reportDetails(state,t.owner,{templates:[tm.id]})].join('\n'), true))
    return available
  }
  const batch = t.batchId
    ? state.batches.find((b) => b.id === t.batchId)
    : undefined
  const assetCheck =
    t.assetCheck ??
    (t.caseId === 9
      ? batch?.items.find((item) => t.targetPsms.includes(item.psm))?.check
      : undefined)
  if (assetCheck) {
    available.push(assetCheckReport(assetCheck, state, t))
    return available
  }
  if (!t.repair && t.caseId !== 9 && (isBatch(t) || t.batchId)) {
    if (t.progress || t.batchId) available.push(intakeReport(t, state, batch))
    return available
  }
  if (
    t.caseId === 9 ||
    (ended && !t.sandbox && !t.steps.length) ||
    (t.status === 'blocked' && !t.sandbox)
  ) {
    if (ended)
      available.push(
        file(
          'reports/' +
            (t.status === 'blocked' ? 'access-check' : 'asset-check') +
            '.md',
          t.status === 'blocked' ? '资源访问检查记录' : '资产检查记录',
          [
            '# ' + t.title,
            '',
            t.result,
            '',
            details,
            ...t.record.map((r) => '- ' + r),
          ].join('\n'),
          true,
        ),
      )
    return available
  }
  const sb = t.sandbox
  const materials = materialFiles(t)
  const mode = t.startupMode ?? 'deferred'
  const resources = t.targetPsms.map((psm) => ({ resource_type: 'tce', psm }))
  if (isDaily(t) || isStartupFailure(t))
    resources.push(
      ...[
        ['rds', 'demo.mysql.flux'],
        ['redis', 'demo.redis.gateway'],
        ['redis', 'demo.redis.delivery'],
        ['bmq', 'demo.bmq.events'],
        ['bmq', 'demo.bmq.retry'],
        ['rocketmq', 'demo.rocketmq.producer'],
        ['rocketmq', 'demo.rocketmq.consumer'],
        ['mongo', 'demo.mongo.workspace'],
      ].map(([resource_type, psm]) => ({ resource_type, psm })),
    )
  available.push(
    file('sandbox-spec.yaml', '环境输入', {
      schema_version: 1,
      environment: {
        ...(t.repair
          ? {
              ...(t.repair.templateId ? { template_id:t.repair.templateId } : {}),
              availability_check: [
                '保存请求到达 Delivery',
                '按相同业务键回读 1 条记录',
              ],
            }
          : {}),
        ...(t.configId ? { config_id: t.configId } : {}),
        ...((mode === 'config' && t.configId) || t.repair
          ? {}
          : {
              resources: t.targetPsms.map((psm) => ({
                resource_type: 'tce',
                psm,
              })),
            }),
        ...((t.caseId === 4 || t.caseId === 5) && !isDaily(t)
          ? { availability_check: ['IAM 超时返回可重试错误并保留待保存状态', '依赖恢复后同笔数据提交成功', '正常保存成功'] }
          : {}),
      },
      context: { purpose: t.prompt },
      source_refs: ['用户对话'],
    }),
  )
  if (t.progress > 0 || sb || t.coldStart)
    available.push(
      file('preparation-plan.yaml', '资源与材料准备计划', {
        schema_version: 1,
        sandbox_spec: 'sandbox-spec.yaml',
        environment: { ...(t.configId ? { config_id: t.configId } : {}) },
        resources,
        data: isDaily(t)
          ? fluxData
          : materials.filter((m) => m.kind === 'data').map((m) => m.path),
        mock: isDaily(t)
          ? fluxMocks
          : materials.filter((m) => m.kind === 'mock').map((m) => m.path),
        traffic: isDaily(t)
          ? [fluxTraffic]
          : materials.filter((m) => m.kind === 'traffic').map((m) => m.path),
        startup: {
          mode,
          reason:
            mode === 'config'
              ? '完整复用配置，服务端初始化'
              : '使用本次选定资源与独立材料',
        },
      }),
    )
  if (
    operations.some((st) =>
      st.tools.some((op) => op.name === '保存 PSM 环境资产'),
    )
  ) {
    available.push(
      file(
        'evidence/preparation.md',
        'PSM 资产分析记录',
        '# PSM 资产分析记录\n\n' + details,
      ),
    )
  }
  if (!sb) return available
  if (mode === 'deferred') {
    const raw = sb.creationConfigRaw ?? instanceCreateInput(t, sb.services)
    if (raw) available.push(file('payloads/sandbox-create.json', '实例创建输入', raw))
  }
  available.push(
    file('results/sandbox.json', '实例与泳道回执', JSON.stringify({
      template_ref: sb.templateRef,
      ...(sb.baselines ? {
        reference_policies: t.templateSnapshot?.definition?.refs,
        resolved_baselines: sb.baselines,
      } : {}),
      id: sb.id,
      lane: sb.lane,
      lifecycle: sb.status,
      services: sb.services.map((s) => ({
        psm: s.psm,
        asset_version: s.version,
        ready: sb.status === 'running' && (s.ready ?? true),
        resolved_version: s.runtimeVersion ?? s.code,
        ...((s.deployedVersion || s.runtimeVersion) && (s.ready === true || (isStartupFailure(t) && sb.readiness !== 'unknown')) ? { deployed_version: s.deployedVersion ?? s.runtimeVersion } : {}),
        running_version:
          sb.status === 'reclaimed' || s.ready === false
            ? null
            : (s.deployedVersion ?? s.runtimeVersion ?? s.code),
      })),
    }, null, 2)),
  )
  available.push(...materials)
  if (materials.length)
    available.push(
      file('results/injection.yaml', '材料应用记录', {
        sandbox_id: sb.id,
        ...(isDaily(t) && t.evidence.some((e) => e.name === '初始化数据回读')
          ? {
              readback: {
                mysql_selects: 6,
                rows_per_select: 1,
                redis_get_nonempty: 3,
                redis_ttl_seconds_at_check: [42, 41, 41],
                business_hits: 'not-tested',
              },
            }
          : {}),
        files: materials.map((m) => ({
          file: m.path,
          target: m.target,
          applied_by: mode === 'config' ? 'apisvr' : 'skill',
          status: 'applied',
        })),
      }),
    )
  if (ended || sb.readiness || t.firstEvidence?.length)
    available.push(
      file('results/startup.yaml', '服务启动核验', {
        sandbox_id: sb.id,
        ...(sb.status === 'reclaimed'
          ? { scope: 'last_startup_before_reclamation' }
          : {}),
        mode,
        services: sb.services.map((s) => ({
          psm: s.psm,
          asset_version: s.version,
          code_revision: s.code,
          resolved_version: s.runtimeVersion ?? s.code,
          runtime_version:
            s.ready === false ? null : (s.deployedVersion ?? s.runtimeVersion ?? s.code),
          ready: s.ready ?? true,
          phase: s.phase ?? 'ready',
        })),
        checks: sb.checks,
      }),
    )
  const readback = t.evidence.find((e) => e.name === '种子数据回读')
  if (readback)
    available.push(
      file(
        'evidence/data-readback.md',
        '数据回读记录',
        '# 数据回读记录\n\n实例 `' +
          sb.id +
          '` · 数据库 `' +
          sb.db +
          '`\n\n' +
          readback.detail,
      ),
    )
  if (sb.saveValidation?.receipts.length)
    available.push(file('evidence/save-requests.json', '保存请求与回读', JSON.stringify({
      instance: sb.id, lane: sb.lane, endpoint: 'POST /v1/agents/save',
      rule: iamRule, requests: sb.saveValidation.receipts,
    }, null, 2)))
  if (t.firstEvidence?.length)
    available.push(
      file(
        isStartupFailure(t)
          ? 'evidence/startup-blocked.md'
          : 'evidence/first-run.md',
        isStartupFailure(t) ? '历史 · 首次启动阻塞记录' : '历史 · 首轮验证记录',
        '# 历史核验记录\n\n以下是首次核验时保存的快照。当前实例的检查结果请查看 `reports/environment.md`。\n\n' +
          evidenceList(t.firstEvidence),
      ),
    )
  const checkingIam = t.caseId === 7 && !!iamForTask(t, state)
  if (ended || checkingIam || t.firstEvidence?.length) {
    const latest = currentEvidence(t, state)
    available.push(
      file('results/readiness.yaml', '可用性核验', {
        sandbox_id: sb.id,
        ...(sb.status === 'reclaimed'
          ? { checks_scope: 'last_check_before_reclamation' }
          : {}),
        conclusion:
          sb.status === 'reclaimed'
            ? 'reclaimed'
            : (sb.readiness ??
              (latest.some((e) => e.status === 'failed') ||
              t.status === 'blocked'
                ? 'not-ready'
                : 'ready')),
        checks: latest.map((e) => ({
          name: e.name,
          outcome: e.status,
          evidence: e.detail,
        })),
      }),
    )
  }
  if (t.repair && (t.repair.firstTrace || ended))
    available.push(templateRepairReport(t, state))
  else if (ended || checkingIam)
    available.push(
      file(
        'reports/environment.md',
        sb.status === 'reclaimed'
          ? '已回收环境记录'
          : t.status === 'blocked' || sb.readiness === 'not-ready'
            ? '环境核验报告'
            : '环境交付记录',
        envReport(t, materials, state),
        true,
        environmentRevision(t, state),
      ),
    )
  return available
}
export { isDaily, isStartupFailure }
