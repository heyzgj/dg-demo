import { useEffect, useState, type ReactNode } from 'react'
import { Check, Copy } from 'lucide-react'
import { copyValue, type Notify } from './ui'
import './copyAction.css'

type Props = {
  value: string
  className: string
  label: string
  caption?: string
  children?: ReactNode
  title?: string
  iconSize?: number
  successMessage?: string
  notify?: Notify
}

export function CopyAction({ value, className, label, caption, children, title, iconSize = 14, notify, successMessage }: Props) {
  const [receipt, setReceipt] = useState<{ value: string } | null>(null)
  const [error, setError] = useState('')
  const copied = receipt?.value === value
  useEffect(() => {
    if (!receipt) return
    const timer = window.setTimeout(() => setReceipt(null), 1600)
    return () => window.clearTimeout(timer)
  }, [receipt])

  async function copy() {
    setError('')
    const ok = await copyValue(value, notify ?? setError, null)
    if (ok && successMessage && notify) notify(successMessage)
    else setReceipt(ok ? { value } : null)
  }

  const Icon = copied ? Check : Copy
  return <>
    <button type="button" className={className} aria-label={label} title={title} onClick={copy}>
      {children}<Icon size={iconSize} aria-hidden="true" />{caption}
      <span className="bd-copy-status" role="status">{copied ? '已复制' : ''}</span>
    </button>
    {error && <span className="bd-copy-error" role="status">{error}</span>}
  </>
}
