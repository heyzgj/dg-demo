import type { RunFile } from '../chat/runFiles'
import { instanceForTurn } from '../turnModel'
import type { DemoState } from '../types'
import type { ConfigFile } from './FileConfigViewer'
import { visibleInstances, type InstanceRecord } from './instanceRecords'
import type { InspectionItem } from './instanceInspection'
import type { RuntimeInstance } from './runtimeTypes'

type ConfigTab = 'Data' | 'Traffic'
type MaterialGroup = ConfigTab | 'Mock'
type RecordedFile = { file: ConfigFile; group: MaterialGroup; creation: boolean }

// Business environments save the same seed files under <psm>/data/ in every receipt.
const isData = (path: string) => /^(?:payloads|[\w-]+(?:\.[\w-]+){2,})\/data\//.test(path)
const isMock = (path: string) => /(?:^|\/)mock\//.test(path)
const isTraffic = (path: string) => /(?:^|\/)(?:mock|traffic)\//.test(path) || /\/traffic\.json$/.test(path)
const isInput = (file: RunFile) => file.path === 'sandbox-spec.yaml' || file.path === 'payloads/sandbox-create.json'
  || isData(file.path) || isTraffic(file.path)

export function instanceFiles(
  { task, sandbox }: InstanceRecord,
  state: DemoState,
): { current: RunFile[]; inputs: RunFile[]; opening?: true } {
  let original: RunFile[] | undefined
  let current: RunFile[] = []
  let opening = false
  for (const turn of task.turns ?? []) {
    if (instanceForTurn(turn, state) !== sandbox.id) continue
    // The instance receipt binds each complete manifest to its own runtime.
    current = (turn.fileIds ?? []).flatMap(key => state.turnFiles?.[key] ?? [])
      .filter(file => typeof file.path === 'string')
    opening = original === undefined
    original ??= current.filter(isInput)
  }
  return { current, inputs: original ?? [], ...(opening && { opening: true }) }
}

const fileName = (path: string) => path.split('/').at(-1) || path
const asConfigFile = (file: RunFile): ConfigFile => ({
  id: file.path, name: fileName(file.path), raw: file.body, language: file.path.split('.').at(-1),
})

export function distinguishFiles(files: ConfigFile[]) {
  const names = new Set<string>()
  const duplicates = new Set<string>()
  for (const { name } of files) {
    if (names.has(name)) duplicates.add(name)
    names.add(name)
  }
  return files.map(file => duplicates.has(file.name) ? { ...file, name: file.id } : file)
}

export function instanceMaterials(state: DemoState, model: RuntimeInstance) {
  const row = model.taskId === undefined ? undefined : visibleInstances(state).find(
    record => record.task.id === model.taskId && record.sandbox.id === model.id,
  )
  const manifest = row && instanceFiles(row, state)
  const sandbox = row?.sandbox
  const selected = new Map<string, RecordedFile>()
  const observations: { group: MaterialGroup; item: InspectionItem }[] = []
  const originals = new Map(manifest?.inputs.map(f => [f.path, f.body]))
  const add = (file: ConfigFile, group: MaterialGroup, creation = false) => {
    selected.set(file.id, { file, group, creation })
  }
  // A later receipt can replace or remove a file. Never re-add it from the opening manifest.
  for (const file of manifest?.current ?? []) {
    if (!isData(file.path) && !isTraffic(file.path)) continue
    const group = isData(file.path) ? 'Data' : isMock(file.path) ? 'Mock' : 'Traffic'
    add(asConfigFile(file), group, originals.get(file.path) === file.body)
  }
  // Older instances can retain selected files inside the instance's pinned
  // baselines without a chat receipt. Never consult the current PSM asset.
  if ((manifest?.opening || !manifest?.current.length) && Array.isArray(sandbox?.baselines)) {
    for (const [field, group] of [['data', 'Data'], ['mocks', 'Mock'], ['traffic', 'Traffic']] as const) {
      const paths = sandbox[field]
      if (!Array.isArray(paths)) continue
      for (const path of paths) {
        if (typeof path !== 'string' || selected.has(path)) continue
        const pinned = sandbox.baselines.filter(baseline =>
          Array.isArray(baseline?.[field]) && baseline[field].includes(path) &&
          (!baseline.psm || model.source.psms.includes(baseline.psm)),
        )
        if (!pinned.length) continue
        const baseline = pinned.length === 1 && pinned[0].psm ? pinned[0] : undefined
        const raw = field === 'data' ? baseline?.dataFileContents?.[path] : baseline?.trafficFileContents?.[path]
        add({ id: path, name: fileName(path), raw }, isMock(path) ? 'Mock' : group, true)
      }
    }
  }
  for (const [group, items] of [['Data', model.data], ['Traffic', model.traffic], ['Mock', model.mocks]] as const) {
    for (const item of items) {
      let source = item.file
      if (!source && row?.task.repair && (item.name === 'POST /v1/agents/save' || item.name === 'legacy-save-stub')) {
        source = manifest?.current.find(f => f.path === row.task.repair?.routeFile)
      }
      if (!source && item.target === 'iam.authorize' && sandbox?.saveValidation) {
        source = manifest?.current.find(f => f.path === 'payloads/mock/iam-authorize.json')
      }
      if (source && typeof source.path === 'string') {
        add(asConfigFile(source), isMock(source.path) ? 'Mock' : group)
        continue
      }
      const path = item.fileReference || item.fields['材料文件'] || (group === 'Data' && item.name)
      if (path) {
        if (!selected.has(path)) add({ id: path, name: fileName(path) }, isMock(path) ? 'Mock' : group)
      } else {
        // A namespace or observed route is a record, not a file with a made-up path.
        observations.push({ group, item })
      }
    }
  }
  return { records: [...selected.values()], observations }
}

export function instanceConfigFiles(state: DemoState, model: RuntimeInstance, tab: ConfigTab) {
  const records = instanceMaterials(state, model).records.filter(row =>
    tab === 'Data' ? row.group === 'Data' : row.group !== 'Data',
  )
  return {
    files: distinguishFiles(records.map(r => r.file)),
    creationOnly: records.length > 0 && records.every(r => r.creation),
  }
}
