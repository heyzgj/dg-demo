import { useEffect, useId, useRef, useState, type ReactNode } from 'react'
import { Check, Search, X } from 'lucide-react'
import './psmInput.css'

type Match = {
  key: string
  name?: string
  secondary?: string
  priority?: number
  status?: ReactNode
  selected?: boolean
  disabled?: boolean
}
type Props = {
  label: string
  placeholder: string
  value: string
  onChange: (value: string) => void
  lookup: (term: string) => Match[]
  noMatch: (term: string) => ReactNode
  choose: (key: string) => void | false
  chooseAll?: (keys: string[]) => void
  completed?: boolean
  clearLabel?: string
  id?: string
}

// Only a deliberate edit starts lookup. Restored drafts, focus, IME composition
// and an already confirmed tree path are never interpreted as search requests.
export function ServiceSearch({
  label,
  placeholder,
  value,
  onChange,
  lookup,
  noMatch,
  choose,
  chooseAll,
  completed = false,
  clearLabel = '清除搜索',
  id,
}: Props) {
  const uid = useId()
  const tabbing = useRef(false)
  const field = useRef<HTMLInputElement>(null)
  const root = useRef<HTMLDivElement>(null)
  const [editing, setEditing] = useState(false)
  const [composing, setComposing] = useState(false)
  const [active, setActive] = useState<string>()
  const term = value.trim().toLowerCase()
  const open = editing && !composing && !completed && !!term
  const rank = (row: Match) =>
    row.key === term ? -1 : row.selected || row.disabled ? 2 : (row.priority ?? 0)
  const results = open ? lookup(term).sort((a, b) => rank(a) - rank(b)) : []
  const available = chooseAll ? results.filter((row) => !row.disabled && !row.selected) : []
  const found = results.findIndex((row) => row.key === active)
  const index = found < 0 ? 0 : found
  const current = results[index]

  useEffect(() => {
    if (!open) return
    // Use click, not pointerdown: collapsing inline results before pointerup
    // would move the footer out from under the pointer.
    function dismiss(event: Event) {
      if (!root.current?.contains(event.target as Node)) setEditing(false)
    }
    const panel = root.current?.closest('dialog') ?? document
    panel.addEventListener('click', dismiss, true)
    return () => panel.removeEventListener('click', dismiss, true)
  }, [open])

  function edit(next: string) {
    onChange(next)
    setEditing(!!next.trim())
    setActive(undefined)
    const list = root.current?.querySelector('[role=listbox]')
    if (list) list.scrollTop = 0
  }
  function select(row: Match) {
    if (row.disabled || row.selected) return
    field.current?.focus()
    if (choose(row.key) === false) return
    setActive(undefined)
    setEditing(false)
  }
  return (
    <div
      className="psm-lookup"
      ref={root}
      onKeyDown={(event) => {
        if (event.key !== 'Escape' || !open || event.nativeEvent.isComposing) return
        event.preventDefault()
        event.stopPropagation()
        setEditing(false)
        field.current?.focus()
      }}
      onKeyDownCapture={(event) => {
        tabbing.current = event.key === 'Tab'
      }}
      onKeyUpCapture={() => {
        tabbing.current = false
      }}
      onBlur={(event) => {
        if (tabbing.current && !event.currentTarget.contains(event.relatedTarget)) {
          setEditing(false)
          tabbing.current = false
        }
      }}
    >
      <div className="psm-search-field">
        <Search size={15} aria-hidden="true" />
        <input
          ref={field}
          id={id ?? uid}
          role="combobox"
          autoComplete="off"
          spellCheck={false}
          aria-label={label}
          aria-autocomplete="list"
          aria-controls={current ? uid + '-results' : undefined}
          aria-expanded={!!current}
          aria-activedescendant={current ? uid + '-option-' + index : undefined}
          value={value}
          placeholder={placeholder}
          onCompositionStart={() => setComposing(true)}
          onCompositionEnd={() => setComposing(false)}
          onChange={(event) => edit(event.target.value)}
          onFocus={(event) => {
            if (completed) event.currentTarget.select()
          }}
          onClick={() => {
            if (term && !completed) setEditing(true)
          }}
          onKeyDown={(event) => {
            if (event.nativeEvent.isComposing || event.nativeEvent.keyCode === 229) return
            if (event.key === 'Enter') {
              event.preventDefault()
              if (current) select(current)
            }
            if (!term || completed || !['ArrowDown', 'ArrowUp'].includes(event.key)) return
            event.preventDefault()
            if (!open) {
              setEditing(true)
              return
            }
            const next = Math.max(
              0,
              Math.min(results.length - 1, index + (event.key === 'ArrowDown' ? 1 : -1)),
            )
            setActive(results[next]?.key)
            document.getElementById(uid + '-option-' + next)?.scrollIntoView({ block: 'nearest' })
          }}
        />
        {value && (
          <button
            type="button"
            className="psm-icon-btn"
            aria-label={clearLabel}
            onClick={() => {
              edit('')
              field.current?.focus()
            }}
          >
            <X size={14} />
          </button>
        )}
        {chooseAll && open && available.length > 1 && (
          <button
            type="button"
            className="pf-text-btn psm-add-matches"
            onMouseDown={(e) => e.preventDefault()}
            onClick={() => {
              chooseAll(available.map((row) => row.key))
              setEditing(false)
              field.current?.focus()
            }}
          >
            添加全部 {available.length} 项
          </button>
        )}
      </div>
      {open &&
        (current ? (
          <div className="psm-results" tabIndex={-1} role="listbox" aria-label={label + '结果'} id={uid + '-results'}>
            {results.map((row, i) => (
              <div
                key={row.key}
                role="option"
                id={uid + '-option-' + i}
                aria-selected={!!row.selected}
                aria-disabled={!!row.disabled || !!row.selected}
                data-highlighted={i === index}
                className="psm-option"
                onMouseDown={(e) => e.preventDefault()}
                onPointerMove={(e) => {
                  if (e.pointerType === 'mouse' && i !== index) setActive(row.key)
                }}
                onClick={() => select(row)}
              >
                <span className="psm-option-name">
                  <span>{row.name ?? row.key}</span>
                  {row.secondary && <small>{row.secondary}</small>}
                </span>
                {row.selected ? <Check size={15} aria-label="已选择" /> : row.status}
              </div>
            ))}
          </div>
        ) : (
          <div className="psm-lookup-note" role="status">
            {noMatch(term)}
          </div>
        ))}
    </div>
  )
}
