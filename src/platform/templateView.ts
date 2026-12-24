export type TemplateDetailView = { psmQuery: string; instance?: string }

export function readTemplateView(params: URLSearchParams): TemplateDetailView {
  return {
    psmQuery: params.get('psmQuery') ?? '',
    ...(params.get('instance') && { instance: params.get('instance')! }),
  }
}

function viewParams(view: TemplateDetailView) {
  const params = new URLSearchParams()
  if (view.psmQuery) params.set('psmQuery', view.psmQuery)
  if (view.instance) params.set('instance', view.instance)
  return params
}

export function templateTarget(templateId: string, view: TemplateDetailView) {
  const params = viewParams(view)
  return params.size ? templateId + '?' + params : templateId
}

export function templateAssetTarget(psm: string, templateId: string, view: TemplateDetailView) {
  const params = viewParams(view)
  params.set('template', templateId)
  return psm + '?' + params
}
