import { useMemo, useState } from 'react'
import { PlatformDialog } from './PlatformDialog'
import { ArrowRight, RotateCw } from 'lucide-react'
import { actions } from '../engine'
import { tccBlocked } from '../permissions'
import {
  intakeServiceTree,
  newSubmissionKey,
  classifyIntake,
  isIntakeSelectable,
  prepareBulkIntake,
  servicesInNode,
} from '../psmIntake'
import type { Batch, DemoState, IntakeAccessRequest } from '../types'
import { PsmBulkField, PsmSourceTabs } from './PsmFields'
import { AnalysisStatus } from './PsmHistoryTable'
import { analysisStatus } from './psmAnalysis'
import { IntakeTree } from './IntakeTree'
import { TccPermissionAction } from './TccPermissionAction'
import { PsmInput } from './PsmInput'
import { StatusIndicator, type Notify, type StatusTone } from './ui'
import { WorkPage, useFormDraft } from './workflow'

type IntakeForm = {
  source: 'paste' | 'tree'
  mode: 'single' | 'bulk'
  query: string
  singleSelected: string[]
  value: string
  node: string
  treeQuery: string
  treeSelected: string[]
}

function ReviewGroup({ label, tone, items }: { label: string; tone: StatusTone; items: string[] }) {
  if (!items.length) return null
  return (
    <section className="pf-review-group" aria-label={label}>
      <h3>
        <StatusIndicator tone={tone} label={label} />
        <span>{items.length} 个</span>
      </h3>
      <ul>
        {items.map((psm) => (
          <li key={psm}>{psm}</li>
        ))}
      </ul>
    </section>
  )
}

export function BatchCreate({
  state,
  close,
  resume,
  onSubmit,
}: {
  state: DemoState
  resume?: IntakeAccessRequest
  close: () => void
  onSubmit: (count: number) => void
}) {
  // A duplicated browser tab can inherit drafts, but must not reuse another
  // tab's submission ID. Keep it stable for retries of this dialog only.
  const [submissionKey] = useState(newSubmissionKey)
  const initial: IntakeForm = {
    source: 'paste',
    mode: 'single',
    query: '',
    singleSelected: resume ? [resume.psm] : [],
    value: '',
    node: '',
    treeQuery: '',
    treeSelected: [],
  }
  // A notice opens a separate confirmation, without merging unrelated work into the analysis.
  const draftKey = 'intake.' + state.user + (resume ? '.' + resume.id : '')
  const { form, patch, stash, clear } = useFormDraft<IntakeForm>(draftKey, initial, (saved) => {
    // Restore past selections without silently reintroducing previously unchecked PSMs.
    const {
      step,
      selection,
      bulkSkipped = [],
      ...current
    } = saved as IntakeForm & {
      step?: number
      selection?: string[]
      bulkSkipped?: string[]
    }
    const tree = current.source === 'tree'
    const node = current.node === 'all' ? 'flux' : current.node
    const reviewed = step === 1 ? (selection ?? []) : undefined
    const value =
      (!tree && reviewed) || bulkSkipped.length
        ? current.value
            .split(/[\s,，;；、]+/)
            .filter((p) => p && (reviewed ? reviewed.includes(p) : !bulkSkipped.includes(p)))
            .join('\n')
        : current.value
    return {
      ...current,
      value,
      node,
      mode: step === undefined ? current.mode : 'bulk',
      query: '',
      singleSelected: [...new Set(current.singleSelected)],
      treeSelected:
        tree && step !== undefined
          ? (reviewed ?? servicesInNode(state, node).map((row) => row.psm))
          : current.treeSelected,
    }
  })
  const [error, setError] = useState('')
  const [reviewing, setReviewing] = useState(false)
  const review = useMemo(
    () => (reviewing ? prepareBulkIntake(state, form.value) : undefined),
    [reviewing, state, form.value],
  )
  const tree = form.source === 'tree'
  const bulk = !tree && form.mode === 'bulk'
  const selected = tree
    ? servicesInNode(state, form.node)
        .filter((entry) => form.treeSelected.includes(entry.psm))
        .map((entry) => entry.psm)
    : form.singleSelected
  const pending = bulk ? [] : selected.filter((psm) => isIntakeSelectable(classifyIntake(state, psm)))
  const canSubmit = bulk ? /[^\s,，;；、]/.test(form.value) : pending.length > 0
  function cancel() {
    clear()
    close()
  }
  function edit(changes: Partial<IntakeForm>) {
    patch(changes)
    setError('')
  }

  function submit() {
    if (!canSubmit) return
    setError('')
    if (bulk && !review) {
      setReviewing(true)
      return
    }
    const psms = review?.psms ?? pending
    if (!psms.length) return
    try {
      actions.startIntakeBatch(psms, [], submissionKey, state.user)
      const remaining = review?.remaining ?? []
      // Only submit the visible mode. Keep unfinished work in the other modes.
      const next = { ...form, query: '' }
      if (tree) {
        next.node = ''
        next.treeSelected = []
      } else if (bulk) {
        next.value = remaining.join('\n')
      } else {
        next.singleSelected = []
      }
      if (!remaining.length) {
        next.source = 'paste'
        next.mode = 'single'
      }
      if (next.value.trim() || next.singleSelected.length || next.node) stash(next)
      else clear()
      onSubmit(psms.length)
    } catch (e) {
      setError(e instanceof Error ? e.message : '分析未提交，请重新检查所选服务。')
    }
  }

  if (review) {
    const count = review.psms.length
    const back = () => {
      setReviewing(false)
      setError('')
    }
    return (
      <PlatformDialog
        key="review"
        className="pf-intake-review"
        title="核对 PSM"
        close={back}
        actions={
          <>
            {!count && <span className="pf-dialog-hint">暂无可分析的 PSM</span>}
            <button type="button" className={count ? 'pf-btn' : 'pf-btn primary'} onClick={back}>
              返回修改
            </button>
            {count > 0 && (
              <button type="button" className="pf-btn primary" onClick={submit}>
                确认分析
              </button>
            )}
          </>
        }
      >
        <div className="pf-review-groups" tabIndex={-1} data-initial-focus>
          <ReviewGroup label="无法识别" tone="error" items={review.remaining} />
          <ReviewGroup label="可分析" tone="active" items={review.psms} />
          <ReviewGroup label="分析中" tone="active" items={review.processing} />
          <ReviewGroup label="已分析" tone="success" items={review.ready} />
        </div>
        {review.duplicates > 0 && <p className="pf-help">已合并 {review.duplicates} 个重复项</p>}
        {error && <p role="alert">{error}</p>}
      </PlatformDialog>
    )
  }

  return (
    <PlatformDialog
      className="pf-intake"
      title="创建单 PSM 环境"
      close={cancel}
      actions={
        <>
          {(bulk || pending.length > 0) && (
            <span className="pf-dialog-hint" aria-live="polite">
              {bulk || pending.length > 1
                ? '每个 PSM 分别创建一个环境，完成后会通过飞书通知你。'
                : '分析完成后会飞书通知你。'}
            </span>
          )}
          <button type="button" className="pf-btn" onClick={cancel}>
            取消
          </button>
          <button type="button" className="pf-btn primary" disabled={!canSubmit} onClick={submit}>
            开始分析
          </button>
        </>
      }
    >
      <PsmSourceTabs
        source={tree ? 'tree' : bulk ? 'bulk' : 'search'}
        onChange={(method) =>
          edit(
            method === 'tree'
              ? { source: 'tree' }
              : { source: 'paste', mode: method === 'bulk' ? 'bulk' : 'single' },
          )
        }
        example={!form.value.trim() ? () => edit({ value: intakeServiceTree.join('\n') }) : undefined}
      >
        {tree ? (
          <IntakeTree
            query={form.treeQuery}
            setQuery={(treeQuery) => edit({ treeQuery })}
            state={state}
            node={form.node}
            setNode={(node) => edit({ node })}
            selected={form.treeSelected}
            setSelected={(treeSelected) => edit({ treeSelected })}
          />
        ) : bulk ? (
          <PsmBulkField value={form.value} onChange={(value) => edit({ value })} submit={submit} />
        ) : (
          <PsmInput
            state={state}
            query={form.query}
            setQuery={(query) => edit({ query })}
            selected={form.singleSelected}
            setSelected={(singleSelected) => edit({ singleSelected })}
            paste={(items) =>
              edit({
                mode: 'bulk',
                query: '',
                value: [...pending, form.value.trim(), ...items].filter(Boolean).join('\n'),
              })
            }
          />
        )}
      </PsmSourceTabs>
      {error && (
        <p className="pf-error" role="alert">
          {error}
        </p>
      )}
    </PlatformDialog>
  )
}

export function BatchDetail({
  batch,
  state,
  close,
  onAsset,
  notify,
}: {
  batch: Batch
  state: DemoState
  close: () => void
  onAsset: (psm: string) => void
  notify: Notify
}) {
  const good = batch.items.filter((i) => i.status === 'saved' || i.status === 'reused')
  const failed = batch.items.filter((i) => i.status === 'failed')
  const active = batch.items.length - good.length - failed.length
  const counts = [
    good.length > 0 && good.length + ' 个已完成',
    failed.length > 0 && failed.length + ' 个失败',
    active > 0 && active + ' 个分析中',
  ]
    .filter(Boolean)
    .join(' · ')
  return (
    <WorkPage
      title="本次接入"
      subtitle={batch.created + ' · ' + counts}
      back={close}
      backLabel="单 PSM 环境"
      actions={
        active > 0 && (
          <button className="pf-text-btn" onClick={() => actions.fastForwardBatch(batch.id)}>
            快速完成模拟分析
          </button>
        )
      }
    >
      <div className="pf-box">
        {batch.items.map((item) => {
          const isFailed = item.status === 'failed'
          const canView =
            state.assets.some((a) => a.psm === item.psm) || (!item.linkedBatchId && item.status !== 'reused')
          return (
            <div className="pf-batch-item" key={item.psm}>
              <div className="pf-batch-row">
                <code className="pf-mono">{item.psm}</code>
                <AnalysisStatus value={analysisStatus(item.status)} />
                {canView && (
                  <button
                    className="pf-text-btn"
                    aria-label={'查看资产 ' + item.psm}
                    onClick={() => onAsset(item.psm)}
                  >
                    查看资产
                    <ArrowRight size={12} />
                  </button>
                )}
              </div>
              {isFailed && (
                <div className="pf-intake-failure">
                  <p>{item.reason ?? item.failedStage ?? '必要检查未通过。'}</p>
                  {!tccBlocked(item) && (
                    <button
                      className="pf-btn"
                      aria-label={'重试 ' + item.psm}
                      onClick={() => {
                        try {
                          actions.retryBatch(batch.id, item.psm)
                          notify('已单独重试 ' + item.psm)
                        } catch (e) {
                          notify(e instanceof Error ? e.message : '此项重试尚未提交。')
                        }
                      }}
                    >
                      <RotateCw size={13} />
                      单独重试
                    </button>
                  )}
                </div>
              )}
              <TccPermissionAction state={state} batch={batch} psm={item.psm} />
            </div>
          )
        })}
      </div>
    </WorkPage>
  )
}
