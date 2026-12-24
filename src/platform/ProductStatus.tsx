import { StatusIndicator, type StatusTone } from './ui'

export const productStateLabels = {
  disabled: '未启用',
  pending: '待启动',
  'in-progress': '处理中',
  ready: '运行中',
  paused: '已暂停',
  finished: '已结束',
  failed: '异常',
  unknown: '未知',
} as const

export type ProductState = keyof typeof productStateLabels

const tones: Record<ProductState, StatusTone> = {
  disabled: 'neutral',
  pending: 'warning',
  'in-progress': 'active',
  ready: 'success',
  paused: 'warning',
  finished: 'neutral',
  failed: 'error',
  unknown: 'neutral',
}

export function ProductStatus({ value, hint, label = productStateLabels[value] }: {
  value: ProductState
  hint?: string
  label?: string
}) {
  return <StatusIndicator tone={tones[value]} label={label} hint={hint} />
}

export function statusFilterOption(key: string, label: string) {
  return Object.hasOwn(tones, key) ? <ProductStatus value={key as ProductState} label={label} /> : label
}
