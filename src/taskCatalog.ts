import type { CaseId, Task, User, VariantId } from './types'
import { isDeliveryReleaseRepair } from './releaseScan'

export type CatalogRun = CaseId | VariantId
export type CatalogGroup = '首次接入' | '日常使用'
export type CatalogEntry = {
  run: CatalogRun
  group: CatalogGroup
  kind: string
  name: string
  detail: string
  owner: User
}

export const catalogGroups: CatalogGroup[] = ['首次接入', '日常使用']
export const taskCatalog: CatalogEntry[] = [
  {
    run: 1,
    group: '首次接入',
    kind: '研发',
    name: '首次分析 Delivery',
    owner: 'RD A',
    detail: '指定两个 PSM，复用 Gateway，补齐 Delivery 的基础运行条件。',
  },
  {
    run: 2,
    group: '首次接入',
    kind: '研发',
    name: '复用团队已有资产',
    owner: 'RD B',
    detail: '复用团队基准，在独立实例验证缓存过期后能否重新加载。',
  },
  {
    run: 3,
    group: '首次接入',
    kind: 'POC',
    name: '接入 Flux 服务',
    owner: '业务 POC',
    detail: '确认服务范围，跟进异步接入，单独处理缺少权限的服务。',
  },
  {
    run: 'poc-template',
    group: '首次接入',
    kind: 'POC',
    name: '创建团队模板',
    owner: '业务 POC',
    detail: '选用已检查的 PSM，保存团队可复用的组合和可见范围。',
  },
  {
    run: 'daily-success',
    group: '日常使用',
    kind: '就绪',
    name: '启动 flux_ai 环境',
    owner: 'RD A',
    detail:
      '通过 config-id 复用配置，核对三个服务的实际启动状态，交付泳道和报告。',
  },
  {
    run: 'startup-blocked',
    group: '日常使用',
    kind: '失败',
    name: '排查服务启动阻塞',
    owner: 'RD A',
    detail:
      '实例已创建，Delivery 注册冲突、Gateway 仍在启动。保留现场并说明未验证项。',
  },
  {
    run: 'template-api-repair',
    group: '日常使用',
    kind: '环境修复',
    name: '排查保存请求的调用路径',
    owner: 'RD A',
    detail:
      '保存请求被旧 Mock 拦截，在原实例调整规则，核对 Delivery 调用和保存记录。',
  },
  {
    run: 4,
    group: '日常使用',
    kind: '复验',
    name: '修复 IAM 超时重试',
    owner: 'RD A',
    detail: '模拟超时，沿失败请求定位代码问题，在原实例更新版本并复验。',
  },
  {
    run: 6,
    group: '日常使用',
    kind: '需分析',
    name: '新增服务联调',
    owner: 'RD A',
    detail: '增加 Router，分析新服务与现有 Mock、数据及路由的冲突。',
  },
  {
    run: 7,
    group: '日常使用',
    kind: '需授权',
    name: '验证真实 IAM',
    owner: 'RD A',
    detail:
      '申请真实 IAM 调用权限，获批后在原实例核验实际调用。',
  },
  {
    run: 8,
    group: '日常使用',
    kind: '并行',
    name: '隔离三个研发任务',
    owner: 'RD A',
    detail:
      '三个任务共用项目与基础资产，各自验证 MySQL、Redis 或 IAM Mock。可以单独回收实例，再查看该任务的文件。',
  },
  {
    run: 9,
    group: '日常使用',
    kind: '3.3 维护',
    name: '补齐 Delivery 基础 TCC',
    owner: '业务 POC',
    detail:
      '补齐自动分析发现的基础 TCC，检查通过后由维护者确认发布。',
  },
]

export const catalogKey = (run: CatalogRun) =>
  typeof run === 'number' ? 'case-' + run : run

export function taskForEntry(
  entry: CatalogEntry,
  tasks: Task[],
  active?: Task,
) {
  const matches = (t: Task) =>
    (t.demoKey === catalogKey(entry.run) ||
      (entry.run === 'template-api-repair' &&
        t.variant === 'template-api-decision')) &&
    t.owner === entry.owner &&
    (entry.run !== 4 || t.branch !== 'snapshot') &&
    (entry.run !== 8 || !!t.parallelGroup) &&
    (entry.run !== 9 || isDeliveryReleaseRepair(t.assetCheck))
  if (active && matches(active)) return active
  return tasks.find(
    (t) => matches(t) && (entry.run !== 8 || t.branch === 'mysql'),
  )
}
