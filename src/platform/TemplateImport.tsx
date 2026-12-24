import { splitPsmInput } from '../psmIntake'
import type { DemoState } from '../types'
import { PsmBulkField, PsmSearchField, PsmSourceTabs, type PsmSource } from './PsmFields'
import { IntakeTree } from './IntakeTree'

type ImportDraft = {
  source: PsmSource
  query: string
  text: string
  correction?: string
  treeQuery: string
  node: string
  picked: string[]
}

export const emptyImport: ImportDraft = {
  source: 'search',
  query: '',
  text: '',
  treeQuery: '',
  node: '',
  picked: [],
}

export function pendingServices(draft: ImportDraft) {
  if (draft.source === 'tree') return draft.picked
  if (draft.source === 'bulk') return splitPsmInput(draft.correction ?? draft.text)
  return []
}

export function TemplateImport({
  state,
  draft,
  edit,
  selected,
  options,
  add,
}: {
  state: DemoState
  draft: ImportDraft
  edit: (changes: Partial<ImportDraft>) => void
  selected: ReadonlySet<string>
  options: string[]
  add: (psms: string[]) => void
}) {
  const { source, query, text, correction, node, treeQuery, picked } = draft
  const items = pendingServices(draft)
  const correcting = correction !== undefined
  const example = options.filter((psm) => psm.startsWith('flux.')).slice(0, 12)

  function submit() {
    if (items.length) add(items)
  }
  return (
    <PsmSourceTabs
      source={source}
      onChange={(source) => edit({ source })}
      example={
        !correcting && !text.trim() && example.length ? () => edit({ text: example.join('\n') }) : undefined
      }
    >
      {source === 'search' ? (
        <PsmSearchField
          value={query}
          onChange={(query) => edit({ query })}
          lookup={(term) =>
            options
              .filter((psm) => psm.includes(term))
              .map((psm) => ({ key: psm, selected: selected.has(psm) }))
          }
          noMatch={() => '未找到匹配的 TCE 服务'}
          add={add}
          paste={add}
          selectedCount={selected.size}
        />
      ) : source === 'bulk' ? (
        <PsmBulkField
          value={correction ?? text}
          onChange={(value) => edit(correcting ? { correction: value || undefined } : { text: value })}
          submit={submit}
          addedBeforeCorrection={correcting ? selected.size : undefined}
        />
      ) : (
        <IntakeTree
          state={state}
          templateSelection={selected}
          query={treeQuery}
          setQuery={(treeQuery) => edit({ treeQuery })}
          node={node}
          setNode={(node) => edit({ node })}
          selected={picked}
          setSelected={(picked) => edit({ picked })}
        />
      )}
      {((source === 'bulk' && (items.length > 0 || correcting)) ||
        (source === 'tree' && node && picked.length > 0)) && (
        <div className="tc-import-actions">
          {source === 'bulk' && correcting && (
            <button type="button" className="pf-text-btn" onClick={() => edit({ correction: undefined })}>
              跳过未识别项
            </button>
          )}
          <button className="pf-text-btn tc-append" type="button" disabled={!items.length} onClick={submit}>
            {source === 'tree' ? `添加 ${picked.length} 个 PSM` : '添加到模板'}
          </button>
        </div>
      )}
    </PsmSourceTabs>
  )
}
