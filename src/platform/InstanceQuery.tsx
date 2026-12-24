import { useRef, useState } from 'react'
import { CornerDownLeft, Database } from 'lucide-react'
import { CopyAction } from './CopyAction'
import { querySources, runQuery, type QueryResult, type QuerySource } from './queryRuntime'
import type { RuntimeInstance } from './runtimeTypes'
import { Select } from './ui'
import './instanceQuery.css'

function highlight(text: string) {
  const parts = text.split(
    /('(?:[^']*)'|"(?:[^"\\]|\\.)*"|\b(?:SELECT|COUNT|FROM|WHERE|LIMIT|true|false|null|\d+)\b)/gi,
  )
  return parts.map((part, i) =>
    i % 2 === 0 || /^\s*:/.test(parts[i + 1] ?? '') ? (
      part
    ) : (
      <span key={i} className={/^['"]/.test(part) ? 'lk-str' : 'lk-kw'}>
        {part}
      </span>
    ),
  )
}

function Output({ result, redis }: { result: QueryResult; redis: boolean }) {
  const { rows, columns, at, copy, error } = result
  if (error)
    return (
      <div className="lk-error" role="alert">
        {error}
      </div>
    )
  if (!rows.length)
    return (
      <div className="lk-none" role="status">
        {redis ? '未找到该 Key' : '暂无匹配结果'}
      </div>
    )
  const label = redis ? '复制 Value' : '复制查询结果'
  return (
    <div className="lk-result">
      {columns ? (
        <div className="bd-table-wrap">
          <table className="pf-table" aria-label="查询结果">
            <thead>
              <tr>
                {columns.map((name, i) => (
                  <th scope="col" key={i}>
                    {name}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {rows.map((row, i) => (
                <tr key={i}>
                  {row.map((value, j) => (
                    <td key={j}>
                      <code>{value}</code>
                    </td>
                  ))}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      ) : (
        <pre className="lk-raw" aria-label={redis ? 'Value' : '查询结果'}>
          {highlight(copy)}
        </pre>
      )}
      <div className="lk-foot">
        <span role="status">
          {redis ? 'String' : rows.length + ' 条'}
          <i>·</i>
          {at} 查询
        </span>
        <CopyAction className="lk-copy" label={label} title={label} value={copy} />
      </div>
    </div>
  )
}

type BarProps = {
  sources: QuerySource[]
  current: QuerySource
  onSelect: (key: string) => void
  drafts: Map<string, string>
}
function QueryBar({ sources, current, onSelect, drafts }: BarProps) {
  const edit = useRef<HTMLTextAreaElement>(null)
  const [draft, setDraft] = useState(() => drafts.get(current.target) ?? current.example ?? '')
  const [result, setResult] = useState<QueryResult>()
  const redis = current.kind === 'Redis'
  const usable = redis ? !!draft : !!draft.trim()

  function run() {
    if (!usable) return
    drafts.set(current.target, draft)
    setResult(runQuery(current, draft))
    edit.current?.focus({ preventScroll: true })
  }

  return (
    <section className="lk" aria-label="实例数据查询">
      <div className="lk-bar" role="search" aria-label="只读查询">
        <Select
          label="数据源"
          value={current.target}
          onChange={onSelect}
          options={sources.map(({ target, kind, scope }) => [
            target,
            kind + ' ' + target + (scope !== target ? ' ' + scope : ''),
          ])}
          renderOption={(target) => {
            const { kind, scope } = sources.find((s) => s.target === target)!
            return (
              <span className="lk-source" title={target}>
                <Database size={14} aria-hidden="true" />
                <strong>{kind}</strong>
                <span className="lk-space">{scope}</span>
                {scope !== target && <small>{target}</small>}
              </span>
            )
          }}
        />
        <div className="lk-divider" />
        <div className="lk-field">
          <textarea
            aria-label={current.label}
            rows={1}
            autoCapitalize="off"
            spellCheck={false}
            autoFocus
            autoComplete="off"
            value={draft}
            ref={edit}
            placeholder={current.hint}
            enterKeyHint="search"
            onFocus={(event) => {
              if (!drafts.has(current.target) && current.example) event.target.select()
            }}
            onScroll={(event) => {
              const overlay = event.currentTarget.nextElementSibling
              if (overlay) overlay.scrollTop = event.currentTarget.scrollTop
            }}
            onChange={(event) => {
              const value = event.target.value
              drafts.set(current.target, value)
              setDraft(value)
              setResult(undefined)
            }}
            onKeyDown={(event) => {
              if (event.key !== 'Enter' || event.nativeEvent.isComposing || event.keyCode === 229) return
              if (event.shiftKey && !redis) return
              event.preventDefault()
              if (!event.repeat) run()
            }}
          />
          {draft && !redis && <pre aria-hidden="true">{highlight(draft)}</pre>}
        </div>
        <button
          type="button"
          className="pf-btn primary lk-run"
          aria-label="查询"
          disabled={!usable}
          title="查询 (Enter)"
          onClick={run}
        >
          查询 <CornerDownLeft aria-hidden="true" size={13} />
        </button>
      </div>
      {result && <Output result={result} redis={redis} />}
    </section>
  )
}

// InstanceDetail is keyed by user and instance. Only drafts survive tab switches.
export function InstanceQuery({ model, active }: { model: RuntimeInstance; active: boolean }) {
  const drafts = useRef(new Map<string, string>())
  const [selected, select] = useState<string>()
  if (!active) return null
  const sources = querySources(model)
  const current = sources.find((s) => s.target === selected) ?? sources[0]
  if (!current)
    return (
      <div className="lk-none" role="status">
        暂无可查询的数据源
      </div>
    )
  return (
    <QueryBar
      key={current.target}
      sources={sources}
      current={current}
      drafts={drafts.current}
      onSelect={select}
    />
  )
}
