import { EnvironmentDetail } from './EnvironmentDetail'
import { FavoriteButton } from './AssetFavorites'
import { useState } from 'react'
import { ArrowLeft, CircleAlert, LoaderCircle } from 'lucide-react'
import { canViewPsmConfig, classifyIntake, missingPsmPermissions, newSubmissionKey } from '../psmIntake'
import { tccBlocked } from '../permissions'
import { actions, useDemo } from '../engine'
import { TccPermissionAction } from './TccPermissionAction'
import type { Asset, Batch } from '../types'
import { resolveBaseline } from './baselineData'
import { DetailTabs } from './DetailUI'
import { analysisHistory, analysisStatus, psmAnalysis, type AnalysisStatusKind } from './psmAnalysis'
import { AnalysisStatus, PsmHistoryTable } from './PsmHistoryTable'
import type { Notify } from './ui'
import './psmDetail.css'

const tabs = ['环境概览', '分析记录'] as const
type Tab = (typeof tabs)[number]
type Props = {
  internalPreview?: boolean
  status?: AnalysisStatusKind
  asset: Asset
  close: () => void
  requestAccess: () => void
  onRetry: (batchId: string) => void
  backLabel?: string
  openHistory?: boolean
  sourceBatch?: Batch
  recordId?: string
  notify: Notify
}

export function AssetDetail({ internalPreview, status, sourceBatch, asset, close, requestAccess, onRetry, backLabel = 'PSM 默认配置', openHistory, recordId, notify }: Props) {
  const state = useDemo()
  const { psm } = asset
  const readable = canViewPsmConfig(state, psm)
  const showHistory = internalPreview && readable
  const records = showHistory ? analysisHistory(state, asset) : []
  const progress = recordId ? records.find(row => row.id === recordId) : records[0]
  const current = resolveBaseline(state, psm)
  const [selected, setTab] = useState<Tab>()
  const tab = !showHistory && selected === '分析记录' ? '环境概览'
    : selected ?? (showHistory && (openHistory || (!current.snapshot && records.length)) ? '分析记录' : '环境概览')
  const analysis = psmAnalysis(state, asset)
  const recent = status ?? analysisStatus(records[0]?.status ?? analysis.attempt?.item.status ?? asset.analysis?.status)
  const intake = classifyIntake(state, psm)
  const batch = state.batches.find(b => b.id === (intake.batchId ?? analysis.batchId) && b.owner === state.user)
  const failed = batch?.items.find(i => i.psm === psm && i.status === 'failed')
  const permissionBatch = sourceBatch ?? (failed && tccBlocked(failed) ? batch : undefined)
  function retry() {
    try {
      const batchId = actions.startIntakeBatch([psm], [], newSubmissionKey(), state.user)
      onRetry(batchId)
    } catch (e) {
      notify(e instanceof Error ? e.message : '分析未提交，请重试。')
    }
  }
  const unavailableMessage = !readable ? (
    <div className="env-job failed">
      <CircleAlert size={16} aria-hidden />
      <div>
        <strong>暂无查看权限</strong>
        <span>{recent === 'in-progress' ? '服务仍在分析。' : ''}获得权限后即可查看该服务的配置和分析详情。</span>
      </div>
      <button className="pf-text-btn" onClick={requestAccess}>
        {missingPsmPermissions(state, psm).every(item => item.request?.status === 'pending')
          ? '查看申请' : '申请权限'}
      </button>
    </div>
  ) : recent === 'in-progress' ? (
    <div className="env-job" role="status">
      <LoaderCircle size={16} aria-hidden />
      <div>
        <strong>{analysis.stage || '正在分析服务'}</strong>
        <span>{batch ? '可先离开，分析结束后会通过飞书通知你。' : ''}在「PSM 默认配置」中搜索此服务可查看结果。</span>
      </div>
    </div>
  ) : failed && tccBlocked(failed) ? null : recent === 'failed' && intake.kind === 'failed' ? (
    <div className="env-job failed" role="alert">
      <CircleAlert size={16} aria-hidden />
      <div>
        <strong>分析失败</strong>
        <span>{analysis.error || intake.reason} {failed?.suggestion ?? '请处理问题后重新分析该服务。'}</span>
      </div>
      <button className="pf-text-btn" type="button" onClick={retry}>重新分析</button>
    </div>
  ) : (
    <p className="pf-help">{current.label === '配置查询失败' ? '配置加载失败，请刷新页面重试。'
      : recent === 'failed' ? '分析失败，请返回「PSM 默认配置」重新提交分析。'
      : '暂无配置，请返回「PSM 默认配置」提交分析。'}</p>
  )
  if (current.snapshot) return <EnvironmentDetail obj={asset} onAccess={requestAccess} backLabel={backLabel} close={close} notify={notify}
    showAnalysis={showHistory&&!!openHistory} activeAssetCheck={recent==='in-progress'}
    analysis={showHistory?<PsmHistoryTable rows={records} recordId={recordId} notify={notify}/>:undefined}
  />
  return (
    <article className="pf-work-page bd-page psm-detail">
      <header className="bd-object-header">
        <button className="pf-back" onClick={close}><ArrowLeft size={14} aria-hidden="true" />{backLabel}</button>
        <div className="psm-title-line">
          <div className="psm-title pf-starred-name"><h1>{psm}</h1><FavoriteButton id={psm} detail /></div>
        </div>
        <dl className="psm-meta">
          <div><dt>最近分析状态</dt><dd><AnalysisStatus value={recent} /></dd></div>
          {asset.updated && <div><dt>更新时间</dt><dd>{asset.updated}</dd></div>}
        </dl>
        {permissionBatch && <TccPermissionAction internalPreview={internalPreview} state={state} batch={permissionBatch} psm={psm} />}
      </header>
      {showHistory ? (
        <>
          <div className="bd-workbar">
            <DetailTabs label="PSM 默认配置" tabs={tabs} active={tab} onChange={setTab} />
            <div className="bd-tools">
              {tab === '分析记录' && progress?.stage && (
                <span className="psm-analysis-stage" role="status">{progress.stage}</span>
              )}
            </div>
          </div>
          <div role="tabpanel" aria-label={tab}>
            {tab === '分析记录' ? <PsmHistoryTable rows={records} recordId={recordId} notify={notify} /> : unavailableMessage}
          </div>
        </>
      ) : unavailableMessage}
    </article>
  )
}
