import { useId, useMemo, useState, type ReactNode } from 'react'
import { ChevronDown, X } from 'lucide-react'
import { actions } from '../engine'
import { TemplateConflict, templateOptions, type VersionChoice } from '../templateCreation'
import { validTemplateId } from '../templateDefinition'
import type { DemoState } from '../types'
import { PlatformDialog } from './PlatformDialog'
import { classifyIntake, isIntakeSelectable } from '../psmIntake'
import { mergeTemplateServices } from '../templateImport'
import { TemplateImport, emptyImport, pendingServices } from './TemplateImport'
import './templateCreate.css'

type ServiceOption = ReturnType<typeof templateOptions>[number]

function RuleSelect({ children }: { children: ReactNode }) {
  return (
    <span className="tc-select">
      {children}
      <ChevronDown aria-hidden="true" size={14} />
    </span>
  )
}

function VersionFields({
  option,
  choice,
  update,
}: {
  option: ServiceOption
  choice: VersionChoice
  update: (choice: VersionChoice) => void
}) {
  const { psm, scm, commit, branches } = option
  const listId = useId()
  const { mode, value } = choice
  const fixed = mode === 'scm' || mode === 'commit'
  const invalidBranch = mode === 'branch' && /\s/.test(value.trim())
  return (
    <div className="tc-rule">
      <RuleSelect>
        <select
          aria-label={psm + ' 版本规则'}
          value={mode}
          onChange={(e) => update({ mode: e.target.value as VersionChoice['mode'], value: '' })}
        >
          <option value="online">线上</option>
          <option value="branch">指定分支</option>
          {scm.length > 0 && <option value="scm">固定版本</option>}
          {commit.length > 0 && <option value="commit">固定 Commit</option>}
        </select>
      </RuleSelect>
      {mode === 'online' && option.online && <span className="tc-build">{option.online}</span>}
      {mode === 'branch' && (
        <>
          <input
            aria-label={psm + ' 分支名称'}
            placeholder="输入分支名称"
            list={branches.length ? listId : undefined}
            value={value}
            spellCheck={false}
            aria-invalid={invalidBranch}
            onChange={(e) => update({ mode, value: e.target.value })}
          />
          {branches.length > 0 && (
            <datalist id={listId}>
              {branches.map((name) => (
                <option key={name} value={name} />
              ))}
            </datalist>
          )}
          {invalidBranch && (
            <span className="tc-validation" role="alert">
              分支名称不能包含空格
            </span>
          )}
        </>
      )}
      {fixed && (
        <RuleSelect>
          <select
            aria-label={psm + (mode === 'scm' ? ' 固定版本' : ' 固定 Commit')}
            value={value}
            required
            onChange={(e) => update({ mode, value: e.target.value })}
          >
            <option value="" disabled>
              {mode === 'scm' ? '选择版本' : '选择 Commit'}
            </option>
            {option[mode].map((build) => (
              <option value={build} key={build} title={build}>
                {mode === 'commit' ? build.slice(0, 7) : build}
              </option>
            ))}
          </select>
        </RuleSelect>
      )}
    </div>
  )
}

function validSelection(option: ServiceOption | undefined, { mode, value }: VersionChoice) {
  if (!option) return false
  if (mode === 'online') return true
  if (mode === 'branch') return !!value.trim() && !/\s/.test(value.trim())
  return option[mode].includes(value)
}

export function TemplateCreate({
  state,
  close,
  onCreated,
}: {
  state: DemoState
  close: () => void
  onCreated: (id: string, analysisCount?: number | null) => void
}) {
  const formId = useId()
  const [name, setName] = useState('')
  const [id, setId] = useState('')
  const [checkedId, setCheckedId] = useState(false)
  const [draft, setDraft] = useState(emptyImport)
  const [feedback, setFeedback] = useState('')
  const [services, setServices] = useState<Record<string, VersionChoice>>({})
  const [error, setError] = useState<Error>()
  const duplicate = error instanceof TemplateConflict ? error : undefined
  const options = useMemo(() => templateOptions(state), [state])
  const available = useMemo(() => new Map(options.map((o) => [o.psm, o])), [options])
  const selected = Object.entries(services)
  const incomplete = selected.filter(([psm, choice]) => !validSelection(available.get(psm), choice))
  const idError =
    id.trim() && !validTemplateId(id.trim())
      ? '以小写字母开头，最多 64 位，可含小写字母、数字、下划线和短横线'
      : ''
  const complete = selected.length > 0 && incomplete.length === 0
  const needsAnalysis = selected.some(([psm, choice]) => {
    const knownBranch = choice.mode === 'branch' && available.get(psm)?.branches.includes(choice.value.trim())
    return (choice.mode === 'online' || knownBranch) && isIntakeSelectable(classifyIntake(state, psm))
  })
  const ready =
    !!name.trim() && !!id.trim() && !idError && complete && !duplicate && !pendingServices(draft).length

  function update(psm: string, choice?: VersionChoice) {
    setError(undefined)
    setFeedback('')
    setServices((current) => {
      const next = { ...current }
      if (choice) next[psm] = choice
      else delete next[psm]
      return next
    })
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
      title="创建模板"
      close={close}
      actions={
        <>
          {!error && (needsAnalysis || incomplete.length > 0) && (
            <span className="pf-dialog-hint" role="status">
              {incomplete.length > 0
                ? '还有 ' + incomplete.length + ' 个 PSM 待配置'
                : '预分析可能耗时较长，完成后会通过飞书通知你。'}
            </span>
          )}
          <button type="button" className="pf-btn" onClick={close}>
            取消
          </button>
          <button type="submit" form={formId} className="pf-btn primary" disabled={!ready}>
            创建模板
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
          let created: string
          try {
            created = actions.createBitsTemplate({ name, id, services }, state.user)
          } catch (cause) {
            setError(cause instanceof Error ? cause : new Error('创建失败，请重试。'))
            return
          }
          let count: number | null
          try {
            count = actions.preanalyzeBitsTemplate(created, state.user)
          } catch {
            count = null
          }
          onCreated(created, count)
        }}
      >
        <div className="tc-fields">
          <label>
            模板名称
            <input
              value={name}
              required
              placeholder="输入模板名称"
              onChange={(e) => {
                setName(e.target.value)
                setError(undefined)
              }}
            />
          </label>
          <label>
            模板 ID
            <input
              value={id}
              required
              placeholder="例如 flux_regression"
              spellCheck={false}
              aria-invalid={(checkedId && !!idError) || duplicate?.kind === 'id'}
              aria-describedby={
                duplicate?.kind === 'id'
                  ? formId + '-note'
                  : checkedId && idError
                    ? formId + '-error'
                    : undefined
              }
              onBlur={() => setCheckedId(true)}
              onChange={(e) => {
                setId(e.target.value)
                setError(undefined)
              }}
            />
          </label>
          {checkedId && idError && (
            <div role="alert" id={formId + '-error'}>
              {idError}
            </div>
          )}
        </div>
        <section className="tc-services" aria-label="模板服务">
          <TemplateImport
            state={state}
            draft={draft}
            edit={(changes) => {
              setDraft((current) => ({ ...current, ...changes }))
              setFeedback('')
            }}
            selected={new Set(Object.keys(services))}
            options={options.map((o) => o.psm)}
            add={add}
          />
          {feedback && (
            <div className="tc-feedback" role="status">
              {feedback}
            </div>
          )}
          {selected.length > 0 && (
            <div className="tc-rows" role="table" aria-label="已添加的 PSM">
              <div className="tc-row tc-row-head" role="row">
                <span role="columnheader" aria-live="polite">
                  已添加 {selected.length} 个 PSM
                </span>
                <span role="columnheader">版本规则</span>
                <span role="columnheader" aria-label="操作" />
              </div>
              {selected.map(([psm, choice]) => {
                const option = available.get(psm)
                return (
                  <div key={psm} className="tc-row" role="row">
                    <span className="tc-psm" role="rowheader">
                      {psm}
                    </span>
                    <div role="cell">
                      {option ? (
                        <VersionFields
                          option={option}
                          choice={choice}
                          update={(value) => update(psm, value)}
                        />
                      ) : (
                        <span role="alert">当前不可用</span>
                      )}
                    </div>
                    <div role="cell">
                      <button
                        type="button"
                        className="psm-icon-btn"
                        aria-label={'移除 ' + psm}
                        title="移除"
                        onClick={() => update(psm)}
                      >
                        <X size={15} />
                      </button>
                    </div>
                  </div>
                )
              })}
            </div>
          )}
          {duplicate && (
            <div className="tc-note" role="alert" id={formId + '-note'}>
              <span>
                {duplicate.kind === 'id'
                  ? '模板 ID 已被占用，请更换 ID 或查看'
                  : '已存在相同配置，请直接复用'}
              </span>
              <button
                type="button"
                className="pf-text-btn"
                title={duplicate.templateId}
                onClick={() => onCreated(duplicate.templateId)}
              >
                {duplicate.templateName}
              </button>
            </div>
          )}
        </section>
        {error && !duplicate && <div role="alert">{error.message}</div>}
      </form>
    </PlatformDialog>
  )
}
