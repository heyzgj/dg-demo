import { useState } from 'react'
import type { ReactNode } from 'react'
import { Send, ShieldCheck } from 'lucide-react'
import { StatusIndicator, type StatusTone } from './ui'
import type { PermissionRequest } from '../types'

type Receipt = Pick<PermissionRequest, 'id' | 'source' | 'status' | 'attempt' | 'created' | 'decidedAt'>
export type PermissionSummary = { label: string; detail: string; tone: StatusTone }

export function PermissionForm({
  summary,
  fields,
  request,
  history,
  eligible,
  reviewDescription,
  onSubmit,
  onReview,
  children,
}: {
  summary: PermissionSummary
  fields: ReactNode
  request?: Receipt
  history: Receipt[]
  eligible: boolean
  reviewDescription: string
  onSubmit: () => void
  onReview?: (id: string, decision: 'approved' | 'rejected') => void
  children?: ReactNode
}) {
  const [error, setError] = useState('')
  function run(action: () => void) {
    setError('')
    try {
      action()
    } catch (e) {
      setError(e instanceof Error ? e.message : '未能更新申请，请重试。')
    }
  }
  return (
    <>
      <section className={'pf-permission-status ' + summary.tone} role="status">
        <div>
          <h2><StatusIndicator tone={summary.tone} label={summary.label} /></h2>
          <p>{summary.detail}</p>
        </div>
      </section>
      <section className="pf-permission-section">
        <h2>申请信息</h2>
        <dl className="pf-permission-fields">
          {fields}
          {request && (
            <>
              <div>
                <dt>申请单号</dt>
                <dd>
                  <code>{request.id}</code>
                </dd>
              </div>
              <div>
                <dt>发起方式</dt>
                <dd>{request.source === 'agent' ? 'Coding Agent 代申请' : '自助申请'}</dd>
              </div>
              <div>
                <dt>提交时间</dt>
                <dd>{request.created}</dd>
              </div>
            </>
          )}
        </dl>
        {eligible && (!request || request.status === 'rejected') && (
          <button className="pf-btn primary" onClick={() => run(onSubmit)}>
            <Send size={14} />
            {request ? '重新申请权限' : '提交权限申请'}
          </button>
        )}
      </section>
      {onReview && request?.status === 'pending' && (
        <section className="pf-permission-review">
          <div>
            <ShieldCheck size={18} />
            <h2>模拟资源方审批</h2>
          </div>
          <p>{reviewDescription}</p>
          <div className="pf-actions">
            <button className="pf-btn primary" onClick={() => run(() => onReview(request.id, 'approved'))}>
              模拟审批通过
            </button>
            <button className="pf-btn" onClick={() => run(() => onReview(request.id, 'rejected'))}>
              模拟审批拒绝
            </button>
          </div>
        </section>
      )}
      {children}
      {!!history.length && (
        <section className="pf-permission-section">
          <h2>申请记录</h2>
          <ol className="pf-permission-history">
            {history.map((r) => (
              <li key={r.id}>
                <span />
                <div>
                  <strong>
                    第 {r.attempt} 次申请 ·{' '}
                    <StatusIndicator tone={r.status === 'pending' ? 'warning' : r.status === 'approved' ? 'success' : 'error'}
                      label={r.status === 'pending' ? '待审批' : r.status === 'approved' ? '已通过' : '未通过'} />
                  </strong>
                  <small>
                    {r.id} · {r.source === 'agent' ? 'Agent 代申请' : '自助申请'} · {r.decidedAt ?? r.created}
                  </small>
                </div>
              </li>
            ))}
          </ol>
        </section>
      )}
      {error && (
        <p className="pf-error" role="alert">
          {error}
        </p>
      )}
    </>
  )
}
