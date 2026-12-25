import { ChevronDown, ChevronUp } from 'lucide-react'
import { useMemo } from 'react'
import { bitsEntityHref } from '../bitsEntityLinks'
import type { DemoState } from '../types'
import { CopyAction } from './CopyAction'
import { instanceReports } from './instanceReports'
import type { RuntimeInstance } from './runtimeTypes'
import { Select, Status, type Notify } from './ui'

const verdicts = { passed: '通过', failed: '未通过', skipped: '未验证' }

export function InstanceVerification({ state, model, selected, select, notify, onResume }: {
  state: DemoState
  model: RuntimeInstance
  selected: string | null
  select: (id?: string) => void
  notify: Notify
  onResume?: (task: string) => void
}) {
  const reports = useMemo(() => instanceReports(state, model), [state, model])
  const report = selected ? reports.find(row => row.id === selected) : reports.at(-1)
  if (!report) return selected ? (
    <p className="pf-help" role="status">未找到这次验证记录，或当前账号无权查看。{' '}
      <button type="button" className="bd-link" onClick={() => select()}>返回实例</button>
    </p>
  ) : null

  const { checks, id, versions } = report
  const failed = checks.find(c => c.outcome === 'failed')
  const skipped = checks.find(c => c.outcome === 'skipped')
  const passed = checks.filter(c => c.outcome === 'passed').length
  const timeout = checks.some(c => c.name === 'IAM 超时')
  const title = failed?.name === 'IAM 超时' && failed.evidence.includes('retryable=false') ? '鉴权超时后，保存接口未返回可重试错误'
    : failed ? failed.name + '未通过'
    : skipped?.name.startsWith('业务 API') ? '尚未验证业务接口'
    : skipped ? '未验证' + skipped.name
    : checks.length === 1 ? checks[0].name + '通过' : passed + ' 项通过'
  const target = bitsEntityHref('instances', model.id + '?' + new URLSearchParams({ check: id }))
  const href = typeof location === 'undefined' ? target : new URL(target, location.href).href

  return <section className="ins-verification" aria-label="Agent 验证记录">
    <div className="ins-check-heading">
      <span>Agent 验证</span>
      <strong>{title}</strong>
      {passed > 0 && (failed || skipped) && <span>{passed} 项通过</span>}
      <button type="button" className="bd-link" aria-expanded={!!selected}
        onClick={() => select(selected ? undefined : id)}>
        {selected ? <>收起证据 <ChevronUp size={13} /></> : <>查看证据 <ChevronDown size={13} /></>}
      </button>
    </div>
    {selected && <div className="ins-check-body">
      <div className="ins-check-tools">
        {reports.length > 1 && (
          <Select label="验证记录" value={id} onChange={select}
            options={reports.map((row, i) => [row.id, '第 ' + (i + 1) + ' 次记录'])} />
        )}
        <span>{versions.length ? '验证时部署的版本　' + versions.join('、') : '未记录验证时的部署版本'}</span>
        {onResume && <button type="button" className="bd-link" onClick={() => onResume(report.task)}>返回 Agent 会话</button>}
        <CopyAction className="bd-link" label="复制验证链接" caption="复制验证链接" value={href}
          title="链接仅定位这次验证，查看者仍需有权访问此实例" notify={notify} />
      </div>
      {timeout && <p>预期行为　鉴权超时后，保存接口应返回可重试错误，保留待保存状态且不写入成功记录。</p>}
      <ul>{checks.map((check, i) => <li key={i}>
        <span>{check.name}</span>
        <Status status={check.outcome} label={verdicts[check.outcome]} />
        <span>{check.evidence}</span>
      </li>)}</ul>
      {timeout && <p>验证范围　使用模拟鉴权，未覆盖真实 IAM、并发重试和写入后响应丢失。</p>}
    </div>}
  </section>
}
