import type { Asset, BatchItem, Template, User } from './types'

export function recordPsmEvent(item: BatchItem, stage: string, detail?: string) {
  const previous = item.events?.at(-1)
  if (previous?.status === item.status && previous.stage === stage && previous.detail === detail) return
  ;(item.events ??= []).push({
    time: new Date(Date.now()).toISOString(),
    status: item.status,
    stage,
    ...(detail && { detail }),
  })
}

export function touchAssetActivity(object: Asset | Template) {
  const now = new Date(Date.now())
  object.updatedAtMs = now.getTime()
  object.updated = now
    .toLocaleString('sv-SE', { timeZone: 'Asia/Shanghai' })
    .slice(0, 16)
}

export function recordAssetActivity(
  object: Asset | Template,
  text: string,
  actor?: User,
) {
  touchAssetActivity(object)
  object.history ??= []
  object.history.unshift({ time: object.updated, text, actor })
}
