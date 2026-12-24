const sandboxHeading = '使用 sandbox skill 创建沙箱，拉起以下指定版本的 TCE 服务：'
const templateHeading = '使用 sandbox skill 创建一个可复用的业务模板，包含以下服务：'

// Older Bits prompts included the installer before or after the task.
const installHeading = '如果尚未安装 Sandbox Skill，请先执行以下安装指令：'
const installCommand = 'npm_config_registry="https://bnpm.byted.org" npx agentbuddy@latest skill add skills.byted.org/env/sandbox --skill sandbox-cp'
export const skillInstallPrefix = `${installHeading}\n\n${installCommand}\n\n`
const exampleInstallLine = `${installHeading}${installCommand}`
const exampleInstallSuffix = `\n\n${exampleInstallLine}`

export function withoutSkillInstall(text: string) {
  if (text.endsWith(exampleInstallSuffix)) return text.slice(0, -exampleInstallSuffix.length)
  if (text.startsWith(exampleInstallLine + '\n')) return text.slice(exampleInstallLine.length + 1)
  if (text.startsWith(skillInstallPrefix)) return text.slice(skillInstallPrefix.length)
  // Previously copied prompts may still include the original placeholder.
  for (const prefix of [installHeading + 'npm ...\n', installHeading + '\n\nnpm ...\n\n']) {
    if (text.startsWith(prefix)) return text.slice(prefix.length)
  }
  return text
}

const sandboxTask = [
  '使用 Sandbox Skill，帮我为当前项目创建 Sandbox。',
  '结合当前仓库、分支和研发任务，确定需要启动的 PSM 及版本。如果信息不足，向我确认后再创建。',
  '完成后返回实例 ID、服务状态及实例详情链接。',
]
const templateTask = [
  '使用 Sandbox Skill，帮我为当前项目创建可复用的环境模板。',
  '结合项目上下文，确定需要一起运行的 PSM 及各自的默认部署版本。',
  '向我确认模板名称、包含的服务及版本后保存，并返回模板 ID。',
]

export const createSandboxExample = sandboxTask.join('\n')
export const createTemplateExample = templateTask.join('\n')

const verificationReport = '完成后请给我实例链接，对比预期结果和实际结果，列出未通过的用例和未验证的内容。'

export function verifyChangesPrompt(psm?: string) {
  const setup = psm
    ? `根据改动选择服务版本，在沙箱中启动 ${psm} 及其依赖。`
    : '根据改动选择需要的 TCE 服务、中间件和版本，在隔离的沙箱中启动。'
  return `请用 Sandbox Skill 验证当前分支的代码改动。${setup}` +
    '如果验证目标不明确，请先向我确认。准备测试数据，配置沙箱内的请求路由，验证主要流程和异常场景。' +
    verificationReport
}

export function readVersionedSkillPrompt(text: string) {
  const [heading, ...lines] = text.trim().split(/\r?\n/)
  if (heading !== sandboxHeading && heading !== templateHeading) return
  const refs: { psm: string; runtimeVersion: string }[] = []
  for (const line of lines.filter(line => line.trim())) {
    const item = /^\s*-\s+([a-z][\w.-]*)\s*[:：]\s*(\S.*?)\s*$/i.exec(line)
    if (!item || refs.some(ref => ref.psm === item[1])) return { error: '请每行填写一个 PSM 和服务版本，每个 PSM 保留一行。' } as const
    refs.push({psm: item[1], runtimeVersion: item[2]})
  }
  if (!refs.length) return { error: '请填写要使用的 PSM 和服务版本。' } as const
  return { kind: heading === templateHeading ? 'template' : 'sandbox', refs } as const
}

export function isTemplateCreateExample(text: string) {
  const task = withoutSkillInstall(text.replaceAll('\r\n', '\n'))
  return task.startsWith(templateTask.join('\n')) || task.startsWith(templateTask.join('')) || text.startsWith(templateHeading) || text.startsWith('请用 Sandbox Skill 创建环境模板，名为 ') &&
    text.endsWith('。请先列出服务，等我确认后保存。')
}

export function templateUsePrompt(id: string) {
  return '请使用 Sandbox Skill，使用环境模板 ' + id + ' 为当前任务准备验证环境。'
}

export function templateDetailUsePrompt(id: string) {
  return `请用 Sandbox Skill 复用团队的环境模板 ${id} 启动沙箱，对当前分支的代码改动做回归测试。` +
    '按模板指定的服务和版本运行相关回归用例。如果用例范围不明确，请先向我确认。' +
    verificationReport
}

export function templateIdFromUsePrompt(text: string) {
  const task = withoutSkillInstall(text.replaceAll('\r\n', '\n'))
  const id = task.match(/环境模板 ([a-z][\w.-]*) /i)?.[1]
  if (!id) return
  const previous = `使用 Sandbox Skill，基于环境模板 ${id} 创建 Sandbox。结合当前研发任务按需调整环境配置。完成后返回实例 ID、服务状态及实例详情链接。`
  if (task === templateDetailUsePrompt(id) || task === previous || task === templateUsePrompt(id)) return id
}
