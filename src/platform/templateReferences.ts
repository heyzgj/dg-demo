import type { TemplateServiceRef, Template } from '../types'

export function templateServices(template: Template): Pick<TemplateServiceRef, 'psm' | 'runtimeVersion' | 'serviceVersion'>[] {
  if (template.definition) return template.definition.refs
  if (template.refs.length || template.checked) return template.refs
  // Older drafts stored their selected services on the analysis request.
  return template.analysis?.refs ?? template.analysis?.draft?.psms.map(psm => ({ psm })) ?? []
}
