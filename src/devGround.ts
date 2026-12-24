import { classifyIntake } from './psmIntake'
import { D, G } from './scenarios'
import type { DemoState } from './types'

export const installGuide = 'https://sandbox-prd-demo.pages.dev/install.md'
export const firstRunPrompt = '请按照 ' + installGuide + ' 的指引配置 DevGround，并带我在当前项目中完成第一次验证。'
export const retryExample = '我给保存接口加了重试。模拟鉴权超时，恢复后再提交会重复写入吗？'
export const routingExample = '保存接口返回了 200，数据却没入库。帮我查查这次请求实际去了哪里。'
export const exampleCommand = (text: string) => '/sandbox-cp ' + text
export const confirmFirstRun = '可以，跑一下。'
export const repairFirstRun = '修复超时处理，在原实例复验。'

export function firstRunPlan(state: DemoState) {
  const services = [G, D].map(psm => classifyIntake(state, psm))
  const reuse = services.filter(s => s.kind === 'reuse').map(s => s.psm)
  const pending = services.filter(s => s.kind === 'processing').map(s => s.psm)
  const cold = services.filter(s => s.kind === 'analyze' || s.kind === 'failed').map(s => s.psm)
  const context = [
    reuse.length && reuse.join('、') + ' 可复用已有配置。',
    pending.length && pending.join('、') + ' 正在预热，我会等待现有任务。',
    cold.length && cold.join('、') + ' 需要先预热。',
  ].filter(Boolean).join('')
  return [
    'DevGround 已就绪（模拟）。我检查了示例项目，保存请求会从 Gateway 转到 Delivery，写入前需要经过 IAM 鉴权。',
    context,
    '针对这次保存重试的改动，我建议在隔离环境里验证三件事。',
    '- 鉴权超时时，接口是否提示可以重试，数据是否仍待保存？\n' +
    '- 鉴权恢复后，重试同一笔请求是否只写入一条记录？\n' +
    '- 另一笔正常请求能否保存成功？',
    '现在开始吗？我会先验证当前版本，保留现场和请求记录。',
  ].join('\n\n')
}
