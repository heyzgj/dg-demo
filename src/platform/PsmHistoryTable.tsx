import { useEffect, useId, useRef, useState } from 'react'
import { Info } from 'lucide-react'
import { CopyAction } from './CopyAction'
import type { Notify } from './ui'
import { Creator } from '../Avatar'
import { ProductStatus } from './ProductStatus'
import { analysisStatus, analysisStatusLabels, type AnalysisHistoryEntry, type AnalysisStatusKind } from './psmAnalysis'
import { shortInstanceTime } from './instanceRecords'

export function AnalysisStatus({ value }: { value: AnalysisStatusKind }) {
  return <ProductStatus value={value} label={analysisStatusLabels[value]} />
}

function ErrorStatusCell({ message, notify }: { message: string; notify: Notify }) {
  const id = useId()
  const anchor = '--psm-error-' + id.replace(/[^a-zA-Z0-9_-]/g, '')
  const [open, setOpen] = useState(false)
  return (
    <td style={{ anchorName: anchor }}>
      <button type="button" className="psm-error-trigger" popoverTarget={id}
        aria-haspopup="dialog" aria-controls={id} aria-expanded={open}>
        <span>失败</span><Info size={12} aria-hidden="true" />
      </button>
      <div id={id} popover="auto" role="dialog" aria-labelledby={id + '-title'}
        className="psm-error-popover" style={{ positionAnchor: anchor }}
        onBeforeToggle={event => setOpen(event.newState === 'open')}>
        {open && <>
          <header>
            <strong id={id + '-title'}>报错信息</strong>
            <CopyAction className="pf-icon" label="复制报错信息" value={message} notify={notify} />
          </header>
          <pre tabIndex={0}>{message}</pre>
        </>}
      </div>
    </td>
  )
}

export function PsmHistoryTable({ rows, notify, recordId }: { rows: AnalysisHistoryEntry[]; notify: Notify; recordId?: string }) {
  const target = useRef<HTMLTableRowElement>(null)
  useEffect(() => {
    const row = target.current
    if (!row) return
    const frame = requestAnimationFrame(() => row.scrollIntoView({ block: 'nearest', inline: 'nearest' }))
    return () => cancelAnimationFrame(frame)
  }, [recordId])
  if (!rows.length) return <p className="pf-help">暂无分析记录</p>
  return (
    <div className="bd-table-wrap psm-history-table"><table className="pf-table">
      <thead><tr><th>任务 ID</th><th>发起时间</th><th>分析版本</th><th>创建者</th><th>触发类型</th><th>状态</th><th>耗时</th><th>操作</th></tr></thead>
      <tbody>{rows.map(row => <tr key={row.id} ref={row.id === recordId ? target : null}
        aria-current={row.id === recordId ? 'true' : undefined}>
        <td><code title={row.taskId}>{row.taskId || '—'}</code></td>
        <td>{row.startedAt ? shortInstanceTime(row.startedAt) : '—'}</td>
        <td>{row.analysisVersion || '—'}</td>
        <td><Creator user={row.creator} /></td>
        <td>{row.trigger === 'scan' ? '自动触发' : row.trigger === 'maintainer' ? '手动触发' : '—'}</td>
        {row.status === 'failed' && row.error?.trim()
          ? <ErrorStatusCell message={row.error} notify={notify} />
          : <td><AnalysisStatus value={analysisStatus(row.status)} /></td>}
        <td>{row.elapsedMinutes == null ? '—' : row.elapsedMinutes + ' 分钟'}</td>
        <td>{row.taskUrl
          ? <a className="bd-link" href={row.taskUrl} target="_blank" rel="noopener noreferrer">详情</a>
          : <button type="button" className="bd-link" onClick={() => notify('已模拟查看分析详情 · ' + (row.taskId || row.id))}>详情</button>}</td>
      </tr>)}</tbody>
    </table></div>
  )
}
