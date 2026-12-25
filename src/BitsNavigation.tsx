import { useState } from 'react'
import { Activity, Box, ChevronDown, CircleGauge, Globe2, Search, Server, ShieldCheck } from 'lucide-react'
import { assetDirectoryRows } from './platform/catalog'
import { listRuntimeInstances } from './platform/instanceRuntime'
import { visibleTemplates } from './engine'
import { members } from './environment'
import type { DemoState } from './types'
import { bitsEntityHref } from './bitsEntityLinks'

export function EnvironmentNav({ openSandbox }: { openSandbox: () => void }) {
  return <nav className="bits-env-nav" aria-label="环境管理">
    <h2>环境管理</h2>
    <a href="https://bits.bytedance.net/env/life/list?active_tab=all&site=boe" target="_blank" rel="noopener noreferrer"><Globe2 />环境列表</a>
    <span><Server />服务列表</span>
    <button type="button" aria-current="page" onClick={openSandbox}><Box />仿真沙箱</button>
    <span><Activity />流量管理</span>
    <details open><summary><CircleGauge />BOE 环境治理<ChevronDown /></summary>
      <div>环境建设</div><div>环境看板</div>
    </details>
    <span><ShieldCheck />环境治理</span>
  </nav>
}

export function SandboxSearch({ state }: { state: DemoState }) {
  const [query, setQuery] = useState('')
  const [open, setOpen] = useState(false)
  const term = query.trim().toLowerCase()
  const entries = term && open ? [
    ...assetDirectoryRows(state).map(({ item }) => ({
      name: item.psm, kind: '单 PSM 环境', aliases: [], href: bitsEntityHref('assets', item.psm),
    })),
    ...visibleTemplates(state).filter(t => members(t).length > 1).map(t => ({
      name: t.name, kind: '多 PSM 环境', href: bitsEntityHref('templates', t.id),
      aliases: [t.id, t.definition?.description ?? '', ...members(t)],
    })),
    ...listRuntimeInstances(state).map(i => ({name: i.id, kind: '实例', aliases: [], href: bitsEntityHref('instances', i.id)})),
  ].filter(r => r.name.toLowerCase().includes(term) ||
    r.aliases.some(value => value.toLowerCase().includes(term))).slice(0, 8) : []
  function close() { setOpen(false); setQuery('') }
  return <div className="bits-search" onBlur={e => { if (!e.currentTarget.contains(e.relatedTarget)) close() }}
    onKeyDown={e => { if (e.key === 'Escape') close() }}>
    <Search size={15} />
    <input aria-label="搜索沙箱资产" placeholder="搜索沙箱资产" value={query}
      onChange={e => { setQuery(e.target.value); setOpen(true) }} />
    {open && term && <div className="bits-search-results">
      {entries.map(r => <a key={r.href} href={r.href} onClick={close}><span>{r.name}</span><small>{r.kind}</small></a>)}
      {!entries.length && <span>暂无匹配结果</span>}
    </div>}
  </div>
}
