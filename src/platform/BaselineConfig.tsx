import { useState } from 'react'
import { createPortal } from 'react-dom'
import type { AssetVersion } from '../types'
import { baselineResources } from './baselineData'
import { FilePreviewDialog } from './FileConfigViewer'
import { SearchBox, Select } from './ui'

export function BaselineConfig({ snapshot, toolsHost }: { snapshot: AssetVersion; toolsHost: HTMLDivElement | null }) {
  const [search, setSearch] = useState('')
  const [type, setType] = useState('all')
  const [selected, setSelected] = useState('')
  const rows = baselineResources(snapshot)
  const types = [...new Set(rows.map(row => row.kind))]
  const query = search.trim().toLowerCase()
  const matching = rows.filter(row => (type === 'all' || row.kind === type) &&
    (row.name + ' ' + row.kind).toLowerCase().includes(query))
  const resource = rows.find(row => row.name === selected)
  if (!rows.length) return <p className="pf-help">暂无资源</p>
  return <>
    {toolsHost && createPortal(<>
      <SearchBox value={search} setValue={setSearch} placeholder="搜索资源名称或类型" />
      {types.length > 1 && <Select label="类型筛选" value={type} onChange={setType}
        options={[['all', '全部类型'], ...types.map(kind => [kind, kind] as [string, string])]} />}
    </>, toolsHost)}
    <div className="bd-table-wrap">
      <table className="pf-table" aria-label="资源">
        <thead><tr><th scope="col">资源名称</th><th scope="col">类型</th></tr></thead>
        <tbody>{matching.map(row => <tr key={row.name} onClick={() => setSelected(row.name)}>
          <td><button type="button" className="bd-row-link" aria-haspopup="dialog">{row.name}</button></td><td>{row.kind}</td>
        </tr>)}</tbody>
      </table>
      {!matching.length && <p className="pf-help">无匹配结果</p>}
    </div>
    {resource && <FilePreviewDialog title={resource.name} close={() => setSelected('')}
      file={{ id: resource.name, name: '资源配置', raw: resource.raw, language: 'json' }} />}
  </>
}
