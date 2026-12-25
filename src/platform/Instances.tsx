import { Creator } from '../Avatar'
import { ProductStatus, productStateLabels, type ProductState } from './ProductStatus'
import { bitsEntityHref } from '../bitsEntityLinks'
import { displayInstanceTime, shortInstanceTime } from './instanceRecords'
import type { RuntimeSummary } from './runtimeTypes'
import { ServiceNames } from './Lists'
import { Empty } from './ui'
import './instances.css'

const phases: ProductState[] = ['in-progress', 'ready', 'paused', 'finished', 'failed', 'unknown']
export const instanceFilters: [string, string][] = [
  ['all', '全部状态'],
  ...phases.map((phase): [string, string] => [phase, productStateLabels[phase]]),
]

export function usesDefaultConfig(source: RuntimeSummary['source']) {
  return !source.templateId && source.label === source.psms.join('、')
}

export function InstanceList({
  rows,
  filtered,
  query,
  preferred,
}: {
  rows: RuntimeSummary[]
  filtered: boolean
  query: string
  preferred?: Set<string>
}) {
  if (!rows.length) return <Empty title={filtered ? '没有匹配的实例' : '当前身份暂无实例记录'} />
  return (
    <table className="pf-table pf-instances-table" aria-label="实例列表">
      <thead>
        <tr>
          <th>实例 ID</th>
          <th>来源配置</th>
          <th>状态</th>
          <th>创建者</th>
          <th>创建时间</th>
        </tr>
      </thead>
      <tbody>
        {rows.map((row) => {
          const { id, status, owner, created, source } = row
          return (
            <tr key={id}>
              <td>
                <a className="pf-entity" href={bitsEntityHref('instances', id)}><strong>{id}</strong></a>
              </td>
              <td>
                {!usesDefaultConfig(source) ? (
                  <div className="env-source" title={[source.label, source.templateId].filter(Boolean).join(' · ')}>
                    <span>{source.label || source.templateId || '—'}</span>
                    {source.environmentVersion && <small>{source.environmentVersion}</small>}
                  </div>
                ) : (
                  <ServiceNames psms={source.psms} query={query} preferred={preferred} />
                )}
              </td>
              <td>
                <ProductStatus value={status} hint={row.stage} />
              </td>
              <td><Creator user={owner} /></td>
              <td className="pf-date-cell">
                {created ? (
                  <time dateTime={created} title={displayInstanceTime(created)}>
                    {shortInstanceTime(created)}
                  </time>
                ) : (
                  '—'
                )}
              </td>
            </tr>
          )
        })}
      </tbody>
    </table>
  )
}
