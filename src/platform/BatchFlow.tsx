import { useState } from 'react'
import { PlatformDialog } from './PlatformDialog'
import { ArrowRight, RotateCw } from 'lucide-react'
import { actions } from '../engine'
import { tccBlocked } from '../permissions'
import { newSubmissionKey, classifyIntake, isIntakeSelectable, splitPsmInput } from '../psmIntake'
import type { Batch, DemoState, IntakeAccessRequest } from '../types'
import { AnalysisStatus } from './PsmHistoryTable'
import { analysisStatus } from './psmAnalysis'
import { ServicePicker, emptyPicker, type PickerDraft } from './ServicePicker'
import { TccPermissionAction } from './TccPermissionAction'
import type { Notify } from './ui'
import { WorkPage, useFormDraft } from './workflow'

type IntakeForm = PickerDraft & { selected: string[] }

function restoreDraft(saved: IntakeForm): IntakeForm {
  // Earlier drafts held separate, sometimes reviewed lists for each source.
  // Never re-check a PSM the user explicitly excluded during that review.
  const legacy = saved as Omit<IntakeForm, 'source'> & {
    source: PickerDraft['source'] | 'paste'
    step?: number
    selection?: string[]
    bulkSkipped?: string[]
    mode?: string
    singleSelected?: string[]
    treeSelected?: string[]
  }
  const reviewed = legacy.step === 1 ? (legacy.selection ?? []) : undefined
  const tree = saved.source === 'tree'
  const source = tree
    ? 'tree'
    : legacy.mode === 'bulk' || reviewed
      ? 'bulk'
      : legacy.source === 'paste'
        ? 'search'
        : saved.source
  const value =
    (reviewed && !tree) || legacy.bulkSkipped?.length
      ? splitPsmInput(saved.value)
          .filter((p) => (reviewed && !tree ? reviewed.includes(p) : !legacy.bulkSkipped?.includes(p)))
          .join('\n')
      : saved.value
  const selected = tree ? (reviewed ?? legacy.treeSelected) : legacy.singleSelected
  return {
    ...emptyPicker,
    source,
    node: saved.node === 'all' ? 'flux' : saved.node,
    value,
    selected: [...new Set(selected ?? saved.selected)],
  }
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
  onSubmit: (batchId: string) => void
}) {
  const [submissionKey] = useState(newSubmissionKey)
  const draftKey = 'intake.' + state.user + (resume ? '.' + resume.id : '')
  const { form, patch, clear } = useFormDraft<IntakeForm>(
    draftKey,
    { ...emptyPicker, selected: resume ? [resume.psm] : [] },
    restoreDraft,
  )
  const [error, setError] = useState('')
  const { selected: saved, ...draft } = form
  const selected = saved.filter((psm) => isIntakeSelectable(classifyIntake(state, psm)))
  const pending = splitPsmInput(form.value).length > 0
  const canSubmit = selected.length > 0 && !pending
  function cancel() {
    clear()
    close()
  }
  function submit() {
    if (!canSubmit) return
    try {
      const batchId = actions.startIntakeBatch(selected, [], submissionKey, state.user)
      clear()
      onSubmit(batchId)
    } catch (e) {
      setError(e instanceof Error ? e.message : '分析未提交，请重新检查所选服务。')
    }
  }
  return (
    <PlatformDialog
      className="pf-intake"
      title="分析 PSM"
      close={cancel}
      wide
      actions={
        <>
          <span className="pf-dialog-hint" aria-live="polite">
            {pending
              ? '请先处理批量输入中尚未添加的内容。'
              : selected.length
                ? selected.length === 1
                  ? '将生成该服务的默认配置。首次分析耗时较长，完成后会通过飞书通知你。'
                  : '将为 ' + selected.length + ' 个服务分别生成默认配置。首次分析耗时较长，完成后会通过飞书通知你。'
                : '每个服务会生成一份默认配置。可用或分析中的服务无需重复提交。'}
          </span>
          <button type="button" className="pf-btn" onClick={cancel}>
            取消
          </button>
          <button type="button" className="pf-btn primary" disabled={!canSubmit} onClick={submit}>
            开始分析
          </button>
        </>
      }
    >
      <ServicePicker
        state={state}
        mode="preheat"
        selected={selected}
        draft={draft}
        onDraftChange={(next) => {
          patch(next)
          setError('')
        }}
        onChange={(next) => {
          patch({ selected: next })
          setError('')
        }}
      />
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
      title="本次分析"
      subtitle={batch.created + ' · ' + counts}
      back={close}
      backLabel="PSM 默认配置"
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
                    aria-label={'查看配置 ' + item.psm}
                    onClick={() => onAsset(item.psm)}
                  >
                    查看配置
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
