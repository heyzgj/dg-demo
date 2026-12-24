import { useId, useLayoutEffect, useRef, useState, type KeyboardEvent } from 'react'
import { Check, ChevronDown, Filter, Star } from 'lucide-react'
import { assetFilters } from './catalog'
import { statusFilterOption } from './ProductStatus'
import './assetFilter.css'

type Props = {
  templates: boolean
  scope: string
  filter: string
  onChange: (scope: string, filter: string) => void
}

export function AssetFilter({ templates, scope, filter, onChange }: Props) {
  const [open, setOpen] = useState(false)
  const root = useRef<HTMLDivElement>(null)
  const trigger = useRef<HTMLButtonElement>(null)
  const menu = useRef<HTMLDivElement>(null)
  const id = useId()
  const scopes: [string, string][] = [
    ['all', templates ? '全部模板' : '全部资产'],
    ['favorites', '我收藏的'],
    ['managed', '我管理的'],
  ]
  if (scope === 'batch') scopes.push(['batch', '本次分析'])
  const labels = [
    scope !== 'all' && scopes.find(([key]) => key === scope)?.[1],
    !templates && filter !== 'all' && assetFilters.find(([key]) => key === filter)?.[1],
  ].filter(Boolean)
  const active = labels.length > 0

  useLayoutEffect(() => {
    const panel = menu.current
    const wrapper = root.current
    if (!open || !panel || !wrapper) return
    function place() {
      if (!panel || !wrapper) return
      const bounds = wrapper.getBoundingClientRect()
      const left = Math.min(0, window.innerWidth - bounds.left - panel.offsetWidth - 12)
      panel.style.left = left + 'px'
      panel.classList.toggle('is-above',
        window.innerHeight - bounds.bottom < panel.offsetHeight + 12 && bounds.top > panel.offsetHeight + 60)
    }
    function dismiss(event: Event) {
      if (!wrapper?.contains(event.target as Node)) setOpen(false)
    }
    place()
    const observer = new ResizeObserver(place)
    observer.observe(wrapper)
    panel.querySelector<HTMLButtonElement>('[aria-checked="true"]')?.focus({ preventScroll: true })
    window.addEventListener('resize', place)
    document.addEventListener('pointerdown', dismiss)
    document.addEventListener('focusin', dismiss)
    return () => {
      observer.disconnect()
      window.removeEventListener('resize', place)
      document.removeEventListener('pointerdown', dismiss)
      document.removeEventListener('focusin', dismiss)
    }
  }, [open])

  function close() {
    setOpen(false)
    trigger.current?.focus({ preventScroll: true })
  }

  function move(event: KeyboardEvent) {
    const current = event.target as HTMLButtonElement
    const group = current.closest('[role="group"]')
    if (!group) return
    const items = Array.from(group.querySelectorAll('button'))
    const index = items.indexOf(current)
    let next: HTMLButtonElement | null | undefined
    switch (event.key) {
      case 'ArrowUp': next = items[(index + items.length - 1) % items.length]; break
      case 'ArrowDown': next = items[(index + 1) % items.length]; break
      case 'Home': next = items[0]; break
      case 'End': next = items.at(-1); break
      case 'ArrowLeft':
      case 'ArrowRight': {
        const sibling = event.key === 'ArrowLeft' ? group.previousElementSibling : group.nextElementSibling
        next = sibling?.querySelector<HTMLButtonElement>('[aria-checked="true"]')
        break
      }
      default: return
    }
    event.preventDefault()
    next?.focus()
  }

  function column(title: string, options: [string, string][], selected: string, status = false) {
    return <div role="group" aria-label={title}>
      {!templates && <span className="af-label">{title}</span>}
      {options.map(([key, name]) => (
        <button key={key} type="button" role="menuitemradio" tabIndex={-1}
          aria-checked={selected === key} onClick={() => {
            if (status) onChange(scope, key)
            else onChange(key, filter)
            if (templates) close()
          }}>
          {status ? statusFilterOption(key, name) : name}
          {selected === key && <Check size={14} aria-hidden="true" />}
        </button>
      ))}
    </div>
  }

  return <div className="pf-select af" ref={root} onKeyDown={event => {
    if (event.key === 'Escape' && open) {
      event.preventDefault()
      close()
    }
  }}>
    <button className="pf-select-trigger af-trigger" ref={trigger} type="button"
      aria-label={active ? '筛选：' + labels.join('，') : '筛选'}
      aria-haspopup="menu" aria-expanded={open} aria-controls={open ? id : undefined}
      data-active={active} onClick={() => setOpen(!open)}
      onKeyDown={event => {
        if (event.key === 'ArrowDown') {
          event.preventDefault()
          if (open) menu.current?.querySelector<HTMLButtonElement>('[aria-checked="true"]')?.focus()
          else setOpen(true)
        }
      }}>
      {scope === 'favorites'
        ? <Star size={14} fill="currentColor" aria-hidden="true" />
        : <Filter size={14} aria-hidden="true" />}
      {active ? labels.join(' · ') : '筛选'}
      <ChevronDown size={13} aria-hidden="true" />
    </button>
    {open && <div className="pf-select-menu af-menu" role="menu" id={id}
      ref={menu} aria-label="筛选" onKeyDown={move}
      onMouseDown={event => {
        if (!(event.target as Element).closest('button')) event.preventDefault()
      }}>
      {column(templates ? '模板范围' : '资产范围', scopes, scope)}
      {!templates && column('最近分析状态', assetFilters, filter, true)}
    </div>}
  </div>
}
