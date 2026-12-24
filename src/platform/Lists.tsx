import { FavoriteButton } from './AssetFavorites'
import { Creator } from '../Avatar'
import type { Template } from '../types'
import { updatedLabel } from './catalog'
import type { AssetDirectoryRow } from './catalog'
import { AnalysisStatus } from './PsmHistoryTable'

export function AssetTable({
  rows,
  open,
}: {
  rows: AssetDirectoryRow[]
  open: (row: AssetDirectoryRow) => void
}) {
  return (
    <table className="pf-table pf-assets-table pf-with-stars">
      <thead><tr><th>PSM</th><th>最近分析状态</th><th>更新时间</th></tr></thead>
      <tbody>{rows.map(row => (
        <tr key={row.item.psm}>
          <td>
            <div className="pf-starred-name">
              <FavoriteButton id={row.item.psm} />
              <button className="pf-entity" onClick={() => open(row)}><strong>{row.item.psm}</strong></button>
            </div>
          </td>
          <td><AnalysisStatus value={row.analysisStatus} /></td>
          <td className="pf-date-cell">{updatedLabel(row.updatedAtMs)}</td>
        </tr>
      ))}
      </tbody>
    </table>
  )
}
export function TemplateTable({ rows, open }: { rows: Template[]; open: (id: string) => void }) {
  return (
    <table className="pf-table pf-with-stars">
      <thead>
        <tr>
          <th>模板名称</th>
          <th>创建者</th>
          <th>更新时间</th>
        </tr>
      </thead>
      <tbody>
        {rows.map(t => (
          <tr key={t.id}>
            <td>
              <div className="pf-starred-name">
                <FavoriteButton id={t.id} name={t.name} />
                <button className="pf-entity" onClick={() => open(t.id)}><strong>{t.name}</strong></button>
              </div>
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
