import { useEffect, useState } from 'react'
import type { ReactNode } from 'react'
import { ArrowLeft, FastForward } from 'lucide-react'
import type { AnalysisJob } from '../types'
import { Status } from './ui'

export function WorkPage({
  title,
  back,
  children,
  footer,
  subtitle,
  actions,
  backLabel = '资产管理',
  className = '',
  showDraftNote = true,
}: {
  title: string
  back: () => void
  children: ReactNode
  footer?: ReactNode
  subtitle?: string
  actions?: ReactNode
  backLabel?: string
  className?: string
  showDraftNote?: boolean
}) {
  return (
    <article className={'pf-work-page ' + className}>
      <button className="pf-back" onClick={back}>
        <ArrowLeft size={14} />
        {backLabel}
      </button>
      <header className="pf-work-heading">
        <div>
          <h1>{title}</h1>
          {subtitle && <p>{subtitle}</p>}
        </div>
        {actions && <div className="pf-actions">{actions}</div>}
      </header>
      <div className="pf-work-body">{children}</div>
      {footer && (
        <footer className="pf-work-footer">
          {showDraftNote && className.includes('pf-form-page') && <small>草稿保存在当前标签页</small>}
          {footer}
        </footer>
      )}
    </article>
  )
}
export function useFormDraft<T extends object>(key: string, initial: T, restore?: (saved: T) => T) {
  const storageKey = 'sandbox.bits.v2.draft.' + key
  const [form, setForm] = useState<T>(() => {
    try {
      const raw = sessionStorage.getItem(storageKey)
      if (raw) {
        const saved = { ...initial, ...JSON.parse(raw) } as T
        return restore ? restore(saved) : saved
      }
    } catch {}
    return initial
  })
  useEffect(() => {
    try {
      sessionStorage.setItem(storageKey, JSON.stringify(form))
    } catch {}
  }, [form, storageKey])
  const patch = (next: Partial<T>) => setForm((current) => ({ ...current, ...next }))
  const clear = () => {
    try {
      sessionStorage.removeItem(storageKey)
    } catch {}
  }
  const stash = (next: T) => {
    try {
      sessionStorage.setItem(storageKey, JSON.stringify(next))
    } catch {}
    setForm(next)
  }
  return { form, patch, clear, stash }
}
export function jobLabel(job: AnalysisJob) {
  if (job.status === 'failed') return job.kind === 'refresh' ? '检查失败' : '创建失败'
  if (job.status === 'ready') return '检查通过'
  return job.kind === 'refresh' ? '检查中' : '创建中'
}
export const jobBusy = (job?: AnalysisJob) => job?.status === 'queued' || job?.status === 'checking'
export function JobPanel({
  job,
  onFinish,
  title,
  detail,
  action,
  showTiming = true,
}: {
  job: AnalysisJob
  onFinish?: () => void
  title?: string
  detail?: string
  action?: ReactNode
  showTiming?: boolean
}) {
  const pending = jobBusy(job),
    failed = job.status === 'failed'
  return (
    <section
      className={'pf-job-panel ' + (pending ? 'busy' : failed ? 'failed' : 'done')}
      aria-label="后台任务进度"
    >
      <div className="pf-job-line">
        <strong>{title ?? job.stage}</strong>
        <Status status={pending ? 'checking' : failed ? 'failed' : 'ready'} label={jobLabel(job)} />
      </div>
      {detail && <div className="pf-job-impact">{detail}</div>}
      {showTiming && pending && (
        <progress
          aria-label="模拟分析进度"
          max={Math.max(1, job.totalMinutes)}
          value={job.elapsedMinutes}
        />
      )}
      <div className="pf-job-meta">
        {showTiming && (
          <span>
            模拟耗时 {job.elapsedMinutes} / {job.totalMinutes} 分钟
          </span>
        )}
        {pending && onFinish && (
          <button className="pf-text-btn" onClick={onFinish}>
            <FastForward size={13} />
            快速完成
          </button>
        )}
      </div>
      {job.error && <p>{job.error}</p>}
      {action && <div className="pf-actions">{action}</div>}
    </section>
  )
}
