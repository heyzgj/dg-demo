// Released builds and their offline check results in the local presentation fixture.
import { assetVersions, rememberVersion } from './psmIntake'
import { recordAssetActivity, recordPsmEvent } from './assetActivity'
import { D } from './scenarios'
import type { Asset, AssetCheck, Batch, BatchItem, DemoState } from './types'

const compare = (a: string, b: string) => a.localeCompare(b, 'en', { numeric: true })
const increment = (v: string) => v.replace(/\d+$/, n => String(Number(n) + 1))
export const profileField = 'tcc.bootstrap_profile'
export const releaseProfile = (release: string) => 'sandbox-' + release.split('.').at(-1)
export function isDeliveryReleaseRepair(check?: AssetCheck) {
  return check?.psm === D && !!check.targetRelease && check.trigger === 'maintainer'
}

export function nextDeliveryRelease(asset: Asset, state: DemoState) {
  const builds = [...assetVersions(asset).map(v => v.runtimeVersion), ...state.batches.filter(b => b.items.some(i => i.psm === asset.psm)).map(b => b.targetRelease), ...(asset.checkHistory ?? []).map(c => c.targetRelease)]
    .filter((v): v is string => !!v)
  return increment(builds.sort(compare).at(-1) ?? '1.0.1.2691')
}

export function queueReleasedBuild(state: DemoState, asset: Asset, build: string, hasProfile: boolean, at: string) {
  const id = 'scan-' + asset.psm + '-' + build
  const prior = state.batches.find(b => b.id === id)
  if (prior) return prior
  const item: BatchItem = { psm: asset.psm, status: 'queued', retries: 0 }
  const batch: Batch = { id, trigger: 'scan', items: [item], owner: '业务 POC', status: 'running', kind: 'refresh', tick: 0,
    created: at, targetRelease: build, releaseScan: hasProfile ? { profile: releaseProfile(build) } : {} }
  recordPsmEvent(item, '定期扫描发现服务发布版本 ' + build)
  state.batches.unshift(batch)
  return batch
}

export function advanceReleaseScan(state: DemoState, batch: Batch, at: string) {
  const [item] = batch.items
  const asset = state.assets.find(a => a.psm === item.psm)!
  const build = batch.targetRelease!
  if (item.status === 'queued' || item.status === 'analyzing') {
    item.status = item.status === 'queued' ? 'analyzing' : 'checking'
    item.stage = item.status === 'analyzing' ? '离线分析发布版本的资源与基础 TCC' : '检查基础配置并试启动 Delivery'
    recordPsmEvent(item, item.stage)
    return
  }
  if (batch.status === 'completed') return
  // Evaluate against the release that is current at completion, including concurrent scans.
  rememberVersion(asset)
  const versions = assetVersions(asset)
  const current = versions.find(v => v.version === asset.version)!
  item.elapsedMinutes = 18
  const check: AssetCheck = {
    id: batch.id + '/' + asset.psm + '/0', psm: asset.psm, kind: 'refresh', trigger: 'scan',
    targetRelease: build, checkedAt: at, elapsedMinutes: item.elapsedMinutes, previousVersion: asset.version, effectiveVersion: asset.version,
    status: 'checking', changes: [], pinnedInstances: [], templateRefs: [], checks: [],
  }
  const profile = batch.releaseScan?.profile
  if (profile) {
    const version = increment(versions.map(v => v.version).sort(compare).at(-1)!)
    const config = { ...current.config, [profileField]: profile }
    const newest = !current.runtimeVersion || compare(build, current.runtimeVersion) > 0
    check.status = 'published'
    check.effectiveVersion = version
    check.changes = [{ field: profileField, before: String(current.config[profileField] ?? '未设置'), after: profile }]
    check.checks = [{ name: '基础 TCC 与服务启动', status: 'passed', detail: '已加载 bootstrap_profile，GET /health/ready 返回 HTTP 200。' }]
    asset.versions!.unshift({ ...structuredClone(current), version, runtimeVersion: build, config, checkedAt: at, checks: structuredClone(check.checks) })
    item.status = 'saved'
    if (newest) {
      asset.version = version
      asset.config = config
    }
    item.stage = newest ? '按策略发布 ' + version + ' 并更新 Latest' : '按策略发布 ' + version + '，Latest 保留较新的服务版本'
  } else {
    item.status = check.status = 'failed'
    item.failedStage = '启动检查'
    item.reason = check.reason = 'Delivery ' + build + ' 缺少基础 TCC bootstrap_profile，启动检查未通过。' +
      'Latest 保留 ' + current.version + '，仍适用于 ' + current.runtimeVersion + '。'
    item.stage = '保留原有效基准及其适用版本'
    check.checks = [{ name: '读取基础 TCC', status: 'failed', detail: item.reason }, { name: '服务就绪探针', status: 'skipped', detail: '服务未启动。' }]
  }
  recordPsmEvent(item, item.stage, item.reason)
  check.events = structuredClone(item.events)
  item.check = check
  asset.status = 'ready'
  asset.lastCheck = structuredClone(check)
  ;(asset.checkHistory ??= []).unshift(structuredClone(check))
  asset.analysis = { kind: 'refresh', batchId: batch.id, trigger: 'scan', status: profile ? 'ready' : 'failed', stage: item.stage, error: item.reason, elapsedMinutes: item.elapsedMinutes, totalMinutes: item.elapsedMinutes }
  recordAssetActivity(asset, item.stage)
  batch.status = 'completed'
}
