import { useMemo, useState } from 'react'
import {
  ArrowDownLeft,
  ArrowUpRight,
  Ban,
  Box,
  ChevronDown,
  ChevronRight,
  CircleDashed,
  Copy,
  Database,
  FileCode2,
  FileText,
  Layers3,
  Milestone,
  Network,
  Server,
  Settings2,
  Workflow,
} from 'lucide-react'
import type { EnvFile } from '../environment'
import { environmentMap, groupedNodes, type MapItem, type MapNode } from './environmentMap'
import { PlatformDialog } from './PlatformDialog'
import { SourceCode } from '../SourceCode'
import { Select } from './ui'
import './environmentOverview.css'

type Props = {
  psms: string[]
  files: EnvFile[]
  onFile: (path: string) => void
  onPrompt: (text: string) => void
}

const groups = {
  service: ['TCE 服务', Server],
  component: ['组件与初始化数据', Database],
  local: ['沙箱内路由', ArrowDownLeft],
  mock: ['Mock 响应', Layers3],
  passthrough: ['透传到外部', ArrowUpRight],
  reject: ['拒绝访问', Ban],
  other: ['其他处理方式', Workflow],
  fallback: ['未命中规则时', Milestone],
} as const
const routes = ['local', 'mock', 'passthrough', 'reject', 'other', 'fallback'] as const
const basename = (path: string) => path.split('/').at(-1)
const scopeOf = (entry: MapItem) => entry.psm + '/' + entry.cluster

function editableFields(item: MapItem) {
  switch (item.section) {
    case 'service':
      return '服务依赖和配置文件引用'
    case 'component':
      if (!item.source?.length) return '组件依赖和初始化数据来源'
      switch (item.type) {
        case 'TCC':
          return '配置键和值'
        case 'MySQL':
        case 'PostgreSQL':
          return '初始化 SQL 和测试数据'
        case 'Redis':
          return '初始缓存键和值'
        case 'MongoDB':
          return '集合中的初始文档'
        default:
          return '初始化数据及其来源'
      }
    case 'mock':
      return item.type === 'HTTP' ? '请求匹配条件、响应状态码和响应体' : '请求匹配条件和 Mock 返回值'
    case 'local':
      return '请求匹配条件和沙箱内的目标服务'
    case 'passthrough':
      return item.type === '中间件' ? '中间件直连范围' : '允许透传的请求范围'
    case 'reject':
      return '拒绝访问的请求范围'
    case 'fallback':
      return '兜底动作（拒绝或透传）'
    case 'other':
      return '请求匹配条件和处理方式'
  }
}

function dataLabel(node: MapNode) {
  const sources = new Set(node.items.flatMap((i) => i.source || []))
  return sources.size > 1
    ? sources.size + ' 份数据'
    : node.items[0].description || (sources.size ? basename([...sources][0]) : '未指定')
}

function Nodes({ nodes, open }: { nodes: MapNode[]; open: (node: MapNode) => void }) {
  const [more, setMore] = useState(false)
  if (!nodes.length) return null
  const section = nodes[0].items[0].section
  const [title, Icon] = groups[section]
  const limit = section === 'service' || section === 'component' ? 6 : 5
  return (
    <section className={'eo-group eo-' + section} aria-label={title}>
      <h4>
        <Icon size={15} aria-hidden />
        {title}
        <span>{nodes.length}</span>
      </h4>
      <div
        className="eo-nodes"
        data-long={
          (section === 'component' &&
            nodes.some((n) => n.items[0].name.length + (dataLabel(n)?.length || 0) > 36)) ||
          undefined
        }
      >
        {(more ? nodes : nodes.slice(0, limit)).map((node) => {
          const { type, name, cluster, description } = node.items[0]
          const Resource = type === 'TCC' ? Settings2 : /MQ$/.test(type) ? Layers3 : Database
          return (
            <button
              type="button"
              className="eo-node"
              key={node.key}
              onClick={() => open(node)}
              aria-haspopup="dialog"
              title={[name, description].filter(Boolean).join(' · ')}
            >
              {section === 'service' ? (
                <>
                  <Server size={16} aria-hidden />
                  <b>{name}</b>
                  {cluster !== 'default' && <small>{cluster}</small>}
                </>
              ) : section === 'component' ? (
                <>
                  <span className="eo-type">
                    <Resource size={14} aria-hidden />
                    {type}
                  </span>
                  <b>{name}</b>
                  <small>{dataLabel(node)}</small>
                </>
              ) : (
                <>
                  <span className="eo-protocol">{type}</span>
                  <span className="eo-target">
                    <b>{name}</b>
                    {section !== 'fallback' && description && <small>{description}</small>}
                  </span>
                  {section === 'fallback' && <span className="eo-action">{description}</span>}
                </>
              )}
              <ChevronRight className="eo-chevron" size={14} aria-hidden />
            </button>
          )
        })}
      </div>
      {nodes.length > limit && (
        <button type="button" className="eo-more" aria-expanded={more} onClick={() => setMore(!more)}>
          {more ? '收起' : '展开其余 ' + (nodes.length - limit) + ' 项'}
          <ChevronDown size={13} aria-hidden />
        </button>
      )}
    </section>
  )
}

function NodeDetail({
  node,
  files,
  onFile,
  onPrompt,
  close,
}: Omit<Props, 'psms'> & { node: MapNode; close: () => void }) {
  const [index, setIndex] = useState(0)
  const selected = node.items[index] || node.items[0]
  const { name, file, psm, type, cluster, section, raw, description } = selected
  const sources = selected.source || []
  const label = groups[section][0]
  const fields = editableFields(selected)
  const context = [type, name, description, selected.rule && '规则 ID ' + selected.rule]
    .filter(Boolean)
    .join(' · ')
  const paths = [...new Set([file, ...sources])].join('、')
  const data =
    section === 'component' && sources.length === 1 ? files.find((f) => f.path === sources[0]) : undefined
  const example = selected.response ?? data?.raw ?? raw
  const language = data
    ? /\.json$/i.test(data.path)
      ? 'JSON'
      : /rds\.dat$|\.sql$/i.test(data.path)
        ? 'SQL'
        : '文本'
    : section === 'service' && /\.ya?ml$/i.test(file)
      ? 'YAML'
      : 'JSON'
  function view(path: string) {
    close()
    onFile(path)
  }
  return (
    <PlatformDialog
      title={name}
      subtitle={label}
      className="eo-detail"
      close={close}
      actions={
        file && (
          <>
            <span className="pf-dialog-hint">复制后粘贴到外部 Agent</span>
            <button type="button" className="pf-btn" onClick={() => view(data?.path ?? file)}>
              <FileCode2 size={14} />
              查看配置文件
            </button>
            <button
              type="button"
              className="pf-btn primary"
              onClick={() => {
                onPrompt(
                  '请用 DevGround 查看 ' +
                    psm +
                    ' 的 ' +
                    cluster +
                    ' 集群中的「' +
                    label +
                    '」（' +
                    context +
                    '）。相关文件为 ' +
                    paths +
                    '。请核对' +
                    fields +
                    '的当前设置，向我确认具体改动并说明影响范围。',
                )
                close()
              }}
            >
              <Copy size={14} />
              复制修改指令
            </button>
          </>
        )
      }
    >
      <dl>
        <dt>所属服务</dt>
        <dd>
          {node.items.length > 1 ? (
            <Select
              label="配置来源"
              value={String(index)}
              onChange={(i) => setIndex(Number(i))}
              options={node.items.map((item, i) => [String(i), scopeOf(item)])}
            />
          ) : (
            psm + ' / ' + cluster
          )}
        </dd>
        {section !== 'service' && (
          <>
            <dt>{section === 'component' ? '组件类型' : '类型'}</dt>
            <dd>{type}</dd>
          </>
        )}
        {description && (
          <>
            <dt>
              {section === 'service'
                ? '服务版本'
                : section === 'fallback'
                  ? '处理方式'
                  : section === 'component'
                    ? '数据来源'
                    : '请求规则'}
            </dt>
            <dd>{description}</dd>
          </>
        )}
        {selected.rule && (
          <>
            <dt>规则 ID</dt>
            <dd>{selected.rule}</dd>
          </>
        )}
        {selected.status && (
          <>
            <dt>响应状态</dt>
            <dd>HTTP {selected.status}</dd>
          </>
        )}
        {section === 'component' && !description && (
          <>
            <dt>初始化数据</dt>
            <dd>
              {!sources.length
                ? '未指定'
                : sources.map((path) =>
                    files.some((f) => f.path === path) ? (
                      <button type="button" className="bd-link" key={path} onClick={() => view(path)}>
                        <FileText size={14} />
                        {path.slice(scopeOf(selected).length + 1)}
                      </button>
                    ) : (
                      <span key={path}>{basename(path)}（未取得文件）</span>
                    ),
                  )}
            </dd>
          </>
        )}
        {file && (
          <>
            <dt>可调整项</dt>
            <dd>{fields}</dd>
          </>
        )}
      </dl>
      {selected.response && <h4>模拟响应</h4>}
      {example && <SourceCode type={language} body={example} preview />}
      {!file && <div className="pf-help">暂无配置文件</div>}
    </PlatformDialog>
  )
}

export function EnvironmentOverview({ psms, files, onFile, onPrompt }: Props) {
  const [filter, setFilter] = useState('')
  const [selected, setSelected] = useState('')
  const items = useMemo(() => environmentMap(psms, files), [psms, files])
  const services = items.filter((item) => item.section === 'service')
  const clusters = psms.length === 1
  const scope = services.some((i) => scopeOf(i) === filter)
    ? filter
    : clusters && services.length > 1
      ? scopeOf(services[0])
      : ''
  const nodes = groupedNodes(scope ? items.filter((i) => scopeOf(i) === scope) : items)
  const current = nodes.find((n) => n.key === selected)
  const render = (section: MapItem['section']) => (
    <Nodes
      key={section}
      nodes={nodes.filter((n) => n.items[0].section === section)}
      open={(n) => setSelected(n.key)}
    />
  )
  const hasRoutes = nodes.some((n) => routes.some((r) => n.items[0].section === r))
  if (!services.length) return <p className="pf-help">暂无环境配置</p>
  return (
    <div className="eo">
      <div className="eo-map">
        <section className="eo-boundary" aria-label="沙箱内">
          <header>
            <h3>
              <Box size={18} aria-hidden />
              沙箱内
            </h3>
            {services.length > 1 && (
              <Select
                label={clusters ? '选择集群' : '按服务查看'}
                value={scope}
                onChange={setFilter}
                options={[
                  ...(clusters ? [] : [['', '全部服务'] as [string, string]]),
                  ...services.map((item): [string, string] => [
                    scopeOf(item),
                    clusters
                      ? item.cluster
                      : item.psm + (item.cluster !== 'default' ? ' / ' + item.cluster : ''),
                  ]),
                ]}
              />
            )}
          </header>
          {render('service')}
          {render('component')}
        </section>
        <section className="eo-traffic" aria-label="流量规则">
          <header>
            <h3>
              <Network size={18} aria-hidden />
              流量规则
            </h3>
          </header>
          <div className="eo-branches">{routes.map(render)}</div>
          {!hasRoutes && <p className="pf-help">暂无可展示的流量规则</p>}
          {hasRoutes && !nodes.some((n) => n.items[0].section === 'fallback') && (
            <p className="eo-unknown">
              <CircleDashed size={14} aria-hidden />
              未指定兜底规则
            </p>
          )}
        </section>
      </div>
      {current && (
        <NodeDetail
          key={current.key}
          node={current}
          files={files}
          onFile={onFile}
          onPrompt={onPrompt}
          close={() => setSelected('')}
        />
      )}
    </div>
  )
}
