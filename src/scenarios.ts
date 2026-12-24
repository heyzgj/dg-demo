import type { CaseId, Scenario, Step, ToolEvent } from './types'

export const G = 'flux.ai.gateway',
  D = 'flux.ai.delivery',
  L = 'flux.ai.lark_proxy',
  R = 'flux.ai.router'
export const serviceTree = [
  G,
  D,
  L,
  R,
  'flux.ai.worker',
  'flux.ai.indexer',
  'flux.ai.renderer',
  'flux.ai.audit',
]
export const scenarios: Scenario[] = [
  {
    id: 1,
    title: '准备 API 验证环境',
    short: '首次环境准备',
    desc: '复用 Gateway，首次分析并保存 Delivery 资产。',
    owner: 'RD A',
    prompt:
      '帮我把 Gateway 和 Delivery 拉起来，后面我要联调保存接口。',
  },
  {
    id: 2,
    title: '验证缓存失效场景',
    short: '跨用户资产复用',
    desc: '以 RD B 身份复用已有资产，创建独立泳道。',
    owner: 'RD B',
    prompt:
      '帮我验证 Gateway 的缓存过期后能不能自动重新加载，用 Gateway 和 Delivery 就行。',
  },
  {
    id: 3,
    title: '接入 Flux 服务树',
    short: '接入团队服务',
    desc: '确认服务范围，异步分析并组合团队模板。',
    owner: '业务 POC',
    prompt:
      '把 Flux 服务树下的服务接入 Sandbox，团队后面要用。',
  },
  {
    id: 4,
    title: '修复智能体保存重试',
    short: '基于模板研发',
    desc: '按任务裁剪 flux_ai，同时准备代码和环境。',
    owner: 'RD A',
    prompt: '帮我修复智能体保存失败后的重试逻辑，并验证 IAM 超时场景。',
  },
  {
    id: 5,
    title: '定位 IAM 超时重试失败',
    short: '自主修复与复验',
    desc: '读取失败证据，修改代码并重新验证。',
    owner: 'RD A',
    prompt: '接着排查刚才的重试失败，在当前 Sandbox 中修复并复验。',
  },
  {
    id: 6,
    title: '增加服务并处理路由冲突',
    short: '多服务组合联调',
    desc: '接入 Router，消解真实调用与 Mock 的冲突。',
    owner: 'RD A',
    prompt: '联调的时候我想直接调 Router，把它加进这次的 flux_ai 环境。',
  },
  {
    id: 7,
    title: '验证真实 IAM 调用',
    short: '真实服务权限阻塞',
    desc: '检查真实下游权限，由研发选择验证范围。',
    owner: 'RD A',
    prompt: '这次要查 IAM 的真实返回，帮我用这个环境调一次。',
  },
  {
    id: 8,
    title: '验证 MySQL Schema 变更',
    short: '多任务并行研发',
    desc: '三个任务共享基础资产，在独立实例中运行。',
    owner: 'RD A',
    prompt:
      '并行验证 MySQL Schema 变更、Redis Key 失效和 IAM 接口异常，各开一个环境。',
  },
  {
    id: 9,
    title: '补齐 Delivery 基础 TCC',
    short: '检查基础资产更新',
    desc: '补齐启动配置并复查，确认后发布公共基准。',
    owner: '业务 POC',
    prompt: 'Delivery 缺少启动所需的基础 TCC，请补齐并检查，发布前让我确认。',
  },
]
export function tool(
  name: string,
  duration: string,
  input: string,
  output: string,
  error = false,
): ToolEvent {
  return { name, duration, input, output, status: error ? 'error' : 'success' }
}
export function step(
  title: string,
  detail: string,
  ...tools: ToolEvent[]
): Step {
  return { title, detail, tools }
}
export function prepareSteps(
  psms: string[],
  missing: string[],
  lane: string,
): Step[] {
  const lookup = step(
    '检索 PSM 环境资产',
    '读取服务引用及最近一次有效检查。',
    tool(
      '查询 PSM 资产',
      '0.8s',
      psms.join('\n'),
      psms
        .map(
          (p) =>
            p + '  ' + (missing.includes(p) ? '待首次分析' : '已命中有效资产'),
        )
        .join('\n'),
    ),
  )
  const analysis = missing.map((psm) =>
    step(
      '分析 ' + psm.split('.').at(-1) + ' 运行条件',
      '检查依赖、启动配置和基础数据，保存通过试运行的环境定义。',
      ...(psm === D ? [
        tool('分析服务依赖', '12.6s', psm, 'MySQL · TCC · RPC'),
        tool('初始化基础数据', '6.4s', 'init/seed.sql', '已在隔离数据库加载种子数据'),
        tool('检查服务启动', '4.2s', 'GET /health/ready', '503 · 缺少 TCC 键 ' + psm + '.startup', true),
        tool('补齐 TCC 配置并复验', '8.7s', psm + '.startup', '启动检查返回 200 · MySQL 连通'),
      ] : [
        tool('读取运行配置', '2.4s', psm, '已读取本服务的启动材料'),
        tool('检查服务启动', '4.2s', 'GET /health/ready', 'HTTP 200'),
      ]),
      tool(
        '保存 PSM 环境资产',
        '1.3s',
        psm,
        '有效资产已写入环境资产库，可供其他任务复用',
      ),
    ),
  )
  const ready = step(
    '创建并检查 Sandbox',
    '组合服务并分配独立泳道。',
    tool(
      '检查服务组合',
      '2.1s',
      psms.join(' → '),
      '依赖版本兼容，服务间路由已对齐',
    ),
    tool(
      '创建独立 Sandbox',
      '7.9s',
      'lane = ' + lane,
      '服务启动成功，实例检查通过\n业务 API 测试待执行',
    ),
  )
  return [lookup, ...analysis, ready]
}
export function script(
  id: CaseId,
  lane: string,
  psms: string[],
  missing: string[],
  branch?: string,
): { intro: string; steps: Step[]; result: string; duration: string } {
  switch (id) {
    case 1:
    case 2: {
      const steps = prepareSteps(psms, missing, lane)
      if (id === 2)
        steps.push(
          step(
            '验证缓存过期后的读取',
            '对比过期前、过期后及回填后的三次读取。',
            tool(
              '读取短 TTL 样本',
              '1.4s',
              'cache:agent:42 · TTL 5s',
              '对照三次读取的缓存命中与回源次数',
            ),
          ),
        )
      return {
        intro: missing.length
          ? '已找到可复用的 Gateway 资产。Delivery 需要首次分析，我会补齐启动条件并检查两个服务能否一起运行。'
          : '已找到经过检查的基础环境资产。我会复用现有版本，检查本次组合并创建独立 Sandbox。',
        steps,
        result: missing.length
          ? '验证环境已就绪。Gateway 已复用，Delivery 的基础运行条件已分析并保存。可以使用下方泳道继续执行 API 测试。'
          : id === 2
            ? '环境已就绪。本次复用了已有 PSM 资产，缓存失效测试数据已加载到独立实例。'
            : '验证环境已就绪。已复用所选的 PSM 基础资产并完成本次实例健康检查。',
        duration: missing.length ? '48.2s' : '12.2s',
      }
    }
    case 3:
      return {
        intro: '我会读取服务树，识别已有资产，并列出本次需要分析的服务。',
        steps: [
          step(
            '识别候选服务',
            '读取 Flux 服务树并去除重复项。',
            tool(
              '读取服务树',
              '0.8s',
              'service-tree://flux/ai',
              serviceTree.join('\n'),
            ),
          ),
          step(
            '提交异步分析',
            '已将选定服务提交给资产分析队列。',
            tool(
              '提交批量任务',
              '0.3s',
              serviceTree.join('\n'),
              '复用有效资产，逐项分析其他服务',
            ),
          ),
          step('汇总接入结果', '检查成功的资产已分别写入平台。'),
        ],
        result: '批量分析完成。已检查的基础资产可以立即使用。',
        duration: '1m 16s',
      }
    case 4:
      return {
        intro: '我会用 Gateway 和 Delivery 复现这次保存失败，先看 IAM 超时时用户收到什么、数据有没有被写成成功。',
        steps: [
          step('核对保存接口的调用链', '确认入口、写入服务和本次需要的依赖。',
            tool('读取服务引用', '0.6s', psms.join('、'), 'Gateway → Delivery → IAM')),
          { ...step('准备保存链路与待保存数据', '在独立泳道部署服务，并设置超时响应。',
            tool('部署并检查服务', '11.4s', lane, 'Gateway 和 Delivery 就绪'),
            tool('准备 Redis 数据及 IAM Mock', '1.4s', 'iam.authorize', '待保存数据为 pending，IAM 返回超时')),
            parallel: ['服务构建与启动', '准备验证材料'] },
          step('复现 IAM 超时', '核对接口响应和这笔数据的保存状态。',
            tool('发送保存请求', '2.7s', 'POST /v1/agents/save', '读取本次响应、状态和 LogID', true)),
        ],
        result: 'IAM 超时后，保存接口返回了通用错误。待保存数据已保留。',
        duration: '18.1s',
      }
    case 5:
      return {
        intro: '我会沿用刚才的实例修复超时处理，再分别验证超时、恢复后重试和正常保存。',
        steps: [
          step('定位超时错误', '按同一 LogID 核对 Gateway 响应和 Delivery 调用。',
            tool('对照请求与 IAM 命中记录', '1.4s', 'POST /v1/agents/save', 'IAM 超时被包装为通用错误')),
          step('修复保存接口的错误处理', '保留待保存状态，并将 IAM 超时作为可重试错误返回。',
            tool('修改保存处理逻辑', '13.9s', 'Delivery 保存接口', 'IAM_TIMEOUT → retryable=true')),
          step('更新环境内服务版本', '将本次修复部署到原实例。',
            tool('构建并更新 Delivery', '8.2s', '2c8d6a1 → 8f3a7d2', '检查实际运行构建和就绪状态')),
          step('复验三组保存请求', '对照返回值、待保存状态和数据库回读。',
            tool('执行保存 API 测试', '2.1s', '超时 / 同笔重新提交 / 正常保存', '按业务键逐项核对')),
        ],
        result: '',
        duration: '26.1s',
      }
    case 6:
      return {
        intro:
          '我会对照模板和新增服务的基础资产，检查依赖、路由及 Mock 是否与真实调用冲突。',
        steps: [
          step(
            '读取组合与环境资产',
            '定位本次组合中的服务。',
            tool(
              '查询环境引用',
              '0.9s',
              psms.join('\n'),
              '已读取引用版本与服务路由',
            ),
          ),
          {
            ...step(
              '检查并调整调用路径',
              '发现已有 Mock 会截获新部署服务的请求。',
              tool(
                '检查路由与 Mock',
                '1.6s',
                'router.resolve',
                'mock route 与部署目标重叠',
                true,
              ),
              tool(
                '更新任务组合',
                '3.8s',
                'route → sandbox service',
                '关闭同路径 Mock，写入实例级路由并补充初始化数据',
              ),
            ),
            diff: [
              '− router.resolve 静态 Mock',
              '+ router.resolve → 当前泳道服务',
              '+ router.routes 初始化数据',
              '~ TCC route.mode = local',
            ],
          },
          step(
            '组合试运行及跨服务验证',
            '检查当前实例的路由及实际下游回执。',
            tool(
              '运行跨服务请求',
              '6.4s',
              'Gateway → Delivery → Router',
              '等待读取调用回执',
            ),
          ),
        ],
        result: '',
        duration: '12.7s',
      }
    case 7:
      return {
        intro: '我会检查当前任务身份及真实 IAM 下游的访问条件。',
        steps: [
          step(
            '检查真实下游权限',
            'IAM 真实集成需要额外调用权限。',
            tool(
              '检查资源授权',
              '0.7s',
              'iam.authorize · sandbox caller',
              '403 · 缺少 iam.authorize:invoke',
              true,
            ),
          ),
        ],
        result:
          '当前任务缺少真实 IAM 调用权限。可在授权完成后继续，或先运行其他独立验证。',
        duration: '0.7s',
      }
    case 8: {
      const title =
        branch === 'redis'
          ? 'Redis Key 失效'
          : branch === 'iam'
            ? 'IAM 接口异常'
            : 'MySQL Schema 变更'
      const output =
        branch === 'redis'
          ? 'TTL 归零后返回 cache_miss'
          : branch === 'iam'
            ? '注入异常后返回预期错误码，未访问真实 IAM'
            : '新增 retry_count 字段，写入和读取检查通过'
      return {
        intro:
          '三个任务共享 Gateway 和 Delivery 的基础资产。我会在这个任务自己的 Sandbox 里验证' +
          title +
          '，把材料和结果保存到它的运行目录。',
        steps: [
          step(
            '创建任务独立实例',
            '分配独立数据库及 Mock 命名空间。',
            tool('创建 Sandbox', '6.8s', lane, '实例及运行命名空间已就绪'),
          ),
          step(
            '准备并验证' + title,
            '仅修改当前实例。',
            tool('执行场景检查', '2.1s', title, output),
          ),
        ],
        result: title + '验证通过。修改及证据已保存到本任务记录。',
        duration: '8.9s',
      }
    }
    case 9:
      return {
        intro:
          '我会读取当前基础资产及本次检查记录，按实际配置差异决定是否更新版本。',
        steps: [
          step(
            '读取基础资产',
            '对照源配置与有效版本。',
            tool('查询检查记录', '0.5s', psms[0], '等待本次检查记录。'),
          ),
        ],
        result: '等待配置比较与启动检查结果。',
        duration: '6.3s',
      }
  }
}
