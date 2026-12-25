import { useState } from 'react'
import { actions } from '../engine'
import { scopedRequest, tccBlocked } from '../permissions'
import type { Batch, DemoState } from '../types'

export function TccPermissionAction({
  state,
  batch,
  psm,
  internalPreview,
}: {
  state: DemoState
  batch: Batch
  psm: string
  internalPreview?: boolean
}) {
  const [error, setError] = useState('')
  const item = batch.items.find((i) => i.psm === psm)
  if (batch.owner !== state.user || !item) return null
  const request = scopedRequest(state, batch, psm)
  const eligible = tccBlocked(item)
  if (!eligible && !request) return null

  function run(action: () => void) {
    setError('')
    try {
      action()
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : '操作未完成，请重试。')
    }
  }
  const pending = request?.status === 'pending'
  const rejected = request?.status === 'rejected'
  const approved = request?.status === 'approved'
  const message = pending
    ? '申请已提交，等待配置负责人审批。通过后会自动重试这个服务。'
    : rejected
      ? '读取权限申请未通过，可以重新申请。'
      : approved
        ? item.status === 'saved' || item.status === 'reused'
          ? '读取权限已获批，自动重试已完成。'
          : item.status === 'failed'
            ? '读取权限已获批，自动重试未通过。'
            : '读取权限已获批，正在自动重试。'
        : ''
  return (
    <div className="psm-permission-inline">
      {eligible && !request && <p>该服务缺少 TCC 配置读取权限。</p>}
      {message && <p role="status">{message}</p>}
      {eligible && (!request || rejected) && (
        <button
          type="button"
          className="pf-btn primary"
          onClick={() => run(() => actions.requestBatchPermission(batch.id, psm))}
        >
          {rejected ? '重新申请读取权限' : '申请读取权限'}
        </button>
      )}
      {internalPreview && pending && (
        <div className="pf-actions">
          <button
            type="button"
            className="pf-text-btn"
            onClick={() => run(() => actions.reviewBatchPermission(request.id, 'approved'))}
          >
            模拟审批通过
          </button>
          <button
            type="button"
            className="pf-text-btn"
            onClick={() => run(() => actions.reviewBatchPermission(request.id, 'rejected'))}
          >
            模拟审批拒绝
          </button>
        </div>
      )}
      {error && (
        <p className="pf-error" role="alert">
          {error}
        </p>
      )}
    </div>
  )
}
