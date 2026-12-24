import {
  assetVersions,
  directoryObject,
  hasUseAccess,
  isBusinessPsm,
  psmUseAccess,
} from './psmIntake'
import { previousGateway } from './baselineFixtures'
import { templateUsePrompt } from './templateSkillPrompts'
import { savedVersionRule } from './templateVersionRule'
import { psmAnalysis } from './platform/psmAnalysis'
import { latestPsmAttempts } from './platform/psmAttempts'
import type {
  AssetVersion,
  DemoState,
  Task,
  Template,
  TemplateDefinition,
  User,
  Visibility,
} from './types'

export const validTemplateId = (id: string) =>
  /^[a-z][a-z0-9_-]{0,63}$/.test(id)
const latest = (version: string) => version.toLowerCase() === 'latest'
const follows = '随有效版本更新'
type VersionRef = TemplateDefinition['refs'][number]
export const templateVisibilityLabel = (visibility: Visibility) =>
  visibility === 'Public' ? '公开' : '仅自己'

function versionLabel(ref: VersionRef, resolved: VersionRef[]) {
  if (!latest(ref.version)) return ref.version || '尚无可用版本'
  const actual = resolved.find((v) => v.psm === ref.psm)?.version
  return actual ? actual + '（' + follows + '）' : follows
}

export function visibleDynamicVersions(
  state: DemoState,
  refs: VersionRef[],
  owner = state.user,
): VersionRef[] {
  const scoped = state.user === owner ? state : { ...state, user: owner }
  return refs.flatMap((ref) => {
    if (!latest(ref.version) || !psmUseAccess(scoped, ref.psm).usable) return []
    const a = state.assets.find((a) => a.psm === ref.psm)
    return a && assetVersions(a).some((v) => v.version === a.version)
      ? [{ psm: ref.psm, version: a.version }]
      : []
  })
}

export function definitionRefs(
  d: Pick<TemplateDefinition, 'refs'>,
  resolved: VersionRef[] = [],
): string {
  return d.refs
    .map((ref) => '- ' + ref.psm + ' @ ' + versionLabel(ref, resolved))
    .join('\n')
}

export function templateServiceList(d: Pick<TemplateDefinition, 'refs'>) {
  return d.refs.map(ref => '- `' + ref.psm + '`' + (ref.runtimeVersion ? ' · ' + ref.runtimeVersion : '')).join('\n')
}

export function templateRefTable(d: Pick<TemplateDefinition, 'refs'>) {
  return ['| PSM | 基准引用 |', '| --- | --- |',
    ...d.refs.map(ref => '| `' + ref.psm + '` | ' + (latest(ref.version) ? 'Latest' : ref.version) + ' |'),
  ].join('\n')
}

export function templateDefinitionPrompt(
  d: TemplateDefinition,
  resolved: VersionRef[] = [],
): string {
  return [
    '使用 Sandbox Skill 创建环境模板：',
    '名称：' + d.name,
    'Template ID：' + d.id,
    ...(d.description ? ['用途：' + d.description] : []),
    '可见范围：' + templateVisibilityLabel(d.visibility),
    'PSM 及版本：',
    definitionRefs(d, resolved),
    '检查资产引用及权限，确认后将模板保存到平台。',
  ].join('\n')
}

export function templateRefPolicies(tm: Template): TemplateDefinition['refs'] {
  return (tm.definition?.refs ?? tm.refs).map(({ psm, version }) => ({
    psm,
    version,
  }))
}

export function isSavedTemplate(tm: Template): boolean {
  return !!tm.definition || tm.checked
}

// Compare selectors, not the package currently resolved for a moving target.
// Legacy pinned analysis revisions are different from fixed SCM packages.
function selectorKey(ref: VersionRef) {
  const rule = ref.serviceVersion?.rule ?? savedVersionRule(ref.runtimeVersion)
  if (rule?.kind === 'branch') return ['branch', rule.name.trim()]
  if (rule?.kind === 'fixed') {
    const resolved = ref.serviceVersion?.resolved
    const value = ref.runtimeVersion?.trim() ?? ''
    const scm = resolved?.scmVersion ?? /^(?:SCM\s*)?(?:指定)?(?:版本\s*)?v?(\d+(?:\.\d+)+)$/i.exec(value)?.[1]
    if (scm) return ['scm', scm]
    const sha = resolved?.commitSha ?? /^(?:commit\s+)?([\da-f]{7,64})$/i.exec(value)?.[1]
    if (sha) return ['commit', sha.toLowerCase()]
  }
  return rule?.kind === 'online' || latest(ref.version) ? ['online'] : ['baseline', ref.version]
}

function configurationKey(refs: VersionRef[]) {
  return JSON.stringify(refs.map(ref => JSON.stringify([ref.psm, ...selectorKey(ref)])).sort())
}

export function matchingTemplate(catalog: Template[], refs: VersionRef[], editingId?: string) {
  const key = configurationKey(refs)
  return catalog.find(template => {
    if (template.id === editingId || !isSavedTemplate(template)) return false
    const saved = template.definition?.refs ?? template.refs
    return saved.length === refs.length && key === configurationKey(saved)
  })
}

export interface TemplateAssetChoice {
  psm: string
  repo: string
  currentVersion: string
  versions: string[]
}

export function templateAssetChoices(
  state: DemoState,
  actor: User = state.user,
): TemplateAssetChoice[] {
  const scoped = actor === state.user ? state : { ...state, user: actor }
  const attempts = latestPsmAttempts(scoped)
  const choices: TemplateAssetChoice[] = []
  for (const asset of state.assets) {
    if (!isBusinessPsm(asset.psm) || !hasUseAccess(scoped, asset.psm)) continue
    const current = psmAnalysis(
      scoped,
      asset,
      'latest',
      attempts.get(asset.psm) ?? null,
    )
    if (
      !current.available ||
      current.kind !== 'ready' ||
      current.refresh === '刷新失败' ||
      !current.baseline
    )
      continue
    const versions = assetVersions(asset).map((snapshot) => snapshot.version)
    choices.push({
      psm: asset.psm,
      repo: asset.repo,
      currentVersion: current.baseline.version,
      versions: [...new Set([current.baseline.version, ...versions])],
    })
  }
  return choices
}

export function availableAssetVersions(
  state: DemoState,
  psm: string,
): string[] {
  return (
    templateAssetChoices(state).find((choice) => choice.psm === psm)
      ?.versions ?? []
  )
}

type TemplateCommand = { definition: TemplateDefinition } | { error: string }
export function readTemplateCommand(
  input: string,
): TemplateCommand | undefined {
  const lines = input.split('\n\n上下文 · ')[0].trim().split(/\r?\n/)
  const heading =
    /^使用\s*Sandbox\s*Skill\s*创建\s*(团队|个人|私有)?\s*(?:环境模板|Env\s*Template)/i.exec(
      lines[0],
    )
  if (!heading) return
  const field = (key: string) => {
    const prefix = new RegExp('^' + key + '\\s*[:：]\\s*(.*)$', 'i')
    return lines
      .map((line) => prefix.exec(line.trim()))
      .find(Boolean)?.[1]
      .trim()
  }
  const scope = field('可见范围')
  const legacyVisibility = heading[1]
    ? heading[1] === '团队'
      ? 'Public'
      : 'Private'
    : undefined
  const explicitVisibility =
    scope === '公开' ? 'Public' : scope === '仅自己' ? 'Private' : undefined
  const visibility = scope === undefined ? legacyVisibility : explicitVisibility
  if (!visibility || (legacyVisibility && legacyVisibility !== visibility))
    return {
      error: '请把可见范围填写为「公开」或「仅自己」，然后重新发送创建指令。',
    }
  const refs: VersionRef[] = []
  for (const line of lines.filter((line) => /^\s*[-*]\s+/.test(line))) {
    const [psm, ...policy] = line
      .replace(/^\s*[-*]\s+/, '')
      .trim()
      .split(/\s*@\s*/)
    const version = policy.join('@').trim()
    if (
      (!version && (!heading[1] || policy.length)) ||
      version === '尚无可用版本'
    )
      return {
        error:
          psm + ' 缺少可用版本。请选择该服务的具体版本，再重新发送创建指令。',
      }
    refs.push({
      psm,
      version:
        !version ||
        latest(version) ||
        version === follows ||
        version.endsWith('（' + follows + '）')
          ? 'latest'
          : version,
    })
  }
  return {
    definition: {
      name: field('名称') ?? '',
      id: field('Template ID') ?? '',
      description: field('用途') ?? '',
      visibility,
      refs,
    },
  }
}
export function parseTemplateDefinition(
  input: string,
): TemplateDefinition | undefined {
  const command = readTemplateCommand(input)
  return command && 'definition' in command ? command.definition : undefined
}

type Resolution =
  { ok: true; versions: AssetVersion[] } | { ok: false; reason: string; duplicateTemplateId?: string }
export function resolveDefinition(
  state: DemoState,
  d: TemplateDefinition,
  actor: User,
): Resolution {
  const scoped = { ...state, user: actor }
  const versions: AssetVersion[] = []
  if (!d.refs.length)
    return { ok: false, reason: '请至少选择一个可用的业务 PSM。' }
  for (const r of d.refs) {
    if (versions.some((v) => v.psm === r.psm))
      return {
        ok: false,
        reason: r.psm + ' 重复，请为每个服务保留一种版本策略。',
      }
    const access = psmUseAccess(scoped, r.psm)
    // A saved, fixed reference keeps using its own published snapshot even if
    // the head is unhealthy. Latest still requires a currently usable baseline.
    if (
      !access.usable &&
      (latest(r.version) ||
        !isBusinessPsm(r.psm) ||
        !hasUseAccess(scoped, r.psm))
    )
      return {
        ok: false,
        reason: r.psm + '：' + (access.reason || '当前身份没有可用资产。'),
      }
    const asset = state.assets.find((a) => a.psm === r.psm)
    const required = latest(r.version) ? asset?.version : r.version
    let snapshot =
      asset && assetVersions(asset).find((v) => v.version === required)
    if (
      !snapshot &&
      asset &&
      !latest(r.version) &&
      r.psm === previousGateway.psm &&
      r.version === previousGateway.version
    ) {
      // Early saved templates recorded the fixed Gateway commit before assets had
      // version archives. Only that exact existing pin attests this legacy release.
      const saved = state.templates.find(
        (tm) => tm.id === d.id && isSavedTemplate(tm),
      )
      if (
        saved?.refs.some(
          (ref) =>
            ref.psm === r.psm &&
            ref.version === r.version &&
            ref.code === previousGateway.code,
        )
      )
        snapshot = previousGateway
    }
    if (!snapshot)
      return {
        ok: false,
        reason: r.psm + ' 没有可用的 ' + versionLabel(r, []) + ' 基准快照。',
      }
    versions.push(structuredClone(snapshot))
  }
  return { ok: true, versions }
}

export function reviewDefinition(
  s: DemoState,
  d: TemplateDefinition,
  actor: User,
  original?: TemplateDefinition,
): Resolution {
  if (!validTemplateId(d.id) || !d.name.trim())
    return {
      ok: false,
      reason:
        '请填写模板名称和有效的 Template ID（小写字母开头，最多 64 个字符，可含数字、下划线和短横线）。',
    }
  const existing = s.templates.find((tm) => tm.id === d.id)
  if (original && (existing?.owner !== actor || JSON.stringify(existing.definition) !== JSON.stringify(original)))
    return {ok:false, reason:'模板定义已变化，请重新读取后再确认。'}
  if (!original && existing)
    return {
      ok: false,
      reason: 'Template ID ' + d.id + ' 已被占用。请更换 ID 后重新发送定义。',
    }
  if (!original && actor !== '业务 POC')
    return {
      ok: false,
      reason:
        '创建环境模板需要业务 POC 确认。请把模板名称和 PSM 引用交给团队维护者。',
    }
  // Chat respects legacy private templates even though Bits has a shared directory.
  const visible = s.templates.filter(template => template.visibility === 'Public' || template.owner === actor)
  return reviewTemplateServices({ ...s, templates: visible }, d, actor, original?.id)
}

// Saving a definition never triggers a preflight. Only explicit historical
// baseline pins need a matching revision. Runtime access is checked on launch.
export function reviewTemplateServices(s: DemoState, d: TemplateDefinition, actor: User, editingId?: string): Resolution {
  if (!d.refs.length) return { ok: false, reason: '请至少选择一个业务 PSM。' }
  const seen = new Set<string>()
  const versions: AssetVersion[] = []
  let published: Map<string, string[]> | undefined
  for (const ref of d.refs) {
    if (seen.has(ref.psm)) return { ok: false, reason: ref.psm + ' 重复，请为每个服务保留一种版本策略。' }
    seen.add(ref.psm)
    if (directoryObject(s, ref.psm)?.kind !== 'service')
      return { ok: false, reason: ref.psm + ' 不在服务目录中。' }
    if (latest(ref.version)) continue
    published ??= new Map(templateAssetChoices(s, actor).map(item => [item.psm, item.versions]))
    if (!published.get(ref.psm)?.includes(ref.version))
      return { ok: false, reason: ref.psm + ' 没有可用的 ' + ref.version + ' 基准快照。' }
    const asset = s.assets.find(item => item.psm === ref.psm)
    const snapshot = assetVersions(asset).find(version => version.version === ref.version)
    if (snapshot) versions.push(snapshot)
  }
  const duplicate = matchingTemplate(s.templates, d.refs, editingId)
  if (duplicate)
    return { ok: false, duplicateTemplateId: duplicate.id,
      reason: 'PSM 和版本规则与「' + duplicate.name + '」（' + duplicate.id + '）相同，请直接复用该模板。' }
  return { ok: true, versions }
}

export function templateResultLinks(t: Task) {
  const req = t.definitionRequest
  if (req?.stage === 'saved' && t.templateId)
    return [{ label: '在 Bits 查看模板详情', path: 'templates/' + t.templateId }]
  if (req?.stage === 'blocked' && req.duplicateTemplateId)
    return [{ label: '查看已有模板', path: 'templates/' + req.duplicateTemplateId }]
  return []
}

export function definitionSuggestions(t: Task): string[] | undefined {
  const req = t.definitionRequest
  if (!req || t.skillIntake) return
  if (req.stage === 'editing' || req.stage === 'cancelled') return []
  if (req.stage === 'review')
    return [
      '确认将模板 ' + req.definition.id + ' 保存到平台。',
      '暂不保存模板。',
    ]
  if (req.stage === 'saved')
    return [req.fromBits ? templateUsePrompt(req.definition.id) : '使用模板 ' + req.definition.id + ' 创建独立 Sandbox。']
  return ['重新检查模板定义。']
}
