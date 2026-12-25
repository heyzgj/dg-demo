import { useEffect, useMemo, useState, type ReactNode } from 'react'
import { ArrowLeft, RefreshCw, Terminal } from 'lucide-react'
import { CopyAction } from './CopyAction'
import { Creator } from '../Avatar'
import { reloadDemoSnapshot } from '../engine'
import { canViewPsmConfig } from '../psmIntake'
import type { DemoState } from '../types'
import { DetailTabs } from './DetailUI'
import { resourceStatus } from './instanceInspection'
import { displayInstanceTime, shortInstanceTime } from './instanceRecords'
import { readRuntimeInstance } from './instanceRuntime'
import { ProductStatus } from './ProductStatus'
import { creatingId } from './runtimeExamples'
import type { RuntimeInstance } from './runtimeTypes'
import { SearchBox, type Notify } from './ui'
import { EnvironmentDocument } from './EnvironmentDocument'
import { snapshotSection } from './instanceSnapshot'
import './psmDetail.css'
import './instances.css'

const tabs = ['资源状态', '配置快照'] as const
type Patch = Record<string, string | undefined>
type ChangeView = (patch: Patch, replace?: boolean) => void
type DetailProps = {
  onStart?: (prompt: string) => void
  onResume?: (taskId: string) => void
  state: DemoState
  id: string
  params?: URLSearchParams
  onViewChange?: ChangeView
  onTemplate?: (id: string) => void
  onAsset: (psm: string) => void
  onClose: () => void
  notify?: Notify
}
const clearFilters: Patch = Object.fromEntries(
  ['object', 'drawer', 'source', 'q', 'kind', 'level', 'logId', 'request', 'requestQ', 'from', 'to'].map(
    (key) => [key, undefined],
  ),
)
const known = (v?: string) =>
  v && !['—', '未记录', '未核实', 'Latest', 'latest'].includes(v) ? v : undefined

function useInstance(state: DemoState, id: string, view: string) {
  const [revision, reread] = useState(0)
  const model = useMemo(() => readRuntimeInstance(state, id), [state, id, revision])
  // Reconcile a tab's snapshot even if a different workspace updated it while this view was inactive.
  useEffect(() => {
    reloadDemoSnapshot()
    reread((i) => i + 1)
  }, [id, view])
  const ticking = model?.status === 'in-progress' && !model.historical && model.id === creatingId
  useEffect(() => {
    if (!ticking) return
    const timer = window.setInterval(() => reread((i) => i + 1), 1000)
    return () => window.clearInterval(timer)
  }, [id, ticking])
  function refresh() {
    reloadDemoSnapshot()
    reread((i) => i + 1)
  }
  return { model, refresh }
}

export function WebShellEntry({ url, onSimulate, disabled }: { url?: string; onSimulate: () => void; disabled?: boolean }) {
  const href = url && URL.canParse(url) ? new URL(url) : undefined
  const content = <><Terminal size={15} aria-hidden="true" />Webshell</>
  if (disabled) return <button className="pf-btn" type="button" disabled title="仅运行中的实例可使用 Webshell">{content}</button>
  if (href?.protocol === 'https:' && !href.username && !href.password)
    return <a className="pf-btn" href={href.href} target="_blank" rel="noopener noreferrer"
      title="打开 WebShell">
      {content}
    </a>
  return <button className="pf-btn" type="button" title="打开 WebShell" onClick={onSimulate}>
    {content}
  </button>
}

function ResourceTable({
  label,
  headers,
  children,
}: {
  label: string
  headers: string[]
  children: ReactNode
}) {
  return (
    <div className="bd-table-wrap">
      <table className="pf-table ins-resource-table" aria-label={label}>
        <thead>
          <tr>
            {headers.map((h) => (
              <th key={h} scope="col">
                {h}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>{children}</tbody>
      </table>
    </div>
  )
}

function Resources({
  model,
  query,
  onRetry,
  openAsset,
}: {
  model: RuntimeInstance
  query: string
  onRetry: () => void
  openAsset: (psm: string) => void
}) {
  const term = query.trim().toLowerCase()
  const visible = model.resources.filter((item) => item.name.toLowerCase().includes(term))
  return (
    <>
      {model.errors?.Resources && (
        <p className="ins-query-error">
          {model.errors.Resources}
          {model.observedAt && <span>上次获取 {displayInstanceTime(model.observedAt)}</span>}
          <button className="bd-link" onClick={onRetry}>
            重试
          </button>
        </p>
      )}
      {visible.length ? (
        <ResourceTable label="实例资源" headers={['资源名称', '类型', '实际部署版本', '状态']}>
          {visible.map((item) => {
            const status = resourceStatus(item) ?? 'unknown'
            return <tr key={item.kind + '/' + item.name}>
              <td>{item.kind === 'TCE'
                ? <button className="bd-link" onClick={() => openAsset(item.name)} title={model.source.environmentVersion ? '查看该实例的配置快照' : '查看单 PSM 环境'}>{item.name}</button>
                : item.name}</td>
              <td>{item.kind}</td>
              <td>{known(item.fields['实际版本']) ?? '—'}</td>
              <td><ProductStatus value={status} label={status === 'ready' ? '正常' : undefined} /></td>
            </tr>
          })}
        </ResourceTable>
      ) : (
        !model.errors?.Resources && <p className="pf-help">{query ? '无匹配结果' : '暂无资源记录'}</p>
      )}
    </>
  )
}

export function InstanceDetail({
  onStart,
  onResume,
  state,
  id,
  params = new URLSearchParams(),
  onViewChange,
  onTemplate,
  onAsset,
  onClose,
  notify,
}: DetailProps) {
  const [notice, setNotice] = useState('')
  const inform = notify ?? setNotice
  const change: ChangeView = (patch, replace) => onViewChange?.(patch, replace)
  const section = snapshotSection(params.get('tab'))
  const active = section ? '配置快照' : '资源状态'
  const { model, refresh } = useInstance(state, id, active)
  const origin = state.tasks.find(t => t.owner === state.user && t.id === model?.taskId && t.sandbox?.id === id)
  const canInspect = model && (!model.taskId || model.owner === state.user) &&
    model.source.psms.every(psm => canViewPsmConfig(state, psm))
  const resourceQuery = params.get('rq') ?? ''
  const retry = () => {
    refresh()
    inform('已重新读取实例记录')
  }
  const back = (
    <button className="pf-back" onClick={onClose}>
      <ArrowLeft size={14} aria-hidden="true" /> 实例列表
    </button>
  )
  if (!model)
    return (
      <article className="pf-work-page bd-page">
        {back}
        <h1>{id}</h1>
        <p className="pf-help">找不到该实例，或当前账号无权查看。</p>
      </article>
    )
  const template =
    model.source.templateId && state.templates.find((t) => t.id === model.source.templateId)
  return (
    <article className="pf-work-page bd-page pf-instance-detail">
      <header className="bd-object-header">
        {back}
        <div className="psm-title-line">
          <div className="psm-title">
            <div className="ins-instance-id">
              <h1>{model.id}</h1>
              <CopyAction className="pf-icon" label="复制实例 ID" title="复制实例 ID" value={model.id} notify={inform} />
            </div>
            <div className="ins-state-line">
              <ProductStatus value={model.status} hint={model.stage ?? (model.lifecycle === 'running' ? '实例运行中' : undefined)} />
            </div>
          </div>
          <div className="ins-header-actions">
            <WebShellEntry disabled={model.historical || model.lifecycle !== 'running'}
              url={model.webShellUrl} onSimulate={() => inform('已模拟打开 Webshell · ' + model.id)} />
            <button className="pf-btn" type="button" title="刷新" onClick={retry}>
              <RefreshCw size={15} aria-hidden="true" />刷新
            </button>
          </div>
        </div>
        {model.lane && (
          <div className="ins-lane-line">
            <span>泳道</span>
            <CopyAction className="ins-lane" label={'复制业务泳道 ' + model.lane} value={model.lane} notify={inform} iconSize={12}>
              <code>{model.lane}</code>
            </CopyAction>
          </div>
        )}
        <div className="psm-meta ins-meta">
          {model.owner && (
            <span className="ins-creator">
              创建者 <Creator user={model.owner} />
            </span>
          )}
          {model.created && (
            <time aria-label={'创建时间 ' + displayInstanceTime(model.created)} dateTime={model.created}>
              {shortInstanceTime(model.created)}
            </time>
          )}
          {template && onTemplate && (
            <button className="bd-link ins-source" onClick={() => onTemplate(template.id)}>
              {template.name || template.id}{model.source.environmentVersion && ' · ' + model.source.environmentVersion}
            </button>
          )}
        </div>
      </header>
      <div className="bd-workbar">
        <DetailTabs tabs={tabs} active={active} label="实例详情"
          onChange={name => change({ ...clearFilters, tab: name === '配置快照' ? 'Config' : undefined })}
        />
        {section && canInspect && onStart && (
          <button type="button" className="pf-text-btn" onClick={() => {
            if (origin && onResume) onResume(origin.id)
            else onStart('请使用 Sandbox Skill 查看实例 ' + id + '，核对服务、数据和流量配置，先说明影响范围，不修改共享配置。')
          }}>
            {origin ? '返回 Agent 会话' : '交给 Agent'}
          </button>
        )}
        {!section && (model.resources.length > 8 || resourceQuery) && (
          <div className="bd-tools">
            <SearchBox value={resourceQuery} setValue={rq => change({ rq: rq || undefined }, true)}
              placeholder="搜索资源名称" />
          </div>
        )}
      </div>
      <section aria-label={active} role="tabpanel">
        {section
          ? <EnvironmentDocument state={state} model={model} section={section} onRetry={retry} />
          : <Resources model={model} query={resourceQuery} onRetry={retry} openAsset={model.source.environmentVersion ? () => change({ ...clearFilters, tab: 'Config' }) : onAsset} />}
      </section>
      {!notify && notice && (
        <p role="status" className="pf-help">
          {notice}
        </p>
      )}
    </article>
  )
}
