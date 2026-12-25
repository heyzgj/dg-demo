import { useState } from 'react'
import { ChevronUp } from 'lucide-react'
import { StatusIndicator } from './ui'
import { envStatus, members, singleFilter, type EnvObject } from '../environment'
import { FavoriteButton } from './AssetFavorites'
import { Creator } from '../Avatar'
import type { Template } from '../types'
import { updatedLabel } from './catalog'
import type { AssetDirectoryRow } from './catalog'
import type { AnalysisStatusKind } from './psmAnalysis'

export function EnvironmentStatus({ obj, analysis }: { obj: EnvObject; analysis?: AnalysisStatusKind }) {
  const status = 'psm' in obj && analysis ? singleFilter(obj, analysis) : envStatus(obj)
  if (status === 'unknown') return <>—</>
  if (status === 'failed')
    return <StatusIndicator tone="error" label={obj.environment?.version ? '更新失败' : '分析失败'} />
  if (status === 'running' || status === 'updating')
    return <StatusIndicator tone="active" label={status === 'running' ? '分析中' : '更新中'} />
  return <StatusIndicator tone="success" label="可用" />
}

export function AssetTable({
  rows,
  open,
}: {
  rows: AssetDirectoryRow[]
  open: (row: AssetDirectoryRow) => void
}) {
  return (
    <table className="pf-table env-defaults-table pf-with-stars" aria-label="默认配置">
      <thead>
        <tr>
          <th>PSM</th>
          <th>配置版本</th>
          <th>状态</th>
          <th>创建者</th>
          <th>更新时间</th>
        </tr>
      </thead>
      <tbody>
        {rows.map((row) => (
          <tr key={row.item.psm}>
            <td>
              <div className="pf-starred-name">
                <FavoriteButton id={row.item.psm} />
                <button className="pf-entity" onClick={() => open(row)}>
                  <strong>{row.item.psm}</strong>
                </button>
              </div>
            </td>
            <td>
              {row.item.environment?.version
                ? 'v' + row.item.environment.version
                : row.item.version && row.item.version !== '—'
                  ? 'v1'
                  : '—'}
            </td>
            <td>
              <EnvironmentStatus obj={row.item} analysis={row.analysisStatus} />
            </td>
            <td><Creator user={row.item.createdBy} /></td>
            <td className="pf-date-cell">{updatedLabel(row.updatedAtMs)}</td>
          </tr>
        ))}
      </tbody>
    </table>
  )
}
export function ServiceNames({ psms, query, preferred }: {
  psms: string[]
  query: string
  preferred?: Set<string>
}) {
  const [expanded, setExpanded] = useState(false)
  if (!psms.length) return <>—</>
  const match = query ? psms.find(psm => psm.toLowerCase().includes(query)) : undefined
  const first = match ?? psms.find(psm => preferred?.has(psm)) ?? psms[0]
  return (
    <div className="env-psms" title={psms.join('、')}>
      <span>{expanded ? psms.join('、') : first}</span>
      {psms.length > 1 && (
        <button type="button" aria-expanded={expanded}
          aria-label={expanded ? '收起服务' : '查看全部 ' + psms.length + ' 个服务'}
          onClick={() => setExpanded(!expanded)}>
          {expanded ? <ChevronUp size={13} /> : '+' + (psms.length - 1)}
        </button>
      )}
    </div>
  )
}

export function TemplateTable({ rows, open, query }: { rows: Template[]; open: (id: string) => void; query: string }) {
  return (
    <table className="pf-table pf-with-stars env-business-table" aria-label="业务环境">
      <thead>
        <tr>
          <th>环境名称</th>
          <th>包含服务</th>
          <th>配置版本</th>
          <th>状态</th>
          <th>创建者</th>
          <th>更新时间</th>
        </tr>
      </thead>
      <tbody>
        {rows.map((t) => (
          <tr key={t.id}>
            <td>
              <div className="pf-starred-name">
                <FavoriteButton id={t.id} name={t.name} />
                <div className="env-group-name">
                  <button className="pf-entity" onClick={() => open(t.id)}>
                    <strong>{t.name}</strong>
                  </button>
                  <small title={t.definition?.description || t.id}>{t.definition?.description || t.id}</small>
                </div>
              </div>
            </td>
            <td>
              <ServiceNames psms={members(t)} query={query} />
            </td>
            <td>{t.environment?.version === 0 ? '—' : 'v' + (t.environment?.version ?? 1)}</td>
            <td>
              <EnvironmentStatus obj={t} />
            </td>
            <td>
              <Creator user={t.owner} />
            </td>
            <td className="pf-date-cell">{updatedLabel(t)}</td>
          </tr>
        ))}
      </tbody>
    </table>
  )
}
