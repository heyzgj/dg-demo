import { runDirectory } from './taskWorkspace'
import { templateResultLinks } from './templateDefinition'
import { handoffSummary, usableEnvironment } from './chat/handoff'
import { captureReplyLinks } from './chat/replyLinks'
import { filesForTask, revisionForFile, type RunFile } from './chat/runFiles'
import { archivedReportDetails } from './chat/reportDetails'
import {
  iamHelp,
  iamLinks,
  permissionHelp,
  permissionLinks,
} from './permissions'
import type {
  ChatTurn,
  DemoState,
  LiveTurn,
  Message,
  Task,
  TurnPart,
} from './types'
export type { ChatTurn, TurnPart } from './types'

const nextId = (t: Task) => t.id + '/t' + (t.turnNext = (t.turnNext ?? 0) + 1)
const textPart = (text: string): TurnPart => ({ kind: 'text', text })
const asTurn = (
  id: string,
  role: ChatTurn['role'],
  parts: TurnPart[],
  replyTo?: string,
): ChatTurn => ({ id, role, parts, paths: [], links: [], replyTo })

// Keep complete manifests, but only store one copy of an unchanged file across replies.
function intern(s: DemoState, file: RunFile) {
  const serialized = JSON.stringify([
    file.path,
    file.title,
    file.body,
    !!file.primary,
    ...(file.revisionLabel ? [file.revisionLabel] : []),
  ])
  let hash = 2166136261
  for (let i = 0; i < serialized.length; i++)
    hash = Math.imul(hash ^ serialized.charCodeAt(i), 16777619) >>> 0
  const pool = (s.turnFiles ??= {}),
    base = hash.toString(36) + '-' + serialized.length.toString(36)
  let key = base
  for (let n = 1; pool[key]; n++) {
    const saved = pool[key]
    if (
      saved.path === file.path &&
      saved.title === file.title &&
      saved.body === file.body &&
      saved.revisionLabel === file.revisionLabel &&
      !!saved.primary === !!file.primary
    )
      return key
    key = base + '-' + n
  }
  pool[key] = {
    path: file.path,
    title: file.title,
    body: file.body,
    primary: file.primary,
    ...(file.revisionLabel ? { revisionLabel: file.revisionLabel } : {}),
  }
  return key
}
function manifest(
  turn: ChatTurn,
  s: DemoState,
  files: RunFile[],
  paths: string[],
) {
  turn.paths = [
    ...new Set(paths.filter((p) => files.some((f) => f.path === p))),
  ]
  if (turn.paths.length) turn.fileIds = files.map((f) => intern(s, f))
}
function currentFiles(t: Task, s: DemoState) {
  return filesForTask(t.runTitle ? { ...t, title: t.runTitle } : t, s)
}
export function instanceReport(t: Task, s: DemoState, instanceId: string) {
  const path = 'reports/environment.md'
  if (
    t.sandbox?.id === instanceId &&
    currentFiles(t, s).some((file) => file.path === path)
  )
    return { path }
  for (const turn of [...(t.turns ?? [])].reverse()) {
    const files = (turn.fileIds ?? []).map((id) => s.turnFiles?.[id])
    if (!files.some((file) => file?.path === path)) continue
    if (instanceForTurn(turn, s) === instanceId) return { path, turnId: turn.id }
  }
}

export function instanceForTurn(turn: ChatTurn, state: DemoState): string | undefined {
  const receipt = turn.fileIds
    ?.map((id) => state.turnFiles?.[id])
    .find((file) => file?.path === 'results/sandbox.json')
  if (!receipt) return
  try {
    const { id } = JSON.parse(receipt.body)
    if (typeof id === 'string') return id
  } catch {
    // Some older report snapshots lack a usable instance receipt.
  }
}
function terminal(t: Task) {
  return t.status !== 'idle' && t.status !== 'running'
}
function summary(t: Task) {
  if (t.status === 'waiting' && t.caseId === 3 && !t.branch && !t.templateId)
    return /确认/.test(t.intro)
      ? t.intro
      : '请确认本次 PSM 接入范围。确认后会提交异步分析。'
  if (t.status === 'waiting' && t.caseId === 7)
    return '已保留当前实例，等待真实 IAM 调用授权。'
  return handoffSummary(t, t.result)
}
function resultLinks(t: Task): ChatTurn['links'] {
  const links = templateResultLinks(t)
  if (t.batchId && t.caseId !== 9)
    links.push({ label: '在 Bits 查看本次接入', path: 'records/' + t.batchId })
  return links
}
function project(
  t: Task,
  live: LiveTurn,
  finished: boolean,
  showActive: boolean,
): ChatTurn {
  const parts: TurnPart[] = []
  if (live.intro && (!finished || t.result !== live.intro))
    parts.push({ kind: 'text', text: live.intro, runIntro: true })
  const limit = Math.min(
    t.steps.length,
    t.progress + (showActive && t.status === 'running' ? 1 : 0),
  )
  let start = live.start
  const work = (end: number) => {
    if (end <= start) return
    parts.push({
      kind: 'work',
      steps: t.steps.slice(start, end),
      completed: Math.max(0, Math.min(end - start, t.progress - start)),
      toolProgress: t.toolProgress ?? 0,
      duration: start === 0 && end === t.steps.length ? t.duration : '',
    })
    start = end
  }
  for (const msg of t.messages.slice(live.messageStart)) {
    if (
      msg.role !== 'assistant' ||
      msg.afterStep === undefined ||
      msg.afterStep < start ||
      msg.afterStep > limit
    )
      continue
    work(msg.afterStep)
    parts.push(textPart(msg.text))
  }
  work(limit)
  if (finished) {
    const last = parts.at(-1),
      text = summary(t)
    if (
      text &&
      !(last?.kind === 'text' && last.text === text) &&
      !(
        t.variant === 'startup-blocked' &&
        t.status === 'blocked' &&
        last?.kind === 'text' &&
        parts.length > 1
      )
    )
      parts.push(textPart(text))
  }
  const value = asTurn(live.id, 'assistant', parts, live.replyTo)
  value.runDirectory = runDirectory(t)
  value.status = t.status
  if (finished) value.links = resultLinks(t)
  return value
}
export function appendText(
  t: Task,
  s: DemoState,
  role: ChatTurn['role'],
  text: string,
  paths: string[] = [],
  replyTo?: string,
  source: Task = t,
) {
  const turn = asTurn(nextId(t), role, [textPart(text)], replyTo)
  turn.runDirectory = runDirectory(source)
  if (paths.length) manifest(turn, s, currentFiles(source, s), paths)
  if (role === 'assistant') turn.entityLinks = captureReplyLinks(source, s, turn)
  ;(t.turns ??= []).push(turn)
  return turn
}
export function beginResponse(
  t: Task,
  replyTo?: string,
  start = t.progress,
  intro = '',
  messageStart = t.messages.length,
) {
  t.liveTurn = { id: nextId(t), replyTo, start, intro, messageStart }
}
export function sealResponse(
  t: Task,
  s: DemoState,
  finished = terminal(t),
  withFiles = true,
) {
  if (!t.liveTurn) return
  const live = t.liveTurn
  const value = project(t, live, finished, false)
  if (finished && t.caseId === 7) {
    value.links.push(...iamLinks(t, s))
    const help = iamHelp(t, s)
    if (
      help &&
      !value.parts.some((p) => p.kind === 'text' && p.text.includes(help))
    ) {
      const last = value.parts.at(-1)
      if (
        t.status === 'blocked' &&
        !t.branch &&
        last?.kind === 'text' &&
        last.text === t.result
      )
        last.text = help
      else value.parts.push(textPart(help))
    }
  }
  if (finished && t.batchId) {
    const batch = s.batches.find(
      (b) => b.id === t.batchId && b.owner === t.owner,
    )
    if (batch) {
      value.links.push(...permissionLinks(s, batch))
      const offer = permissionHelp(s, batch)
      if (
        offer &&
        !value.parts.some((p) => p.kind === 'text' && p.text.includes(offer))
      ) {
        value.parts.push(textPart(offer))
      }
    }
  }
  if (finished && withFiles) {
    const files = currentFiles(t, s)
    manifest(
      value,
      s,
      files,
      files.filter((f) => f.primary).map((f) => f.path),
    )
  }
  if (value.parts.length || value.paths.length) {
    value.entityLinks = captureReplyLinks(t, s, value)
    ;(t.turns ??= []).push(structuredClone(value))
    const job =
      finished && t.templateId
        ? s.templates.find((tm) => tm.id === t.templateId)?.analysis
        : undefined
    if (job?.taskId === t.id && !job.submissionTurnId)
      job.submissionTurnId = value.replyTo
  }
  delete t.liveTurn
  t.chatCursor = t.messages.length
  return value
}
export function conversationTurns(t: Task, s: DemoState): ChatTurn[] {
  const result = t.turns ?? []
  if (!t.liveTurn) return result
  const live = project(t, t.liveTurn, false, true)
  live.live = true
  if (t.progress && t.targetPsms.length && t.caseId !== 3 && t.caseId !== 9) {
    if (currentFiles(t, s).some((f) => f.path === 'preparation-plan.yaml'))
      live.paths = ['preparation-plan.yaml']
  }
  return [...result, live]
}
function withVersions(
  files: RunFile[],
  previous: ChatTurn[],
  s: DemoState,
  owner: Task['owner'],
): RunFile[] {
  const pool = s.turnFiles ?? {}
  return files.map((stored) => {
    const file = archivedReportDetails(stored, s, owner)
    const unique = new Set<string>([file.body]),
      versions: { id: string; label: string; body: string }[] = []
    for (let i = previous.length - 1; i >= 0; i--) {
      const prev = previous[i],
        saved = (prev.fileIds ?? [])
          .map((id) => pool[id])
          .find((f) => f?.path === file.path)
      const older = saved && archivedReportDetails(saved, s, owner)
      if (older && !unique.has(older.body)) {
        unique.add(older.body)
        versions.push({
          id: prev.id,
          label: revisionForFile(older) ?? '第 ' + (i + 1) + ' 条消息',
          body: older.body,
        })
      }
    }
    const revisionLabel = revisionForFile(file)
    const labeled =
      revisionLabel && !file.revisionLabel ? { ...file, revisionLabel } : file
    return versions.length ? { ...labeled, versions } : labeled
  })
}
export function filesForTurn(t: Task, turn: ChatTurn, s: DemoState): RunFile[] {
  const pool = s.turnFiles ?? {}
  const files = turn.live
    ? currentFiles(t, s)
    : (turn.fileIds ?? []).map((id) => pool[id]).filter(Boolean)
  const previous =
    t.turns?.slice(
      0,
      turn.live
        ? undefined
        : Math.max(
            0,
            t.turns.findIndex((v) => v.id === turn.id),
          ),
    ) ?? []
  return withVersions(files, previous, s, t.owner)
}
// Old stores only recorded stage numbers and loose messages. Rebuild known decision
// boundaries; unattested historical files are deliberately left out of those boundaries.
export function initializeTurns(t: Task, s: DemoState) {
  if (t.turns) return
  t.turns = []
  t.turnNext = 0
  const parent =
    t.sourceTaskId &&
    s.tasks.find(
      (x) => x.id === t.sourceTaskId && x.owner === t.owner && x.id !== t.id,
    )
  if (parent) {
    initializeTurns(parent, s)
    t.turns.push(...structuredClone(parent.turns ?? []))
  }
  const legacy = (m: Message) =>
    appendText(
      t,
      s,
      m.role,
      m.text,
      [],
      t.turns!.at(-1)?.role === 'user' ? t.turns!.at(-1)?.id : undefined,
    )
  for (const m of t.prelude ?? []) legacy(m)
  if (!t.prompt) {
    for (const m of t.messages) legacy(m)
    t.chatCursor = t.messages.length
    return
  }
  const last = t.turns.at(-1)
  const prompt =
    last?.role === 'user' ? last : appendText(t, s, 'user', t.prompt)
  const messages = t.messages
  const batchConfirmation =
    t.caseId === 3 && t.batchId
      ? messages.findIndex(
          (m) =>
            m.role === 'user' &&
            /确认范围|提交/.test(m.text) &&
            !/不要|不提交|请勿|取消|暂缓|先不|是否|[吗么？?]/.test(m.text),
        )
      : -1
  const decisions = messages.flatMap((m, i) => {
    if (m.role !== 'user') return []
    return m.afterStep !== undefined || i === batchConfirmation
      ? [{ msg: m, i, stage: m.afterStep ?? 1 }]
      : []
  })
  let start = 0,
    user = prompt.id,
    from = 0
  for (const { msg, i, stage } of decisions) {
    const history = {
      ...t,
      progress: Math.min(stage, t.progress),
      messages: messages.slice(0, i),
      status: 'running' as const,
    }
    const parts = project(
      history,
      {
        id: nextId(t),
        replyTo: user,
        start,
        intro: start === 0 ? t.intro : '',
        messageStart: from,
      },
      false,
      false,
    )
    if (
      t.caseId === 3 &&
      !parts.parts.some((p) => p.kind === 'text' && p.text.includes('确认'))
    )
      parts.parts.push(textPart('已识别候选 PSM，等待确认接入范围。'))
    if (
      t.caseId === 7 &&
      !parts.parts.some((p) => p.kind === 'text' && p.text.includes('权限'))
    )
      parts.parts.push(
        textPart('真实 IAM 调用缺少必要权限。等待授权或确认本次验证范围。'),
      )
    if (parts.parts.length) t.turns.push(parts)
    for (const earlier of messages.slice(from, i))
      if (earlier.afterStep === undefined) legacy(earlier)
    user = legacy(msg).id
    start = stage
    from = i + 1
  }
  beginResponse(t, user, start, decisions.length ? '' : t.intro, from)
  if (terminal(t)) sealResponse(t, s, true)
  for (const m of messages.slice(from)) if (m.afterStep === undefined) legacy(m)
  t.chatCursor = messages.length
}
export function syncTurns(s: DemoState) {
  for (const t of s.tasks) {
    if (!t.turns) {
      initializeTurns(t, s)
      continue
    }
    if (t.liveTurn && terminal(t)) {
      sealResponse(t, s, true)
      continue
    }
    for (const m of t.messages.slice(t.chatCursor ?? t.messages.length)) {
      if (m.afterStep === undefined) appendText(t, s, m.role, m.text, m.files)
    }
    t.chatCursor = t.messages.length
  }
}
export function directoryForTurn(t: Task, turn: ChatTurn, s: DemoState) {
  if (turn.runDirectory) return turn.runDirectory
  const instance = instanceForTurn(turn, s)
  return runDirectory({ ...t, runId: instance?.replace(/^sbx-/, '') ?? turn.id.split('/')[0] })
}

export function workspaceFiles(t: Task, s: DemoState, directory?: string): RunFile[] {
  const byPath = new Map<string, RunFile>(),
    pool = s.turnFiles ?? {}
  const turns = (t.turns ?? []).filter(turn => !directory || directoryForTurn(t, turn, s) === directory)
  for (const turn of turns)
    for (const key of turn.fileIds ?? []) {
      const file = pool[key]
      if (file) byPath.set(file.path, file)
    }
  for (const file of currentFiles(t, s)) byPath.set(file.path, file)
  return withVersions([...byPath.values()], turns, s, t.owner)
}

// Refresh the latest delivery in an older saved chat. Earlier conversation attachments
// remain sealed, including the first not-ready report and all of its evidence.
export function upgradeCurrentHandoff(t: Task, s: DemoState) {
  const turn = t.turns?.at(-1)
  if (
    !turn ||
    turn.role !== 'assistant' ||
    turn.status !== 'completed' ||
    !usableEnvironment(t) ||
    !turn.parts.some((p) => p.kind === 'work') ||
    !turn.paths.includes('reports/environment.md')
  )
    return
  const last = turn.parts.at(-1)
  if (last?.kind !== 'text') return
  last.text = summary(t)
  manifest(turn, s, currentFiles(t, s), turn.paths)
}
