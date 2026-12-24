import { useLayoutEffect, useRef, useState } from 'react'
import { PlatformDialog } from './PlatformDialog'
import { CopyAction } from './CopyAction'
import { SourceCode, type SourceReferences } from '../SourceCode'
import './fileConfigViewer.css'

export type ConfigFile = {
  id: string
  name: string
  path?: string
  raw?: string
  language?: string
}

export function FileConfigViewer({ files, empty, listSingle = false, copyable = true }: {
  files: ConfigFile[]
  empty: string
  listSingle?: boolean
  copyable?: boolean
}) {
  const [selection, setSelection] = useState('')
  const file = files.find(f => f.id === selection) ?? files[0]
  if (!file) return <p className="pf-help">{empty}</p>
  const showList = listSingle || files.length > 1
  return <div className={'pf-file-viewer' + (showList ? '' : ' single')}>
    {showList && <nav aria-label="选择配置项" className="pf-file-list">
      {files.map(item => <button type="button" key={item.id}
        aria-current={item.id === file.id ? 'true' : undefined}
        title={item.path ?? item.name} onClick={() => setSelection(item.id)}>
        {item.name}
      </button>)}
    </nav>}
    <FileReader file={file} copyable={copyable} />
  </div>
}

export function FileReader({ file, copyable = true, references, onOpen, onHandoff }: SourceReferences & {
  file: ConfigFile
  onHandoff?: () => void
  copyable?: boolean
}) {
  const raw = file.raw || undefined
  const ext = (file.path ?? file.name).split('.').at(-1)?.toLowerCase()
  const language = file.language?.toUpperCase() ?? (ext === 'yml' ? 'YAML' : ext?.toUpperCase() ?? '文本')
  const viewport = useRef<HTMLDivElement>(null)
  const positions = useRef(new Map<string, ScrollToOptions>())
  const rememberPosition = references !== undefined
  useLayoutEffect(() => {
    const saved = positions.current.get(file.id)
    if (rememberPosition && saved) viewport.current?.scrollTo(saved)
  }, [file.id, rememberPosition])

  return <section className="pf-file-reader" aria-label="配置原文">
    <header>
      <code title={file.path}>{file.name}</code>
      {onHandoff && raw !== undefined && (
        <button type="button" className="pf-text-btn pf-file-agent" onClick={onHandoff}>交给 Agent</button>
      )}
      {copyable && raw !== undefined && <CopyAction key={file.id} className="pf-text-btn" label="复制原文" caption="复制" value={raw} iconSize={13} />}
    </header>
    {raw === undefined ? <p className="pf-help">未取得配置原文</p> :
      <div className="pf-source-scroll" key={file.id} tabIndex={0} aria-label={file.name}
        ref={viewport} onScroll={rememberPosition ? ({ currentTarget }) => {
          positions.current.set(file.id, { top: currentTarget.scrollTop, left: currentTarget.scrollLeft })
        } : undefined}>
        <SourceCode body={raw} type={language} references={references} onOpen={onOpen} />
      </div>}
  </section>
}

export function FilePreviewDialog({ title, subtitle, file, wide, close }: {
  title: string
  subtitle?: string
  wide?: boolean
  file: ConfigFile
  close: () => void
}) {
  return (
    <PlatformDialog variant="reader" title={title} subtitle={subtitle}
      className="pf-file-preview" wide={wide} close={close}>
      <FileConfigViewer files={[file]} empty="未取得配置原文" />
    </PlatformDialog>
  )
}
