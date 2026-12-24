import type { DemoState, Task } from '../types'
import { productStateLabels } from '../platform/ProductStatus'
import { readRuntimeInstance } from '../platform/instanceRuntime'
import { demoRouteInstance, setDemoDeliveryRoute } from '../platform/runtimeDemoState'

const lookup = /^请使用 Sandbox Skill 查看实例 ([\w.-]+)/i
const updateRoutePrompt = '将实例 ' + demoRouteInstance + ' 的保存路由切换到 flux.ai.delivery。'
const lookupPath = 'instances/' + demoRouteInstance

export function isInstancePrompt(prompt: string) {
  return lookup.test(prompt) || prompt.trim() === updateRoutePrompt
}

export function instanceSuggestions(task: Task, state: DemoState) {
  if (state.runtimeDemo?.deliveryRouteAt) return
  const last = task.turns?.at(-1)
  if (last?.role !== 'assistant' || !last.links.some(link => link.path === lookupPath)) return
  const request = task.turns?.find(turn => turn.id === last.replyTo && turn.role === 'user')
  if (request?.parts.some(part => part.kind === 'text' && part.text.match(lookup)?.[1] === demoRouteInstance))
    return [updateRoutePrompt]
}

export function instanceDetailReply(task: Task, state: DemoState, prompt: string) {
  const reply = (text: string, id?: string, tab?: string) => ({
    text, paths: [], source: task,
    links: id ? [{ label: tab ? '查看实例流量配置' : '查看实例详情', path: 'instances/' + id + (tab ? '?tab=' + tab : '') }] : [],
  })
  if (prompt === updateRoutePrompt) {
    const changed = !state.runtimeDemo?.deliveryRouteAt
    setDemoDeliveryRoute(state)
    return reply(changed
      ? '已将本实例的保存请求转发到 flux.ai.delivery，并移除了原来的保存 Mock。可以在实例的「配置快照」中核对路由，再发送保存请求验证。'
      : '保存路由已指向 flux.ai.delivery，可以发送保存请求验证。', demoRouteInstance, 'Traffic')
  }
  const id = prompt.match(lookup)?.[1]
  if (!id) return
  const runtime = readRuntimeInstance(state, id)
  if (!runtime) return reply('当前身份没有这条实例记录。请核对实例 ID 或切换到创建者身份。')
  if (id === demoRouteInstance) {
    const destination = state.runtimeDemo?.deliveryRouteAt ? '同泳道的 flux.ai.delivery' : '保存 Mock'
    return reply('实例 ' + id + ' 的保存请求当前发往' + destination + '。' +
      (state.runtimeDemo?.deliveryRouteAt ? '可以发送保存请求验证。' :
        '\n\n建议将保存 Mock 改为同泳道的 `flux.ai.delivery`，再核对返回值和写入记录。变更仅影响当前实例，团队模板和 PSM 基准保持不变。需要切换吗？'), id)
  }
  const summary = '实例 ' + id + (runtime.status === 'unknown' ? ' 的当前状态未知。' : ' ' + productStateLabels[runtime.status] + '。')
  const findings = runtime.historical
    ? runtime.resources.filter(item => item.kind === 'TCE' && item.detail)
      .map(item => '上次核验 ' + item.name + '：' + item.detail).join('\n')
    : runtime.failure ?? runtime.resources.filter(item => item.kind === 'TCE' && item.detail)
      .map(item => item.name + ' · ' + item.detail).join('\n')
  const next = runtime.statusAction === 'creation' && (runtime.status === 'failed' || runtime.status === 'in-progress')
    ? '可以刷新实例详情，查看当前状态。'
    : findings && !runtime.historical ? '可在实例详情的「资源」中核对服务状态。'
    : runtime.status === 'finished' || runtime.historical ? '可以打开详情核对最后一次记录。'
    : runtime.status === 'ready' && runtime.readiness === 'ready' && runtime.lane ? '服务已就绪，可以使用泳道 ' + runtime.lane + ' 验证目标接口。'
    : '可以打开详情查看服务状态和实际运行版本。'
  return reply([summary, findings, next].filter(Boolean).join('\n\n'), id)
}
