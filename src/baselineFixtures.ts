import { fluxData, fluxMocks, okRuntime, blockedRuntime } from './flux'
import { G, D, L } from './scenarios'
import type { AnalysisTrigger, Asset, AssetCheck, AssetVersion, DemoState } from './types'

export const demoAnalysisTasks = {
  preview: { id: 'batch-flux-08', trigger: 'scan' },
  audit: { id: 'batch-demo-audit-rd-a', trigger: 'maintainer' },
  gatewayCompleted: { id: 'gateway-analysis-1201-02', trigger: 'maintainer' },
  gatewayFailed: { id: 'gateway-analysis-1201-01', trigger: 'scan' },
} as const

// Backfill only these named fixtures in workspaces saved before they recorded a trigger.
export function restoreDemoAnalysisTriggers(state: DemoState) {
  let changed = false
  function restore(record: { trigger?: AnalysisTrigger } | undefined, trigger: AnalysisTrigger) {
    if (record && record.trigger === undefined) {
      record.trigger = trigger
      changed = true
    }
  }
  for (const { id, trigger } of [demoAnalysisTasks.preview, demoAnalysisTasks.audit]) {
    restore(state.batches.find(batch => batch.id === id), trigger)
  }
  const gateway = state.assets.find(asset => asset.psm === G)
  for (const check of [gateway?.lastCheck, ...(gateway?.checkHistory ?? [])]) {
    if (check?.id === demoAnalysisTasks.gatewayCompleted.id) restore(check, demoAnalysisTasks.gatewayCompleted.trigger)
    if (check?.id === demoAnalysisTasks.gatewayFailed.id) restore(check, demoAnalysisTasks.gatewayFailed.trigger)
  }
  return changed
}

// These local releases are fixtures, not responses from a configuration service.
export function releaseMaterials(psm: string, version: string) {
  const legacyGateway = psm === G && version === 'v1.4.1'
  const known = [G, D, L].includes(psm)
  return {
    ...(okRuntime[psm] ? { runtimeVersion: legacyGateway ? blockedRuntime[G] : okRuntime[psm] } : {}),
    data: psm === G ? (legacyGateway ? fluxData.slice(0, 4) : [...fluxData]) : [],
    mocks: psm === G && !legacyGateway ? [fluxMocks[0]] : psm === L ? [fluxMocks[1]] : [],
    traffic: known ? ['baseline/' + psm + '/traffic.json'] : [],
  }
}

export function upgradeDemoSnapshot(version: AssetVersion): AssetVersion {
  const oldDefaults =
    version.data.length === 1 &&
    version.data[0] === 'base/seed.sql' &&
    !version.mocks.length &&
    !version.traffic.length
  if (![G, D, L].includes(version.psm) || !oldDefaults) return version
  return { ...version, ...releaseMaterials(version.psm, version.version) }
}

export const previousGateway: AssetVersion = {
  psm: G,
  version: 'v1.4.1',
  code: 'b5809d2',
  components: ['Redis', 'TCC', 'HTTP'],
  config: { health_timeout_ms: 1800 },
  ...releaseMaterials(G, 'v1.4.1'),
  checkedAt: '2026-11-25 09:12',
  checks: [{ name: '启动探针', status: 'passed', detail: 'GET /health/ready 在 1800 ms 内返回 HTTP 200。' }],
}

// Saved offline checks for the Gateway releases included in the Flux demo.
export function includeGatewayChecks(asset?: Asset) {
  const release = asset?.versions?.find(v => v.version === 'v1.4.2' && v.code === 'a84c2f1')
  if (asset?.psm !== G || !release || asset.checkHistory?.some(c => c.id === demoAnalysisTasks.gatewayCompleted.id)) return
  const reason = '启动探针在 1800 ms 内未返回。'
  const fixture = (passed: boolean): AssetCheck => {
    const started = '2026-12-01 ' + (passed ? '10:30' : '10:06')
    const ended = '2026-12-01 ' + (passed ? '10:42' : '10:14')
    return {
      ...(passed ? demoAnalysisTasks.gatewayCompleted : demoAnalysisTasks.gatewayFailed),
      psm: G, kind: 'refresh', status: passed ? 'published' : 'failed',
      previousVersion: 'v1.4.1', effectiveVersion: passed ? 'v1.4.2' : 'v1.4.1',
      changes: passed ? [{ field: 'startup.health_timeout_ms', before: '1800', after: '2500' }] : [],
      targetRelease: release.runtimeVersion, pinnedInstances: [], templateRefs: [],
      elapsedMinutes: passed ? 12 : 8, checkedAt: ended, ...(passed ? {} : { reason }),
      events: [
        { time: started, status: 'queued', stage: '提交基准检查' },
        { time: ended, status: passed ? 'saved' : 'failed', stage: passed ? '检查通过，保存 v1.4.2' : '启动探针超时' },
      ],
      checks: passed ? structuredClone(release.checks) : [{ name: '启动探针', status: 'failed', detail: reason }],
    }
  }
  ;(asset.checkHistory ??= []).push(fixture(true), fixture(false))
}
