import type { DemoState, Task } from './types'

export const workspacePrompt = '这三个任务的文件分别保存在哪里？'
export const reclaimPrompt = '请回收当前 Sandbox，保留任务文件。'
export const reclamationPath = 'results/reclamation.json'

// Logical locations in the demo's local store. A conversation can own multiple runs.
const locationFor = (id: string) => '.capsid/' + id.replace(/^task-/, '')
export const taskDirectory = (task: Task) => locationFor(task.id)
export const runDirectory = (task: Task) => locationFor(task.runId ?? task.id)

export function parallelSuggestions(task: Task, prompts: string[]) {
  if (!task.parallelGroup) return prompts.slice(0, 3)
  if (task.status === 'running' || task.sandbox?.status === 'reclaimed') return []
  const [first, ...rest] = prompts
  return [
    ...new Set([
      ...(first ? [first] : []),
      workspacePrompt,
      ...(task.status === 'completed' && task.sandbox?.status === 'running'
        ? [reclaimPrompt]
        : []),
      ...rest,
    ]),
  ].slice(0, 3)
}

export function workspaceAnswer(task: Task, state: DemoState, prompt: string) {
  const question = prompt.replace(/\bworkspaces?\b/gi, '工作区')
  const asksLocation =
    /(?:工作区|工作空间|任务目录|运行目录).*(?:共享|独立|隔离|区别|哪里|分开)|(?:共享|独立|同一个).*(?:工作区|工作空间)|(?:文件|产物).*(?:存在哪|保存在哪|保存到哪|保存位置|怎么保存|放在哪|放到哪|属于谁|会不会覆盖)|(?:三个|并行).*任务.*(?:文件|目录|工作区).*(?:吗|？|如何|怎么|哪里)/.test(
      question,
    )
  const asksRetention =
    /回收|销毁|释放/.test(question) &&
    /文件|报告|材料|证据|数据|工作区|任务目录|代码|改动/.test(question) &&
    /如果|之后|以后|回收后|销毁后|怎么办|怎么处理|还在|还会|是否|能否|还能|会不会|[？?]/.test(
      question,
    )
  if (
    (!asksLocation && !asksRetention) ||
    (!task.sandbox && !task.parallelGroup)
  )
    return
  const peers = task.parallelGroup
    ? state.tasks.filter(
        (t) => t.parallelGroup === task.parallelGroup && t.owner === task.owner,
      )
    : [task]
  const locations = peers.map((t) => {
    const sb = t.sandbox
    const runtime = sb
      ? '实例 `' +
        sb.id +
        '`' +
        (sb.status === 'reclaimed' ? ' 已回收' : ' 运行中')
      : '等待创建实例'
    return '- ' + t.title + '：`' + runDirectory(t) + '`，' + runtime + '。'
  })
  return [
    peers.length > 1
      ? '这三个任务在同一个 Flux 项目工作空间中，共享仓库上下文和基础资产。每个任务各有一个 Sandbox 和一个宿主侧运行目录，右侧文件树展示当前任务保存的文件。'
      : '这个任务在 Flux 项目工作空间中有自己的运行目录。右侧文件树展示已经保存到任务记录的文件。',
    locations.join('\n'),
    '回收一个实例会释放它的服务、泳道、临时数据库、缓存和 Mock。容器中尚未导出的临时文件会随实例释放。已经保存的规格、准备材料、执行证据和报告仍可在原会话查看、下载。' +
      (peers.length > 1 ? '另外两个任务的实例和文件保持各自的状态。' : ''),
  ].join('\n\n')
}

export function reclamationFile(task: Task) {
  const sandbox = task.sandbox
  if (sandbox?.status !== 'reclaimed') return
  return {
    path: reclamationPath,
    title: '实例回收记录',
    body:
      JSON.stringify(
        {
          sandbox_id: sandbox.id,
          lane: sandbox.lane,
          lifecycle: 'reclaimed',
          reclaimed_at: sandbox.reclaimedAt ?? null,
          task_directory: taskDirectory(task),
          run_directory: runDirectory(task),
          runtime_available: false,
          retention_scope:
            '任务目录中已归档的文件和历史版本仍可查看及下载。实例内未导出的文件随实例释放。',
        },
        null,
        2,
      ) + '\n',
  }
}
