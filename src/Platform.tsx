import { analysisStatus } from './platform/psmAnalysis'
import { useEffect, useMemo, useRef, useState } from 'react'
import { CheckCircle2, Plus, X } from 'lucide-react'
import { useDemo } from './engine'
import { Favorites, useFavorites } from './platform/AssetFavorites'
import { AssetFilter } from './platform/AssetFilter'
import { templateServices } from './platform/templateReferences'
import { directoryObject, approvedIntakeRequest, classifyIntake, isIntakeSelectable } from './psmIntake'
import { PsmAccessPage } from './platform/PsmAccessPage'
import { AssetDetail } from './platform/PsmDetail'
import { TemplateDetail } from './platform/TemplateDetail'
import { TemplateCreate } from './platform/TemplateCreate'
import { BatchCreate } from './platform/BatchFlow'
import { PlatformDialog } from './platform/PlatformDialog'
import { readTemplateView, templateTarget } from './platform/templateView'
import { psmAccessTarget, psmRecordTarget } from './platform/psmRecordTarget'
import { IamPermissionPage } from './platform/IamPermissionPage'
import { SkillHub } from './platform/SkillHub'
import { DirectoryPagination, pageSizes } from './platform/DirectoryPagination'
import { AssetTable, TemplateTable } from './platform/Lists'
import {
  assetDirectoryRows,
  assetFilters,
  updatedTime,
} from './platform/catalog'
import { creatingId } from './platform/runtimeExamples'
import { instanceFilterValue } from './platform/instanceLifecycle'
import { InstanceList, instanceFilters } from './platform/Instances'
import { statusFilterOption } from './platform/ProductStatus'
import { InstanceDetail } from './platform/InstanceDetail'
import { filterRuntimeInstances, listRuntimeInstances } from './platform/instanceRuntime'
import { Empty, SearchBox, Select } from './platform/ui'
import type { Section } from './platform/ui'
import { WorkPage } from './platform/workflow'
import './platform.css'

type Props = {
  onStart: (prompt: string) => void
  onResume: (taskId: string) => void
  internalPreview?: boolean
  section: Section
  onSection: (section: Section) => void
  target?: string
  onTarget?: (target?: string) => void
  onNavigate?: (section: Section, target?: string, replace?: boolean) => void
}
const directories = {
  assets: { label: 'PSM 环境资产', search: '搜索 PSM' },
  templates: { label: '环境模板', search: '搜索模板名称、ID 或 PSM' },
  instances: { label: '实例列表', search: '搜索实例 ID 或创建者' },
} as const
type DirectoryView = { query: string; scope: string; filter: string; page: number; pageSize: number }
const initialDirectoryView: DirectoryView = { query: '', scope: 'all', filter: 'all', page: 1, pageSize: 10 }
const listFilters = { psm: assetFilters, instance: instanceFilters, template: [] }
function savedListView(owner: string, kind: keyof typeof listFilters): DirectoryView {
  try {
    const saved = JSON.parse(sessionStorage.getItem('sandbox.bits.review.' + kind + '-list.' + owner) ?? 'null')
    const filters = listFilters[kind]
    const raw = saved?.filter
    const filter = kind === 'instance' ? instanceFilterValue(raw)
      : kind === 'psm' && raw !== 'all' && typeof raw === 'string' && !filters.some(([value]) => value === raw)
        ? analysisStatus(raw) : raw
    if (typeof saved?.query === 'string') {
      return {
        query: saved.query,
        scope: saved.scope === 'favorites' || saved.scope === 'managed' ? saved.scope : 'all',
        pageSize: pageSizes.includes(saved.pageSize) ? saved.pageSize : initialDirectoryView.pageSize,
        page: Number.isSafeInteger(saved.page) && saved.page > 0 ? saved.page : 1,
        filter: filters.some(([value]) => value === filter) ? filter : 'all',
      }
    }
  } catch { /* Browser storage is optional. */ }
  return initialDirectoryView
}
export default function Platform({ internalPreview, section: routeSection, onSection, target, onTarget, onNavigate, onStart, onResume }: Props) {
  const state = useDemo(),
    [listViews, setListViews] = useState<Record<string, DirectoryView>>({}),
    [creating, setCreating] = useState<'assets' | 'templates'>(),
    [preheat, setPreheat] = useState<'assets' | 'templates'>(),
    [fallbackTarget, setFallbackTarget] = useState<string>(),
    [toast, setToast] = useState('')
  const timeout = useRef(0),
    root = useRef<HTMLDivElement>(null)
  const routeTarget = onTarget || onNavigate ? target : fallbackTarget
  const accessLink = routeSection === 'assets' && /^access@([^@?]+)(?:@([^?]+))?(?:\?(.*))?$/.exec(routeTarget ?? '')
  const retiredTemplateAccess = !!accessLink && (accessLink[2] === 'template' || new URLSearchParams(accessLink[3]).has('form'))
  const approvalLink = routeSection === 'assets' && /^approved@(.+)$/.exec(routeTarget ?? '')
  const approved = approvalLink ? approvedIntakeRequest(state, approvalLink[1]) : undefined
  // Already onboarded services go to their asset, never to a second analysis.
  const resume = approved && !approved.forConfig && isIntakeSelectable(classifyIntake(state, approved.psm)) ? approved : undefined
  const legacyTarget = routeSection === 'records' && routeTarget ? psmRecordTarget(state, routeTarget) : undefined
  const section = retiredTemplateAccess ? 'templates' : legacyTarget ? 'assets' : routeSection
  // Previously shared PSM links may still carry a baseline suffix before the return context.
  const currentTarget = routeSection === 'assets'
    ? psmAccessTarget(state, routeTarget?.replace(/^([\w-]+(?:\.[\w-]+)+)@[\w.-]+(?=\?|$)/, '$1'))
    : routeTarget
  const targetValue = legacyTarget ?? currentTarget
  const retiredForm = (section === 'assets' || section === 'templates' || section === 'records') &&
    !!targetValue && /^(?:\+?create(?:@[^?]*)?|draft-[^?]*|batch)(?:\?.*)?$/.test(targetValue) &&
    !(section === 'templates' && state.templates.some(t => t.id === targetValue))
  const retiredBatch = section === 'records' && !legacyTarget && !!targetValue && targetValue.startsWith('batch-')
  const requestedService = section === 'assets' && targetValue?.startsWith('use@') ? targetValue.slice(4) : undefined
  const usePsm = requestedService && directoryObject(state, requestedService)?.kind === 'service' ? requestedService : undefined
  const resultsId = section === 'assets' && targetValue?.startsWith('results@') ? targetValue.slice(8)
    : retiredBatch ? targetValue : undefined
  const results = resultsId ? state.batches.find(batch => batch.id === resultsId && batch.owner === state.user) : undefined
  const directoryTarget = (!!resultsId && !results) || !!accessLink || retiredForm || targetValue === '+skill' || (approvalLink && !approved)
  const selected = directoryTarget || results || resume ? undefined : approved?.psm ?? targetValue
  useEffect(() => {
    if (directoryTarget) onNavigate?.(section === 'records' ? 'assets' : section, undefined, true)
    else if (legacyTarget) onNavigate?.('assets', legacyTarget, true)
    else if (currentTarget !== routeTarget) onNavigate?.('assets', currentTarget, true)
  }, [directoryTarget, section, legacyTarget, currentTarget, routeTarget, onNavigate])
  const listKind = section === 'templates' ? 'template' : section === 'instances' ? 'instance' : 'psm'
  const listKey = listKind + '-list.' + state.user
  const favorites = useFavorites(listKey)
  // Notification links narrow the existing list without overwriting the user's usual filters.
  const viewKey = results ? listKey + '.' + results.id : listKey
  const savedView = listViews[viewKey] ?? (results ? { ...initialDirectoryView, scope: 'batch' } : savedListView(state.user, listKind))
  function changeListView(view: DirectoryView) {
    const inBatch = results && view.scope === 'batch'
    setListViews(previous => ({ ...previous, [inBatch ? viewKey : listKey]: view }))
    if (inBatch) return
    if (results) nav('assets', undefined, true)
    try { sessionStorage.setItem('sandbox.bits.review.' + listKey, JSON.stringify(view)) }
    catch { /* Keep the in-memory selection when storage is unavailable. */ }
  }
  const nav = (s: Section, t?: string, replace = false) => {
    setToast('')
    if (onNavigate) onNavigate(s, t, replace)
    else {
      if (s !== routeSection) onSection(s)
      if (onTarget) onTarget(t)
      else setFallbackTarget(t)
    }
  }
  const iamTarget =
    section === 'records' && selected ? /^iam-permission@([^@]+)@([^@]+)$/.exec(selected) : null
  const [assetRef, originQuery] = selected?.split('?') ?? []
  const originParams = new URLSearchParams(originQuery)
  const atDirectory = !selected
  const [listTick, setListTick] = useState(0)
  const instances = useMemo(() => atDirectory ? listRuntimeInstances(state) : [], [state, atDirectory, listTick])
  const watchInstances = atDirectory && section === 'instances' && instances.some(row => row.id === creatingId && row.status === 'in-progress')
  useEffect(() => {
    if (!watchInstances) return
    const timer = window.setInterval(() => setListTick(tick => tick + 1), 1000)
    return () => window.clearInterval(timer)
  }, [watchInstances])
  const instanceOrigin = originParams.get('instance')
  const returnToInstance = instanceOrigin ? () => nav('instances', instanceOrigin) : undefined
  function changeInstanceView(patch: Record<string, string | undefined>, replace = true) {
    if (!assetRef) return
    const params = new URLSearchParams(originParams)
    for (const [key, value] of Object.entries(patch)) {
      if (value) params.set(key, value)
      else params.delete(key)
    }
    nav('instances', params.size ? assetRef + '?' + params : assetRef, replace)
  }
  function linkedFromInstance(ref: string) {
    return ref + '?' + new URLSearchParams({ instance: selected! })
  }
  const directory = section === 'records' ? 'assets' : section
  useEffect(() => setCreating(undefined), [section, routeTarget])
  const close = () => nav(directory)
  const notify = (msg: string, duration = 3200) => {
    setToast(msg)
    window.clearTimeout(timeout.current)
    timeout.current = window.setTimeout(() => setToast(''), duration)
  }
  useEffect(() => () => clearTimeout(timeout.current), [])
  useEffect(() => {
    setToast('')
    setPreheat(undefined)
  }, [state.user])
  const scrollTarget = section === 'templates' || section === 'instances' ? assetRef : selected
  useEffect(() => {
    root.current?.scrollTo({ top: 0 })
  }, [section, scrollTarget, state.user, resultsId])
  const allTemplates = state.templates
  const assetRows = useMemo(() => assetDirectoryRows(state), [state])
  const findAsset = (psm?: string) =>
    state.assets.find(a => a.psm === psm) ?? assetRows.find(r => r.item.psm === psm)?.item
  const assetPsm = assetRef
  const batchOrigin = originParams.get('batch')
  const returnToBatch = batchOrigin ? () => nav('assets', 'results@' + batchOrigin) : undefined
  function showAccessPage(show: boolean) {
    const params = new URLSearchParams(originParams)
    if (show) params.set('request', 'access')
    else params.delete('request')
    nav('assets', params.size ? assetRef + '?' + params : assetRef, !show)
  }
  const linkedAttemptId = originParams.get('attempt')
  const linkedBatch = linkedAttemptId && state.batches.find(b =>
    b.id === linkedAttemptId && b.owner === state.user && b.items.some(item => item.psm === assetPsm))
  const linkedItem = linkedBatch && linkedBatch.items.find(item => item.psm === assetPsm)
  const linkedRecord = linkedBatch && linkedItem
    ? linkedItem.check?.id ?? [linkedBatch.id, assetPsm, linkedItem.retries].join('/')
    : undefined
  const asset = section === 'assets' && (!linkedAttemptId || linkedBatch) && findAsset(assetPsm)
  const sourceId = originParams.get('template')
  const sourceTemplate = sourceId && allTemplates.find((t) => t.id === sourceId)
  const view = readTemplateView(originParams)
  const template = section === 'templates' && allTemplates.find(t => t.id === assetRef)
  function list() {
    const q = savedView.query.trim().toLowerCase()
    const matches = (value: string) => value.toLowerCase().includes(q)
    const { scope } = savedView
    const batchPsms = results && new Set(results.items.map(item => item.psm))
    const inScope = (id: string, managed: boolean) =>
      scope === 'batch' ? batchPsms?.has(id) : scope === 'favorites' ? favorites.ids.has(id) : scope === 'managed' ? managed : true
    const assets = assetRows.filter(({ item, analysisStatus }) =>
      inScope(item.psm, item.createdBy === state.user) &&
      (savedView.filter === 'all' || analysisStatus === savedView.filter) && matches(item.psm),
    )
    const templates = allTemplates
      .filter(item => inScope(item.id, item.owner === state.user) &&
        (matches(item.name) || matches(item.id) || templateServices(item).some(ref => matches(ref.psm))))
      .sort((a, b) => updatedTime(b) - updatedTime(a))
    const filteredInstances = directory === 'instances'
      ? filterRuntimeInstances(instances, savedView.query, savedView.filter)
      : []
    const count =
      directory === 'assets'
        ? assets.length
        : directory === 'templates'
          ? templates.length
          : filteredInstances.length
    const { pageSize } = savedView
    const pages = Math.max(1, Math.ceil(count / pageSize))
    const page = Math.min(savedView.page, pages)
    const offset = (page - 1) * pageSize
    return (
      <>
        <SkillHub key={state.user} notify={notify} onStart={onStart} />
        <div className="pf-section-bar">
          <div role="tablist" aria-label="资产类型">
            {(['assets', 'templates', 'instances'] as const).map((s) => {
              const { label } = directories[s]
              return (
                <button
                  role="tab"
                  aria-selected={s === directory}
                  className={s === directory ? 'selected' : ''}
                  key={s}
                  onClick={() => nav(s)}
                >
                  {label}
                </button>
              )
            })}
          </div>
        </div>
        <section className="pf-list">
          <div className="pf-toolbar">
            <SearchBox value={savedView.query}
              setValue={value => changeListView({ ...savedView, page: 1, query: value })}
              placeholder={directories[directory].search} />
            {directory === 'instances'
              ? <Select label="按状态筛选" value={savedView.filter}
                  onChange={filter => changeListView({ ...savedView, page: 1, filter })}
                  options={instanceFilters} renderOption={statusFilterOption} />
              : <AssetFilter key={listKey} templates={directory === 'templates'}
                  scope={scope} filter={savedView.filter}
                  onChange={(scope, filter) => changeListView({ ...savedView, page: 1, scope, filter })} />}
            {directory !== 'instances' && (
              <button type="button" className="pf-btn primary pf-create-action" aria-haspopup="dialog"
                onClick={() => setCreating(directory)}>
                <Plus size={15} aria-hidden="true" />
                {directory === 'templates' ? '创建模板' : '添加 PSM'}
              </button>
            )}
          </div>
          <div className="pf-table-wrap">
            {directory === 'assets' ? (
              <AssetTable
                rows={assets.slice(offset, offset + pageSize)}
                open={(row) => nav('assets', row.item.psm + (results ? '?' + new URLSearchParams({ batch: results.id }) : ''))}
              />
            ) : directory === 'templates' ? (
              <TemplateTable rows={templates.slice(offset, offset + pageSize)} open={(id) => nav('templates', id)} />
            ) : (
              <InstanceList
                rows={filteredInstances.slice(offset, offset + pageSize)}
                filtered={!!q || savedView.filter !== 'all'}
              />
            )}
            {!count && directory !== 'instances' && (
              <Empty title={q || savedView.filter !== 'all' ? '暂无匹配结果'
                : (scope === 'favorites' ? '暂无收藏的' : scope === 'managed' ? '暂无管理的' : '暂无') +
                  (directory === 'templates' ? '环境模板' : ' PSM 环境资产')} />
            )}
          </div>
          <footer className="pf-table-foot">
            <span>
              共 {count}{' '}
              {directory === 'assets' ? '项 PSM 资产' : directory === 'templates' ? '个模板' : '个实例'}
            </span>
            <DirectoryPagination page={page} pages={pages} pageSize={pageSize}
              onPage={page => changeListView({ ...savedView, page })}
              onSize={pageSize => changeListView({ ...savedView, page: 1, pageSize })} />
          </footer>
        </section>
      </>
    )
  }
  let content
  if (!selected) content = list()
  else if (usePsm)
    content = <PsmAccessPage state={state} psm={usePsm} usageOnly back={close} />
  else if (asset && originParams.get('request') === 'access')
    content = <PsmAccessPage state={state} psm={asset.psm} back={() => showAccessPage(false)} />
  else if (iamTarget)
    content = (
      <IamPermissionPage
        key={state.user + selected}
        state={state}
        taskId={iamTarget[1]}
        instanceId={iamTarget[2]}
        back={close}
      />
    )
  else if (section === 'instances')
    content = (
      <InstanceDetail
        onStart={onStart}
        onResume={onResume}
        key={state.user + '/' + assetRef}
        state={state}
        id={assetRef!}
        params={originParams}
        onViewChange={changeInstanceView}
        onTemplate={id => nav('templates', linkedFromInstance(id))}
        onAsset={psm => nav('assets', linkedFromInstance(psm))}
        onClose={close}
        notify={notify}
      />
    )
  else if (asset)
    content = (
      <AssetDetail
        onStart={onStart}
        onResume={onResume}
        key={state.user + '/' + selected}
        asset={asset}
        internalPreview={internalPreview}
        status={assetRows.find(row => row.item.psm === asset.psm)?.analysisStatus}
        openHistory={!!linkedBatch || originParams.get('tab') === 'analysis'}
        recordId={linkedRecord}
        sourceBatch={linkedBatch || undefined}
        requestAccess={() => showAccessPage(true)}
        onRetry={() => setPreheat('assets')}
        close={sourceTemplate ? () => nav('templates', templateTarget(sourceTemplate.id, view)) : returnToInstance ?? returnToBatch ?? close}
        backLabel={sourceTemplate ? '返回模板 · ' + sourceTemplate.name : returnToInstance ? '返回实例' : 'PSM 环境资产'}
        notify={notify}
      />
    )
  else if (template)
    content = (
      <TemplateDetail
        key={state.user + '/' + template.id}
        template={template}
        hasAsset={psm => assetRows.some(row => row.item.psm === psm)}
        close={returnToInstance ?? close}
        backLabel={returnToInstance ? '返回实例' : undefined}
        view={view}
        onViewChange={patch => nav('templates', templateTarget(template.id, { ...view, ...patch }), true)}
        notify={notify}
      />
    )
  else {
    const referringTemplate = section === 'assets' && sourceTemplate
    const goBack = referringTemplate
      ? () => nav('templates', templateTarget(referringTemplate.id, view))
      : returnToInstance ?? close
    content = (
      <WorkPage title={referringTemplate ? '资产不可用' : '记录不可用'}
        subtitle={referringTemplate ? assetPsm : '该记录不存在，或当前身份无访问权限。'}
        back={goBack} backLabel={referringTemplate ? '返回模板 · ' + referringTemplate.name : returnToInstance ? '返回实例' : undefined}>
        {!referringTemplate && !returnToInstance && <button className="pf-btn" onClick={goBack}>返回资产管理</button>}
      </WorkPage>
    )
  }
  return (
    <div ref={root} className="pf-root">
      <div className="pf-main"><Favorites.Provider value={favorites}>{content}</Favorites.Provider></div>
      {atDirectory && directory === 'templates' && creating === directory && (
        <TemplateCreate key={state.user} state={state} close={() => setCreating(undefined)}
          onCreated={(id, count) => {
            setCreating(undefined)
            changeListView({ ...initialDirectoryView, pageSize: savedView.pageSize })
            nav('templates', id)
            if (count === null) notify('模板已创建，预分析未提交。启动沙箱时将按需分析。', 5000)
            else if (count) setPreheat('templates')
            else if (count === 0) notify('模板已创建')
          }} />
      )}
      {atDirectory && directory === 'assets' && (creating === directory || resume) && (
        <BatchCreate key={state.user + (resume?.id ?? '')} state={state} resume={resume}
          close={() => {
            setCreating(undefined)
            if (resume) nav('assets', undefined, true)
          }}
          onSubmit={count => {
            setCreating(undefined)
            changeListView({ ...initialDirectoryView, pageSize: savedView.pageSize })
            if (resume) nav('assets', undefined, true)
            if (count > 0) setPreheat('assets')
          }} />
      )}
      {preheat && (
        <PlatformDialog
          className="pf-preheat"
          title={preheat === 'templates' ? '模板已创建' : '已提交 PSM 预热'}
          close={() => setPreheat(undefined)}
          actions={
            <button type="button" className="pf-btn primary" data-initial-focus onClick={() => setPreheat(undefined)}>
              知道了
            </button>
          }
        >
          PSM 预热时间比较长，后续会通过飞书通知结果。
        </PlatformDialog>
      )}
      {toast && (
        <div className="pf-toast" role="status">
          <CheckCircle2 size={16} />
          {toast}
          <button title="关闭提示" onClick={() => setToast('')}>
            <X size={13} />
          </button>
        </div>
      )}
    </div>
  )
}
