import { useMemo, useState } from 'react'
import { ChevronDown, ChevronRight, FileText } from 'lucide-react'
import type { EnvFile } from '../environment'
import { environmentMap, groupedNodes, treatment, type MapItem, type MapNode } from './environmentMap'
import { Select, StatusIndicator, type StatusTone } from './ui'
import './environmentOverview.css'

type Props = {
  psms: string[]
  files: EnvFile[]
  onFile: (path: string) => void
}

const scopeOf = (item: MapItem) => item.psm + '/' + item.cluster
const basename = (path: string) => path.split('/').at(-1)
const folder = (path: string) => path.slice(0, path.lastIndexOf('/'))
const routeOrder = ['local', 'mock', 'passthrough', 'reject', 'other', 'fallback'] as const
const tones: Record<string, StatusTone> = { Mock: 'active', 透传: 'success', 拒绝: 'error' }

// A component with initial data opens that data. The declaration itself is the
// source only for a component with no data reference, never for a missing file.
function sourcePaths(node: MapNode) {
  const refs = node.items.flatMap((item) => (item.source?.length ? item.source : [item.file]))
  return [...new Set(refs.filter(Boolean))]
}

function Summary({ item, count }: { item: MapItem; count: number }) {
  const { name, section, type, description } = item
  if (section === 'service')
    return (
      <>
        <b>{name}</b>
        {description && <small>{description}</small>}
        {item.cluster !== 'default' && <small>{item.cluster}</small>}
      </>
    )
  if (section === 'component')
    return (
      <>
        <span className="eo-type">{type}</span>
        <b>{name}</b>
        <small>
          {count > 1
            ? count + ' 个来源'
            : description || (item.source?.length ? basename(item.source[0]) : '—')}
        </small>
      </>
    )
  const fallback = section === 'fallback'
  const action = fallback ? description : treatment[section]
  return (
    <>
      <StatusIndicator label={action} tone={tones[action] ?? 'neutral'} />
      <span className="eo-target">
        <b>{name}</b>
        <small>
          {type} · {fallback ? '未命中规则时' : description}
        </small>
      </span>
      {count > 1 && <small>{count} 个来源</small>}
    </>
  )
}

function Entry({ node, paths, onFile }: { node: MapNode; paths: Set<string>; onFile: Props['onFile'] }) {
  const [open, setOpen] = useState(false)
  const sources = sourcePaths(node)
  const item = node.items[0]
  const summary = <Summary item={item} count={sources.length} />
  if (sources.length <= 1) {
    const file = sources[0]
    if (!paths.has(file))
      return (
        <div className="eo-row">
          {summary}
          <small>文件不可用</small>
        </div>
      )
    return (
      <button type="button" className="eo-row" title={file} onClick={() => onFile(file)}>
        {summary}
        <ChevronRight size={14} aria-hidden />
      </button>
    )
  }
  const sameFolder = sources.every((path) => folder(path) === folder(sources[0]))
  return (
    <>
      <button type="button" className="eo-row" aria-expanded={open} onClick={() => setOpen(!open)}>
        {summary}
        <ChevronDown size={14} aria-hidden />
      </button>
      {open && (
        <div className="eo-files" role="group" aria-label={item.name + ' 的配置来源'}>
          {sources.map((path) =>
            paths.has(path) ? (
              <button key={path} type="button" title={path} onClick={() => onFile(path)}>
                <FileText size={14} aria-hidden />
                {sameFolder ? basename(path) : path}
              </button>
            ) : (
              <span key={path}>{basename(path)}（文件不可用）</span>
            ),
          )}
        </div>
      )}
    </>
  )
}

export function EnvironmentOverview({ psms, files, onFile }: Props) {
  const [filter, setFilter] = useState('')
  const items = useMemo(() => environmentMap(psms, files), [psms, files])
  const paths = new Set(files.map((file) => file.path))
  const services = items.filter((item) => item.section === 'service')
  if (!services.length || !files.length) return <p className="pf-help">暂无环境配置</p>
  const clusters = psms.length === 1
  const scope = services.some((item) => scopeOf(item) === filter)
    ? filter
    : clusters
      ? scopeOf(services[0])
      : ''
  const nodes = groupedNodes(scope ? items.filter((item) => scopeOf(item) === scope) : items)
  const bySection = (section: MapItem['section']) => nodes.filter((node) => node.items[0].section === section)
  const render = (title: string, rows: MapNode[], empty?: string) => (
    <section aria-label={title}>
      <h3>
        {title}
        <span>{rows.length}</span>
      </h3>
      {rows.length ? (
        <ul>
          {rows.map((node) => (
            <li key={node.key}>
              <Entry node={node} paths={paths} onFile={onFile} />
            </li>
          ))}
        </ul>
      ) : (
        <p className="pf-help">{empty}</p>
      )}
    </section>
  )

  return (
    <div className="eo">
      {services.length > 1 && (
        <div className="eo-filter">
          {clusters && <span>集群</span>}
          <Select
            label={clusters ? '选择集群' : '按服务查看'}
            value={scope}
            onChange={setFilter}
            options={[
              ...(clusters ? [] : [['', '全部服务'] as [string, string]]),
              ...services.map((item): [string, string] => [
                scopeOf(item),
                clusters ? item.cluster : item.psm + (item.cluster !== 'default' ? ' / ' + item.cluster : ''),
              ]),
            ]}
          />
        </div>
      )}
      <div className="eo-layout" key={scope}>
        <div>
          {render('TCE 服务', bySection('service'))}
          {render('组件与初始数据', bySection('component'), '暂无组件')}
        </div>
        {render('流量规则', routeOrder.flatMap(bySection), '暂无流量规则')}
      </div>
    </div>
  )
}
