import { useId, useMemo, useState } from 'react'
import { X } from 'lucide-react'
import { actions, visibleTemplates } from '../engine'
import { members } from '../environment'
import { TemplateConflict, templateOptions, type VersionChoice } from '../templateCreation'
import { validTemplateId } from '../templateDefinition'
import type { DemoState, Template } from '../types'
import { mergeTemplateServices } from '../templateImport'
import { canViewPsmConfig } from '../psmIntake'
import { PlatformDialog } from './PlatformDialog'
import { TemplateImport, emptyImport, pendingServices } from './TemplateImport'
import './templateCreate.css'

export function TemplateCreate({
  state,
  close,
  onCreated,
  editing,
}: {
  state: DemoState
  close: () => void
  onCreated: (id: string, submitted?: boolean) => void
  editing?: Template
}) {
  const formId = useId()
  const [name, setName] = useState(editing?.name ?? '')
  const [id, setId] = useState(editing?.id ?? '')
  const [description, setDescription] = useState('')
  const [draft, setDraft] = useState(emptyImport)
  const [feedback, setFeedback] = useState('')
  const original = editing ? members(editing) : []
  const [services, setServices] = useState<Record<string, VersionChoice>>(() =>
    Object.fromEntries(original.map((p) => [p, { mode: 'online', value: '' }])),
  )
  const [error, setError] = useState<Error>()
  const duplicate = error instanceof TemplateConflict ? error : undefined
  const options = useMemo(() => templateOptions(state), [state])
  const available = useMemo(() => new Map(options.map((o) => [o.psm, o])), [options])
  const selected = Object.keys(services)
  const [touched, setTouched] = useState(false)
  const invalid = !!id.trim() && !validTemplateId(id.trim())
  const same = (list: string[]) =>
    list.length === selected.length && list.every((p) => Object.hasOwn(services, p))
  const similar = !editing && selected.length >= 2 && visibleTemplates(state).find((t) => same(members(t)))
  const ready =
    !!name.trim() &&
    !!id.trim() &&
    !invalid &&
    selected.length >= 2 &&
    !same(original) &&
    !pendingServices(draft).length &&
    !duplicate
  function remove(psm: string) {
    const next = { ...services }
    delete next[psm]
    setServices(next)
    setError(undefined)
    setFeedback('')
  }
  function add(psms: string[]) {
    const result = mergeTemplateServices(services, psms, available)
    if (result.added) {
      setServices(result.services)
      setError(undefined)
    }
    setFeedback(result.duplicates ? '已跳过 ' + result.duplicates + ' 个重复项' : '')
    const correction = result.remaining.length ? result.remaining.join('\n') : undefined
    if (draft.source === 'tree') {
      setDraft({ ...draft, node: '', treeQuery: '', picked: [] })
    } else if (draft.source === 'bulk') {
      // A paste from search can require correction while there is a separate unfinished bulk draft.
      setDraft({ ...draft, text: draft.correction !== undefined ? draft.text : '', correction })
    } else {
      setDraft(
        correction
          ? {
              ...draft,
              source: 'bulk',
              query: '',
              correction: [correction, draft.correction].filter(Boolean).join('\n'),
            }
          : { ...draft, query: '' },
      )
    }
  }

  return (
    <PlatformDialog
      className="tc-dialog"
      title={editing ? '调整环境服务' : '创建多 PSM 环境'}
      close={close}
      actions={
        <>
          <span className="pf-dialog-hint">
            {editing
              ? '增删服务将重新分析环境，通过前继续使用当前版本。'
              : selected.length === 1
                ? '再添加一个 PSM，即可创建多服务环境。'
                : '按线上版本整体分析，完成后会通过飞书通知你。'}
          </span>
          <button type="button" className="pf-btn" onClick={close}>
            取消
          </button>
          <button type="submit" form={formId} className="pf-btn primary" disabled={!ready}>
            {editing ? '重新分析' : '创建环境'}
          </button>
        </>
      }
    >
      <form
        id={formId}
        autoComplete="off"
        onSubmit={(event) => {
          event.preventDefault()
          if (!ready) return
          try {
            if (editing) {
              actions.updateEnvironment(id, editing.environment?.version ?? 1, {
                operation: '调整服务',
                psms: selected,
              })
              onCreated(id, true)
            } else onCreated(actions.createGroup({ name, id, services }, description, state.user), true)
          } catch (e) {
            setError(e instanceof Error ? e : new Error('提交失败，请重试。'))
          }
        }}
      >
        {!editing && (
          <div className="tc-fields">
            <label>
              环境名称
              <input
                value={name}
                maxLength={64}
                required
                placeholder="例如 Flux 日常回归"
                onChange={(e) => {
                  setError(undefined)
                  setName(e.target.value)
                }}
              />
            </label>
            <label>
              环境 ID
              <input
                value={id}
                required
                placeholder="例如 flux_regression"
                spellCheck={false}
                aria-invalid={(touched && invalid) || !!duplicate}
                onBlur={() => setTouched(true)}
                onChange={(e) => {
                  setError(undefined)
                  setId(e.target.value)
                }}
              />
            </label>
            {touched && invalid && <div role="alert">小写字母开头，最多 64 位，可含数字、下划线和短横线</div>}
            {duplicate && (
              <div role="alert">
                环境 ID 已被占用。
                {visibleTemplates(state).some((t) => t.id === duplicate.templateId) && (
                  <button
                    type="button"
                    className="pf-text-btn"
                    onClick={() => onCreated(duplicate.templateId)}
                  >
                    查看已有环境
                  </button>
                )}
              </div>
            )}
            <label className="env-purpose">
              用途（选填）
              <input
                value={description}
                maxLength={120}
                placeholder="描述团队要验证的业务场景"
                onChange={(e) => setDescription(e.target.value)}
              />
            </label>
          </div>
        )}
        <section className="tc-services" aria-label="环境服务">
          <TemplateImport
            state={state}
            draft={draft}
            edit={(changes) => {
              setDraft((current) => ({ ...current, ...changes }))
              setFeedback('')
            }}
            selected={new Set(selected)}
            options={options.map((o) => o.psm)}
            add={add}
          />
          {feedback && (
            <div className="tc-feedback" role="status">
              {feedback}
            </div>
          )}
          {!!selected.length && (
            <div className="tc-rows" aria-label="已添加的 PSM">
              <div className="tc-row tc-row-head">已添加 {selected.length} 个 PSM</div>
              {selected.map((psm) => (
                <div key={psm} className="tc-row">
                  <span className="tc-psm">{psm}</span>
                  {!canViewPsmConfig(state, psm) && <span className="tc-feedback">需要申请权限</span>}
                  <button
                    type="button"
                    className="psm-icon-btn"
                    aria-label={'移除 ' + psm}
                    onClick={() => remove(psm)}
                  >
                    <X size={15} />
                  </button>
                </div>
              ))}
            </div>
          )}
          {similar && (
            <div className="env-similar">
              相同服务已用于
              <a href={'#/bits/templates/' + similar.id} target="_blank" rel="noopener noreferrer">
                {similar.name}
              </a>
              ，可按不同用途创建独立环境。
            </div>
          )}
          {error && !duplicate && <div role="alert">{error.message}</div>}
        </section>
      </form>
    </PlatformDialog>
  )
}
