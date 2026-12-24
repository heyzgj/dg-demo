import { assetVersions, placeholderServiceCode, searchServices } from './psmIntake'
import { previewBuild, previewPsm } from './previewDemo'
import { D, G, L } from './scenarios'
import { templateAssetChoices, validTemplateId } from './templateDefinition'
import type { DemoState, TemplateDefinition, TemplateServiceRef } from './types'

// Explicit SCM mappings for the local demo. A PSM check or a past instance
// does not establish the current release of a branch.
export const templateBuilds: Record<string, { online: string; branches?: Record<string, string> }> = {
  [G]: { online: '1.0.4.473' },
  [D]: {
    online: '1.0.1.2691',
    branches: { 'feat/demo': '1.0.1.2691', 'feature/delivery/sandbox-regression-verification': '1.0.1.2691' },
  },
  [L]: { online: '1.0.0.393', branches: { 'feat/demo': '1.0.0.393' } },
  [previewPsm]: { online: previewBuild },
}

export type VersionChoice = { mode: 'online' | 'branch' | 'scm' | 'commit'; value: string }
export type TemplateInput = { name: string; id: string; services: Record<string, VersionChoice> }

export class TemplateConflict extends Error {
  constructor(
    readonly kind: 'id' | 'configuration',
    readonly templateId: string,
    readonly templateName: string,
    message: string,
  ) {
    super(message)
  }
}

// The package resolver matches exact numeric SCM builds or recorded commits.
function isScmBuild(value?: string): value is string {
  return typeof value === 'string' && /^\d+(?:\.\d+)+$/.test(value)
}

function isRecordedCommit(code: string) {
  return /^[0-9a-f]{7,64}$/i.test(code) && code.toLowerCase() !== placeholderServiceCode
}

export function templateOptions(state: DemoState) {
  const assets = new Map(state.assets.map((asset) => [asset.psm, asset]))
  // Directory membership determines what can be selected. Only use published
  // versions the viewer can already access to offer historical pins.
  const published = new Map(templateAssetChoices(state).map((entry) => [entry.psm, entry]))
  return searchServices(state).map(({ psm }) => {
    const { versions = [], currentVersion } = published.get(psm) ?? {}
    const records = assetVersions(assets.get(psm))
    // Prefer the current baseline if a build was checked more than once.
    const builds = versions.flatMap((version) => records.filter((record) => record.version === version))
    const current = builds.find((build) => build.version === currentVersion)?.runtimeVersion
    const bindings = templateBuilds[psm]
    // A release mapping can exist before the first sandbox analysis. A stale
    // mapping must never override a subsequently recorded release.
    const online = bindings && (!current || bindings.online === current) ? bindings.online : undefined
    const branches = Object.entries(bindings?.branches ?? {})
      .filter(([, build]) => isScmBuild(build) && (!current || build === current))
      .map(([name]) => name)
    return {
      psm,
      builds,
      ...(online && { online }),
      scm: [...new Set(builds.map((b) => b.runtimeVersion).filter(isScmBuild))],
      commit: [...new Set(builds.map((b) => b.code).filter(isRecordedCommit))],
      branches,
    }
  })
}

function templateSelection(
  options: ReadonlyMap<string, ReturnType<typeof templateOptions>[number]>,
  services: TemplateInput['services'],
): TemplateServiceRef[] {
  return Object.entries(services).map(([psm, selection]) => {
    const option = options.get(psm)
    if (!option) throw Error(psm + ' 当前不可用，请重新选择。')
    const { mode } = selection
    const value = selection.value.trim()
    if (mode === 'online' || mode === 'branch') {
      if (mode === 'branch' && (!value || /\s/.test(value))) throw Error('请填写 ' + psm + ' 的分支名称。')
      const scmVersion =
        mode === 'online'
          ? option.online
          : option.branches.includes(value)
            ? templateBuilds[psm]?.branches?.[value]
            : undefined
      return {
        psm,
        version: 'latest',
        runtimeVersion: mode === 'online' ? 'SCM Online Latest' : '分支 ' + value + ' 的最新版本',
        serviceVersion: {
          rule: mode === 'online' ? { kind: 'online' } : { kind: 'branch', name: value },
          ...(scmVersion && { resolved: { scmVersion } }),
        },
      }
    }
    const build = option.builds.find((b) => (mode === 'scm' ? b.runtimeVersion : b.code) === value)
    if (!build || !option[mode].includes(value)) throw Error('请重新选择 ' + psm + ' 的固定版本。')
    return {
      psm,
      version: build.version,
      runtimeVersion: mode === 'scm' ? 'SCM 指定版本 ' + value : 'commit ' + value,
      serviceVersion: {
        rule: { kind: 'fixed' },
        resolved: mode === 'scm' ? { scmVersion: value } : { commitSha: value },
      },
    }
  })
}

export function templateFromInput(state: DemoState, input: TemplateInput): TemplateDefinition {
  const name = input.name.trim()
  const id = input.id.trim()
  if (!name) throw Error('请输入模板名称。')
  if (!validTemplateId(id))
    throw Error('模板 ID 须以小写字母开头，仅可包含小写字母、数字、下划线和短横线，最多 64 个字符。')
  const existing = state.templates.find((t) => t.id === id)
  if (existing) throw new TemplateConflict('id', id, existing.name, '模板 ID 已被占用，请更换。')
  const options = new Map(templateOptions(state).map((option) => [option.psm, option]))
  return { id, name, visibility: 'Public', refs: templateSelection(options, input.services) }
}
