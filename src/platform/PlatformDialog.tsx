import { useId, useLayoutEffect, useRef, type MouseEvent, type ReactNode } from 'react'
import { X } from 'lucide-react'
import './platformDialog.css'

type Props = {
  title: string
  className: string
  variant?: 'form' | 'reader'
  subtitle?: string
  wide?: boolean
  close: () => void
  children: ReactNode
  actions?: ReactNode
}

function outsidePanel(event: MouseEvent<HTMLDialogElement>) {
  if (event.target !== event.currentTarget) return false
  const { top, left, bottom, right } = event.currentTarget.getBoundingClientRect()
  return event.clientX < left || event.clientX > right || event.clientY < top || event.clientY > bottom
}

export function PlatformDialog({
  title,
  className,
  close,
  children,
  actions,
  variant = 'form',
  subtitle,
  wide,
}: Props) {
  const titleId = useId()
  const startedOutside = useRef(false)
  const ref = useRef<HTMLDialogElement>(null)
  useLayoutEffect(() => {
    const panel = ref.current!
    const opener = document.activeElement as HTMLElement | null
    panel.showModal()
    const focus =
      panel.querySelector<HTMLElement>('[data-initial-focus]') ??
      panel.querySelector<HTMLElement>('input:not(:disabled), textarea')
    focus?.focus({ preventScroll: true })
    return () => {
      panel.close()
      if (opener?.isConnected) opener.focus({ preventScroll: true })
    }
  }, [])
  return (
    <dialog
      ref={ref}
      className={'pf-dialog ' + className}
      data-variant={variant}
      data-wide={wide || undefined}
      aria-describedby={subtitle ? titleId + '-context' : undefined}
      aria-labelledby={titleId}
      onCancel={(e) => {
        e.preventDefault()
        close()
      }}
      onPointerDown={(e) => {
        startedOutside.current = outsidePanel(e)
      }}
      onClick={(e) => {
        // A drag out of the panel, or a field shrinking on blur, isn't a backdrop click.
        if (startedOutside.current && outsidePanel(e)) close()
        startedOutside.current = false
      }}
    >
      <header className="pf-dialog-head">
        <div className="pf-dialog-heading">
          <h2 id={titleId} tabIndex={-1} data-initial-focus={variant === 'reader' || undefined}>
            {title}
          </h2>
          {subtitle && <span id={titleId + '-context'}>{subtitle}</span>}
        </div>
        <button
          type="button"
          className="pf-dialog-close"
          aria-label={variant === 'reader' ? '关闭详情' : '关闭'}
          onClick={close}
        >
          <X size={17} />
        </button>
      </header>
      <div className="pf-dialog-body">{children}</div>
      {actions && <footer className="pf-dialog-foot">{actions}</footer>}
    </dialog>
  )
}
