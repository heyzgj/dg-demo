import { envStatus, singleFilter, statusOptions } from './environment'
import { analysisStatus } from './platform/psmAnalysis'
import { useEffect, useMemo, useRef, useState, type RefObject } from 'react'
import { CheckCircle2, Plus, X } from 'lucide-react'
import { useDemo, visibleTemplates } from './engine'
import { Favorites, useFavorites } from './platform/AssetFavorites'
import { AssetFilter, DirectoryTabs, directories } from './platform/AssetFilter'
import { templateServices } from './platform/templateReferences'
import { directoryObject, approvedIntakeRequest, classifyIntake, isIntakeSelectable } from './psmIntake'
import { PsmAccessPage } from './platform/PsmAccessPage'
import { AssetDetail } from './platform/PsmDetail'
import { EnvironmentDetail, type LeaveGuard } from './platform/EnvironmentDetail'
import { TemplateCreate } from './platform/TemplateCreate'
import { BatchCreate } from './platform/BatchFlow'
import { AnalysisReceipt, BatchProgress } from './platform/AnalysisReceipt'
import { readTemplateView, templateTarget } from './platform/templateView'
import { psmAccessTarget, psmRecordTarget } from './platform/psmRecordTarget'
import { IamPermissionPage } from './platform/IamPermissionPage'
import { SkillHub } from './platform/SkillHub'
import { DirectoryPagination, pageSizes } from './platform/DirectoryPagination'
import { AssetTable, TemplateTable } from './platform/Lists'
import {
  assetDirectoryRows,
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
import './platform/environments.css'
import './platform/assetFilter.css'

type Props = {
  leaveGuard?: RefObject<LeaveGuard | null>
  onStart: (prompt: string) => void
  internalPreview?: boolean
  section: Section
  onSection: (section: Section) => void
  target?: string
  onTarget?: (target?: string) => void
  onNavigate?: (section: Section, target?: string, replace?: boolean) => void
}
type DirectoryView = { query: string; scope: string; filter: string; page: number; pageSize: number }
const initialDirectoryView: DirectoryView = { query: '', scope: 'all', filter: 'all', page: 1, pageSize: 10 }
const listFilters = { psm: statusOptions, instance: instanceFilters, template: statusOptions }
const listStorage = 'sandbox.bits.v2.review.'
function savedListView(owner: string, kind: keyof typeof listFilters): DirectoryView {
  try {
    const saved = JSON.parse(sessionStorage.getItem(listStorage + kind + '-list.' + owner) ?? 'null')
    const filters = listFilters[kind]
    const raw = saved?.filter
    const mapped = kind === 'instance' ? instanceFilterValue(raw)
      : kind === 'psm' && raw !== 'all' && typeof raw === 'string' && !filters.some(([value]) => value === raw)
        ? (raw==='in-progress' ? raw : analysisStatus(raw)) : raw
    const filter = mapped === 'in-progress' && kind==='psm' ? 'running' : mapped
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
export default function Platform({ leaveGuard, internalPreview, section: routeSection, onSection, target, onTarget, onNavigate, onStart }: Props) {
  const state = useDemo(),
    [listViews, setListViews] = useState<Record<string, DirectoryView>>({}),
    [creating, setCreating] = useState<'assets' | 'templates'>(),
    [receipt, setReceipt] = useState<{ kind: 'assets' | 'templates'; id: string; target: string }>(),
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
    else if (currentTarget !== routeTarget) {
      const query = new URLSearchParams(routeTarget?.split('?')[1])
      const group = query.get('template')
      if (group && query.get('request')==='access' && !new URLSearchParams(currentTarget?.split('?')[1]).has('request'))
        onNavigate?.('templates', group, true)
      else onNavigate?.('assets', currentTarget, true)
    }
  }, [directoryTarget, section, legacyTarget, currentTarget, routeTarget, onNavigate])
  const listKind = section === 'templates' ? 'template' : section === 'instances' ? 'instance' : 'psm'
  const listKey = listKind + '-list.' + state.user
  const businessFavorites = useFavorites('template-list.' + state.user)
  const defaultFavorites = useFavorites('psm-list.' + state.user)
  const favorites = listKind === 'template' ? businessFavorites : defaultFavorites
  // Favorites and ownership apply to saved configurations, never to runtime instances.
  const viewKey = results ? listKey + '.' + results.id : listKey
  const savedView = listViews[viewKey] ?? (results
    ? { ...initialDirectoryView, scope: 'batch' }
    : savedListView(state.user, listKind))
  const scope = listKind === 'instance' ? 'all' : savedView.scope
  function changeListView(view: DirectoryView) {
    const inBatch = results && view.scope === 'batch'
    setListViews(previous => ({ ...previous, [inBatch ? viewKey : listKey]: view }))
    if (inBatch) return
    if (results) nav('assets', undefined, true)
    try {
      sessionStorage.setItem(listStorage + listKey, JSON.stringify(view))
    } catch { /* Keep the in-memory selection when storage is unavailable. */ }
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
    setReceipt(undefined)
  }, [state.user])
  useEffect(() => {
    if (receipt && (receipt.kind !== section || receipt.target !== routeTarget)) setReceipt(undefined)
  }, [receipt, section, routeTarget])
  const scrollTarget = section === 'templates' || section === 'instances' ? assetRef : selected
  useEffect(() => {
    root.current?.scrollTo({ top: 0 })
  }, [section, scrollTarget, state.user, resultsId])
  const allTemplates = visibleTemplates(state)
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
    const batchPsms = results && new Set(results.items.map(item => item.psm))
    const scopedDefaults = assetRows.filter(({ item }) =>
      scope === 'batch' ? batchPsms?.has(item.psm)
        : scope === 'favorites' ? defaultFavorites.ids.has(item.psm)
          : scope === 'managed' ? item.createdBy === state.user : true)
    const scopedBusiness = allTemplates.filter(item =>
      scope === 'favorites' ? businessFavorites.ids.has(item.id)
        : scope === 'managed' ? item.owner === state.user : true)
    const assets = scopedDefaults.filter(({ item, analysisStatus }) =>
      (savedView.filter === 'all' || singleFilter(item, analysisStatus) === savedView.filter) && matches(item.psm))
    const templates = scopedBusiness
      .filter(item => templateServices(item).length > 0 &&
        (savedView.filter === 'all' || savedView.filter === envStatus(item)) &&
        (matches(item.name) || matches(item.id) || matches(item.definition?.description ?? '') ||
          templateServices(item).some(ref => matches(ref.psm))))
      .sort((a, b) => updatedTime(b) - updatedTime(a))
    const filteredInstances = directory === 'instances'
      ? filterRuntimeInstances(instances, q, savedView.filter)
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
        <DirectoryTabs active={directory} onChange={s => nav(s)} />
        <section className="pf-list pf-directory" id="env-directory"
          role="tabpanel" aria-labelledby={'env-tab-' + directory} aria-describedby="env-list-help">
          <div className="pf-toolbar">
            {directory !== 'instances' && <AssetFilter scope={scope} onChange={next => {
              if (next !== scope) changeListView({ ...savedView, scope: next, page: 1 })
            }} />}
            <SearchBox value={savedView.query}
              setValue={value => changeListView({ ...savedView, page: 1, query: value })}
              placeholder={directories[directory].search} />
            <Select key={listKey} label="按状态筛选" value={savedView.filter}
              onChange={filter => changeListView({ ...savedView, page: 1, filter })}
              options={listFilters[listKind]} renderOption={directory === 'instances' ? statusFilterOption : undefined} />
            {directory !== 'instances' && (
              <button type="button" className="pf-btn primary pf-create-action" aria-haspopup="dialog"
                onClick={() => setCreating(directory)}>
                {directory === 'templates' ? <><Plus size={15} aria-hidden="true" />创建业务环境</> : '分析 PSM'}
              </button>
            )}
          </div>
          {results && <BatchProgress rows={scopedDefaults} />}
          <div className="pf-table-wrap">
            {directory === 'assets' ? (
              <AssetTable
                rows={assets.slice(offset, offset + pageSize)}
                open={(row) => nav('assets', row.item.psm + (results ? '?' + new URLSearchParams({ batch: results.id }) : ''))}
              />
            ) : directory === 'templates' ? (
              <TemplateTable query={q} rows={templates.slice(offset, offset + pageSize)} open={(id) => nav('templates', id)} />
            ) : (
              <InstanceList
                rows={filteredInstances.slice(offset, offset + pageSize)}
                filtered={!!q || savedView.filter !== 'all'}
              />
            )}
            {!count && directory !== 'instances' && (
              <Empty title={q || savedView.filter !== 'all' ? '暂无匹配结果'
                : (scope === 'favorites' ? '暂无收藏的' : scope === 'managed' ? '暂无我创建的' : '暂无') +
                  directories[directory].label}
                detail={!q && savedView.filter === 'all' && scope === 'favorites' ? '在「全部」中点击星标即可收藏。' : undefined} />
            )}
          </div>
          <footer className="pf-table-foot">
            <span>
              共 {count}{' '}
              {directory === 'instances' ? '个实例' : directory === 'templates' ? '个环境' : '份配置'}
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
  else if (section==='assets' && assetPsm && originParams.get('request')==='access' &&
    (asset || directoryObject(state,assetPsm)?.kind==='service'))
    content = <PsmAccessPage state={state} psm={assetPsm} groupName={sourceTemplate ? sourceTemplate.name : undefined}
      back={sourceTemplate ? ()=>nav('templates',sourceTemplate.id) : asset ? () => showAccessPage(false) : close} />
  else if (iamTarget)
    content = (
      <IamPermissionPage
        internalPreview={internalPreview}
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
        key={state.user + '/' + selected}
        asset={asset}
        internalPreview={internalPreview}
        status={assetRows.find(row => row.item.psm === asset.psm)?.analysisStatus}
        openHistory={!!linkedBatch || originParams.get('tab') === 'analysis'}
        recordId={linkedRecord}
        sourceBatch={linkedBatch || undefined}
        requestAccess={() => showAccessPage(true)}
        onRetry={id => setReceipt({kind:'assets', id, target: routeTarget!})}
        close={sourceTemplate ? () => nav('templates', templateTarget(sourceTemplate.id, view)) : returnToInstance ?? returnToBatch ?? close}
        backLabel={sourceTemplate ? '返回环境 · ' + sourceTemplate.name : returnToInstance ? '返回实例' : 'PSM 默认配置'}
        notify={notify}
      />
    )
  else if (template)
    content = (
      <EnvironmentDetail
        leaveGuard={leaveGuard}
        key={state.user + '/' + template.id}
        obj={template}
        onAccess={psm=>nav('assets',psm+'?request=access&template='+template.id)}
        close={returnToInstance ?? close}
        backLabel={returnToInstance ? '返回实例' : '业务环境'}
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
        back={goBack} backLabel={referringTemplate ? '返回环境 · ' + referringTemplate.name : returnToInstance ? '返回实例' : undefined}>
        {!referringTemplate && !returnToInstance && <button className="pf-btn" onClick={goBack}>返回资产管理</button>}
      </WorkPage>
    )
  }
  return (
    <div ref={root} className="pf-root">
      <div className="pf-main"><Favorites.Provider value={favorites}>{content}</Favorites.Provider></div>
      {atDirectory && directory === 'templates' && creating === directory && (
        <TemplateCreate key={state.user} state={state} close={() => setCreating(undefined)}
          onCreated={id => {
            setCreating(undefined)
            changeListView({ ...initialDirectoryView, pageSize: savedView.pageSize })
            nav('templates', id)
            setReceipt({kind:'templates', id, target:id})
          }} />
      )}
      {atDirectory && directory === 'assets' && (creating === directory || resume) && (
        <BatchCreate key={state.user + (resume?.id ?? '')} state={state} resume={resume}
          close={() => {
            setCreating(undefined)
            if (resume) nav('assets', undefined, true)
          }}
          onSubmit={id => {
            setCreating(undefined)
            const target = 'results@' + id
            nav('assets', target, !!resume)
            setReceipt({kind:'assets', id, target})
          }} />
      )}
      {receipt && receipt.kind === section && receipt.target === routeTarget && (
        <AnalysisReceipt
          source={receipt.kind === 'templates' ? template || undefined
            : state.batches.find(b => b.id === receipt.id && b.owner === state.user)}
          close={() => setReceipt(undefined)}
        />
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
