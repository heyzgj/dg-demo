import { FavoriteButton } from './AssetFavorites'
import { ArrowLeft } from 'lucide-react'
import { CopyAction } from './CopyAction'
import { Creator } from '../Avatar'
import { bitsEntityHref } from '../bitsEntityLinks'
import { savedVersionRule } from '../templateVersionRule'
import type { Template, TemplateServiceRef } from '../types'
import { updatedLabel } from './catalog'
import { templateServices } from './templateReferences'
import { templateDetailUsePrompt } from '../templateSkillPrompts'
import { templateAssetTarget, type TemplateDetailView } from './templateView'
import { SearchBox, type Notify } from './ui'
import './psmDetail.css'
import './templateDetail.css'

type Props = {
  template: Template
  hasAsset: (psm: string) => boolean
  view: TemplateDetailView
  onViewChange: (patch: Partial<TemplateDetailView>) => void
  close: () => void
  backLabel?: string
  notify: Notify
}

function ServiceVersion({ serviceVersion, runtimeVersion }: Pick<TemplateServiceRef, 'serviceVersion' | 'runtimeVersion'>) {
  const rule = serviceVersion?.rule ?? savedVersionRule(runtimeVersion)
  if (!rule) return null
  const label = rule.kind === 'branch' ? rule.name : rule.kind === 'fixed' ? '固定' : '线上'
  const resolved = serviceVersion?.resolved
  const value = resolved?.scmVersion || resolved?.commitSha?.slice(0, 7)
  return <span className="template-version">
    <span className="template-version-rule" title={rule.kind === 'branch' ? label : undefined}>{label}</span>
    {value && <span title={resolved?.commitSummary?.trim() || undefined}>{value}</span>}
  </span>
}

export function TemplateDetail({ template, hasAsset, view, onViewChange, close, backLabel = '环境模板', notify }: Props) {
  const services = templateServices(template)
  const updated = updatedLabel(template)
  const query = view.psmQuery.trim().toLowerCase()
  const visible = services.filter(({ psm }) => psm.toLowerCase().includes(query))

  return (
    <article className="pf-work-page bd-page template-detail">
      <header className="bd-object-header">
        <button type="button" className="pf-back" onClick={close}>
          <ArrowLeft size={14} aria-hidden="true" /> {backLabel}
        </button>
        <div className="psm-title-line">
          <div className="psm-title pf-starred-name">
            <h1>{template.name}</h1>
            <FavoriteButton id={template.id} name={template.name} detail />
          </div>
          <CopyAction className="pf-btn" label="复制使用指令" caption="复制使用指令" value={templateDetailUsePrompt(template.id)} notify={notify} />
        </div>
        <dl className="psm-meta template-meta">
          <div>
            <dt>模板 ID</dt>
            <dd>
              <CopyAction className="template-copy-id" label={'复制模板 ID ' + template.id} value={template.id} notify={notify} iconSize={12}>
                <code>{template.id}</code>
              </CopyAction>
            </dd>
          </div>
          {template.owner && <div>
            <dt>创建者</dt>
            <dd className="template-creator"><Creator user={template.owner} /></dd>
          </div>}
          {updated !== '—' && <div><dt>更新时间</dt><dd>{updated}</dd></div>}
        </dl>
      </header>
      <section className="template-environment" aria-label="包含的 PSM">
        <div className="bd-workbar">
          <h2>包含的 PSM</h2>
          {(services.length > 8 || view.psmQuery) && <div className="bd-tools">
            <SearchBox value={view.psmQuery} setValue={psmQuery => onViewChange({psmQuery})} placeholder="搜索 PSM" />
          </div>}
        </div>
        {visible.length ? <div className="bd-table-wrap">
          <table className="pf-table template-psm-table">
            <thead><tr><th scope="col">PSM</th><th scope="col">版本</th></tr></thead>
            <tbody>
              {visible.map(({ psm, runtimeVersion, serviceVersion }) => <tr key={psm}>
                <td>{hasAsset(psm)
                  ? <a className="bd-link" href={bitsEntityHref('assets', templateAssetTarget(psm, template.id, view))}>{psm}</a>
                  : psm}</td>
                <td><ServiceVersion serviceVersion={serviceVersion} runtimeVersion={runtimeVersion} /></td>
              </tr>)}
            </tbody>
          </table>
        </div> : <p className="pf-help">{query ? '无匹配结果' : '暂无 PSM'}</p>}
      </section>
    </article>
  )
}
