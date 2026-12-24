import { Status } from './ui'
import { visibleTemplates } from '../engine'
import type { AssetCheck, DemoState } from '../types'

const fieldNames: Record<string, string> = {
  retry_budget: '启动重试次数',
  'startup.retry_budget': '启动重试次数',
  health_timeout_ms: '健康探针超时（ms）',
  'startup.health_timeout_ms': '健康探针超时（ms）',
}
export function checkTitle(check: AssetCheck) {
  switch (check.status) {
    case 'checking':
      return '正在核对候选配置'
    case 'candidate':
      return '候选配置已通过检查，待发布'
    case 'failed':
      return '本次检查未通过'
    case 'unchanged':
      return '配置无变化 · 沿用 ' + check.effectiveVersion
    case 'published':
      return '已保存有效版本 ' + check.effectiveVersion
  }
}
export function changeText(change: AssetCheck['changes'][number]) {
  return (fieldNames[change.field] ?? change.field) + '：' + change.before + ' → ' + change.after
}
export function AssetCheckResult({
  check,
  state,
  onTemplate,
}: {
  check: AssetCheck
  state: DemoState
  onTemplate: (id: string) => void
}) {
  const visible = new Set(visibleTemplates(state).map((template) => template.id))
  const refs = check.templateRefs.filter((t) => visible.has(t.id))
  return (
    <div className="pf-check-facts">
      {check.changes.length > 0 && (
        <div>
          <strong>{check.status === 'published' ? '本次生效的配置' : '候选配置差异'}</strong>
          <ul aria-label="实际配置差异">
            {check.changes.map((c) => (
              <li key={c.field}>
                <code>{changeText(c)}</code>
              </li>
            ))}
          </ul>
        </div>
      )}
      {check.checks.length > 0 && (
        <ul aria-label="实际检查结果">
          {check.checks.map((e, i) => (
            <li key={i}>
              <strong>
                {e.name} · <Status status={e.status} label={e.status === 'passed' ? '通过' : e.status === 'failed' ? '失败' : '未执行'} />
              </strong>
              <small>{e.detail}</small>
            </li>
          ))}
        </ul>
      )}
      {check.reason && <p>{check.reason}</p>}
      {(check.pinnedInstances.length > 0 || refs.length > 0) && (
        <details>
          <summary>
            检查时的引用 · {check.pinnedInstances.length} 个实例 / {refs.length} 个可见模板
          </summary>
          <ul>
            {check.pinnedInstances.map((i) => (
              <li key={i.id}>
                <code>{i.id}</code> · 资产 {i.version}
              </li>
            ))}
            {refs.map((t) => (
              <li key={t.id}>
                <button className="pf-text-btn" onClick={() => onTemplate(t.id)}>
                  {t.id}
                </button>{' '}
                · 资产 {t.assetVersion}
              </li>
            ))}
          </ul>
        </details>
      )}
    </div>
  )
}
