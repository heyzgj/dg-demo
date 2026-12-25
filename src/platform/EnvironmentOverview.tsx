import { useLayoutEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import { createPortal } from 'react-dom'
import {
  ArrowDownLeft,
  ArrowUpRight,
  Ban,
  Box,
  ChevronDown,
  Database,
  FileText,
  Globe,
  Layers3,
  Server,
  Settings2,
  Shield,
  Waypoints,
} from 'lucide-react'
import type { EnvFile } from '../environment'
import { environmentMap, groupedNodes, treatment, type MapItem, type MapNode } from './environmentMap'
import { Select } from './ui'
import './environmentOverview.css'

type Props = {
  psms: string[]
  files: EnvFile[]
  onFile: (path: string) => void
  toolbar?: HTMLElement | null
}

const scopeOf = (item: MapItem) => item.psm + '/' + item.cluster
const basename = (path: string) => path.split('/').at(-1)
const folder = (path: string) => path.slice(0, path.lastIndexOf('/'))

// Keep service names copyable, with natural line breaks between segments.
function displayName(name: string) {
  return name.length > 20
    ? name.split(/(?<=[._])/).flatMap((part, i) => (i ? [<wbr key={i} />, part] : [part]))
    : name
}

function sourcePaths(node: MapNode) {
  const refs = node.items.flatMap((item) => (item.source?.length ? item.source : [item.file]))
  return [...new Set(refs.filter(Boolean))]
}

type Side = 'input' | 'service' | 'policy'
type Vertex = {
  id: number
  side: Side
  node: MapNode
  owners: number[]
  sources: string[]
}
type Lane = { service: Vertex; input: Vertex[]; policy: Vertex[] }

// Each service owns its declared components and its traffic file. The links
// express configuration scope, not observed requests between deployed services.
function relationships(items: MapItem[], compact: boolean) {
  const endpoints = items.filter((item) => item.section === 'service')
  const index = new Map(endpoints.map((item, i) => [scopeOf(item), i]))
  const vertices: Vertex[] = []
  function add(node: MapNode, side: Side) {
    const owners = [
      ...new Set(node.items.map((item) => index.get(scopeOf(item))).filter((i) => i !== undefined)),
    ]
    const vertex = { id: vertices.length, side, node, owners, sources: sourcePaths(node) }
    vertices.push(vertex)
    return vertex
  }
  const lanes: Lane[] = endpoints.map((item) => ({
    service: add({ key: scopeOf(item), items: [item] }, 'service'),
    input: [],
    policy: [],
  }))
  // Only fold a host fallback if the same service, cluster and protocol already
  // have a wildcard covering it with the same action. Keep all exceptions.
  const defaults = items.filter((item) => item.section === 'fallback' && item.wildcard)
  const visible = items.filter((item) => {
    if (item.section === 'service') return false
    if (item.section !== 'fallback' || item.wildcard) return true
    return !defaults.some(
      (rule) =>
        scopeOf(rule) === scopeOf(item) &&
        rule.file === item.file &&
        rule.type === item.type &&
        rule.raw === item.raw,
    )
  })
  const order = (item: MapItem) => (item.section === 'fallback' ? 2 : item.ingress ? 0 : 1)
  // Without connecting lines, a shared rule must appear under each owner.
  const nodes = compact
    ? endpoints.flatMap((service) =>
        groupedNodes(visible.filter((item) => scopeOf(item) === scopeOf(service))),
      )
    : groupedNodes(visible)
  for (const node of nodes.sort((a, b) => order(a.items[0]) - order(b.items[0]))) {
    const item = node.items[0]
    // Show incoming routes on the left. Their actual target remains in the label.
    const side = item.section === 'component' || item.ingress ? 'input' : 'policy'
    const v = add(node, side)
    if (!v.owners.length) continue
    // Place shared resources near the middle of their related services.
    const lane = v.owners[Math.floor(v.owners.length / 2)]
    lanes[lane][side].push(v)
  }
  return { lanes, vertices }
}

function ComponentLabel({ item, count }: { item: MapItem; count: number }) {
  const type = item.type
  const Icon = type === 'TCC' ? Settings2 : /MQ$/.test(type) ? Layers3 : Database
  const seed = item.source?.length && type !== 'TCC' ? '初始数据 ' : ''
  const source =
    count > 1
      ? seed + count + ' 个来源'
      : item.description || (item.source?.length ? seed + basename(item.source[0]) : '')
  return (
    <>
      <span className="eo-icon" data-type={type}>
        <Icon size={17} aria-hidden />
      </span>
      <span className="eo-copy">
        <b>{displayName(item.name)}</b>
        <small>{source ? type + ' · ' + source : type}</small>
      </span>
    </>
  )
}

function PolicyLabel({ item, count }: { item: MapItem; count: number }) {
  if (item.section === 'service' || item.section === 'component') return null
  const fallback = item.section === 'fallback'
  const label = fallback
    ? item.description
    : item.ingress
      ? '入站'
      : treatment[item.section as keyof typeof treatment]
  const title = fallback && item.wildcard ? '所有目标的默认规则' : item.name
  const request = fallback
    ? '未命中规则时'
    : item.ingress
      ? item.description.split(' → ')[0]
      : item.description
  const Icon = fallback
    ? Shield
    : item.ingress
      ? ArrowDownLeft
      : item.section === 'passthrough'
        ? ArrowUpRight
        : item.section === 'reject'
          ? Ban
          : item.section === 'mock'
            ? Layers3
            : Globe
  return (
    <>
      <span className="eo-copy">
        <b>{displayName(title)}</b>
        <small>
          {item.type}
          {request && ' · ' + request}
          {item.ingress && item.destination && ' → ' + item.destination}
          {item.status && ' · ' + item.status}
          {count > 1 && ' · ' + count + ' 个来源'}
        </small>
      </span>
      <span className="eo-policy" data-action={fallback ? 'fallback' : item.section}>
        <Icon size={13} aria-hidden />
        {label}
      </span>
    </>
  )
}

function Node({
  vertex,
  paths,
  onFile,
  hot,
  focus,
  owners,
}: {
  vertex: Vertex
  paths: Set<string>
  onFile: Props['onFile']
  hot: boolean
  focus: (id: number | null) => void
  owners: string[]
}) {
  const [open, setOpen] = useState(false)
  const { node, side, id, sources } = vertex
  const item = node.items[0]
  const multi = sources.length > 1
  const available = multi || paths.has(sources[0])
  const label =
    side === 'service' ? (
      <>
        <span className="eo-icon">
          <Server size={18} aria-hidden />
        </span>
        <span className="eo-copy">
          <b>{displayName(item.name)}</b>
          <small>{item.type + ' · ' + item.cluster + ' 集群'}</small>
        </span>
      </>
    ) : item.section === 'component' ? (
      <ComponentLabel item={item} count={sources.length} />
    ) : (
      <PolicyLabel item={item} count={sources.length} />
    )
  const sameFolder = sources.every((path) => folder(path) === folder(sources[0]))
  return (
    <div
      className="eo-node"
      data-side={side}
      data-hot={hot || undefined}
      onMouseEnter={() => focus(id)}
      onMouseLeave={() => focus(null)}
      onFocus={() => focus(id)}
      onBlur={() => focus(null)}
    >
      {available ? (
        <button
          type="button"
          className="eo-row"
          data-vertex={id}
          aria-expanded={multi ? open : undefined}
          aria-description={side === 'service' ? '打开服务配置' : '关联服务 ' + owners.join('、')}
          title={multi ? undefined : sources[0]}
          onClick={() => (multi ? setOpen(!open) : onFile(sources[0]))}
        >
          {label}
          {multi && <ChevronDown size={14} aria-hidden className="eo-caret" />}
        </button>
      ) : (
        <div className="eo-row" data-vertex={id}>
          {label}
          <small>文件不可用</small>
        </div>
      )}
      {multi && open && (
        <div className="eo-files" role="group" aria-label={item.name + ' 的配置来源'}>
          {sources.map((path) =>
            paths.has(path) ? (
              <button key={path} type="button" title={path} onClick={() => onFile(path)}>
                <FileText size={13} aria-hidden />
                {sameFolder ? basename(path) : path}
              </button>
            ) : (
              <span key={path}>{basename(path)}（文件不可用）</span>
            ),
          )}
        </div>
      )}
    </div>
  )
}

type Edge = { from: number; to: number; d: string; x: number; y: number; endX: number; endY: number }
function useLinks(vertices: Vertex[], setCompact: (compact: boolean) => void) {
  const ref = useRef<HTMLDivElement>(null)
  const [edges, setEdges] = useState<Edge[]>([])
  useLayoutEffect(() => {
    const map = ref.current!
    const svg = map.querySelector('svg.eo-links')!
    const rows = Array.from(map.querySelectorAll<HTMLElement>('[data-vertex]'))
    function measure() {
      const frame = map.getBoundingClientRect()
      if (!frame.width) return
      const compact = getComputedStyle(svg).display === 'none'
      setCompact(compact)
      if (compact) {
        setEdges((current) => (current.length ? [] : current))
        return
      }
      const boxes = new Map(rows.map((row) => [Number(row.dataset.vertex), row.getBoundingClientRect()]))
      const links: Edge[] = []
      for (const v of vertices) {
        if (v.side === 'service') continue
        const other = boxes.get(v.id)
        if (!other) continue
        for (const owner of v.owners) {
          const service = boxes.get(owner)
          if (!service) continue
          const left = v.side === 'input'
          const x = (left ? service.left : service.right) - frame.left
          const y = service.top + service.height / 2 - frame.top
          const endX = (left ? other.right : other.left) - frame.left
          const endY = other.top + other.height / 2 - frame.top
          if (left ? x <= endX : x >= endX) continue
          const dx = (endX - x) * 0.56
          const d = `M${x} ${y} C${x + dx} ${y} ${endX - dx} ${endY} ${endX} ${endY}`
          links.push({ from: owner, to: v.id, d, x, y, endX, endY })
        }
      }
      setEdges(links)
    }
    const observer = new ResizeObserver(measure)
    observer.observe(map)
    for (const row of rows) observer.observe(row.parentElement!)
    measure()
    return () => observer.disconnect()
  }, [vertices, setCompact])
  return { ref, edges }
}

function Diagram({
  items,
  paths,
  onFile,
}: {
  items: MapItem[]
  paths: Set<string>
  onFile: Props['onFile']
}) {
  const [compact, setCompact] = useState(false)
  const { lanes, vertices } = useMemo(() => relationships(items, compact), [items, compact])
  const { ref, edges } = useLinks(vertices, setCompact)
  const [focus, setFocus] = useState<number | null>(null)
  const active = focus === null || compact ? undefined : vertices[focus]
  const lit = new Set<number>(active ? [active.id, ...active.owners] : [])
  if (active?.side === 'service') for (const v of vertices) if (v.owners.includes(active.id)) lit.add(v.id)
  const inputs = vertices.filter((v) => v.side === 'input')
  const inputHeading = (rows: Vertex[]) => {
    const hasRoute = rows.some((v) => v.node.items[0].ingress)
    if (!hasRoute) return '组件与初始数据'
    return rows.every((v) => v.node.items[0].ingress) ? '访问入口' : '访问入口与组件'
  }
  const policies = vertices.filter((v) => v.side === 'policy')
  function render(v: Vertex) {
    return (
      <Node
        key={v.node.key}
        vertex={v}
        paths={paths}
        onFile={onFile}
        hot={lit.has(v.id)}
        focus={setFocus}
        owners={v.owners.map((i) => lanes[i].service.node.items[0].psm)}
      />
    )
  }
  function heading(icon: ReactNode, name: string, total: number) {
    return (
      <h3>
        {icon}
        {name}
        <span>{total}</span>
      </h3>
    )
  }
  return (
    <div
      className="eo-map"
      data-focus={active ? true : undefined}
      data-components={!!inputs.length}
      data-policies={!!policies.length}
    >
      <div className="eo-head">
        {!!inputs.length && heading(<Database size={15} aria-hidden />, inputHeading(inputs), inputs.length)}
        {heading(<Box size={16} aria-hidden />, '沙箱内服务', lanes.length)}
        {!!policies.length && heading(<Waypoints size={16} aria-hidden />, '出站流量规则', policies.length)}
      </div>
      <div className="eo-graph" ref={ref}>
        <svg aria-hidden="true" className="eo-links">
          {edges.map(({ from, to, d, x, y, endX, endY }) => (
            <g key={from + '-' + to} data-lit={(lit.has(from) && lit.has(to)) || undefined}>
              <path d={d} />
              <circle cx={x} cy={y} r={2.8} />
              <circle cx={endX} cy={endY} r={2.4} />
            </g>
          ))}
        </svg>
        {lanes.map((lane) => (
          <section
            className="eo-lane"
            aria-label={lane.service.node.items[0].name}
            key={lane.service.node.key}
          >
            {!!inputs.length && (
              <div className="eo-stack eo-components">
                {!!lane.input.length && <h4>{inputHeading(lane.input)}</h4>}
                {lane.input.map(render)}
              </div>
            )}
            <div className="eo-anchor">{render(lane.service)}</div>
            {!!policies.length && (
              <div className="eo-stack eo-policies">
                {!!lane.policy.length && <h4>出站流量规则</h4>}
                {lane.policy.map(render)}
              </div>
            )}
          </section>
        ))}
      </div>
      {(!policies.length || !inputs.length) && (
        <div className="eo-empty">
          {!inputs.length && '未声明依赖组件'}
          {!inputs.length && !policies.length && ' · '}
          {!policies.length && '未配置出站流量规则'}
        </div>
      )}
    </div>
  )
}

export function EnvironmentOverview({ psms, files, onFile, toolbar }: Props) {
  const [filter, setFilter] = useState('')
  const items = useMemo(() => environmentMap(psms, files), [psms, files])
  const paths = useMemo(() => new Set(files.map((file) => file.path)), [files])
  const services = items.filter((item) => item.section === 'service')
  const clusters = psms.length === 1
  const scope = services.some((item) => scopeOf(item) === filter)
    ? filter
    : clusters && services.length
      ? scopeOf(services[0])
      : ''
  const visible = useMemo(
    () => (scope ? items.filter((item) => scopeOf(item) === scope) : items),
    [items, scope],
  )
  if (!services.length || !files.length) return <p className="pf-help">暂无环境配置</p>
  const picker = services.length > 1 && (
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
  )
  return (
    <div className="eo">
      {toolbar ? createPortal(picker, toolbar) : picker}
      <Diagram key={scope} items={visible} paths={paths} onFile={onFile} />
    </div>
  )
}
