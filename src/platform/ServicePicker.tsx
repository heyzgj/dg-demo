import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react'
import { Search, X } from 'lucide-react'
import {
  classifyIntake,
  directoryNodes,
  directoryObject,
  isIntakeSelectable,
  missingPsmPermissions,
  servicesInNode,
  splitPsmInput,
} from '../psmIntake'
import type { DemoState } from '../types'
import { assetDirectoryRows, type AssetDirectoryRow } from './catalog'
import { EnvironmentStatus } from './Lists'
import { StatusIndicator } from './ui'
import { rankedNodes } from './IntakeTree'
import { PsmSourceTabs, type PsmSource } from './PsmFields'
import { intakeMatches } from './PsmInput'
import { ServiceSearch } from './ServiceSearch'
import './servicePicker.css'

type Mode = 'business' | 'preheat'
export type PickerDraft = {
  source: PsmSource
  query: string
  treeQuery: string
  node: string
  value: string
}
export const emptyPicker: PickerDraft = { source: 'search', query: '', treeQuery: '', node: '', value: '' }

type Props = {
  state: DemoState
  mode: Mode
  selected: string[]
  onChange: (next: string[]) => void
  onPendingChange?: (pending: boolean) => void
  draft?: PickerDraft
  onDraftChange?: (draft: PickerDraft) => void
}

// A business environment may use any TCE service, even one without a default
// configuration. Only preheating needs to skip existing work.
function skipReason(state: DemoState, psm: string, mode: Mode) {
  if (mode === 'business') return ''
  const candidate = classifyIntake(state, psm)
  if (isIntakeSelectable(candidate)) return ''
  return candidate.kind === 'reuse' ? '可用' : candidate.kind === 'processing' ? '分析中' : '不可用'
}

export function addServiceInput(state: DemoState, mode: Mode, selected: string[], input: string) {
  const seen = new Set(selected)
  const remaining: string[] = []
  const added: string[] = []
  const skipped: { psm: string; reason: string }[] = []
  let duplicates = 0
  for (const psm of splitPsmInput(input)) {
    if (seen.has(psm)) {
      duplicates++
      continue
    }
    seen.add(psm)
    if (directoryObject(state, psm)?.kind !== 'service') {
      remaining.push(psm)
      continue
    }
    const reason = skipReason(state, psm, mode)
    if (reason) skipped.push({ psm, reason })
    else added.push(psm)
  }
  return { added, remaining, duplicates, skipped }
}

function ServiceState({ state, psm, row }: { state: DemoState; psm: string; row?: AssetDirectoryRow }) {
  const missing = missingPsmPermissions(state, psm)
  const pending = missing.every(({ request }) => request?.status === 'pending')
  const label = pending ? '审批中' : '申请权限'
  return (
    <>
      <small title={row ? '默认配置状态' : '暂无默认配置，创建时会一起分析'}>
        {row ? (
          <EnvironmentStatus obj={row.item} analysis={row.analysisStatus} />
        ) : (
          <StatusIndicator tone="neutral" label="未分析" />
        )}
      </small>
      {!!missing.length && (
        <a
          href={'#/bits/assets/' + encodeURIComponent(psm) + '?request=access'}
          target="_blank"
          rel="noopener noreferrer"
          aria-label={label + ' ' + psm}
          title={pending ? '查看申请进度' : '在新标签页申请权限'}
        >
          {label}
        </a>
      )}
    </>
  )
}

export function ServicePicker({
  state,
  mode,
  selected,
  onChange,
  onPendingChange,
  draft,
  onDraftChange,
}: Props) {
  const [local, setLocal] = useState(emptyPicker)
  const fields = draft ?? local
  const { source, query, treeQuery, node, value } = fields
  const [undo, setUndo] = useState<string[]>()
  const [bulk, setBulk] = useState<ReturnType<typeof addServiceInput>>()
  const [composing, setComposing] = useState(false)
  const all = useRef<HTMLInputElement>(null)
  const search = useRef<HTMLInputElement>(null)
  const bulkInput = useRef<HTMLTextAreaElement>(null)
  const right = useRef<HTMLDivElement>(null)
  const left = useRef<HTMLDivElement>(null)
  const previousCount = useRef(selected.length)
  const pending = splitPsmInput(value).length > 0
  const current = directoryNodes.find((item) => item.id === node)
  const searchMode = source === 'search'
  const entries = searchMode
    ? composing
      ? []
      : intakeMatches(state, query)
    : source === 'tree' && current
      ? servicesInNode(state, node)
      : []
  const rows = entries.map(({ psm }) => ({ psm, reason: skipReason(state, psm, mode) }))
  const candidates = rows.filter((r) => !r.reason).map((r) => r.psm)
  // Show the same standalone status as 默认配置. A business analysis has its own lifecycle.
  const showDefaults = mode === 'business' && selected.length > 0
  const defaults = useMemo(
    () => (showDefaults ? new Map(assetDirectoryRows(state).map((row) => [row.item.psm, row])) : undefined),
    [state, showDefaults],
  )
  const chosen = new Set(selected)
  const picked = candidates.filter((psm) => chosen.has(psm))
  const allChecked = picked.length > 0 && picked.length === candidates.length
  const correcting = !!bulk?.remaining.length

  useEffect(() => {
    onPendingChange?.(pending)
  }, [pending, onPendingChange])
  useLayoutEffect(() => {
    if (all.current) all.current.indeterminate = !!picked.length && !allChecked
  }, [picked.length, allChecked, source])
  useLayoutEffect(() => {
    if (right.current && selected.length > previousCount.current) {
      const delta = selected.length - previousCount.current
      // Keep the first permission request in view after a large paste or select-all.
      const denied = delta > 1 && right.current.querySelector('a')
      if (denied) denied.scrollIntoView({ block: 'nearest' })
      else if (delta === 1) right.current.scrollTop = right.current.scrollHeight
      else right.current.scrollTop = 0
    }
    previousCount.current = selected.length
  }, [selected.length])
  useLayoutEffect(() => {
    if (left.current) left.current.scrollTop = 0
  }, [query, node])

  function edit(patch: Partial<PickerDraft>) {
    const setDraft = onDraftChange ?? setLocal
    setDraft({ ...fields, ...patch })
  }
  function change(next: string[]) {
    setUndo(undefined)
    if (!correcting) setBulk(undefined)
    onChange(next)
  }
  function toggle(psms: string[], checked: boolean) {
    const scope = new Set(psms)
    change(checked ? [...new Set([...selected, ...psms])] : selected.filter((psm) => !scope.has(psm)))
  }
  function parse() {
    if (!pending) return
    const result = addServiceInput(state, mode, selected, value)
    if (result.added.length) change([...selected, ...result.added])
    setBulk(result)
    edit({ value: result.remaining.join('\n') })
    if (result.remaining.length) bulkInput.current?.focus()
  }
  const empty = searchMode
    ? !query.trim() || composing
      ? '输入关键词查找服务'
      : directoryObject(state, query.trim())?.kind === 'dependency'
        ? '依赖组件随服务一起分析'
        : '未找到匹配的 TCE 服务'
    : current
      ? '此节点下没有 TCE 服务'
      : '输入节点名称查找服务'

  return (
    <div className="service-picker">
      <PsmSourceTabs source={source} onChange={(source) => edit({ source })}>
        {source === 'bulk' ? (
          <div className="sp-bulk">
            <textarea
              ref={bulkInput}
              className="pf-textarea"
              spellCheck={false}
              aria-label={correcting ? '未识别的 PSM' : 'PSM 列表'}
              aria-invalid={correcting || undefined}
              placeholder="每行一个 PSM，也可用空格或逗号分隔"
              value={value}
              onChange={(e) => {
                setBulk(undefined)
                edit({ value: e.target.value })
              }}
              onKeyDown={(e) => {
                if ((e.metaKey || e.ctrlKey) && e.key === 'Enter' && !e.nativeEvent.isComposing) {
                  e.preventDefault()
                  parse()
                }
              }}
            />
            {bulk && (
              <div className="sp-feedback" role="status">
                {[
                  bulk.added.length && '已添加 ' + bulk.added.length + ' 项',
                  bulk.duplicates && '已合并 ' + bulk.duplicates + ' 个重复项',
                  correcting && (
                    <span className="sp-error" key="invalid">
                      请修正 {bulk.remaining.length} 个未识别项
                    </span>
                  ),
                ]
                  .filter(Boolean)
                  .map((text, index) => (
                    <span key={index}>{text}</span>
                  ))}
                {!!bulk.skipped.length && (
                  <details>
                    <summary>已跳过 {bulk.skipped.length} 个可用或分析中的服务</summary>
                    {bulk.skipped.map(({ psm, reason }) => (
                      <div key={psm}>
                        {psm} · {reason}
                      </div>
                    ))}
                  </details>
                )}
              </div>
            )}
            <div className="sp-bulk-actions">
              {!pending ? (
                <button
                  type="button"
                  className="pf-text-btn"
                  onClick={() => {
                    setBulk(undefined)
                    edit({
                      value: ['flux.ai.gateway', 'flux.ai.delivery', 'flux.ai.worker'].join('\n'),
                    })
                    bulkInput.current?.focus()
                  }}
                >
                  填入 Flux 示例
                </button>
              ) : (
                <button
                  type="button"
                  className="pf-text-btn"
                  onClick={() => {
                    setBulk(undefined)
                    edit({ value: '' })
                  }}
                >
                  {correcting ? '跳过未识别项' : '清空输入'}
                </button>
              )}
              <button className="pf-btn" type="button" disabled={!pending} onClick={parse}>
                添加到已选
              </button>
            </div>
          </div>
        ) : (
          <>
            {searchMode ? (
              <div className="psm-search-field">
                <Search size={15} aria-hidden="true" />
                <input
                  type="search"
                  aria-label="搜索 PSM"
                  placeholder="输入 PSM 搜索"
                  ref={search}
                  autoComplete="off"
                  spellCheck={false}
                  value={query}
                  onPaste={(e) => {
                    const pasted = e.clipboardData.getData('text')
                    if (splitPsmInput(pasted).length <= 1) return
                    e.preventDefault()
                    setBulk(undefined)
                    edit({ source: 'bulk', value: [value, pasted.trim()].filter(Boolean).join('\n') })
                    requestAnimationFrame(() => bulkInput.current?.focus())
                  }}
                  onCompositionStart={() => setComposing(true)}
                  onCompositionEnd={() => setComposing(false)}
                  onChange={(e) => edit({ query: e.target.value })}
                  onKeyDown={(e) => {
                    if (e.nativeEvent.isComposing || e.nativeEvent.keyCode === 229) return
                    if (e.key === 'Enter') {
                      e.preventDefault()
                      const first = rows[0]
                      if (first && !first.reason && !chosen.has(first.psm)) toggle([first.psm], true)
                    } else if (e.key === 'ArrowDown' && candidates.length) {
                      e.preventDefault()
                      left.current?.querySelector<HTMLInputElement>('input:not(:disabled)')?.focus()
                    } else if (e.key === 'Escape' && query) {
                      e.preventDefault()
                      e.stopPropagation()
                      edit({ query: '' })
                    }
                  }}
                />
                {query && (
                  <button
                    className="psm-icon-btn"
                    type="button"
                    aria-label="清空搜索"
                    onClick={() => {
                      edit({ query: '' })
                      search.current?.focus()
                    }}
                  >
                    <X size={14} />
                  </button>
                )}
              </div>
            ) : (
              <ServiceSearch
                label="服务树节点"
                placeholder="搜索服务树节点（仅 TCE 服务）"
                value={current?.path ?? treeQuery}
                completed={!!current}
                clearLabel="清空服务树节点"
                onChange={(treeQuery) => edit({ treeQuery, node: '' })}
                lookup={(term) => rankedNodes(term).map((item) => ({ key: item.id, name: item.path }))}
                choose={(node) => edit({ node, treeQuery: '' })}
                noMatch={() => '未找到匹配的服务树节点'}
              />
            )}
            {rows.length ? (
              <>
                {candidates.length > 1 && (
                  <label className="sp-line sp-all">
                    <input
                      type="checkbox"
                      ref={all}
                      checked={allChecked}
                      onChange={(e) => toggle(candidates, e.target.checked)}
                    />
                    {searchMode ? '全选搜索结果' : '全选当前节点'}（{candidates.length}）
                  </label>
                )}
                <div className="sp-list" ref={left}>
                  {rows.map(({ psm, reason }) => (
                    <label className="sp-line" key={psm}>
                      <input
                        type="checkbox"
                        aria-label={psm}
                        checked={chosen.has(psm)}
                        disabled={!!reason}
                        onChange={(e) => toggle([psm], e.target.checked)}
                      />
                      <span>{psm}</span>
                      {reason && <small>{reason}</small>}
                    </label>
                  ))}
                </div>
              </>
            ) : (
              (searchMode || current || !treeQuery.trim()) && (
                <div className="sp-empty" role="status">
                  {empty}
                </div>
              )
            )}
          </>
        )}
      </PsmSourceTabs>
      <section className="sp-chosen" aria-label="已选服务">
        <div className="sp-head">
          <strong aria-live="polite">已选服务（{selected.length}）</strong>
          {showDefaults && <span className="sp-context">PSM 默认配置</span>}
          {selected.length ? (
            <button
              type="button"
              className="pf-text-btn"
              onClick={() => {
                if (!correcting) setBulk(undefined)
                setUndo(selected)
                onChange([])
              }}
            >
              清空
            </button>
          ) : (
            undo && (
              <button
                type="button"
                className="pf-text-btn"
                onClick={() => change(undo.filter((psm) => !skipReason(state, psm, mode)))}
              >
                撤销清空
              </button>
            )
          )}
        </div>
        <div className="sp-list" ref={right}>
          {selected.length ? (
            selected.map((psm) => (
              <div className="sp-line" key={psm}>
                <span>{psm}</span>
                {mode === 'business' && <ServiceState state={state} psm={psm} row={defaults?.get(psm)} />}
                <button
                  className="psm-icon-btn"
                  type="button"
                  aria-label={'移除 ' + psm}
                  onClick={() => toggle([psm], false)}
                >
                  <X size={14} />
                </button>
              </div>
            ))
          ) : (
            <div className="sp-empty">暂无已选服务</div>
          )}
        </div>
        {source !== 'bulk' && pending && (
          <button type="button" className="pf-text-btn sp-pending" onClick={() => edit({ source: 'bulk' })}>
            继续处理批量输入
          </button>
        )}
      </section>
    </div>
  )
}
