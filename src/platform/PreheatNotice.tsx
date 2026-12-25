import { CircleAlert, CircleCheck, Clock3 } from 'lucide-react'
import { bitsIntakePrefix } from '../psmIntake'
import { tccBlocked } from '../permissions'
import type { Batch, Note } from '../types'
import './preheatNotice.css'

type Progress = NonNullable<NonNullable<Note['analysis']>['progress']>
type Card = {
  title: string
  tone: 'info' | 'success' | 'warning' | 'error'
  subject: string
  detail: string
  hint?: string
  action: string
  secondary?: { label: string; path: string }
}

function forAgent(p: Progress, failedAnalysis: boolean): Card {
  const [title, tone] = ({
    starting: ['预热完成，正在准备沙箱', 'info'],
    blocked: [failedAnalysis ? '预热失败，任务已暂停' : '任务受阻', 'error'],
    issue: ['验证发现问题', 'warning'],
    ready: ['沙箱已就绪', 'success'],
    checked: ['验证完成', 'success'],
  } as const)[p.phase]
  const report = p.phase === 'issue' || p.phase === 'checked'
  return {
    title, tone, subject: p.subject, detail: p.detail,
    hint: failedAnalysis ? '处理后回到原会话重试，已完成的步骤会保留。'
      : report && p.detail.includes('鉴权') ? '使用模拟 IAM，未覆盖真实鉴权和并发重试。' : undefined,
    action: report ? '查看验证记录' : '返回原会话',
    secondary: p.instanceId ? { label: '查看实例', path: 'instances/' + p.instanceId }
      : { label: failedAnalysis ? '查看失败原因' : '查看 PSM', path: p.target },
  }
}

function forBatch(batch: Batch): Card {
  const total = batch.items.length
  const failed = batch.items.filter(item => item.status === 'failed')
  const single = total === 1
  const prefix = bitsIntakePrefix + 'template:'
  const template = batch.intakeKey?.startsWith(prefix) ? batch.intakeKey.slice(prefix.length) : undefined
  const first = failed[0]
  const allFailed = failed.length === total
  const summary = single ? batch.items[0].psm : total + ' 个 PSM · ' + (total - failed.length) + ' 个成功，' + failed.length + ' 个失败'
  return {
    title: !first ? 'PSM 分析完成' : allFailed ? 'PSM 分析失败' : 'PSM 分析部分完成',
    tone: !first ? 'success' : allFailed ? 'error' : 'warning',
    subject: template ? '业务环境 ' + template + ' · ' + summary : summary,
    detail: first ? (single ? '' : first.psm + ' ') + (first.reason || '分析失败，请查看详情。')
      : '默认配置已可用。打开配置后，复制使用指令到 Agent 即可启动沙箱。',
    hint: !first ? undefined : single
      ? tccBlocked(first) ? '请在详情页申请读取权限，通过后会自动重试。' : '请在详情页处理问题后重新分析。'
      : (allFailed ? '' : '成功的服务可直接使用。') + '点击失败的 PSM 查看原因并处理。',
    action: single ? (first ? '查看失败原因' : '查看 PSM 默认配置') : '查看本批结果',
    secondary: template ? { label: '查看业务环境', path: 'templates/' + template } : undefined,
  }
}

export function PreheatNotice({ source, open, navigate, failed }: {
  failed?: boolean
  source: Batch | NonNullable<Note['environment']> | (NonNullable<Note['analysis']> & { progress: Progress })
  open: () => void
  navigate: (path: string) => void
}) {
  const card:Card = 'path' in source ? {
    title:source.title, subject:source.name, tone:failed?'error':'success', detail:source.detail, action:failed ? '查看失败原因' : source.path.startsWith('assets/') ? '查看 PSM 默认配置' : '查看业务环境',
  } : 'items' in source ? forBatch(source) : forAgent(source.progress, !!source.failurePath)
  const Icon = card.tone === 'info' ? Clock3 : card.tone === 'success' ? CircleCheck : CircleAlert
  const extra = card.secondary
  return (
    <article className="preheat-notice" data-tone={card.tone}>
      <header><Icon size={16} aria-hidden />{card.title}</header>
      <div>
        <strong>{card.subject}</strong>
        <span>{card.detail}</span>
        {card.hint && <small>{card.hint}</small>}
        <footer>
          <button type="button" onClick={open}>{card.action}</button>
          {extra && <button type="button" onClick={() => navigate(extra.path)}>{extra.label}</button>}
        </footer>
      </div>
    </article>
  )
}
