import {
  definitionRefs,
  templateRefPolicies,
  visibleDynamicVersions,
} from '../templateDefinition'
import type { DemoState, Task } from '../types'

const prefix = '请使用 Sandbox Skill 修改环境模板 '
const instructions =
  '。先读取当前模板定义，列出 PSM 及各自的基准版本引用，并询问我要调整哪一项。请在我确认变更后保存。'

export const templateMaintenancePrompt = (id: string) =>
  prefix + id + instructions

export function templateDetailReply(
  state: DemoState,
  task: Task,
  prompt: string,
) {
  if (!prompt.startsWith(prefix) || !prompt.endsWith(instructions)) return
  const id = prompt.slice(prefix.length, -instructions.length)
  const template = state.templates.find(
    (tm) =>
      tm.id === id && (tm.visibility === 'Public' || tm.owner === state.user),
  )
  const reply = (text: string) => ({
    text,
    paths: [],
    links: template ? [{ label: '查看模板 ' + template.id, path: 'templates/' + template.id }] : [],
    source: task,
  })
  if (!template)
    return reply('当前身份无法访问这个模板。请核对 Template ID，或联系维护者。')
  if (template.owner !== state.user)
    return reply(
      '该模板由 ' + template.owner + ' 维护。如需调整引用，请联系维护者。',
    )
  if (template.definition) {
    task.definitionRequest = {
      definition: structuredClone(template.definition),
      original: structuredClone(template.definition),
      stage: 'editing', message:'请指定要调整的 PSM 及版本。',
    }
    task.templateId = template.id
  }
  const refs = templateRefPolicies(template)
  const lines = definitionRefs({ refs }, visibleDynamicVersions(state, refs))
  return reply(
    [
      '已读取「' + template.name + '」的模板定义。',
      lines,
      refs.length
        ? '你想调整哪个 PSM？请告诉我服务名和要使用的版本号。'
        : '还没有已保存的 PSM 引用。你想添加哪个服务，使用哪个版本？',
    ]
      .filter(Boolean)
      .join('\n\n'),
  )
}
