import { verifyChangesPrompt, withoutSkillInstall } from './templateSkillPrompts'
import { assetVersions, psmUseAccess } from './psmIntake'
import type { Asset, DemoState, User } from './types'

export const psmDetailUsePrompt = (psm: string) => verifyChangesPrompt(psm)
export const psmUsePrompt = (psm: string, version = 'latest') =>
  '使用 Sandbox Skill，根据当前任务为 ' + psm + ' 创建独立 Sandbox，' +
  (version === 'latest' ? '使用当前可用的环境配置' : '固定使用基准 ' + version) +
  '。准备好后返回业务泳道和检查结果。'
export const psmCheckPrompt = (psm: string) =>
  '使用 Sandbox Skill，检查 ' + psm + ' 当前主干的基础运行条件。如有变化，更新环境资产并复验。'
export const psmModifyPrompt = (psm: string) =>
  '使用 Sandbox Skill 修改 ' +
  psm +
  ' 的基础运行配置。请先询问我要变更的字段和值，并在试运行通过后发布新版本。'
export const changeProbePrompt = '将启动探针超时设为 3500 ms，并试运行。'
export const canMaintainPsm = (asset: Asset | undefined, user: User) =>
  !!asset && (user === '业务 POC' || asset.createdBy === user)

type PsmCommand = { kind: 'use'; psm: string; version: string } | { kind: 'verify' | 'check' | 'modify'; psm: string }
export function parsePsmDetailPrompt(q: string): PsmCommand | undefined {
  const text = withoutSkillInstall(q.replaceAll('\r\n', '\n').split('\n\n上下文 · ')[0].trim())
  const psm = text.match(/\b[a-z][\w]*(?:\.[a-z][\w]*){2,}\b/)?.[0]
  if (!psm) return
  if (text === psmDetailUsePrompt(psm)) return { kind: 'verify', psm }
  const previous = `使用 Sandbox Skill，为 ${psm} 创建 Sandbox。结合当前研发任务确定服务版本及所需依赖。如果信息不足，向我确认后再创建。完成后返回实例 ID、服务状态及实例详情链接。`
  if (text === previous) return { kind: 'use', psm, version: 'latest' }
  // Existing bookmarked prompts used the same wording without a task qualifier.
  const usageText = text.replace('使用 Sandbox Skill，为 ', '使用 Sandbox Skill，根据当前任务为 ')
  if (usageText === psmUsePrompt(psm)) return { kind: 'use', psm, version: 'latest' }
  const version = text.match(/固定使用基准\s+([^。\s]+)/)?.[1]
  if (version && usageText === psmUsePrompt(psm, version)) return { kind: 'use', psm, version }
  if (text === psmCheckPrompt(psm)) return { kind: 'check', psm }
  if (text === psmModifyPrompt(psm)) return { kind: 'modify', psm }
}
export function pinnedBaseline(state: DemoState, owner: User, psm: string, version: string) {
  const access = psmUseAccess({ ...state, user: owner }, psm)
  if (!access.usable) return { error: access.reason || '当前身份无法使用 ' + psm + '。' }
  const asset = state.assets.find((a) => a.psm === psm)
  const resolved = version === 'latest' ? asset?.version : version
  const snapshot = assetVersions(asset).find((v) => v.version === resolved)
  if (!snapshot && version === 'latest') return { error: psm + ' 当前没有可用的环境配置。' }
  if (!snapshot) return { error: psm + ' 缺少 ' + version + ' 的版本快照。' }
  return { snapshot: structuredClone(snapshot) }
}
