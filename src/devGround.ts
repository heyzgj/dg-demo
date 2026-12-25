import { classifyIntake } from './psmIntake'
import { D, G } from './scenarios'
import type { DemoState } from './types'

export const installGuide = 'https://sandbox-prd-demo.pages.dev/install.md'
export const firstRunPrompt = '请按照 ' + installGuide + ' 的指引配置 DevGround。'
export const retryExample = '重试会重复写入吗？让鉴权超时一次，再重试保存并核对写入记录。'
export const routingExample = '保存返回 200 却没入库。查一下请求到了下游，还是命中了 Mock。'
export const exampleCommand = (text: string) => '/sandbox-cp ' + text
const previousExamples: Record<string, string> = {
  [retryExample]: '我给保存接口加了重试。模拟鉴权超时，恢复后再提交会重复写入吗？',
  [routingExample]: '保存接口返回了 200，数据却没入库。帮我查查这次请求实际去了哪里。',
}

// Prompts copied from earlier demos should still open the same replay.
export function matchesExample(text: string, example: string) {
  const request = text.trim().replace(/^\/sandbox-cp\s+/, '')
  return request === example || request === previousExamples[example]
}

export const confirmFirstRun = '可以，跑一下。'
export const repairFirstRun = '修复超时处理，在原实例复验。'

export function firstRunPlan(state: DemoState) {
  const services = [G, D].map(psm => classifyIntake(state, psm))
  const reuse = services.filter(s => s.kind === 'reuse').map(s => s.psm)
  const pending = services.filter(s => s.kind === 'processing').map(s => s.psm)
  const cold = services.filter(s => s.kind === 'analyze').map(s => s.psm)
  const failed = services.filter(s => s.kind === 'failed').map(s => s.psm)
  const context = [
    reuse.length && reuse.join('、') + ' 可复用已有配置。',
    pending.length && pending.join('、') + ' 正在预热，我会等待现有任务。',
    cold.length && cold.join('、') + ' 需要先预热。',
    failed.length && failed.join('、') + ' 上次预热失败，需要重试。',
  ].filter(Boolean).join('')
  return [
    '已复用当前 Agent 的 sandbox-cp（模拟）。我检查了示例项目，保存请求从 Gateway 发往 Delivery，写入前会调用 IAM 鉴权。',
    context,
    '针对这次保存重试的改动，我建议在沙箱里验证三件事。',
    '- 模拟鉴权超时，检查接口是否提示可重试，并确认没有写入。\n' +
    '- 恢复鉴权，重试同一笔请求，确认只写入一条记录。\n' +
    '- 另发一笔正常请求，确认保存成功。',
    '要开始吗？我会回读数据库核对写入次数，临时规则只对本次实例生效。本次覆盖鉴权超时后重试，未覆盖写入成功后响应丢失的情况。',
  ].join('\n\n')
}
