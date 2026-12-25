import { useLayoutEffect, useMemo, useRef, useState } from 'react'
import { ChevronDown, ChevronRight, FileCode2, FileJson, Folder } from 'lucide-react'
import { SourceCode } from '../SourceCode'
import type { DemoState } from '../types'
import { instanceSnapshot, type SnapshotSection } from './instanceSnapshot'
import { displayInstanceTime, shortInstanceTime } from './instanceRecords'
import type { RuntimeInstance } from './runtimeTypes'
import { CopyAction } from './CopyAction'
import { FileReader } from './FileConfigViewer'
import './psmConfigDialog.css'
import './environmentDocument.css'

type Props = {
  state: DemoState
  model: RuntimeInstance
  section: SnapshotSection
  onRetry: () => void
}

function emptyMessage(model: RuntimeInstance) {
  switch (model.status) {
    case 'finished': return '实例已结束，暂无配置快照'
    case 'paused': return '实例已暂停，暂无配置快照'
    case 'failed': return '实例异常，暂无配置快照'
    default: return model.historical ? '该历史实例暂无配置快照' : '暂无配置快照'
  }
}

export function EnvironmentDocument({ state, model, section, onRetry }: Props) {
  const snapshot = useMemo(() => instanceSnapshot(state, model), [state, model])
  if (!snapshot) return <p className="pf-help">当前账号无权查看配置快照。</p>
  // The reader only consumes stored records. These errors describe malformed
  // materials in readTaskRuntime, independent of the live traffic endpoint.
  const failed = Object.values(model.errors ?? {}).some(Boolean)
  return <>
    {failed && <p className="ins-query-error" role="status">
      {snapshot.text ? '部分配置加载失败' : '配置快照加载失败'}
      <button type="button" className="bd-link" onClick={onRetry}>重试</button>
    </p>}
    {snapshot.text
      ? <SnapshotReader key={model.id + section} {...snapshot} section={section} snapshotAt={model.snapshotAt} />
      : !failed && <p role="status" className="pf-help env-empty">{emptyMessage(model)}</p>}
  </>
}

type ReaderProps = NonNullable<ReturnType<typeof instanceSnapshot>> & {
  section: SnapshotSection
  snapshotAt?: string
}

function SnapshotReader({ markers, text, section, snapshotAt }: ReaderProps) {
  const pane = useRef<HTMLDivElement>(null)
  const [selected, select] = useState<string>()
  const [closed, setClosed] = useState<Partial<Record<SnapshotSection, boolean>>>({})
  const [active, setActive] = useState(section)
  const current = Math.max(0, markers.findIndex(m => m.key === active))
  const file = markers.flatMap(m => m.files).find(f => f.id === selected)

  function top(index: number) {
    const rows = pane.current?.querySelector('code')?.children
    return index === 0 || !markers[index] ? 0 : (rows?.[markers[index].line] as HTMLElement | undefined)?.offsetTop ?? 0
  }
  function visit(index: number) {
    select(undefined)
    setActive(markers[index].key)
    pane.current?.scrollTo({ top: top(index), left: 0 })
  }
  // The summary remounts when returning from a single file.
  useLayoutEffect(() => {
    if (!file) {
      pane.current?.scrollTo({ top: top(current), left: 0 })
      pane.current?.closest('.pf-file-viewer')?.querySelector('.env-group-head [aria-current]')
        ?.scrollIntoView({ block: 'nearest' })
    }
  }, [file?.id, section])
  function update() {
    const el = pane.current
    if (!el) return
    const max = el.scrollHeight - el.clientHeight
    if (markers[current] && Math.abs(el.scrollTop - Math.min(max, top(current))) < 1) return
    let index = 0
    for (let i = 1; i < markers.length; i++) {
      if (top(i) <= el.scrollTop + 1) index = i
    }
    setActive(markers[max > 0 && el.scrollTop >= max - 1 ? markers.length - 1 : index].key)
  }
  return <div className="env-doc config-browser">
    <div className="pf-file-viewer">
      <nav className="psm-directory" aria-label="快照目录">
        <h3>{snapshotAt
          ? <time dateTime={snapshotAt} title={displayInstanceTime(snapshotAt)}>最后留存 {shortInstanceTime(snapshotAt)}</time>
          : <>快照目录 <small>采集时间未记录</small></>}</h3>
        <div className="pf-file-list">
          {markers.map(({ key, label, files }, index) => {
            const expanded = !closed[key]
            const containsFile = files.some(f => f.id === file?.id)
            return <div key={key} className="env-group">
              <div className="env-group-head">
                <button type="button" onClick={() => visit(index)}
                  aria-current={!file && current === index ? 'location' : undefined}
                  data-selected={containsFile || undefined}>
                  {files.length ? <Folder size={15} aria-hidden /> : <FileCode2 size={15} aria-hidden />}
                  {label}
                </button>
                {files.length > 0 && <button type="button" aria-label={(expanded ? '收起' : '展开') + label}
                  aria-expanded={expanded} onClick={() => setClosed(prev => ({ ...prev, [key]: expanded }))}>
                  {expanded ? <ChevronDown size={14} aria-hidden /> : <ChevronRight size={14} aria-hidden />}
                </button>}
              </div>
              {expanded && files.length > 0 && <div className="psm-branch">
                {files.map(f => <button type="button" key={f.id}
                  aria-current={file?.id === f.id ? 'true' : undefined} title={f.id}
                  onClick={() => select(f.id)}>
                  {f.name.endsWith('.json') ? <FileJson size={14} aria-hidden /> : <FileCode2 size={14} aria-hidden />}
                  <span>{f.name}</span>
                </button>)}
              </div>}
            </div>
          })}
        </div>
      </nav>
      {file ? <FileReader file={{ ...file, path: file.id }} /> :
        <section className="pf-file-reader">
          <header>
            <code>instance-snapshot.yaml</code>
            <CopyAction className="pf-text-btn" label="复制全部配置" title="复制全部配置" caption="复制全部" value={text} iconSize={13} />
          </header>
          <div ref={pane} className="pf-source-scroll env-doc-scroll" tabIndex={0} role="region"
            aria-label="实例配置快照" onScroll={update}>
            <SourceCode type="YAML" body={text} />
          </div>
        </section>}
    </div>
  </div>
}
