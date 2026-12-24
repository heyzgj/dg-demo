// Stored inputs for the local Preview integration example.
import { touchAssetActivity } from './assetActivity'
import previewEnvironmentRaw from './assets/flux.ai.preview.example.json?raw'
import type { AssetCheck, AssetVersion, DemoState } from './types'

export const previewPsm = 'flux.ai.preview'
export const previewBuild = '1.0.1.12'
export const previewDatabase = 'demo.mysql.preview'

// This standalone file belongs only to the published Preview fixture. Keep it
// separate from saved histories and never synthesize a file from tab contents.
export function previewEnvironmentFile(state: DemoState, snapshot: AssetVersion) {
  if (snapshot.psm !== previewPsm || snapshot.version !== 'v1.0.1' ||
      snapshot.code !== 'c39b071' || snapshot.runtimeVersion !== previewBuild) return
  if (!state.batches.some(b => b.id === 'demo-preview-publish' && b.items.some(i => i.psm === previewPsm))) return
  return { name: 'flux.ai.preview.example.json', raw: previewEnvironmentRaw }
}

export const previewData = [
  { path: 'payloads/data/preview/workspace.json', title: 'workspace.json',
    body: '{\n  "table": "workspaces",\n  "rows": [{ "id": "demo-preview", "name": "Preview workspace" }]\n}' },
  { path: 'payloads/data/preview/revision.json', title: 'revision.json',
    body: '{\n  "table": "revisions",\n  "rows": [{ "id": 1, "workspace_id": "demo-preview" }]\n}' },
]
export const previewTraffic = [
  { path: 'payloads/traffic/preview/workspace-route.json', title: 'workspace-route.json',
    body: '{\n  "method": "GET",\n  "path": "/preview/workspaces",\n  "target": "flux.ai.preview"\n}' },
  { path: 'payloads/traffic/preview/revision-route.json', title: 'revision-route.json',
    body: '{\n  "method": "GET",\n  "path": "/preview/revisions",\n  "target": "flux.ai.preview"\n}' },
]
export const previewServiceDefinition = { name: previewPsm, kind: 'TCE',
    raw: '{\n  "psm": "flux.ai.preview",\n  "package_version": "1.0.1.12",\n  "database": "demo.mysql.preview"\n}' }
export const previewStoreDefinition = { name: previewDatabase, kind: 'MySQL',
    raw: '{\n  "resource": "demo.mysql.preview",\n  "database": "preview",\n  "tables": ["workspaces", "revisions"]\n}' }

export function installPreviewDemo(state: DemoState) {
  const asset = state.assets.find(a => a.psm === previewPsm)
  // Only extend the original local example. Never replace a user's release or attempt.
  const batches = state.batches.filter(b => b.items.some(item => item.psm === previewPsm))
  if (asset?.analysis?.batchId !== 'batch-flux-08' || asset.repo !== 'flux/preview' ||
      batches.length !== 1 || batches[0].id !== 'batch-flux-08' || batches[0].owner !== '业务 POC' ||
      !['—', 'v1.0.0'].includes(asset.version) || asset.config) return
  if (asset.checkHistory?.some(c => c.id !== 'batch-flux-08/flux.ai.preview/0')) return
  if (asset.versions?.some(v => v?.version !== 'v1.0.0' || v.data?.length !== 0 ||
      v.traffic?.length !== 0 || v.mocks?.length !== 0 || !v.config || Object.keys(v.config).length ||
      v.resourceDefinitions || v.dataFileContents || v.trafficFileContents)) return

  // When the original demo already published v1.0.0, model this as a later
  // sample publication and keep the recorded release and its checks intact.
  const published = asset.version === 'v1.0.0'
  if (published && !asset.versions?.some(v => v.version === asset.version)) return
  const checkedAt = published ? Date.now() : Date.parse('2026-11-30T15:42:00+08:00')
  const minutesBefore = (minutes: number) => new Date(checkedAt - minutes * 60_000).toISOString()
  const version: AssetVersion = {
    psm: previewPsm, version: 'v1.0.1', code: 'c39b071', runtimeVersion: previewBuild,
    components: ['MySQL'], config: { database: previewDatabase }, resourceDefinitions: [previewServiceDefinition, previewStoreDefinition],
    data: previewData.map(f => f.path), dataFileContents: Object.fromEntries(previewData.map(f => [f.path, f.body])),
    traffic: previewTraffic.map(f => f.path), trafficFileContents: Object.fromEntries(previewTraffic.map(f => [f.path, f.body])),
    mocks: [], checks: [{ name: '服务就绪', status: 'passed', detail: 'GET /ready 返回 200。' }],
    checkedAt: minutesBefore(0),
  }
  if (published) touchAssetActivity(asset)
  asset.version = version.version
  ;(asset.versions ??= []).unshift(structuredClone(version))
  state.batches.push(
    { id: 'demo-preview-publish', owner: '业务 POC', created: minutesBefore(4), targetRelease: previewBuild,
      status: 'completed', tick: 0, trigger: 'maintainer',
      items: [{ psm: previewPsm, retries: 0, status: 'saved', elapsedMinutes: 4 }] },
    { id: 'demo-preview-probe', owner: '业务 POC', created: minutesBefore(22), targetRelease: previewBuild,
      status: 'completed', tick: 0, trigger: 'scan',
      items: [{ psm: previewPsm, retries: 0, status: 'failed', elapsedMinutes: 2,
        reason: 'GET /ready timed out after 2000 ms while connecting to demo.mysql.preview.' }] },
  )
}

export const previewDataReference = 'payloads/data/preview/archived-workspace.json'
export const previewTrafficReference = 'payloads/traffic/preview/archived-route.json'

export const previewCacheFile = {
  path: 'payloads/data/preview/workspace-cache.json', title: 'workspace-cache.json',
  body: '{\n  "resource": "demo.redis.preview",\n  "key": "preview:workspace",\n  "value": "demo-preview"\n}',
}
export const previewRuleFiles = [
  { path: 'payloads/mock/preview/profile.http.json', title: 'profile.http.json',
    body: '{\n  "method": "GET",\n  "path": "/profiles/demo",\n  "response": { "status": 200, "body": { "id": "demo" } }\n}' },
  { path: 'payloads/mock/preview/profile.rpc.json', title: 'profile.rpc.json',
    body: '{\n  "service": "demo.profile",\n  "method": "GetProfile",\n  "response": { "id": "demo" }\n}' },
  { path: 'payloads/traffic/preview/preview.tcc.json', title: 'preview.tcc.json',
    body: '{\n  "namespace": "flux.ai.preview",\n  "key": "workspace",\n  "value": "demo-preview"\n}' },
]

// Explicit resource declarations from the local integration fixture.
export const previewMiddleware = [
  { name: 'demo.redis.preview', kind: 'Redis', state: 'stopped', config: { key_prefix: 'preview:' } },
  { name: 'demo.mongo.preview', kind: 'MongoDB', state: 'unknown', config: { database: 'preview' } },
  { name: 'demo.bmq.preview', kind: 'BMQ', state: 'starting', config: { topic: 'preview-events' } },
  { name: 'demo.rocketmq.preview', kind: 'RocketMQ', state: 'running', config: { topic: 'preview-revisions' } },
]

export function expandPreviewDemo(state: DemoState) {
  const asset = state.assets.find(a => a.psm === previewPsm)
  const release = asset?.versions?.find(v => v.version === 'v1.0.1' && v.code === 'c39b071')
  if (!asset || !release?.resourceDefinitions || !state.batches.some(b => b.id === 'demo-preview-publish' &&
      b.items.some(i => i.psm === previewPsm))) return
  for (const { name, kind, config } of previewMiddleware) {
    if (!release.resourceDefinitions.some(r => r.name === name))
      release.resourceDefinitions.push({ name, kind, raw: JSON.stringify({ resource: name, ...config }, null, 2) })
  }
  if (!release.data.includes(previewCacheFile.path)) {
    release.data.push(previewCacheFile.path)
    ;(release.dataFileContents ??= {})[previewCacheFile.path] = previewCacheFile.body
  }
  for (const file of previewRuleFiles) {
    if (release.traffic.includes(file.path)) continue
    release.traffic.push(file.path)
    ;(release.trafficFileContents ??= {})[file.path] = file.body
  }
  if (!release.data.includes(previewDataReference)) release.data.push(previewDataReference)
  if (!release.traffic.includes(previewTrafficReference)) release.traffic.push(previewTrafficReference)

  // Saved analysis observations stay visible after the live example finishes.
  const examples: Pick<AssetCheck, 'id' | 'status' | 'trigger' | 'checkedAt'>[] = [
    { id: 'demo-preview-checking', status: 'checking', trigger: 'maintainer', checkedAt: '2026-11-30 15:10' },
    { id: 'demo-preview-failed', status: 'failed', trigger: 'scan', checkedAt: '2026-11-30 15:00' },
  ]
  const history = asset.checkHistory ??= []
  for (const sample of examples) {
    if (!history.some(c => c.id === sample.id)) history.push({
      ...sample, psm: previewPsm, kind: 'refresh', previousVersion: 'v1.0.0', effectiveVersion: 'v1.0.0',
      targetRelease: previewBuild, changes: [], checks: [], pinnedInstances: [], templateRefs: [],
      events: [{ time: sample.checkedAt!, status: 'queued', stage: '提交基准检查' }],
    })
  }
}

export function restorePreviewFailureMessage(state: DemoState) {
  const failure = state.assets.find(asset => asset.psm === previewPsm)?.checkHistory?.find(check =>
    check.id === 'demo-preview-failed' && check.psm === previewPsm && check.status === 'failed')
  if (failure && !failure.reason?.trim()) {
    failure.reason = 'Failed to load revision.json: workspace_id "demo-preview" was not found in the preview database.'
  }
}
