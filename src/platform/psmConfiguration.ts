import previewYaml from '../assets/preview-config/sandbox.yaml?raw'
import previewRules from '../assets/preview-config/traffic.json?raw'
import previewRds from '../assets/preview-config/data/rds.dat?raw'
import previewRedis from '../assets/preview-config/data/redis.dat?raw'
import reviewYaml from '../assets/preview-config/cluster-2/sandbox.yaml?raw'
import reviewRules from '../assets/preview-config/cluster-2/traffic.json?raw'
import reviewRds from '../assets/preview-config/cluster-2/data/rds.dat?raw'
import {
  previewCacheFile, previewData, previewDataReference, previewEnvironmentFile,
  previewRuleFiles, previewTraffic, previewTrafficReference,
} from '../previewDemo'
import type { AssetVersion, DemoState, EnvironmentDirectory } from '../types'
import { baselineMaterials, baselineResources, type MaterialCategory } from './baselineData'

// Older releases only have structured resources and references to payloads.
function contents(raw?: string): Record<string, unknown> {
  if (!raw?.trim()) return {}
  try {
    const value = JSON.parse(raw)
    if (value && typeof value === 'object' && !Array.isArray(value)) return value
  } catch {
    // Non-JSON material is kept verbatim.
  }
  return { raw }
}

function resourceConfig(snapshot: AssetVersion) {
  const resources = baselineResources(snapshot).map(({ name, kind, raw }) => ({
    ...(name === snapshot.psm ? { psm: name } : { resource: name }),
    ...contents(raw),
    type: kind,
  }))
  const { psm, version, runtimeVersion, components, config } = snapshot
  return {
    psm, version, package_version: runtimeVersion, components,
    ...(snapshot.resourceDefinitions && Object.keys(config).length ? { config } : {}),
    resources,
  }
}

// Retain the original standalone export for releases saved in that format.
export function psmConfiguration(state: DemoState, snapshot: AssetVersion) {
  if (snapshot.environmentFile?.raw?.trim()) return snapshot.environmentFile
  const original = previewEnvironmentFile(state, snapshot)
  if (original) return original
  const files = (category: MaterialCategory) =>
    baselineMaterials(snapshot, category).map(({ file, raw }) => ({ ...contents(raw), file }))
  return {
    name: snapshot.psm + '.json',
    raw: JSON.stringify({
      ...resourceConfig(snapshot), data: files('Data'), mocks: files('Mock'), traffic: files('Traffic'),
    }, null, 2),
  }
}

// These clusters belong only to the published Preview demo, never to a saved instance.
const previewDirectory: EnvironmentDirectory = {
  cluster: 'default',
  files: [
    { path: 'sandbox.yaml', raw: previewYaml },
    { path: 'traffic.json', raw: previewRules },
    { path: 'data/rds.dat', raw: previewRds, language: 'sql' },
    { path: 'data/redis.dat', raw: previewRedis },
  ],
}

const reviewDirectory: EnvironmentDirectory = {
  cluster: 'cluster-2',
  files: [
    { path: 'sandbox.yaml', raw: reviewYaml },
    { path: 'traffic.json', raw: reviewRules },
    { path: 'data/rds.dat', raw: reviewRds, language: 'sql' },
  ],
}

function matchesPreview(state: DemoState, snapshot: AssetVersion) {
  if (!previewEnvironmentFile(state, snapshot) || snapshot.mocks.length) return false
  // An edited or partially installed example must keep its own files.
  const data = [...previewData, previewCacheFile]
  const traffic = [...previewTraffic, ...previewRuleFiles]
  return snapshot.data.length === data.length + 1 && snapshot.traffic.length === traffic.length + 1 &&
    snapshot.data.includes(previewDataReference) && snapshot.traffic.includes(previewTrafficReference) &&
    !snapshot.dataFileContents?.[previewDataReference] && !snapshot.trafficFileContents?.[previewTrafficReference] &&
    data.every(f => snapshot.data.includes(f.path) && snapshot.dataFileContents?.[f.path] === f.body) &&
    traffic.every(f => snapshot.traffic.includes(f.path) && snapshot.trafficFileContents?.[f.path] === f.body)
}

export function psmDirectories(state: DemoState, snapshot: AssetVersion): EnvironmentDirectory[] {
  if (snapshot.environmentDirectories?.length) return snapshot.environmentDirectories
  const saved = snapshot.environmentFile
  if (!saved && matchesPreview(state, snapshot)) return [previewDirectory, reviewDirectory]

  // Do not infer a DevGround YAML or traffic rules from a historical resource list.
  const root = saved
    ? { path: saved.name, raw: saved.raw }
    : { path: 'resources.json', raw: JSON.stringify(resourceConfig(snapshot), null, 2) }
  const files: EnvironmentDirectory['files'] = [root]
  const seen = new Set([root.path])
  for (const category of ['Traffic', 'Mock', 'Data'] as const) {
    for (const { file, raw } of baselineMaterials(snapshot, category)) {
      if (seen.has(file)) continue
      seen.add(file)
      const content = category === 'Data' ? raw : snapshot.trafficFileContents?.[file] ?? raw
      files.push({ path: file, raw: content })
    }
  }
  return [{ files }]
}
