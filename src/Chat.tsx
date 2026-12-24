import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react'
import {
  ArrowDown,
  ArrowUpRight,
  Check,
  ChevronRight,
  Copy,
  CornerUpLeft,
  FastForward,
  LoaderCircle,
  Terminal,
} from 'lucide-react'
import { actions, useDemo } from './engine'
import {
  conversationTurns,
  filesForTurn,
  instanceReport,
  directoryForTurn,
  workspaceFiles,
} from './turnModel'
import type { ChatTurn, DemoState, Task, TurnPart } from './types'
import { replySuggestions } from './chat/artifacts'
import { groupReplyLinks, linksForReply, type ReplyLink } from './chat/replyLinks'
import { parallelSuggestions, runDirectory } from './taskWorkspace'
import { DocumentText, FileReference, InlineText } from './chat/ArtifactViewer'
import ArtifactViewer from './chat/ArtifactViewer'
import Composer from './chat/Composer'
import './chat.css'

interface Props {
  taskId: string
  initialInstance?: string
  onPlatform: (path?: string) => void
  filesOpen: boolean
  onFilesOpenChange: (open: boolean) => void
}
type Work = Extract<TurnPart, { kind: 'work' }>
type ScrollPosition = { top: number; pinned: boolean }
type FileSelection = { turnId?: string; path: string | null }
type OpenFile = (turnId: string, path: string) => void

function WorkLog({ work, live, introduction }: { work: Work; live: boolean; introduction?: string }) {
  const { steps, completed, toolProgress, duration } = work
  const active = live ? steps[completed] : undefined
  const current = active?.tools[toolProgress]
  return (
    <details className="chat-worklog">
      <summary>
        {active ? (
          <LoaderCircle size={13} className="chat-spin" />
        ) : (
          <ChevronRight size={13} />
        )}
        {active
          ? active.parallel?.join('，') || current?.name || active.title
          : duration
            ? '已处理 ' + duration.replace(/\s*模拟/g, '')
            : '已完成 ' + completed + ' 项操作'}
      </summary>
      <div className="chat-log-contents">
        {introduction && <p className="chat-log-intro">{introduction}</p>}
        {steps.map((step, i) => {
          const done = i < completed
          const running = live && i === completed
          const visibleTools =
            done || (running && step.parallel?.length)
              ? step.tools.length
              : running
                ? toolProgress + 1
                : 0
          return (
            <div key={step.title} className="chat-log-step">
              <strong>{step.title}</strong>
              <p>{step.detail}</p>
              {step.parallel?.length && (
                <small>{step.parallel.join(' ∥ ')}</small>
              )}
              {step.tools.slice(0, visibleTools).map((tool, j) => {
                const inProgress =
                  !done && (step.parallel?.length || j >= toolProgress)
                return (
                  <details key={j} className="chat-log-tool">
                    <summary>
                      <ChevronRight size={11} />
                      {tool.name}
                      <span>
                        {inProgress
                          ? '进行中'
                          : (tool.status === 'error' ? '发现异常 · ' : '') +
                            tool.duration}
                      </span>
                    </summary>
                    <pre>
                      {inProgress
                        ? tool.input
                        : tool.input + '\n\n' + tool.output}
                    </pre>
                  </details>
                )
              })}
              {done && step.diff && <pre>{step.diff.join('\n')}</pre>}
            </div>
          )
        })}
      </div>
    </details>
  )
}

function detailHref(path: string) {
  const [section, target] = path.split('/')
  return '#/bits/' + section + (target ? '/' + encodeURIComponent(target) : '')
}

function RelatedLink({ link, onOpen }: { link: ReplyLink; onOpen: Props['onPlatform'] }) {
  const href = detailHref(link.path)
  const openInBrowser = link.path.startsWith('instances/')
  return (
    <a
      className="chat-page-link"
      href={href}
      target={openInBrowser ? '_blank' : undefined}
      rel={openInBrowser ? 'noopener noreferrer' : undefined}
      onClick={event => {
        if (openInBrowser) return
        if (event.metaKey || event.ctrlKey || event.shiftKey || event.altKey || event.button !== 0) return
        event.preventDefault()
        onOpen(link.path)
      }}
    >
      {link.label}<ArrowUpRight size={12} aria-hidden="true" />
    </a>
  )
}

function Turn({
  turn,
  task,
  state,
  onFile,
  onPlatform,
  origin,
}: {
  turn: ChatTurn
  task: Task
  state: DemoState
  onFile: OpenFile
  onPlatform: Props['onPlatform']
  origin?: ChatTurn
}) {
  const [copied, setCopied] = useState(false)
  const body = useRef<HTMLDivElement>(null)
  useEffect(() => {
    if (!copied) return
    const timer = setTimeout(() => setCopied(false), 1300)
    return () => clearTimeout(timer)
  }, [copied])
  const text = turn.parts
    .flatMap((p) => (p.kind === 'text' ? [p.text] : []))
    .join('\n\n')
  const files = useMemo(() => {
    if (!turn.paths.length) return []
    // Link labels need just the stored file metadata. Load the version history when opened.
    const manifest = turn.live
      ? filesForTurn(task, turn, state)
      : (turn.fileIds ?? []).flatMap((id) => state.turnFiles?.[id] ?? [])
    return turn.paths.flatMap((path) => manifest.filter((f) => f.path === path))
  }, [turn, task, state])
  const links = groupReplyLinks(linksForReply(task, turn, state))
  const [first, work] = turn.parts
  const introduction =
    !turn.live && turn.status === 'completed' &&
    first?.kind === 'text' && (first.runIntro || first.text === task.intro) &&
    work?.kind === 'work' && turn.parts.slice(2).some(part => part.kind === 'text')
      ? first.text : undefined
  const simpleRun = !!introduction && turn.parts.slice(2).every(part => part.kind === 'text')
  const bodyParts = simpleRun ? [...turn.parts.slice(2), work] : turn.parts
  async function copy() {
    try {
      const handoff = [
        text,
        ...files.map((f) => f.path),
        ...links.main.map((link) => link.label + ' ' + new URL(detailHref(link.path), location.href).href),
      ]
      await navigator.clipboard.writeText(handoff.join('\n\n'))
      setCopied(true)
    } catch {
      if (body.current) window.getSelection()?.selectAllChildren(body.current)
    }
  }
  return (
    <article
      className="chat-turn"
      id={'chat-turn-' + turn.id}
      data-turn-id={turn.id}
      data-role={turn.role}
      data-status={turn.status ?? (turn.role === 'user' ? 'sent' : 'completed')}
      data-live={turn.live ? 'true' : undefined}
      data-reply-to={turn.replyTo}
    >
      {turn.role === 'user' ? (
        <div className="chat-user">
          <div className="chat-user-bubble">
            <InlineText text={text} />
          </div>
        </div>
      ) : (
        <>
          <div className="chat-byline">
            <span className="chat-agent-mark" aria-hidden="true">
              <Terminal size={15} strokeWidth={2.2} />
            </span>
            <strong>Sandbox Agent</strong>
          </div>
          {origin && (
            <button
              type="button"
              className="chat-reply-to"
              onClick={() =>
                document
                  .getElementById('chat-turn-' + origin.id)
                  ?.scrollIntoView({ block: 'center' })
              }
            >
              <CornerUpLeft size={12} aria-hidden="true" />
              <span>回复</span>
              <span>
                {origin.parts
                  .flatMap((p) => (p.kind === 'text' ? [p.text] : []))
                  .join(' ')}
              </span>
            </button>
          )}
          <div ref={body}>
            {bodyParts.map((part, i) => {
              if (part === first && introduction) return null
              return part.kind === 'text'
                ? <DocumentText key={i} text={part.text} />
                : <WorkLog key={i} work={part} live={!!turn.live} introduction={part === work ? introduction : undefined} />
            })}
          </div>
          {files.length > 0 && (
            <div className="chat-file-links">
              {files.map((f) => (
                <FileReference
                  key={f.path}
                  file={f}
                  onOpen={(path) => onFile(turn.id, path)}
                />
              ))}
            </div>
          )}
          {links.main.map(link => <RelatedLink key={link.path} link={link} onOpen={onPlatform} />)}
          {links.more.length > 0 && (
            <details className="chat-other-links">
              <summary><ChevronRight size={12} aria-hidden="true" />相关资产（{links.more.length}）</summary>
              <div>{links.more.map(link => <RelatedLink key={link.path} link={link} onOpen={onPlatform} />)}</div>
            </details>
          )}
          {(turn.live || turn.id === task.coldStart?.receiptId) && task.status === 'running' ? (
            <div className="chat-live-footer">
              <button
                type="button"
                onClick={() => actions.fastForward(task.id)}
              >
                <FastForward size={12} />
                快速完成
              </button>
            </div>
          ) : (
            text && (
              <div className="chat-response-tools">
                <button
                  type="button"
                  onClick={copy}
                  aria-label={copied ? '已复制回复' : '复制回复'}
                  title={copied ? '已复制回复' : '复制回复'}
                >
                  {copied ? <Check size={13} /> : <Copy size={13} />}
                </button>
              </div>
            )
          )}
        </>
      )}
    </article>
  )
}

function Thread({
  task,
  state,
  initialInstance,
  onPlatform,
  filesOpen,
  onFilesOpenChange,
  positions,
  suggestions,
  onSuggestion,
}: Omit<Props, 'taskId'> & {
  task: Task
  state: DemoState
  positions: Map<string, ScrollPosition>
  suggestions: string[]
  onSuggestion: () => void
}) {
  const turns = useMemo(() => conversationTurns(task, state), [task, state])
  const quotedOrigins = useMemo(() => {
    const users = new Map<string, ChatTurn>()
    const references = new Map<string, ChatTurn>()
    let recent: ChatTurn | undefined
    for (const turn of turns) {
      if (turn.role === 'user') {
        users.set(turn.id, turn)
        recent = turn
      } else if (turn.replyTo && turn.replyTo !== recent?.id) {
        const origin = users.get(turn.replyTo)
        if (origin) references.set(turn.id, origin)
      }
    }
    return references
  }, [turns])
  const [view, setView] = useState<FileSelection>(
    () =>
      (initialInstance && instanceReport(task, state, initialInstance)) || {
        path: null,
      },
  )
  const entryTurn = useRef(view.turnId)
  const anchored = view.turnId
    ? turns.find((turn) => turn.id === view.turnId)
    : undefined
  const files = useMemo(
    () =>
      !filesOpen
        ? []
        : anchored
          ? filesForTurn(task, anchored, state)
          : workspaceFiles(task, state, runDirectory(task)),
    [filesOpen, anchored, task, state],
  )
  const otherFiles = useMemo(() => {
    if (!filesOpen || anchored) return []
    const current = runDirectory(task)
    const archived = new Map<string, { path: string; relative: string; title: string; turnId: string }>()
    for (const turn of turns) {
      const directory = directoryForTurn(task, turn, state)
      if (directory === current) continue
      for (const id of turn.fileIds ?? []) {
        const file = state.turnFiles?.[id]
        if (!file) continue
        const path = directory + '/' + file.path
        archived.set(path, { path, relative: file.path, title: file.title, turnId: turn.id })
      }
    }
    return [...archived.values()]
  }, [filesOpen, anchored, task, turns, state])
  const pane = useRef<HTMLDivElement>(null)
  const pinned = useRef(true)
  const [away, setAway] = useState(false)
  const latest = () => {
    if (pane.current) pane.current.scrollTop = pane.current.scrollHeight
  }
  useLayoutEffect(() => {
    if (entryTurn.current) {
      pinned.current = false
      document
        .getElementById('chat-turn-' + entryTurn.current)
        ?.scrollIntoView({ block: 'center' })
      return
    }
    const saved = positions.get(task.id)
    if (saved && !saved.pinned && pane.current) {
      pinned.current = false
      pane.current.scrollTop = saved.top
      setAway(
        pane.current.scrollHeight - pane.current.clientHeight - saved.top > 250,
      )
    } else latest()
  }, [task.id, positions])
  const last = turns.at(-1)
  useLayoutEffect(() => {
    if (pinned.current) latest()
  }, [last?.id, last?.live, task.progress, task.toolProgress, filesOpen])
  useEffect(() => {
    if (!filesOpen) setView({ path: null })
  }, [filesOpen])
  const onFile: OpenFile = (turnId, path) => {
    const currentReport =
      turnId === last?.id &&
      path.startsWith('reports/') &&
      filesForTurn(task, last, state).find((f) => f.path === path)?.body ===
        workspaceFiles(task, state).find((f) => f.path === path)?.body
    setView({ turnId: currentReport ? undefined : turnId, path })
    onFilesOpenChange(true)
  }
  return (
    <section className="chat-workspace" aria-label="任务工作区">
      <section className="chat-thread" aria-label="任务对话">
        <div
          className="chat-scroll"
          ref={pane}
          onScroll={(e) => {
            const el = e.currentTarget
            const distance = el.scrollHeight - el.scrollTop - el.clientHeight
            pinned.current = distance < 80
            positions.set(task.id, {
              top: el.scrollTop,
              pinned: pinned.current,
            })
            setAway(distance > 250)
          }}
        >
          <div className="chat-transcript">
            {turns.length ? (
              turns.map((turn) => (
                <Turn
                  key={turn.id}
                  turn={turn}
                  task={task}
                  state={state}
                  onFile={onFile}
                  onPlatform={onPlatform}
                  origin={quotedOrigins.get(turn.id)}
                />
              ))
            ) : (
              <div className="chat-empty">
                <span className="chat-agent-mark">
                  <Terminal size={20} />
                </span>
                <h2>今天要做什么？</h2>
                <p>描述开发或验证目标，也可以附上服务或环境模板。</p>
              </div>
            )}
          </div>
        </div>
        {away && (
          <button
            className="chat-jump"
            title="回到最新消息"
            aria-label="回到最新消息"
            onClick={latest}
          >
            <ArrowDown size={15} />
          </button>
        )}
        <Composer
          task={task}
          suggestions={suggestions}
          onSuggestion={onSuggestion}
          afterSend={() => {
            pinned.current = true
            latest()
          }}
        />
      </section>
      {filesOpen && (
        <ArtifactViewer
          files={files}
          workspace={{ directory: anchored ? directoryForTurn(task, anchored, state) : runDirectory(task) }}
          otherFiles={otherFiles}
          onSnapshot={(path, turnId) => setView({ path, turnId })}
          path={view.path}
          snapshotId={anchored?.id}
          historical={!!anchored && !anchored.live && anchored.id !== last?.id}
          onSelect={(path) => setView((prev) => ({ ...prev, path }))}
          linkToFile={(path, revision) => {
            const snapshot = revision ? turns.find((turn) => turn.id === revision) : anchored
            const exists = snapshot
              ? snapshot.fileIds?.some((id) => state.turnFiles?.[id]?.path === path)
              : files.some((file) => file.path === path)
            return exists ? () => setView({ turnId: snapshot?.id, path }) : undefined
          }}
          onLive={(path) => setView({ path: path ?? null })}
          onClose={() => onFilesOpenChange(false)}
        />
      )}
    </section>
  )
}

export default function Chat(props: Props) {
  const state = useDemo()
  const task = state.tasks.find((t) => t.id === props.taskId)
  const positions = useRef(new Map<string, ScrollPosition>())
  // Hold the clicked row briefly so a double-click can only submit the prompt the user saw.
  const [held, setHeld] = useState<{
    taskId: string
    prompts: string[]
  } | null>(null)
  useEffect(() => {
    if (!held) return
    const timer = setTimeout(() => setHeld(null), 600)
    return () => clearTimeout(timer)
  }, [held])
  if (!task) return null
  const suggestions =
    held?.taskId === task.id && !(task.definitionRequest?.fromBits && task.definitionRequest.stage === 'saved')
      ? held.prompts
      : parallelSuggestions(task, replySuggestions(task, state))
  return (
    <Thread
      key={task.id}
      {...props}
      task={task}
      state={state}
      positions={positions.current}
      suggestions={suggestions}
      onSuggestion={() => setHeld({ taskId: task.id, prompts: suggestions })}
    />
  )
}
