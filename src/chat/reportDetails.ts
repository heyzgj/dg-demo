import { bitsEntityHref } from '../bitsEntityLinks'
import { assetVersions, hasUseAccess } from '../psmIntake'
import type { DemoState, Sandbox, User } from '../types'
import type { RunFile } from './runFiles'

export interface ReportEntities {
  instances?: string[]
  templates?: string[]
  assets?: { psm: string; attemptId?: string }[]
}

export function intakeReportAsset(
  state: DemoState,
  owner: User,
  psm: string,
  batchId: string | undefined,
  failed: boolean,
) {
  return {
    psm,
    attemptId: failed || !hasUseAccess(state, psm, owner) ? batchId : undefined,
  }
}

export function sandboxEntities(sb: Sandbox): ReportEntities {
  return {
    instances: [sb.id],
    templates: sb.templateRef ? [sb.templateRef.id] : [],
    assets: sb.services,
  }
}

export function reportReferenceLink(
  state: DemoState,
  owner: User,
  section: 'instances' | 'templates',
  id: string,
) {
  const visible =
    section === 'templates'
      ? state.templates.some(
          (tm) =>
            tm.id === id && (tm.visibility === 'Public' || tm.owner === owner),
        )
      : state.tasks.some(
          (task) =>
            task.owner === owner &&
            (task.sandbox?.id === id ||
              task.priorSandboxes?.some((sb) => sb.id === id)),
        )
  if (visible)
    return (
      '[' +
      (section === 'templates' ? '模板 ' : '实例 ') +
      id +
      '](' +
      bitsEntityHref(section, id) +
      ')'
    )
}

// Seal navigation alongside each observation. Do not turn a runtime code
// revision, a proposed template ID, or a trial-only ID into a detail link.
export function reportDetails(
  state: DemoState,
  owner: User,
  refs: ReportEntities,
) {
  const links = new Set<string>()
  for (const id of refs.instances ?? []) {
    const link = reportReferenceLink(state, owner, 'instances', id)
    if (link) links.add(link)
  }
  for (const id of refs.templates ?? []) {
    const link = reportReferenceLink(state, owner, 'templates', id)
    if (link) links.add(link)
  }
  for (const { psm, attemptId } of refs.assets ?? []) {
    if (
      attemptId &&
      state.batches.some(
        (b) =>
          b.id === attemptId &&
          b.owner === owner &&
          b.items.some((item) => item.psm === psm),
      )
    ) {
      links.add(
        '[' +
          psm +
          ' 分析状态](' +
          bitsEntityHref('assets', psm + '?attempt=' + attemptId) +
          ')',
      )
      continue
    }
    const asset = state.assets.find((a) => a.psm === psm)
    if (!asset || !hasUseAccess(state, psm, owner)) continue
    if (
      asset.status === 'pending' &&
      !asset.analysis &&
      !asset.lastCheck &&
      !assetVersions(asset).length
    )
      continue
    links.add('[' + psm + '](' + bitsEntityHref('assets', psm) + ')')
  }
  return links.size
    ? ['', '## Bits 详情', '', ...Array.from(links, (link) => '- ' + link)]
    : []
}

// Old workspaces stored report bodies without links. Derive navigation from
// the archived observation itself, never from a later run in the same chat.
export function archivedReportDetails(
  file: RunFile,
  state: DemoState,
  owner: User,
): RunFile {
  if (!file.path.startsWith('reports/')) return file
  const body = file.body
  const existingLinks = body.includes('\n## Bits 详情\n')
  if (existingLinks && file.path === 'reports/asset-check.md') {
    // Previous releases stored every reference twice. Only reposition the links
    // already in that archived report; its facts and its recorded versions stay intact.
    const [main, appendix] = body.split('\n## Bits 详情\n')
    if (appendix.includes('\n## ')) return file
    const byLabel = new Map(
      [
        ...appendix.matchAll(
          /^- (\[([^\]]+)\]\(#\/bits\/(?:instances|templates)\/[^)]+\))$/gm,
        ),
      ].map((m) => [m[2], m[1]]),
    )
    const version = /生效版本：(v[\w.-]+)/.exec(main)?.[1]
    const primary = appendix
      .split('\n')
      .filter((line) => line.includes('](#/bits/assets/'))
      .sort(
        (a, b) =>
          Number(!!version && b.includes(' ' + version + ']')) -
          Number(!!version && a.includes(' ' + version + ']')),
      )
    const adjusted = main.replace(
      /^- (实例|模板) `([^\n`]+)`/gm,
      (prefix, kind: string, id: string) =>
        byLabel.has(kind + ' ' + id)
          ? '- ' + byLabel.get(kind + ' ' + id)
          : prefix,
    )
    const section = primary.length
      ? '\n## Bits 详情\n\n' + primary.join('\n') + '\n'
      : ''
    const at = adjusted.indexOf('\n## ')
    const formatted =
      at < 0
        ? adjusted + '\n' + section
        : adjusted.slice(0, at) + section + adjusted.slice(at)
    return { ...file, body: formatted.trimEnd() + '\n' }
  }
  if (existingLinks && file.path !== 'reports/psm-onboarding.md') return file
  const instances: string[] = [],
    templates: string[] = []
  const assets: NonNullable<ReportEntities['assets']> = []
  if (file.path === 'reports/environment.md') {
    const id = /^- (?:原)?实例：`([\w.-]+)`/m.exec(body)?.[1]
    if (id) instances.push(id)
    const template = /^- 固定模板：`([\w-]+)`/m.exec(body)?.[1]
    if (template) templates.push(template)
    for (const match of body.matchAll(/^\| ([\w.-]+) \| (v[\w.-]+) \|/gm))
      assets.push({ psm: match[1] })
    for (const match of body.matchAll(
      /^- 服务：`([\w.-]+)` · 资产 (v[\w.-]+)/gm,
    ))
      assets.push({ psm: match[1] })
  } else if (
    file.path === 'reports/template-definition.md' ||
    file.path === 'reports/template-check.md'
  ) {
    const definition = file.path === 'reports/template-definition.md'
    const saved = definition && file.revisionLabel === '维护者已保存'
    const match = definition
      ? /^Template ID：([\w-]+)$/m
      : /^- Template ID：`([\w-]+)`$/m
    const id = match.exec(body)?.[1]
    if (id && (!definition || saved)) templates.push(id)
    if (!definition || saved || file.revisionLabel === '待维护者确认')
      for (const m of body.matchAll(/^- ([\w.-]+) @ (v[\w.-]+)/gm))
        assets.push({ psm: m[1] })
  } else if (file.path === 'reports/psm-onboarding.md') {
    const batch = /^批次 `([\w-]+)`/m.exec(body)?.[1]
    for (const m of body.matchAll(
      /^\| ([\w.-]+) \| (已保存资产|复用已有资产|接入受阻) \| ([^|]*)\|/gm,
    )) {
      if (
        existingLinks &&
        (!batch ||
          hasUseAccess(state, m[1], owner) ||
          body.includes(bitsEntityHref('assets', m[1] + '?attempt=' + batch)))
      )
        continue
      assets.push(
        intakeReportAsset(
          state,
          owner,
          m[1],
          batch,
          m[2] === '接入受阻',
        ),
      )
    }
  } else if (file.path === 'reports/asset-check.md') {
    const psm = /^# PSM 环境资产检查\s+([\w.-]+) /m.exec(body)?.[1]
    if (psm) assets.push({ psm })
  }
  const links = reportDetails(state, owner, { instances, templates, assets })
  return links.length
    ? {
        ...file,
        body:
          body.trimEnd() +
          '\n' +
          (existingLinks ? links.slice(3) : links).join('\n') +
          '\n',
      }
    : file
}
