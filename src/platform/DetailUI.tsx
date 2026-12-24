import { useRef, type ReactNode, type KeyboardEvent } from 'react'
import './detailUI.css'

export function DetailTabs<T extends string>({ tabs, active, onChange, label, idPrefix }: {
  tabs: readonly T[]
  active: T
  onChange: (tab: T) => void
  label: string
  idPrefix?: string
}) {
  const bar = useRef<HTMLDivElement>(null)
  function move(event: KeyboardEvent<HTMLButtonElement>, index: number) {
    let next: number
    switch (event.key) {
      case 'ArrowRight': next = (index + 1) % tabs.length; break
      case 'ArrowLeft': next = (index + tabs.length - 1) % tabs.length; break
      case 'Home': next = 0; break
      case 'End': next = tabs.length - 1; break
      default: return
    }
    event.preventDefault()
    onChange(tabs[next])
    bar.current?.querySelectorAll('button')[next]?.focus()
  }
  return (
    <div className="bd-tabs" role="tablist" aria-label={label} ref={bar}>
      {tabs.map((tab, index) => (
        <button type="button" key={tab} role="tab" aria-selected={tab === active}
          id={idPrefix && idPrefix + '-tab-' + index}
          aria-controls={idPrefix && idPrefix + '-panel-' + index}
          tabIndex={tab === active ? 0 : -1} onClick={() => onChange(tab)}
          onKeyDown={(event) => move(event, index)}>{tab}</button>
      ))}
    </div>
  )
}

export function DetailFacts({ items }: { items: { label: string; value: ReactNode }[] }) {
  return (
    <dl className="bd-facts">
      {items.map(({ label, value }) => <div key={label}><dt>{label}</dt><dd>{value}</dd></div>)}
    </dl>
  )
}
