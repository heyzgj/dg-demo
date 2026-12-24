import { useEffect, useId, useRef, useState } from 'react'
import type { ReactNode } from 'react'
import {
Box,
Boxes,
Check,
ChevronDown,
ChevronRight,
FileCode2,
GitBranch,
Layers2,
LockKeyhole,
Search,
X
} from 'lucide-react'
import type { AssetStatus,BatchItemState } from '../types'

export const assetLabels: Record<AssetStatus, string> = {
  ready: '检查通过',
  analyzing: '分析中',
  failed: '分析失败',
  pending: '待检查',
  stale: '有更新',
}
export const itemLabels: Record<BatchItemState, string> = {
  reused: '复用已有资产',
  queued: '等待分析',
  analyzing: '首次分析',
  checking: '试运行检查',
  saved: '已保存',
  failed: '分析失败',
}
export type Notify = (message: string) => void
export type Section = 'assets' | 'templates' | 'instances' | 'records'
export type StatusTone = 'neutral' | 'success' | 'warning' | 'active' | 'error'
export function StatusIndicator({ tone, label, hint }: {
  tone: StatusTone
  label: string
  hint?: string
}) {
  return <span className={'pf-status ' + tone} title={hint}
    aria-label={hint ? label + ' · ' + hint : undefined}>{label}</span>
}
export function Status({ status, label }: { status: string; label?: string }) {
  const tone = ['ready', 'reused', 'saved', 'completed', 'passed'].includes(status)
    ? 'success'
    : ['failed', 'blocked'].includes(status)
      ? 'error'
      : ['stale', 'warning', 'attention'].includes(status)
        ? 'warning'
        : ['queued', 'analyzing', 'checking', 'running', 'processing'].includes(status)
          ? 'active'
          : 'neutral'
  const text = label ?? assetLabels[status as AssetStatus] ?? itemLabels[status as BatchItemState] ?? status
  return <StatusIndicator tone={tone} label={text} />
}
export function ServiceMark({ name, large = false }: { name: string; large?: boolean }) {
  const Icon = name.includes('gateway')
    ? GitBranch
    : name.includes('delivery')
      ? Box
      : name.includes('proxy')
        ? Layers2
        : name.includes('iam')
          ? LockKeyhole
          : Boxes
  return (
    <span className={'pf-service-mark' + (large ? ' large' : '')}>
      <Icon size={large ? 21 : 16} strokeWidth={1.7} />
    </span>
  )
}
export function SearchBox({
  value,
  setValue,
  placeholder,
}: {
  value: string
  setValue: (v: string) => void
  placeholder: string
}) {
  return (
    <label className="pf-search">
      <Search size={15} />
      <input
        aria-label={placeholder}
        placeholder={placeholder}
        value={value}
        onChange={(e) => setValue(e.target.value)}
      />
      {value && (
        <button type="button" title="清除搜索" onClick={() => setValue('')}>
          <X size={13} />
        </button>
      )}
    </label>
  )
}
export function Select({
  value,
  onChange,
  options,
  renderOption = (_key, name) => name,
  label,
}: {
  value: string
  onChange: (v: string) => void
  options: [string, string][]
  renderOption?: (key: string, name: string) => ReactNode
  label: string
}) {
  const [open, setOpen] = useState(false)
  const menuId = useId()
  const trigger = useRef<HTMLButtonElement>(null)
  const menu = useRef<HTMLDivElement>(null)
  const current = options.find(([key]) => key === value) ?? options[0]
  useEffect(() => {
    if (open) menu.current?.querySelector<HTMLButtonElement>('[aria-checked="true"]')?.focus()
  }, [open])

  function close() {
    setOpen(false)
    trigger.current?.focus()
  }

  return (
    <div className="pf-select" onBlur={event => {
      if (!event.currentTarget.contains(event.relatedTarget)) setOpen(false)
    }} onKeyDown={event => {
      if (event.key === 'Escape' && open) {
        event.preventDefault()
        close()
      }
    }}>
      <button type="button" className="pf-select-trigger" ref={trigger}
        aria-label={label + '：' + current?.[1]} aria-haspopup="menu" aria-expanded={open}
        aria-controls={open ? menuId : undefined} onClick={() => setOpen(previous => !previous)}
        onKeyDown={event => {
          if (event.key === 'ArrowDown' && !open) {
            event.preventDefault()
            setOpen(true)
          }
        }}>
        {current && renderOption(...current)} <ChevronDown size={13} aria-hidden="true" />
      </button>
      {open && <div id={menuId} ref={menu} className="pf-select-menu" role="menu" aria-label={label}
        onKeyDown={event => {
          if (event.key !== 'ArrowDown' && event.key !== 'ArrowUp') return
          const buttons = Array.from(event.currentTarget.querySelectorAll('button'))
          const index = buttons.findIndex(button => button === document.activeElement)
          const offset = event.key === 'ArrowDown' ? 1 : -1
          event.preventDefault()
          buttons[(index + offset + buttons.length) % buttons.length]?.focus()
        }}>
        {options.map(([key, name]) => (
          <button type="button" role="menuitemradio" aria-checked={key === current?.[0]}
            key={key} onClick={() => { onChange(key); close() }}>
            {renderOption(key, name)}{key === current?.[0] && <Check size={13} aria-hidden="true" />}
          </button>
        ))}
      </div>}
    </div>
  )
}
export function Empty({ title, detail, children }: { title: string; detail?: string; children?: ReactNode }) {
  return (
    <div className="pf-empty">
      <Search size={23} />
      <strong>{title}</strong>
      {detail && <p>{detail}</p>}
      {children}
    </div>
  )
}
export function Stepper({ items, current }: { items: string[]; current: number }) {
  return (
    <ol className="pf-stepper">
      {items.map((s, i) => (
        <li key={s} className={i === current ? 'current' : i < current ? 'done' : ''}>
          <span>{i < current ? <Check size={11} /> : i + 1}</span>
          {s}
          {i < items.length - 1 && <ChevronRight size={11} />}
        </li>
      ))}
    </ol>
  )
}
export function RawFile({ name, body }: { name: string; body: string }) {
  const [open, setOpen] = useState(false)
  return (
    <div className="pf-file">
      <button aria-expanded={open} onClick={() => setOpen(!open)}>
        <FileCode2 size={15} />
        <span>{name}</span>
        <ChevronDown size={14} className={open ? 'flipped' : ''} />
      </button>
      {open && (
        <pre>
          <code>
            {body.split('\n').map((line, i) => (
              <span key={i}>
                <i>{i + 1}</i>
                {line || ' '}
              </span>
            ))}
          </code>
        </pre>
      )}
    </div>
  )
}
export function CheckLine({
  label,
  detail,
  state = 'passed',
}: {
  label: string
  detail?: string
  state?: string
}) {
  return (
    <div className={'pf-checkline ' + state}>
      <div>
        <Status status={state} label={label} />
        {detail && <p>{detail}</p>}
      </div>
    </div>
  )
}
export async function copyValue(value: string, notify: Notify, label: string | null = '已复制 Agent 使用指令') {
  if (navigator.clipboard?.writeText) {
    try {
      await navigator.clipboard.writeText(value)
      if (label) notify(label)
      return true
    } catch {
      /* Fall back to user-initiated selection copying. */
    }
  }
  const previous = document.activeElement as HTMLElement | null
  const input = document.createElement('textarea')
  input.value = value
  input.style.position = 'fixed'
  input.style.opacity = '0'
  const host = previous?.closest('dialog[open]') ?? document.body
  host.appendChild(input)
  try {
    input.select()
    const copied = document.execCommand('copy')
    if (!copied) notify('复制未完成，请选中文本后复制。')
    else if (label) notify(label)
    return copied
  } catch {
    notify('复制未完成，请选中文本后复制。')
    return false
  } finally {
    input.remove()
    previous?.focus()
  }
}
