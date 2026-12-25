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
    <table className="pf-table pf-assets-table pf-with-stars">
      <thead>
        <tr>
          <th>PSM</th>
          <th>环境版本</th>
          <th>状态</th>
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
            <td className="pf-date-cell">{updatedLabel(row.updatedAtMs)}</td>
          </tr>
        ))}
      </tbody>
    </table>
  )
}
export function TemplateTable({ rows, open }: { rows: Template[]; open: (id: string) => void }) {
  return (
    <table className="pf-table pf-with-stars env-groups">
      <thead>
        <tr>
          <th>环境名称</th>
          <th>PSM 数量</th>
          <th>环境版本</th>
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
              <span title={members(t).join('、')}>{members(t).length}</span>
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
