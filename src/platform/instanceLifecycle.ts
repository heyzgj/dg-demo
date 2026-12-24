import type { Sandbox } from '../types'
import type { ProductState } from './ProductStatus'

const stages: Record<string, string> = {
  preparing: '准备中', creating: '创建中', initializing: '初始化中',
  suspending: '暂停中', resuming: '恢复中', deleting: '回收中',
}

export function instanceLifecycle(raw?: string | null): {
  lifecycle?: string
  status: ProductState
  stage?: string
} {
  const name = typeof raw === 'string' ? raw.trim().toLowerCase() : ''
  // 'reclaimed' is the deletion result in previously saved Demo records.
  const lifecycle = name === 'reclaimed' ? 'deleted' : name
  if (Object.hasOwn(stages, lifecycle)) return { lifecycle, status: 'in-progress', stage: stages[lifecycle] }
  switch (lifecycle) {
    case 'running': return { lifecycle, status: 'ready' }
    case 'suspended': return { lifecycle, status: 'paused' }
    case 'deleted': return { lifecycle, status: 'finished' }
    case 'failed': return { lifecycle, status: 'failed' }
    default: return { lifecycle: lifecycle || undefined, status: 'unknown' }
  }
}

export function sandboxLifecycle(sandbox: Sandbox, historical = false) {
  // A prior chat that retained a legacy running flag has no later lifecycle observation.
  if (Object.hasOwn(sandbox, 'state')) return instanceLifecycle(sandbox.state)
  return instanceLifecycle(historical && sandbox.status === 'running' ? undefined : sandbox.status)
}

// Old URLs and stored directory filters used localized phases or raw states.
export function instanceFilterValue(value?: string): string {
  switch (value) {
    case '创建中': return 'in-progress'
    case '运行中': case 'running': return 'ready'
    case '已回收': case 'reclaimed': return 'finished'
    case '异常': return 'failed'
    case '未知': return 'unknown'
    default: return value ?? 'all'
  }
}
