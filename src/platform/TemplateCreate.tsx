import { useId, useState } from 'react'
import { ArrowUpRight } from 'lucide-react'
import { actions } from '../engine'
import { sameDetails, similarEnvironments } from '../businessEnvironment'
import { canViewPsmConfig, newSubmissionKey } from '../psmIntake'
import type { DemoState, Template } from '../types'
import { PlatformDialog } from './PlatformDialog'
import { ServicePicker } from './ServicePicker'
import './templateCreate.css'

type Props = {
  state: DemoState
  close: () => void
  onCreated: (id: string) => void
}

function MatchHint({ existing, duplicate }: { existing: Template; duplicate: boolean }) {
  return (
    <span className="tc-match" data-duplicate={duplicate}>
      {duplicate ? '服务、名称和用途均相同，请直接使用' : '这些服务已用于'}
      <a
        href={'#/bits/templates/' + encodeURIComponent(existing.id)}
        target="_blank"
        rel="noopener noreferrer"
        title={existing.name}
      >
        <span>{existing.name}</span>
        <ArrowUpRight size={13} aria-hidden="true" />
      </a>
    </span>
  )
}

export function TemplateCreate({ state, close, onCreated }: Props) {
  const formId = useId()
  const [submission] = useState(newSubmissionKey)
  const [owner] = useState(state.user)
  const [name, setName] = useState('')
  const [description, setDescription] = useState('')
  const [selected, setSelected] = useState<string[]>([])
  const [pending, setPending] = useState(false)
  const [error, setError] = useState('')
  const [review, setReview] = useState<string[]>()
  const matches = review ? similarEnvironments(state, selected).filter((t) => review.includes(t.id)) : []
  const duplicate = matches.find((t) => sameDetails(t, name, description))
  const blocked = selected.some((p) => !canViewPsmConfig(state, p))
  const ready = name.trim() && selected.length > 0 && !pending && !blocked && !duplicate

  function submit() {
    if (!ready) return
    setError('')
    try {
      const result = actions.submitBusiness({
        owner,
        name,
        description,
        psms: selected,
        submission,
        acknowledgedIds: review,
      })
      if (result.review) setReview(result.review)
      else onCreated(result.id)
    } catch (err) {
      setError(err instanceof Error ? err.message : '提交失败，请重试。')
    }
  }

  const hint = pending ? (
    '请先处理批量输入中尚未添加的内容。'
  ) : blocked ? (
    '请在已选列表中申请权限，或移除受限服务。'
  ) : matches.length ? (
    <MatchHint existing={duplicate ?? matches[0]} duplicate={!!duplicate} />
  ) : selected.length ? (
    '创建时会一起分析所选服务，无需提前准备默认配置。'
  ) : (
    '选择一个或多个服务，保存为可复用的业务环境。'
  )
  return (
    <PlatformDialog
      className="tc-dialog"
      title="创建业务环境"
      close={close}
      wide
      actions={
        <>
          <span className="pf-dialog-hint" role="status">
            {hint}
          </span>
          <button type="button" className="pf-btn" onClick={close}>
            取消
          </button>
          <button type="submit" form={formId} className="pf-btn primary" disabled={!ready}>
            {matches.length && !duplicate ? '继续创建' : '创建环境'}
          </button>
        </>
      }
    >
      <form
        id={formId}
        autoComplete="off"
        onSubmit={(e) => {
          e.preventDefault()
          submit()
        }}
      >
        <div className="tc-fields">
          <label>
            环境名称
            <input
              value={name}
              required
              maxLength={64}
              placeholder="例如 保存链路联调"
              onChange={(e) => {
                setName(e.target.value)
                setError('')
              }}
            />
          </label>
          <label>
            用途（选填）
            <input
              value={description}
              maxLength={120}
              placeholder="说明适合验证的业务场景"
              onChange={(e) => {
                setDescription(e.target.value)
                setError('')
              }}
            />
          </label>
        </div>
        <section className="tc-services" aria-label="环境服务">
          <ServicePicker
            state={state}
            mode="business"
            selected={selected}
            onPendingChange={setPending}
            onChange={(next) => {
              setSelected(next)
              setReview(undefined)
              setError('')
            }}
          />
        </section>
      </form>
      {error && <div role="alert">{error}</div>}
    </PlatformDialog>
  )
}
