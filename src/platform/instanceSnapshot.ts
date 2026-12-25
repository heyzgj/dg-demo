import { canViewPsmConfig } from '../psmIntake'
import type { DemoState } from '../types'
import type { ConfigFile } from './FileConfigViewer'
import { distinguishFiles, instanceMaterials } from './instanceFiles'
import type { InspectionItem } from './instanceInspection'
import type { RuntimeInstance } from './runtimeTypes'

const sections = {
  resources: '本地资源',
  mocks: 'Mock 规则',
  seed_data: '铺底数据',
  traffic: '流量配置',
} as const
export type SnapshotSection = keyof typeof sections

// Keep existing Agent and bookmarked links useful without mounting the live query UI.
export function snapshotSection(tab: string | null): SnapshotSection | undefined {
  switch (tab?.toLowerCase()) {
    case 'config': case '配置快照': return 'resources'
    case 'data': case '数据': return 'seed_data'
    case 'mock': case 'mock 规则': return 'mocks'
    case 'traffic': case '流量配置': return 'traffic'
  }
}

function resourceLine(item: InspectionItem) {
  const service = item.kind === 'TCE'
  const id = service ? 'psm' : 'resource'
  const definition: Record<string, unknown> = Object.create(null)
  if (item.raw && !item.error) {
    try {
      const parsed = JSON.parse(item.raw)
      if (parsed?.[id] === item.name) {
        for (const [key, value] of Object.entries(parsed)) {
          if (key !== id && key !== 'type' && /^[a-zA-Z_][\w.-]*$/.test(key)) definition[key] = value
        }
      }
    } catch { /* Legacy errors are plain text, not resource definitions. */ }
  }
  if (service && item.configVersion && !['—', 'latest'].includes(item.configVersion))
    definition.config_version ??= item.configVersion
  if (service && item.revision) definition.code_revision ??= item.revision
  const version = item.fields['实际版本']
  if (service && version && version !== '—') definition.package_version ??= version
  const fields = Object.entries(definition).map(([key, value]) => key + ': ' + JSON.stringify(value))
  if (!service) fields.unshift('type: ' + JSON.stringify(item.kind))
  return '    - ' + [id + ': ' + JSON.stringify(item.name), ...fields].join('\n      ')
}

// Literal blocks preserve the source indentation. Explicit JSON escaping also
// preserves empty files, CRLF and trailing blank lines through a YAML round trip.
function fileEntry({ id, raw }: ConfigFile) {
  const file = '  - file: ' + JSON.stringify(id)
  if (typeof raw !== 'string') return file
  const indent = /^\s/.test(raw) ? '2' : ''
  const content = !raw || /\r|\n\n$|^\s*$/.test(raw)
    ? JSON.stringify(raw)
    : '|' + indent + (raw.endsWith('\n') ? '' : '-') + '\n' +
      raw.replace(/\n$/, '').split('\n').map(line => '      ' + line).join('\n')
  return file + '\n    content: ' + content
}

function observedRule(item: InspectionItem) {
  return [
    '  - name: ' + JSON.stringify(item.name),
    '    type: ' + JSON.stringify(item.kind),
    ...Object.entries(item.fields).map(([key, value]) => '    ' + JSON.stringify(key) + ': ' + JSON.stringify(value)),
  ].join('\n')
}

// A snapshot or report can refer to several services in one payload.
export function canInspectInstance(state: DemoState, model: RuntimeInstance) {
  return (!model.taskId || model.owner === state.user) &&
    model.source.psms.every(psm => canViewPsmConfig(state, psm))
}

export function instanceSnapshot(state: DemoState, model: RuntimeInstance) {
  if (!canInspectInstance(state, model)) return

  const { records, observations } = instanceMaterials(state, model)
  const groups: Record<SnapshotSection, string[]> = { resources: [], mocks: [], seed_data: [], traffic: [] }
  for (const key of ['tce', 'middleware'] as const) {
    const items = model.resources.filter(row => (row.kind === 'TCE') === (key === 'tce'))
    if (items.length) groups.resources.push('  ' + key + ':', ...items.map(resourceLine))
  }
  const byKind = { Data: 'seed_data', Mock: 'mocks', Traffic: 'traffic' } as const
  for (const { group, file } of records) groups[byKind[group]].push(fileEntry(file))
  for (const { group, item } of observations) groups[byKind[group]].push(observedRule(item))

  const lines: string[] = []
  const markers = (Object.keys(sections) as SnapshotSection[]).flatMap(key => {
    if (!groups[key].length) return []
    if (lines.length) lines.push('')
    const line = lines.length
    const label = sections[key]
    const body = groups[key].join(key === 'resources' ? '\n' : '\n\n')
    lines.push(key + ':  # ' + label, ...body.split('\n'))
    const files = distinguishFiles(records.filter(r => byKind[r.group] === key).map(r => r.file))
    return [{ key, label, line, files }]
  })
  return { markers, text: lines.length ? lines.join('\n') + '\n' : '' }
}
