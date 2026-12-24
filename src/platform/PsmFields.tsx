import { useId, useRef, useLayoutEffect, type ComponentProps, type ReactNode } from 'react'
import { DetailTabs } from './DetailUI'
import { splitPsmInput } from '../psmIntake'
import { ServiceSearch } from './ServiceSearch'

const sources = { search: '搜索 PSM', bulk: '批量输入', tree: '引用服务树' } as const
export type PsmSource = keyof typeof sources
const keys = Object.keys(sources) as PsmSource[]
const labels = Object.values(sources)

export function PsmSourceTabs({
  source,
  onChange,
  example,
  children,
}: {
  source: PsmSource
  onChange: (source: PsmSource) => void
  example?: () => void
  children: ReactNode
}) {
  const id = useId()
  const area = useRef<HTMLDivElement>(null)
  const lastSource = useRef(source)
  useLayoutEffect(() => {
    if (lastSource.current === source) return
    lastSource.current = source
    // Keyboard navigation stays on the tabs. A pointer switch or a paste goes straight to the editor.
    if (!area.current?.querySelector('[role="tab"]:focus-visible')) {
      area.current?.querySelector<HTMLElement>('textarea, input')?.focus()
    }
  }, [source])
  return (
    <div className="psm-source" ref={area}>
      <div className="psm-source-head">
        <DetailTabs
          label="选择 PSM"
          idPrefix={id}
          tabs={labels}
          active={sources[source]}
          onChange={(tab) => onChange(keys[labels.indexOf(tab)])}
        />
        {source === 'bulk' && example && (
          <button type="button" className="pf-text-btn" onClick={example}>
            填入 Flux 示例
          </button>
        )}
      </div>
      {keys.map((key, index) => (
        <div
          role="tabpanel"
          key={key}
          id={id + '-panel-' + index}
          aria-labelledby={id + '-tab-' + index}
          hidden={source !== key}
        >
          {source === key && children}
        </div>
      ))}
    </div>
  )
}

type SearchProps = Pick<ComponentProps<typeof ServiceSearch>, 'value' | 'onChange' | 'lookup' | 'noMatch'> & {
  add: (psms: string[]) => void
  paste: (psms: string[]) => void
  selectedCount: number
}

export function PsmSearchField({ add, paste, selectedCount, ...search }: SearchProps) {
  return (
    <div
      className={selectedCount >= 4 ? 'psm-search over-list' : 'psm-search'}
      onPaste={(event) => {
        const items = splitPsmInput(event.clipboardData.getData('text/plain'))
        if (items.length < 2) return
        event.preventDefault()
        paste(items)
      }}
    >
      <ServiceSearch
        {...search}
        label="搜索 PSM"
        placeholder="搜索 PSM，或直接粘贴多个 PSM"
        choose={(psm) => add([psm])}
        chooseAll={add}
      />
    </div>
  )
}

type BulkProps = {
  value: string
  onChange: (value: string) => void
  submit: () => void
  addedBeforeCorrection?: number
}

export function PsmBulkField({ value, onChange, submit, addedBeforeCorrection }: BulkProps) {
  const id = useId()
  const correction = addedBeforeCorrection !== undefined
  return (
    <div className="psm-field">
      {correction && (
        <div className="psm-field-head">
          <label htmlFor={id}>未识别的 PSM</label>
          <span role="status">已添加 {addedBeforeCorrection} 个 PSM</span>
        </div>
      )}
      <textarea
        aria-label={correction ? undefined : 'PSM 列表'}
        id={id}
        className="pf-textarea"
        value={value}
        spellCheck={false}
        placeholder="每行一个 PSM，也可用空格或逗号分隔"
        onChange={(e) => onChange(e.target.value)}
        onKeyDown={(e) => {
          if ((e.metaKey || e.ctrlKey) && e.key === 'Enter' && !e.nativeEvent.isComposing) {
            e.preventDefault()
            submit()
          }
        }}
        aria-invalid={correction || undefined}
        aria-describedby={correction ? id + '-error' : undefined}
      />
      {correction && (
        <p id={id + '-error'} role="alert">
          请核对 PSM 名称，仅支持服务目录中的 TCE 服务。
        </p>
      )}
    </div>
  )
}
