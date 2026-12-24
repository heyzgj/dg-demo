import type { Service, Task } from './types'

// Keep the submitted request with its instance, before service or route changes.
export function instanceCreateInput(task: Task, services: Service[]): string | undefined {
  if (task.startupMode === 'config') {
    return task.configId ? JSON.stringify({ config_id: task.configId }, null, 2) + '\n' : undefined
  }
  const blocked = task.branch === 'startup-blocked' || task.variant === 'startup-blocked'
  const middlewares = blocked ? {
    mysql: [{ psm: 'demo.mysql.flux' }],
    redis: [{ psm: 'demo.redis.gateway' }, { psm: 'demo.redis.delivery' }],
    bmq: [{ psm: 'demo.bmq.events' }, { psm: 'demo.bmq.retry' }],
    rocketmq: [{ psm: 'demo.rocketmq.producer' }, { psm: 'demo.rocketmq.consumer' }],
    mongo: [{ psm: 'demo.mongo.workspace' }],
  } : undefined
  return JSON.stringify({
    services: services.map(({ psm }) => ({ psm })), middlewares, startup_mode: 'deferred',
  }, null, 2) + '\n'
}
