import type { TemplateVersionRule } from './types'

// Older templates only stored the selector supplied in the creation request.
export function savedVersionRule(selector?: string): TemplateVersionRule | undefined {
  const value = selector?.trim()
  if (!value) return
  if (/^(?:SCM\s+)?(?:Online(?:\s+Latest)?|Latest|线上(?:最新(?:版本)?)?)$/i.test(value)) return { kind: 'online' }
  if (/^(?:(?:SCM\s*)?(?:指定)?版本\s*)?v?\d+(?:\.\d+)+$/i.test(value) ||
      /^(?:commit\s+)?[\da-f]{7,64}$/i.test(value)) return { kind: 'fixed' }
  const branch = /^(?:(?:指定分支|分支|branch)\s+)?([^\s]+?)(?:\s*(?:·\s*|的)?最新版本)?$/i.exec(value)
  if (branch) return { kind: 'branch', name: branch[1] }
}
