import type { ConfigFile } from './FileConfigViewer'
import { assetVersions, canViewPsmConfig } from '../psmIntake'
import { fluxData, fluxMocks } from '../flux'
import { G, D, L } from '../scenarios'
import type { AssetVersion, DemoState } from '../types'

export type MaterialCategory = 'Data' | 'Mock' | 'Traffic'
export type BaselineSelection = { snapshot?: AssetVersion; label: string; detail?: string }

export function resolveBaseline(state: DemoState, psm: string, requested = 'latest'): BaselineSelection {
  const asset = state.assets.find((a) => a.psm === psm)
  if (!canViewPsmConfig(state, psm))
    return { label: '无权限', detail: '当前账号无权查看该服务的配置。' }
  if (!asset) return { label: '尚未接入', detail: '还没有此 PSM 的基准记录。' }
  const latest = requested.toLowerCase() === 'latest'
  const version = latest ? asset.version : requested
  let snapshot: AssetVersion | undefined
  try {
    snapshot = assetVersions(asset).find((v) => v.version === version)
  } catch {
    return { label: '配置查询失败', detail: '无法读取此服务保存的基准快照。' }
  }
  if (snapshot) return { snapshot, label: version }
  if (!latest) return { label: '版本不可获取', detail: psm + ' 没有 ' + version + ' 的基准快照。' }
  if (asset.analysis?.status === 'failed' || asset.status === 'failed')
    return {
      label: '分析失败',
      detail: asset.analysis?.error ?? asset.lastCheck?.reason ?? asset.history[0]?.text,
    }
  return { label: '尚无基准', detail: asset.analysis?.stage ?? '首次分析通过后可查看配置。' }
}

const mysql = 'toutiao.mysql.flux_next_harness'
const mongo = 'bytedance.bytedoc.flux_gateway'
const basename = (path: string) => path.split('/').at(-1) || path
const json = (value: unknown) => JSON.stringify(value, null, 2)

export function baselineResources(s: AssetVersion) {
  if (s.resourceDefinitions) return s.resourceDefinitions
  if (![G, D, L].includes(s.psm)) {
    return [{ name: s.psm, kind: '业务服务', raw: s.config && Object.keys(s.config).length ? json(s.config) : undefined }]
  }
  const declared: [string, string][] = [[s.psm, 'TCE']]
  if (s.psm !== L) declared.push([mysql, 'MySQL'])
  declared.push(['toutiao.redis.' + s.psm.replace('flux.ai.', 'flux_'), 'Redis'], [mongo, 'MongoDB'])
  return declared.map(([name, kind], i) => {
    const definition =
      i === 0
        ? {
            psm: s.psm,
            type: kind,
            commit: s.code,
            ...(s.runtimeVersion && { package_version: s.runtimeVersion }),
            startup: s.config,
            dependencies: declared.slice(1).map(([id]) => id),
          }
        : { resource: name, type: kind, required_by: s.psm }
    return { name, kind, raw: json(definition) }
  })
}

type BaselineMaterial = { file: string; name: string; target: string; raw?: string }

function fileReference(path: string): BaselineMaterial {
  return { file: path, name: basename(path), target: '未记录' }
}

function dataMaterial(path: string): BaselineMaterial {
  const index = fluxData.indexOf(path)
  if (index === -1) return fileReference(path)
  const name = basename(path).replace(/\.json$/, '')
  const redis = index === 6
  const target = redis ? 'toutiao.redis.flux_gateway' : mysql
  const table = index < 2 ? 'agent_identity' : index < 4 ? 'agent_workspace' : 'agent_operation'
  const dependencies = !redis && index >= 2 ? ['agent-identity-' + (index % 2)] : []
  const commands = redis
    ? ['allowed', 'denied', 'expired'].flatMap((v, i) => [
        { sequence: i * 3 + 1, phase: 'load', args: ['SET', 'demo:iam:' + v, v, 'EX', '60'] },
        { sequence: i * 3 + 2, phase: 'verify', args: ['GET', 'demo:iam:' + v], expect: 'non-empty' },
        { sequence: i * 3 + 3, phase: 'verify', args: ['TTL', 'demo:iam:' + v], expect: '> 0' },
      ])
    : [
        {
          sequence: 1,
          phase: 'load',
          sql:
            'INSERT INTO ' +
            table +
            " (id, fixture_label) VALUES ('demo-" +
            name +
            "', '" +
            name +
            "') ON DUPLICATE KEY UPDATE fixture_label=VALUES(fixture_label)",
        },
        {
          sequence: 2,
          phase: 'verify',
          sql: 'SELECT id FROM ' + table + " WHERE id = 'demo-" + name + "'",
          expect: 'non-empty',
        },
      ]
  return {
    name,
    target,
    file: path,
    raw: json({
      material_label: name,
      owner_psm: G,
      target,
      automatic_initialization: true,
      fixture_only: false,
      dependencies,
      commands,
    }),
  }
}

function mockRule(path: string): BaselineMaterial {
  const index = fluxMocks.indexOf(path)
  if (index === -1) return fileReference(path)
  const target = index === 0 ? 'paas-gw.byted.org' : 'fsopen.bytedance.net'
  const name = index === 0 ? 'workspace-profile' : 'open-message'
  const match = { method: 'GET', path: '/fixtures/' + name }
  const response = { status: 200, body: { sample: name } }
  return {
    name,
    target,
    file: path,
    raw: json({ [target]: [{ name, ...match, response }] }),
  }
}

export function baselineMaterials(s: AssetVersion, category: MaterialCategory): BaselineMaterial[] {
  switch (category) {
    case 'Data':
      return s.data.map(path => {
        const raw = s.dataFileContents?.[path]
        return typeof raw === 'string' ? { ...fileReference(path), raw } : dataMaterial(path)
      })
    case 'Mock':
      return s.mocks.map(mockRule)
    case 'Traffic':
      return s.traffic.map(path => {
        const raw = s.trafficFileContents?.[path]
        return typeof raw === 'string' ? { ...fileReference(path), raw } : fileReference(path)
      })
  }
}

function asConfigFile(material: BaselineMaterial): ConfigFile {
  return { id: material.file, name: basename(material.file), raw: material.raw }
}

export function baselineFiles(s: AssetVersion, category: 'Data' | 'Traffic'): ConfigFile[] {
  const files = baselineMaterials(s, category)
  if (category === 'Traffic') files.push(...baselineMaterials(s, 'Mock'))
  return files.map(asConfigFile)
}
