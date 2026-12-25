import type { User } from '../types'
import type { InspectionItem } from './instanceInspection'

import type { ProductState } from './ProductStatus'
export type RuntimeTab = 'Resources' | 'Data' | 'Traffic'
export interface RuntimeStore {
  target: string
  columns: string[]
  rows: (string | number)[][]
  scope?: string
  table?: string
  example?: string
}
export interface RuntimeSummary {
  id: string
  status: ProductState
  stage?: string
  statusAction?: 'creation'
  readiness?: 'ready' | 'not-ready' | 'unknown'
  lifecycle?: string
  lane?: string
  owner?: User
  created?: string
  observedAt?: string
  snapshotAt?: string
  historical: boolean
  source: { label: string; psms: string[]; templateId?: string; environmentVersion?: string }
  taskId?: string
  taskTitle?: string
  waitingForFirstReady?: boolean
  firstReadyAt?: string
  endedAt?: string
  failure?: string
}
export interface RuntimeInstance extends RuntimeSummary {
  webShellUrl?: string
  resources: InspectionItem[]
  data: InspectionItem[]
  dataComplete?: boolean
  dataStores?: RuntimeStore[]
  mocks: InspectionItem[]
  traffic: InspectionItem[]
  errors?: Partial<Record<RuntimeTab, string>>
}
