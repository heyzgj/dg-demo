import { useEffect, useId, useRef, useState } from 'react'
import { ArrowUpRight } from 'lucide-react'
import { actions } from '../engine'
import { initialEnvironment, members } from '../environment'
import { similarEnvironments } from '../businessEnvironment'
import { canViewPsmConfig, newSubmissionKey } from '../psmIntake'
import type { DemoState, Template } from '../types'
import { environmentMap } from './environmentMap'
import { EnvironmentStatus } from './Lists'
import { PlatformDialog } from './PlatformDialog'
import { ServicePicker } from './ServicePicker'
import './templateCreate.css'

type Props = {
  state: DemoState
  close: () => void
  onCreated: (id: string, submitted?: boolean) => void
  editing?: Template
  source?: Template
  metadata?: Template
}

function configurationSummary(t: Template, state: DemoState) {
  const env = initialEnvironment(state, t)
  if (!env.version) return env.failure ? '分析失败，暂无可用配置' : '正在分析服务依赖'
  const items = environmentMap(members(t), env.files)
  const components = new Set(
    items.filter((i) => i.section === 'component' && i.source?.length).map((i) => i.type),
  )
  const mocks = new Set(items.filter((i) => i.section === 'mock').map((i) => i.name))
  const pass = new Set(items.filter((i) => i.section === 'passthrough').map((i) => i.name))
  const rows = [
    ['初始数据', [...components].join('、') || '未指定'],
    ['Mock', [...mocks].join('、') || '无'],
    ['透传', [...pass].join('、') || '无'],
  ]
  return (
    <span className="tc-summary">
      {rows.map(([key, value]) => (
        <span key={key}>
          <span>{key}</span>
          <span>{value}</span>
        </span>
      ))}
    </span>
  )
}

export function TemplateCreate({ state, close, onCreated, editing, source, metadata }: Props) {
  const formId = useId()
  const [submission] = useState(newSubmissionKey)
  const [name, setName] = useState(metadata?.name ?? (source ? source.name.slice(0, 59) + ' 副本' : ''))
  const [description, setDescription] = useState((metadata ?? source)?.definition?.description ?? '')
  const [selected, setSelected] = useState(() => (editing ? members(editing) : source ? members(source) : []))
  const [pending, setPending] = useState(false)
  const [error, setError] = useState('')
  const [review, setReview] = useState<string[]>()
  const [choice, setChoice] = useState('')
  const nameField = useRef<HTMLInputElement>(null)
  const reviewPanel = useRef<HTMLDivElement>(null)
  const original = editing ? members(editing) : []
  const [version] = useState(() => (source ?? editing)?.environment?.version ?? 1)
  const matches = review ? similarEnvironments(state, selected).filter((t) => review.includes(t.id)) : []
  const existing = matches.find((t) => t.id === choice) ?? matches[0]
  const canCopy = existing && (existing.environment?.version ?? 1) > 0
  const duplicate = matches.some(
    (t) => t.name === name.trim() && (t.definition?.description ?? '') === description.trim(),
  )
  const blocked = selected.find((p) => !canViewPsmConfig(state, p))
  const valid = editing
    ? selected.length !== original.length || selected.some((p) => !original.includes(p))
    : name.trim() &&
      (!metadata ||
        name.trim() !== metadata.name ||
        description.trim() !== (metadata.definition?.description ?? ''))
  const ready = !!valid && (!!metadata || (selected.length > 0 && !pending && !blocked))

  useEffect(() => {
    if (review) reviewPanel.current?.focus()
  }, [review])

  function back() {
    setError('')
    setReview(undefined)
    setChoice('')
    requestAnimationFrame(() => nameField.current?.focus())
  }
  function submit() {
    if (!ready) return
    setError('')
    try {
      if (metadata) {
        actions.editBusinessInfo(metadata.id, state.user, name, description)
        onCreated(metadata.id)
      } else if (editing) {
        actions.updateEnvironment(editing.id, version, { operation: '调整服务', psms: selected })
        onCreated(editing.id, true)
      } else {
        const copy = source
          ? { id: source.id, version }
          : canCopy
            ? { id: existing.id, version: existing.environment?.version ?? 1 }
            : undefined
        const result = actions.submitBusiness({
          owner: state.user,
          name,
          description,
          psms: selected,
          submission,
          copy,
          reviewed: source ? similarEnvironments(state, selected).map((t) => t.id) : review,
        })
        if (result.review) setReview(result.review)
        else onCreated(result.id, true)
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : '提交失败，请重试。')
    }
  }
  const hint = metadata
    ? '修改名称和用途不会改变环境 ID 或配置版本。'
    : editing
      ? '服务变更通过检查后，才会用于新实例。'
      : source
        ? '仅复制已发布的配置，不包含运行数据。'
        : pending
          ? '请先处理批量输入中尚未添加的内容。'
          : blocked
            ? '请先申请权限，或移除受限服务。'
            : selected.length > 1
              ? '将这 ' + selected.length + ' 个服务放入同一个业务环境。'
              : '可选择一个或多个服务。'
  return (
    <PlatformDialog
      className={'tc-dialog' + (review || source || metadata ? ' tc-compact' : '')}
      title={
        review
          ? '已有环境使用相同的服务'
          : editing
            ? '调整环境服务'
            : metadata
              ? '编辑环境信息'
              : source
                ? '基于此环境创建'
                : '创建业务环境'
      }
      close={close}
      wide={!review && !source && !metadata}
      actions={
        review ? (
          <>
            <button type="button" className="pf-text-btn tc-back" onClick={back}>
              返回修改
            </button>
            <button
              type="button"
              className="pf-btn"
              disabled={duplicate || !existing || !ready}
              onClick={submit}
            >
              {canCopy ? '复制为独立环境' : '独立创建'}
            </button>
            <button
              type="button"
              className="pf-btn primary"
              disabled={!existing}
              onClick={() => onCreated(existing.id)}
            >
              查看已有环境
            </button>
          </>
        ) : (
          <>
            <span className="pf-dialog-hint">{hint}</span>
            <button type="button" className="pf-btn" onClick={close}>
              取消
            </button>
            <button type="submit" form={formId} className="pf-btn primary" disabled={!ready}>
              {editing ? '重新分析' : metadata ? '保存' : '创建环境'}
            </button>
          </>
        )
      }
    >
      <form
        id={formId}
        hidden={!!review}
        autoComplete="off"
        onSubmit={(e) => {
          e.preventDefault()
          if (!review) submit()
        }}
      >
        {source && (
          <p className="tc-origin">
            来源　{source.name} · v{version}　/　{selected.length} 个服务
          </p>
        )}
        {!editing && (
          <div className="tc-fields">
            <label>
              环境名称
              <input
                ref={nameField}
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
        )}
        {!source && !metadata && (
          <section className="tc-services" aria-label="环境服务">
            <ServicePicker
              state={state}
              mode="business"
              selected={selected}
              onPendingChange={setPending}
              onChange={(next) => {
                setSelected(next)
                setError('')
              }}
            />
          </section>
        )}
      </form>
      {review && (
        <div className="tc-review" ref={reviewPanel} tabIndex={-1}>
          {existing ? (
            <>
              <p>只想验证新代码或临时更换测试数据？可以直接复用已有环境。</p>
              <div className="tc-matches">
                {matches.map((t) => (
                  <label key={t.id} className="tc-match" data-picked={matches.length > 1 && t === existing}>
                    {matches.length > 1 && (
                      <input
                        type="radio"
                        name="source"
                        checked={t === existing}
                        onChange={() => {
                          setChoice(t.id)
                          setError('')
                        }}
                      />
                    )}
                    <span>
                      <span className="tc-match-head">
                        <a
                          href={'#/bits/templates/' + encodeURIComponent(t.id)}
                          target="_blank"
                          rel="noopener noreferrer"
                        >
                          {t.name} <ArrowUpRight size={13} />
                        </a>
                        <EnvironmentStatus obj={t} />
                        <small>
                          {t.owner}
                          {t.visibility === 'Private' ? ' · 仅自己可见' : ''}
                        </small>
                      </span>
                      {t.definition?.description && <span>{t.definition.description}</span>}
                      <small>{configurationSummary(t, state)}</small>
                    </span>
                  </label>
                ))}
              </div>
              <p>
                {duplicate
                  ? '已有相同名称和用途的环境。如需单独维护，请返回修改。'
                  : canCopy
                    ? '如果需要独立维护数据和 Mock 规则，可复制为「' + name.trim() + '」后再修改。'
                    : '当前环境暂无可用配置。独立创建将重新分析所选服务。'}
              </p>
            </>
          ) : (
            <p>可用环境已变更，请返回重新提交。</p>
          )}
        </div>
      )}
      {error && <div role="alert">{error}</div>}
    </PlatformDialog>
  )
}
