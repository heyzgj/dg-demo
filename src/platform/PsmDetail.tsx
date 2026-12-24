import { FavoriteButton } from './AssetFavorites'
import { useState } from 'react'
import { ArrowLeft, FileCode2 } from 'lucide-react'
import { CopyAction } from './CopyAction'
import { canViewPsmConfig, classifyIntake, missingPsmPermissions, newSubmissionKey } from '../psmIntake'
import { tccBlocked } from '../permissions'
import { actions, useDemo } from '../engine'
import { psmDetailUsePrompt, psmUsePrompt } from '../psmDetailPrompts'
import { psmDirectories } from './psmConfiguration'
import { PsmConfigDialog } from './PsmConfigDialog'
import { PlatformDialog } from './PlatformDialog'
import { TccPermissionAction } from './TccPermissionAction'
import type { Asset, Batch } from '../types'
import { BaselineConfig } from './BaselineConfig'
import { baselineFiles, resolveBaseline } from './baselineData'
import { DetailTabs } from './DetailUI'
import { FileConfigViewer } from './FileConfigViewer'
import { analysisHistory, analysisStatus, type AnalysisStatusKind } from './psmAnalysis'
import { AnalysisStatus, PsmHistoryTable } from './PsmHistoryTable'
import type { Notify } from './ui'
import './psmDetail.css'

const tabs = ['资源', '数据', '流量配置', '分析记录'] as const
type Tab = (typeof tabs)[number]
type Props = {
  onStart: (prompt: string) => void
  onResume: (taskId: string) => void
  internalPreview?: boolean
  status?: AnalysisStatusKind
  asset: Asset
  close: () => void
  requestAccess: () => void
  onRetry: () => void
  backLabel?: string
  openHistory?: boolean
  sourceBatch?: Batch
  recordId?: string
  notify: Notify
}

export function AssetDetail({ internalPreview, status, sourceBatch, asset, close, requestAccess, onRetry, onStart, onResume, backLabel = 'PSM 环境资产', openHistory, recordId, notify }: Props) {
  const state = useDemo()
  const { psm } = asset
  const showHistory = internalPreview && canViewPsmConfig(state, psm)
  const records = showHistory ? analysisHistory(state, asset) : []
  const progress = recordId ? records.find(row => row.id === recordId) : records[0]
  const current = resolveBaseline(state, psm)
  const snapshot = current.snapshot
  const [openPsm, setOpenPsm] = useState<string>()
  const open = openPsm === psm
  const closeConfig = () => setOpenPsm(undefined)
  const [selected, setTab] = useState<Tab>()
  const [toolsHost, setToolsHost] = useState<HTMLDivElement | null>(null)
  const tab = !showHistory && selected === '分析记录' ? '资源'
    : selected ?? (showHistory && (openHistory || (!snapshot && records.length)) ? '分析记录' : '资源')
  const recent = status ?? analysisStatus(records[0]?.status)
  const intake = classifyIntake(state, psm)
  const batch = state.batches.find(b => b.id === intake.batchId && b.owner === state.user)
  const failed = batch?.items.find(i => i.psm === psm && i.status === 'failed')
  const origin = state.tasks.find(t => t.owner === state.user && t.coldStart?.jobs.some(
    job => job.batchId === batch?.id && job.psm === psm))
  const permissionBatch = sourceBatch ?? (failed && tccBlocked(failed) ? batch : undefined)
  function retry() {
    try {
      actions.startIntakeBatch([psm], [], newSubmissionKey(), state.user)
      closeConfig()
      onRetry()
    } catch (e) {
      notify(e instanceof Error ? e.message : '预热未提交，请重试。')
    }
  }
  const unavailable = current.label === '无权限' ? '暂无查看权限'
    : current.label === '配置查询失败' ? '配置加载失败'
    : recent === 'in-progress' ? '分析完成后可查看配置'
    : recent === 'failed' ? '分析失败，暂无可用配置' : '暂无配置'
  const unavailableMessage = recent === 'failed' && intake.kind === 'failed' && canViewPsmConfig(state, psm)
    && !(failed && tccBlocked(failed)) ? (
    <div className="psm-recovery">
      <strong>预热失败</strong>
      <p>{intake.reason}{intake.reason?.includes('router_bootstrap')
        ? '请联系服务维护人补齐配置，再重试这个服务。'
        : failed?.suggestion}</p>
      <div className="pf-actions">
        <button className="pf-btn" type="button" onClick={retry}>重新预热</button>
        <button className="pf-text-btn" type="button" onClick={() => {
          if (origin) onResume(origin.id)
          else onStart('请为 ' + psm + ' 准备独立验证环境。\n\n上下文 · 预热失败，' + intake.reason)
        }}>{origin ? '返回 Agent 会话' : '交给 Agent'}</button>
      </div>
    </div>
  ) : (
    <p className="pf-help">{unavailable}
      {current.label === '无权限' && (
        <button className="pf-text-btn psm-request-link" onClick={() => { closeConfig(); requestAccess() }}>
          {missingPsmPermissions(state, psm).every(item => item.request?.status === 'pending')
            ? '查看申请' : '申请权限'}
        </button>
      )}
    </p>
  )
  return (
    <article className="pf-work-page bd-page psm-detail">
      <header className="bd-object-header">
        <button className="pf-back" onClick={close}><ArrowLeft size={14} aria-hidden="true" />{backLabel}</button>
        <div className="psm-title-line">
          <div className="psm-title pf-starred-name"><h1>{psm}</h1><FavoriteButton id={psm} detail /></div>
          <div className="pf-actions">
            <button type="button" className="pf-text-btn psm-config-action" aria-haspopup="dialog" onClick={() => setOpenPsm(psm)}>
              <FileCode2 size={15} aria-hidden />查看完整配置
            </button>
            <CopyAction className="pf-btn" label="复制使用指令" caption="复制使用指令" value={psmDetailUsePrompt(psm)} notify={notify} />
          </div>
        </div>
        <dl className="psm-meta">
          <div><dt>最近分析状态</dt><dd><AnalysisStatus value={recent} /></dd></div>
          {asset.updated && <div><dt>更新时间</dt><dd>{asset.updated}</dd></div>}
        </dl>
        {permissionBatch && <TccPermissionAction state={state} batch={permissionBatch} psm={psm} />}
      </header>
      {open && (snapshot ? (
        <PsmConfigDialog key={snapshot.version} psm={psm}
          handoff={path => onStart(psmUsePrompt(psm, snapshot.version) +
            '\n\n上下文 · ' + path + '。请先在独立实例验证，保留团队配置。')}
          directories={psmDirectories(state, snapshot)} close={closeConfig} />
      ) : (
        <PlatformDialog title="完整配置" variant="reader" className="psm-config-empty" close={closeConfig}>
          {unavailableMessage}
        </PlatformDialog>
      ))}
      <div className="bd-workbar">
        <DetailTabs label="PSM 环境资产" tabs={showHistory ? tabs : tabs.slice(0, -1)} active={tab} onChange={setTab} />
        <div className="bd-tools" ref={setToolsHost}>
          {tab === '分析记录' && progress?.stage && (
            <span className="psm-analysis-stage" role="status">{progress.stage}</span>
          )}
        </div>
      </div>
      <div role="tabpanel" aria-label={tab}>
        {tab === '分析记录' ? <PsmHistoryTable rows={records} recordId={recordId} notify={notify} /> : !snapshot ? (
          unavailableMessage
        ) : tab === '资源' ? (
          <BaselineConfig key={snapshot.version} snapshot={snapshot} toolsHost={toolsHost} />
        ) : (
          <FileConfigViewer key={snapshot.version + tab} files={baselineFiles(snapshot, tab === '数据' ? 'Data' : 'Traffic')}
            listSingle empty={tab === '数据' ? '暂无数据文件' : '暂无流量配置'} />
        )}
      </div>
    </article>
  )
}
