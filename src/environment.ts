import { parse } from 'yaml'
import type { AnalysisStatusKind } from './platform/psmAnalysis'
import { searchServices } from './psmDirectory'
import { environmentMap } from './platform/environmentMap'
import { touchAssetActivity } from './assetActivity'
import { assetVersions, canViewPsmConfig, hasUseAccess } from './psmIntake'
import { templateBuilds, templateFromInput, type TemplateInput } from './templateCreation'
import { templateServices } from './platform/templateReferences'
import { psmDirectories } from './platform/psmConfiguration'
import type { Asset, AssetVersion, DemoState, Template, User } from './types'

export type EnvFile = { path: string; raw: string }
export type EnvObject = Template | Asset
export type EnvOperation = '创建环境' | '调整服务' | '修改配置' | '环境保鲜'
type Job = {
  operation: EnvOperation
  psms: string[]
  files: EnvFile[]
  owner: User
  ticks: number
  retry?: boolean
  base?: string
}
type Change = {
  time: string
  actor?: User
  operation: EnvOperation
  version?: number
  summary: string
  error?: string
}
export type Environment = {
  submission?: string
  version: number
  files: EnvFile[]
  history: Change[]
  job?: Job
  failure?: { reason: string; draft: Job }
}

export const envId = (obj: EnvObject) => ('psm' in obj ? obj.psm : obj.id)
export const members = (obj: EnvObject) =>
  'psm' in obj ? [obj.psm] : templateServices(obj).map((r) => r.psm)
export const statusOptions: [string, string][] = [
  ['all', '全部状态'],
  ['ready', '可用'],
  ['running', '分析中'],
  ['updating', '更新中'],
  ['failed', '失败'],
]
// In this demo only the creator maintains a business environment. Reading a PSM
// does not grant permission to publish to the shared default configuration.
export function canMaintainEnvironment(s: DemoState, obj: EnvObject, user = s.user) {
  return 'owner' in obj && obj.owner === user && members(obj).every(psm => canViewPsmConfig(s, psm, user))
}

export function envStatus(obj: EnvObject) {
  const env = obj.environment
  if (env?.job) return env.version ? 'updating' : 'running'
  if (env?.failure && !env.version) return 'failed'
  return 'ready'
}
export function singleFilter(asset: Asset, status: AnalysisStatusKind) {
  if (asset.environment?.job || (status === 'in-progress' && asset.version && asset.version !== '—'))
    return 'updating'
  if (asset.environment?.failure && !asset.environment.version) return 'failed'
  return status === 'in-progress' ? 'running' : status
}
export function stageOf(job: Job) {
  if (job.operation === '修改配置') return '正在检查配置'
  if (job.ticks < 2) return '正在分析服务依赖'
  if (job.ticks < 4) return '正在检查共享数据与流量规则'
  return '正在检查环境配置'
}

function json(path: string, value: unknown): EnvFile {
  return { path, raw: JSON.stringify(value, null, 2) + '\n' }
}

// The demo analyzes one service group at a time. It never writes merged output
// back into the individual PSM baselines. A local Delivery supersedes its stub.
export function groupFiles(psms: string[]): EnvFile[] {
  const localDelivery = psms.includes('flux.ai.delivery')
  return psms.flatMap((psm) => {
    const key = psm.split('.').at(-1)
    const prefix = psm + '/default/'
    const rpc: Record<string, unknown> = {}
    if (psm === 'flux.ai.gateway' && !localDelivery) {
      rpc['flux.ai.delivery'] = {
        protocols: {
          thrift: {
            rules: [
              {
                rule_id: 'delivery-save',
                action: 'mock',
                service: 'DeliveryService',
                method: 'Save',
                mock_data: '{"ok":true}',
              },
            ],
            fallback: { action: 'reject' },
          },
        },
      }
    }
    const http =
      psm === 'flux.ai.gateway'
        ? {
            'iam.example.com': {
              rules: [
                {
                  rule_id: 'check-identity',
                  action: 'mock',
                  http_method: 'POST',
                  path: '/authorize',
                  status_code: 200,
                  mock_data: '{"allowed":true}',
                },
              ],
              fallback: { action: 'reject' },
            },
            'profiles.boe.example.com': {
              rules: [{ rule_id: 'profile', action: 'passthrough', http_method: 'GET', path: '/profiles' }],
              fallback: { action: 'reject' },
            },
            '*': { rules: [], fallback: { action: 'reject' } },
          }
        : { '*': { rules: [], fallback: { action: 'reject' } } }
    const type = psm === 'flux.ai.delivery' ? 'rds' : psm === 'flux.ai.gateway' ? 'redis' : 'tcc'
    const filename = type === 'rds' ? 'rds.dat' : type === 'redis' ? 'redis.dat' : 'tcc.json'
    const data =
      type === 'tcc'
        ? json(prefix + 'data/' + filename, { enabled: true, timeout_ms: 3000 })
        : {
            path: prefix + 'data/' + filename,
            raw:
              type === 'redis'
                ? 'SET ' + key + ':preview 1\n'
                : "INSERT INTO workspaces (id, name) VALUES ('demo', 'Demo workspace');\n",
          }
    const gateway = psm === 'flux.ai.gateway'
    return [
      {
        path: prefix + 'sandbox.yaml',
        raw:
          'metadata:\n  psm: ' +
          psm +
          '\n\ncomponent:\n  - type: ' +
          type +
          '\n    psm: demo.' +
          type +
          '.' +
          key +
          '\n    data: ./data/' +
          filename +
          (gateway ? '\n  - type: tcc\n    psm: demo.tcc.gateway\n    data: ./data/tcc.json' : '') +
          '\n\ntraffic: ./traffic.json\nsite: cn\n',
      },
      json(prefix + 'traffic.json', {
        schema_version: 1,
        mockrule: { schema_version: 1, data: { http, rpc } },
        middlewares: { passthrough_psms: [] },
      }),
      data,
      ...(gateway ? [json(prefix + 'data/tcc.json', { enabled: true, timeout_ms: 3000 })] : []),
    ]
  })
}

export function initialEnvironment(s: DemoState, obj: EnvObject): Environment {
  if (obj.environment) return obj.environment
  let files: EnvFile[]
  if ('psm' in obj) {
    const snapshot = assetVersions(obj).find((v) => v.version === obj.version)
    files = !snapshot
      ? []
      : psmDirectories(s, snapshot).flatMap((d) =>
          d.files.flatMap((file) =>
            file.raw === undefined
              ? []
              : [{ path: [obj.psm, d.cluster || 'default', file.path].join('/'), raw: file.raw }],
          ),
        )
  } else files = groupFiles(members(obj))
  const actor = 'psm' in obj ? obj.createdBy : obj.owner
  return {
    version: files.length ? 1 : 0,
    files,
    history: files.length
      ? [
          {
            operation: '创建环境',
            actor,
            time: obj.updated,
            version: 1,
            summary: members(obj).join('、'),
          },
        ]
      : [],
  }
}

export function createGroup(s: DemoState, input: TemplateInput, description: string) {
  const def = templateFromInput(s, input)
  const psms = def.refs.map((r) => r.psm)
  if (!psms.length) throw Error('请至少选择一个服务。')
  const obj: Template = {
    id: def.id,
    name: def.name,
    definition: { ...def, description: description.trim() },
    visibility: 'Public',
    owner: s.user,
    checked: false,
    updated: '',
    refs: psms.map((psm) => ({ psm, version: 'latest', code: '' })),
    environment: { version: 0, files: [], history: [] },
  }
  touchAssetActivity(obj)
  s.templates.unshift(obj)
  enqueue(s, obj, { operation: '创建环境', owner: s.user, psms, files: groupFiles(psms), ticks: 0 })
  return obj.id
}

function enqueue(s: DemoState, obj: EnvObject, job: Job) {
  const env = (obj.environment ??= initialEnvironment(s, obj))
  if (env.job) throw Error('已有任务进行中。')
  if ('psm' in obj && obj.status === 'analyzing') throw Error('请等待当前分析完成。')
  if ('visibility' in obj && obj.owner !== s.user)
    throw Error('无权修改该环境。')
  if (job.operation !== '创建环境' && members(obj).some((p) => !canViewPsmConfig(s, p)))
    throw Error('请先申请服务的配置和使用权限。')
  env.job = job
  delete env.failure
}

export type UpdateRequest =
  | { operation: '修改配置'; files: EnvFile[] }
  | { operation: '调整服务'; psms: string[] }
  | { operation: '环境保鲜' | '重试' }

export function findEnvironment(s: DemoState, id: string) {
  return s.templates.find((t) => t.id === id) ?? s.assets.find((a) => a.psm === id)
}
export function updateEnvironment(s: DemoState, id: string, version: number, req: UpdateRequest) {
  const obj = findEnvironment(s, id)
  if (!obj) throw Error('找不到环境。')
  const env = (obj.environment ??= initialEnvironment(s, obj))
  if (env.version !== version) throw Error('环境版本已更新，请刷新后再试。')
  if (req.operation === '重试') {
    if (!env.failure) throw Error('没有可重试的任务。')
    return enqueue(s, obj, { ...env.failure.draft, owner: s.user, retry: true, ticks: 0 })
  }
  if (!env.version) throw Error('请先完成环境分析。')
  let psms = members(obj)
  let files = env.files
  if (req.operation === '调整服务') {
    if ('psm' in obj || !req.psms.length || new Set(req.psms).size !== req.psms.length)
      throw Error('请至少保留一个服务，并移除重复项。')
    const retained = psms.filter((p) => req.psms.includes(p))
    const added = req.psms.filter((p) => !psms.includes(p))
    const available = new Set(searchServices(s).map((entry) => entry.psm))
    const unknown = added.find((p) => !available.has(p))
    if (unknown) throw Error('未找到服务 ' + unknown + '，请检查 PSM。')
    if (!added.length && psms.length === retained.length) throw Error('服务范围没有变化。')
    psms = [...retained, ...added]
    // Keep customized files, but recompute generated rules for the new membership.
    const seed = new Map(groupFiles(members(obj)).map((f) => [f.path, f.raw]))
    const before = new Map(files.map((f) => [f.path, f.raw]))
    files = groupFiles(psms).map((f) => {
      const raw = before.get(f.path)
      const original = seed.get(f.path)
      if (raw === undefined || raw === original) return f
      // A hand-edited file can contain both generated and user-managed rules.
      // Only replace a route if its previous value was still managed by us.
      if (original && original !== f.raw && f.path.endsWith('/traffic.json')) {
        const config = JSON.parse(raw)
        const current = (config.mockrule.data.rpc ??= {})
        const previous = JSON.parse(original).mockrule.data.rpc
        const next = JSON.parse(f.raw).mockrule.data.rpc
        for (const key of new Set([...Object.keys(previous), ...Object.keys(next)])) {
          if (JSON.stringify(current[key]) !== JSON.stringify(previous[key])) continue
          if (next[key]) current[key] = next[key]
          else delete current[key]
        }
        return json(f.path, config)
      }
      return { ...f, raw }
    })
  } else if (req.operation === '修改配置') {
    if (req.files.length !== files.length || files.some((f, i) => req.files[i]?.path !== f.path))
      throw Error('文件列表已变化，请重新加载。')
    if (req.files.every((f, i) => f.raw === files[i].raw)) throw Error('配置没有变化。')
    files = structuredClone(req.files)
  }
  enqueue(s, obj, { operation: req.operation, psms, files, owner: s.user, ticks: 0, base: obj.version })
}

function checkFiles(job: Job) {
  const settings = new Map<string, { source: string; value: string }>()
  const files = new Map(job.files.map((f) => [f.path, f.raw]))
  for (const { path, raw } of job.files) {
    try {
      if (/\.ya?ml$/i.test(path)) {
        const doc = parse(raw, { maxAliasCount: 20 })
        if (path.endsWith('/sandbox.yaml')) {
          if (doc?.metadata?.psm !== path.split('/')[0]) return path + ' 中的服务名与环境不一致。'
          if (
            !Array.isArray(doc.component) ||
            doc.component.some(
              (v: any) => typeof v?.type !== 'string' || !v.type || typeof v.psm !== 'string' || !v.psm,
            )
          )
            return path + ' 中的组件需要指定 type 和 psm。'
          const root = path.slice(0, path.lastIndexOf('/') + 1)
          for (const ref of [doc.traffic, ...doc.component.map((v: any) => v.data)].filter(Boolean)) {
            const target = root + String(ref).replace(/^\.\//, '')
            if (!files.has(target)) return path + ' 引用了不存在的文件 ' + ref + '。'
          }
          for (const dep of doc.component) {
            if (dep.type.toLowerCase() !== 'tcc' || !dep.data) continue
            const source = root + dep.data.replace(/^\.\//, '')
            const values = JSON.parse(files.get(source)!)
            if (!values || typeof values !== 'object' || Array.isArray(values))
              return source + ' 需要提供键值配置。'
            for (const [key, content] of Object.entries(values)) {
              const id = JSON.stringify([path.split('/')[1], dep.psm, key])
              const other = settings.get(id)
              const value = JSON.stringify(content)
              if (other && other.value !== value)
                return (
                  'TCC ' +
                  dep.psm +
                  ' 的 ' +
                  key +
                  ' 在 ' +
                  other.source +
                  ' 和 ' +
                  source +
                  ' 中取值不同，请统一后再提交。'
                )
              settings.set(id, { source, value })
            }
          }
        }
      }
      if (path.endsWith('.json')) {
        const config = JSON.parse(raw)
        if (
          path.endsWith('/default/resources.json') &&
          (!config ||
            config.psm !== path.split('/')[0] ||
            !Array.isArray(config.resources) ||
            !config.resources.some((r: any) => r?.psm === config.psm) ||
            config.resources.some(
              (r: any) => typeof (r?.psm || r?.resource) !== 'string' || typeof r.type !== 'string',
            ))
        )
          return path + ' 中需要保留当前 PSM，并为每项资源指定名称和类型。'
        if (path.endsWith('/traffic.json')) {
          if (!config?.mockrule?.data || typeof config.mockrule.data !== 'object')
            return path + ' 缺少 mockrule.data。'
          const rpc = config.mockrule.data.rpc
          const conflict = job.psms.find((p) => rpc?.[p] && JSON.stringify(rpc[p]).includes('"mock"'))
          if (conflict) return conflict + ' 已在环境内部署，仍有 Mock 拦截该服务。请检查 ' + path + '。'
          if (JSON.stringify(config).match(/"action":"(?!mock"|reject"|passthrough")[^"]*"/))
            return path + ' 中存在不支持的流量处理方式。'
        }
      }
      if (
        /\/(?:rds\.dat|[^/]+\.sql)$/.test(path) &&
        raw.trim() &&
        !/\b(?:INSERT|CREATE|SET|REPLACE|UPDATE)\b/i.test(raw)
      )
        return path + ' 中没有识别到初始化语句。'
    } catch {
      return path + ' 格式错误，请检查文件内容。'
    }
  }
}

function directories(psm: string, files: EnvFile[]) {
  const byCluster = new Map<string, EnvFile[]>()
  for (const f of files) {
    const [name, cluster, ...rest] = f.path.split('/')
    if (name !== psm) continue
    const list = byCluster.get(cluster) ?? []
    list.push({ path: rest.join('/'), raw: f.raw })
    byCluster.set(cluster, list)
  }
  return [...byCluster].map(([cluster, files]) => ({ cluster, files }))
}

function publishSingle(asset: Asset, files: EnvFile[]) {
  const versions = assetVersions(asset)
  const base = versions.find((v) => v.version === asset.version)!
  const version = base.version.replace(/\d+$/, (n) => String(Number(n) + 1))
  const next = structuredClone(base)
  next.version = version === base.version ? version + '.1' : version
  const saved = directories(asset.psm, files)
  next.environmentDirectories = saved
  next.checkedAt = asset.updated
  const resources = environmentMap([asset.psm], files).filter(
    (item) => item.cluster === 'default' && (item.section === 'component' || item.section === 'service'),
  )
  if (resources.length) {
    next.resourceDefinitions = resources.map((r) => ({ name: r.name, kind: r.type, raw: r.raw ?? '' }))
    next.components = resources.filter((r) => r.section === 'component').map((r) => r.name)
    asset.components = [...next.components]
  }
  for (const f of saved[0].files) {
    if (f.path === next.environmentFile?.name) next.environmentFile.raw = f.raw
    if (f.path === 'resources.json') {
      const root = JSON.parse(f.raw)
      const startup = root.resources.find((r: { psm?: string }) => r.psm === asset.psm)?.startup
      if (startup || root.config) asset.config = next.config = { ...(startup ?? root.config) }
    }
    if (next.data.includes(f.path)) (next.dataFileContents ??= {})[f.path] = f.raw
    if (next.traffic.includes(f.path) || next.mocks.includes(f.path))
      (next.trafficFileContents ??= {})[f.path] = f.raw
  }
  asset.versions = [next, ...versions]
  asset.version = next.version
}

export function advanceEnvironment(s: DemoState, obj: EnvObject, finish = false) {
  const env = obj.environment
  const job = env?.job
  if (!env || !job) return
  if (!finish && ++job.ticks < (job.operation === '修改配置' ? 4 : 7)) return
  const { psms, operation, owner, files } = job
  const denied = psms.find((p) => !canViewPsmConfig(s, p, owner))
  const router = psms.includes('flux.ai.router') && (!members(obj).includes('flux.ai.router') || !env.version)
  let error: string | undefined
  if ('visibility' in obj && obj.owner !== owner)
    error = '维护权限已变更，未更新配置。'
  else if (denied)
    error = '缺少 ' + denied + ' 的访问权限，请先申请权限。'
  else if ('psm' in obj && (!assetVersions(obj).some((v) => v.version === obj.version) || job.base !== obj.version))
    error = '服务配置已更新，请重新加载并检查改动。'
  else if (router && !job.retry && !s.assets.some((a) => a.psm === 'flux.ai.router' && a.status === 'ready'))
    error = 'flux.ai.router 缺少启动配置 router_bootstrap。请联系服务维护人补齐配置后重新分析。'
  else error = checkFiles(job)
  const summary =
    operation === '修改配置'
      ? files
          .filter((f, i) => f.raw !== env.files[i]?.raw)
          .map((f) => f.path)
          .join('、')
      : operation === '调整服务'
        ? [
            ...psms.filter((p) => !members(obj).includes(p)).map((p) => '新增 ' + p),
            ...members(obj)
              .filter((p) => !psms.includes(p))
              .map((p) => '移除 ' + p),
          ].join('、')
        : operation === '环境保鲜'
          ? '重新检查服务依赖与启动条件，配置文件无变化'
          : psms.join('、')
  delete env.job
  touchAssetActivity(obj)
  if (error) env.failure = { reason: error, draft: job }
  else if (operation !== '环境保鲜') {
    if ('psm' in obj) publishSingle(obj, files)
    else {
      obj.checked = true
      obj.refs = psms.map((psm) => ({ psm, version: 'latest', code: '' }))
      obj.definition = {
        id: obj.id,
        name: obj.name,
        visibility: obj.visibility,
        description: obj.definition?.description,
        refs: psms.map((psm) => ({ psm, version: 'latest', serviceVersion: { rule: { kind: 'online' } } })),
      }
    }
    env.files = files
    env.version++
  }
  env.history.unshift({
    actor: owner,
    time: obj.updated,
    operation,
    summary,
    error,
    version: error ? undefined : env.version,
  })
  const name = 'psm' in obj ? obj.psm : obj.name
  const title = error
    ? (operation === '修改配置' ? '配置检查未通过' : '环境分析失败')
    : operation === '修改配置' ? '配置已更新' : operation === '环境保鲜' ? '配置检查通过' : '环境已就绪'
  const detail = error
    ? error + (env.version ? '原配置仍可用。' : '')
    : operation === '修改配置' ? '仅对新启动的实例生效。' : psms.length + ' 个服务已完成分析。打开环境，复制使用指令并发给 Agent 启动沙箱。'
  s.notices.unshift({
    id: 'env-' + ++s.sequence,
    read: false,
    failed: !!error,
    text: name + ' · ' + title,
    environment: {
      owner,
      name,
      title,
      detail,
      path: ('psm' in obj ? 'assets/' : 'templates/') + envId(obj),
    },
  })
}

export const environmentPrompt = (id: string) =>
  '请使用 DevGround 业务环境 ' + id + ' 的最新可用配置启动独立沙箱，检查服务就绪状态，并返回实例链接。'

export function environmentVersions(s: DemoState, tm: Template, owner: User) {
  const env = tm.environment
  if (!env?.version) return { ok: false as const, reason: '业务环境尚未就绪，请在环境详情查看检查进度。' }
  const denied = members(tm).find((p) => !hasUseAccess(s, p, owner))
  if (denied) return { ok: false as const, reason: '缺少 ' + denied + ' 的使用权限。' }
  const items = environmentMap(members(tm), env.files)
  const versions = members(tm).map((psm): AssetVersion => {
    const dirs = directories(psm, env.files)
    const data = dirs.flatMap((d) => d.files.filter((f) => f.path.startsWith('data/')))
    const traffic = dirs.flatMap((d) => d.files.filter((f) => f.path === 'traffic.json'))
    const runtimeVersion = templateBuilds[psm]?.online
    const resources = items.filter((i) => i.psm === psm && i.section === 'component')
    return {
      psm,
      version: 'v' + env.version,
      code: runtimeVersion ?? 'online',
      runtimeVersion,
      environmentDirectories: dirs,
      resourceDefinitions: resources.map((i) => ({ name: i.name, kind: i.type, raw: i.raw ?? '' })),
      components: resources.map((i) => i.name),
      config: {},
      checks: [],
      mocks: [],
      traffic: traffic.map((f) => psm + '/' + f.path),
      data: data.map((f) => psm + '/' + f.path),
      dataFileContents: Object.fromEntries(data.map((f) => [psm + '/' + f.path, f.raw])),
      trafficFileContents: Object.fromEntries(traffic.map((f) => [psm + '/' + f.path, f.raw])),
    }
  })
  return { ok: true as const, versions }
}
