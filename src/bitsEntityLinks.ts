export type BitsEntitySection = 'instances' | 'templates' | 'assets'

// Keep the whole target in one hash segment, exactly as the Bits router does.
export function bitsEntityHref(
  section: BitsEntitySection,
  id: string,
  version?: string,
) {
  const target = section === 'assets' && version ? id + '@' + version : id
  return (
    '#/bits/' +
    section +
    '/' +
    encodeURIComponent(target).replace(
      /[()]/g,
      (c) => '%' + c.charCodeAt(0).toString(16).toUpperCase(),
    )
  )
}

export function isBitsDetailHref(href: string) {
  const match =
    /^#\/bits\/(instances|templates|assets|records)\/([^/?#]+)$/.exec(href)
  if (!match) return false
  try {
    const target = decodeURIComponent(match[2])
    if (match[1] === 'assets' && /^[\w.-]+\?attempt=[\w-]+$/.test(target))
      return true
    if (match[1] === 'instances' && target.includes('?')) {
      const [id, query, extra] = target.split('?')
      if (extra !== undefined || !/^[\w-]+$/.test(id)) return false
      return Array.from(new URLSearchParams(query)).every(([key, value]) => {
        if (key === 'tab') return ['Resources', 'Data', 'Mock', 'Traffic', 'Spec', 'logs'].includes(value)
        if (key === 'drawer') return ['issues', 'creation', 'service', 'middleware'].includes(value)
        return ['source', 'logId', 'q', 'object'].includes(key) && /^[\w. -]+$/.test(value)
      })
    }
    if (!/^[\w.-]+(?:@[\w.-]+)*$/.test(target)) return false
    if (match[1] === 'records')
      return /^(?:(?:iam-)?permission@[\w-]+@[\w.-]+|batch-[\w-]+)$/.test(target)
    return match[1] === 'assets' || !target.includes('@')
  } catch {
    return false
  }
}

// Web exports must work outside of the originating document. Offline workspaces
// stay portable and do not write a user's local filesystem path into an export.
export function exportReportMarkdown(body: string, page: string) {
  const base = new URL(page)
  if (base.protocol !== 'https:' && base.protocol !== 'http:') return body
  base.search = ''
  let codeBlock = false
  return body
    .split('\n')
    .map((line) => {
      if (line.startsWith('```')) {
        codeBlock = !codeBlock
        return line
      }
      if (codeBlock) return line
      return line.replace(
        /`[^`\n]+`|(\[[^\]\n]+\])\((#\/bits\/[^)\s]+)\)/g,
        (match, label: string, href?: string) =>
          href && isBitsDetailHref(href)
            ? label + '(' + new URL(href, base).href + ')'
            : match,
      )
    })
    .join('\n')
}
