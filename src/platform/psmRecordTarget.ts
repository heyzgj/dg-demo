import { permissionFor, tccBlocked } from '../permissions'
import { canViewPsmConfig } from '../psmIntake'
import type { DemoState } from '../types'

// A restored request URL should resolve against the current viewer's permissions.
// Keep the original return context when the last required scope is granted.
export function psmAccessTarget(state: DemoState, target?: string) {
  if (!target) return target
  const [id, query] = target.split('?')
  const usageOnly = id.startsWith('use@')
  const psm = usageOnly ? id.slice(4) : id
  const params = new URLSearchParams(query)
  if (!usageOnly && params.get('request') !== 'access') return target
  // An Agent can request usage before the asset exists. There is no detail to open yet.
  if (usageOnly && !state.assets.some(asset => asset.psm === psm)) return target
  if (!canViewPsmConfig(state, psm)) return target
  params.delete('request')
  return params.size ? psm + '?' + params : psm
}

// Chat transcripts, notifications and bookmarks can still point to the original batch URL.
export function psmRecordTarget(state: DemoState, target: string): string | undefined {
  const permission = /^permission@([^@]+)@([^@]+)$/.exec(target)
  const batchId = permission?.[1] ?? target
  const batch = state.batches.find(b => b.id === batchId && b.owner === state.user)
  if (!batch) return
  if (permission) {
    const item = batch.items.find(i => i.psm === permission[2])
    if (!item || (!tccBlocked(item) && !permissionFor(state, batch.id, item.psm))) return
    return item.psm + '?' + new URLSearchParams({ attempt: batch.id })
  }
  if (batch.items.length !== 1) return
  const [item] = batch.items
  return item.psm + '?' + new URLSearchParams({ attempt: batch.id })
}
