import type { Batch, Template } from '../types'
import { stageOf } from '../environment'
import type { AssetDirectoryRow } from './catalog'
import { PlatformDialog } from './PlatformDialog'

function receiptContent(source: Batch | Template) {
  if ('items' in source) {
    const total = source.items.length
    const failed = source.items.filter((item) => item.status === 'failed').length
    if (source.status === 'running')
      return {
        title: '已提交 PSM 分析',
        detail:
          total === 1
            ? '正在为 ' + source.items[0].psm + ' 生成默认配置。'
            : '正在为 ' + total + ' 个服务分别生成默认配置。',
        hint: '首次分析耗时较长，可先离开。稍后可在「PSM 默认配置」查看进度，完成后会通过飞书通知你。',
        action: '查看进度',
      }
    return {
      title: failed ? '分析结束，' + failed + ' 个服务需要处理' : 'PSM 默认配置已就绪',
      detail: failed
        ? total - failed + ' 个可用，' + failed + ' 个失败。点击失败的 PSM 查看原因并重试。'
        : '打开 PSM 详情，复制使用指令并发给 Agent 启动沙箱。',
      action: '查看结果',
    }
  }
  const env = source.environment
  if (env?.job)
    return {
      title: '已提交业务环境分析',
      detail: '「' + source.name + '」包含 ' + env.job.psms.length + ' 个服务，' + stageOf(env.job) + '。',
      hint: '首次分析耗时较长，可先离开。稍后可在「业务环境」查看进度，完成后会通过飞书通知你。',
      action: '查看进度',
    }
  return env?.failure
    ? { title: '环境分析失败', detail: env.failure.reason, action: '查看详情' }
    : {
        title: '业务环境已就绪',
        detail: '打开「' + source.name + '」，复制使用指令并发给 Agent 启动沙箱。',
        action: '查看环境',
      }
}

// Always read the current job rather than preserving the status at submission time.
export function AnalysisReceipt({ source, close }: { source?: Batch | Template; close: () => void }) {
  if (!source) return null
  const { title, detail, hint, action } = receiptContent(source)
  return (
    <PlatformDialog
      title={title}
      className="pf-preheat"
      close={close}
      actions={
        <button type="button" className="pf-btn primary" data-initial-focus onClick={close}>
          {action}
        </button>
      }
    >
      <div role="status" className="env-receipt">
        <span>{detail}</span>
        {hint && <span>{hint}</span>}
      </div>
    </PlatformDialog>
  )
}

// Results reflect current service status, including retries launched from the detail page.
export function BatchProgress({ rows }: { rows: AssetDirectoryRow[] }) {
  const failed = rows.filter((row) => row.analysisStatus === 'failed').length
  const progress = rows.filter((row) => row.analysisStatus === 'in-progress').length
  const ready = rows.filter((row) => row.analysisStatus === 'ready').length
  const counts = [
    ready && ready + ' 个可用',
    progress && progress + ' 个分析中',
    failed && failed + ' 个失败',
  ]
    .filter(Boolean)
    .join('，')
  return (
    <div role="status" className="env-batch-summary">
      <strong>{counts}</strong>
      {failed
        ? '点击失败的 PSM 查看原因并单独重试。'
        : progress
          ? '可先离开，全部完成后会通过飞书通知你。'
          : '点击 PSM 查看配置，复制使用指令并发给 Agent。'}
    </div>
  )
}
