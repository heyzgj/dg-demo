import { D, G, R } from './scenarios'
import type { Evidence, Sandbox } from './types'

export function checkRouterPath(sb: Sandbox): Evidence {
  const deployed = [G, D, R].every(psm =>
    sb.services.some(s => s.psm === psm && s.ready === true))
  const mock = sb.mocks.some(rule => rule.includes('router.resolve'))
  const reachesRouter = sb.routerRoute?.target === R && sb.routerRoute.lane === sb.lane
  const delivered = sb.status === 'running' && deployed && !mock && reachesRouter
  const logs = sb.serviceLogs ??= []
  const id = sb.id + '-router-' + (logs.filter(l => l.source === G && l.id?.startsWith(sb.id + '-router-')).length + 1)
  const time = new Date().toISOString()
  const sources = delivered ? [G, D, R] : [G]
  for (const psm of sources) {
    logs.push({
      source: psm, time, id, level: delivered ? 'INFO' : 'WARN',
      message: 'router.resolve lane=' + sb.lane + (delivered
        ? ' HTTP 200 ' + (psm === R ? 'handled=true' : 'upstream=' + (psm === G ? D : R))
        : mock ? ' mock=matched' : ' upstream_unavailable'),
    })
  }
  return { name: '跨服务联调', status: delivered ? 'passed' : 'failed',
    detail: (delivered ? 'Gateway → Delivery → Router 返回 HTTP 200，三个服务记录了同一泳道，Router Mock 命中 0 次。'
      : mock ? 'router.resolve 被实例内的 Mock 截获，Router 未收到请求。' : '无法在当前泳道到达就绪的 Router。')
      + 'LogID ' + id }
}
