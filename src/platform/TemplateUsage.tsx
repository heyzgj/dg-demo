import { Creator } from '../Avatar'
import { ArrowUpRight } from 'lucide-react'
import { currentEvidence } from '../chat/handoff'
import type { DemoState, Evidence, Task, Template, User } from '../types'

type UsageRow = {
  id: string
  taskId: string
  owner: User
  version?: string
  created: string
  task?: Task
  checks?: Evidence[]
  current: boolean
  reclaimed: boolean
}

function usageRows(template: Template, state: DemoState): UsageRow[] {
  const records = new Map<string, UsageRow>()
  const visible = (owner: User) => template.owner === state.user || owner === state.user
  for (const saved of template.usages ?? []) {
    if (!visible(saved.owner)) continue
    const task = state.tasks.find((t) => t.id === saved.taskId && t.owner === saved.owner)
    const previousStatus =
      saved.status ?? task?.priorSandboxes?.find((sb) => sb.id === saved.sandboxId)?.status
    records.set(saved.sandboxId, {
      id: saved.sandboxId,
      taskId: saved.taskId,
      owner: saved.owner,
      version: saved.version,
      created: saved.created,
      task,
      current: false,
      checks: saved.evidence,
      reclaimed: previousStatus === 'reclaimed',
    })
  }
  for (const task of [...state.tasks].reverse()) {
    const sb = task.sandbox
    if (!visible(task.owner) || !sb || sb.templateRef?.id !== template.id) continue
    records.set(sb.id, {
      id: sb.id,
      taskId: task.id,
      owner: task.owner,
      version: sb.templateRef.version,
      created: sb.created,
      task,
      current: true,
      checks: currentEvidence(task, state),
      reclaimed: sb.status === 'reclaimed',
    })
  }
  return [...records.values()].sort(
    (a, b) => b.created.localeCompare(a.created) || Number(b.current) - Number(a.current),
  )
}

export function TemplateUsage({
  template,
  state,
  onInstance,
}: {
  template: Template
  state: DemoState
  onInstance?: (id: string) => void
}) {
  const team = template.owner === state.user
  const rows = usageRows(template, state)
  return (
    <section aria-label="模板使用记录">
      <h4 className="pf-subhead">{team ? '团队使用记录' : '我的使用记录'}</h4>
      {rows.length === 0 ? (
        <p className="pf-help">{team ? '暂无实例使用此模板。' : '你还没有使用此模板创建实例。'}</p>
      ) : (
        <ul className="pf-usage-list">
          {rows.map((r) => (
            <li key={r.id}>
              <header>
                <strong>{r.task?.title ?? r.taskId}</strong>
                {onInstance && r.task?.owner === state.user &&
                  (r.task.sandbox?.id === r.id || r.task.priorSandboxes?.some(sb => sb.id === r.id)) && (
                  <button
                    className="pf-text-btn"
                    onClick={() => onInstance(r.id)}
                    aria-label={'查看实例 ' + r.id}
                  >
                    查看实例 <ArrowUpRight size={13} />
                  </button>
                )}
              </header>
              <p className="pf-usage-meta">
                <Creator user={r.owner} />
                <span>
                  模板 <code>{r.version}</code>
                </span>
                <code>{r.id}</code>
                <span>{r.created}</span>
                {r.reclaimed ? <span>实例已回收</span> : !r.current && <span>历史实例</span>}
              </p>
              <p className="pf-usage-scope">
                {r.checks?.length
                  ? r.checks
                      .map(
                        (e) =>
                          e.name +
                          (e.status === 'passed' ? '通过' : e.status === 'failed' ? '失败' : '未执行'),
                      )
                      .join(' · ')
                  : r.current
                    ? '待产生验证结果'
                    : '此实例未记录验证范围'}
              </p>
            </li>
          ))}
        </ul>
      )}
    </section>
  )
}
