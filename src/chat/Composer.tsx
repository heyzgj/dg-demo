import { useEffect, useRef, useState } from 'react'
import {
  ArrowUp,
  Check,
  GitBranch,
  Link2,
  Paperclip,
  Plus,
  SquareTerminal,
  Terminal,
  X,
} from 'lucide-react'
import type { Task } from '../types'
import { actions } from '../engine'

export default function Composer({
  task,
  afterSend,
  suggestions,
  onSuggestion,
}: {
  task: Task
  afterSend: () => void
  suggestions: string[]
  onSuggestion: () => void
}) {
  const [input, setInput] = useState(task.initialPrompt ?? '')
  const [contexts, setContexts] = useState<string[]>([])
  const [menu, setMenu] = useState(false)
  const [notice, setNotice] = useState('')
  const entry = useRef<HTMLTextAreaElement>(null)
  useEffect(() => {
    if (task.initialPrompt) entry.current?.focus()
  }, [task.initialPrompt])
  const pop = useRef<HTMLDivElement>(null)
  const file = useRef<HTMLInputElement>(null)
  const fileText = useRef(new Map<string, string>())
  const working = task.status === 'running'
  const hasInput = input.trim().length > 0
  const groupName =
    task.templateId || (task.caseId === 4 || task.caseId === 5 ? 'flux_ai' : '')
  const options = [
    ...new Set([
      ...(task.sandbox ? [task.sandbox.lane] : []),
      ...(groupName ? [groupName] : []),
      ...task.targetPsms,
    ]),
  ]
  useEffect(() => {
    if (!menu) return
    const close = (event: PointerEvent) => {
      if (!pop.current?.contains(event.target as Node)) setMenu(false)
    }
    const esc = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        setMenu(false)
        entry.current?.focus()
      }
    }
    document.addEventListener('pointerdown', close)
    document.addEventListener('keydown', esc)
    return () => {
      document.removeEventListener('pointerdown', close)
      document.removeEventListener('keydown', esc)
    }
  }, [menu])
  useEffect(() => {
    if (!entry.current) return
    entry.current.style.height = 'auto'
    entry.current.style.height =
      Math.min(112, Math.max(40, entry.current.scrollHeight)) + 'px'
  }, [input])
  function submit(message: string) {
    if (!message.trim()) return
    const text =
      message.trim() +
      (contexts.length
        ? '\n\n上下文 · ' +
          contexts
            .map((c) =>
              fileText.current.has(c) ? c + '\n' + fileText.current.get(c) : c,
            )
            .join('，')
        : '')
    actions.send(task.id, text)
    setInput('')
    setContexts([])
    setMenu(false)
    setNotice('')
    fileText.current.clear()
    afterSend()
  }
  function add(value: string) {
    setContexts((old) => (old.includes(value) ? old : [...old, value]))
    setMenu(false)
    entry.current?.focus()
  }
  function suggestion(text: string) {
    return (
      <button
        type="button"
        key={text}
        onClick={() => {
          onSuggestion()
          submit(text)
        }}
      >
        {text}
      </button>
    )
  }
  return (
    <footer className="chat-footer">
      <div className="chat-footer-inner">
        {suggestions.length > 0 && !input.trim() && (
          <div className="chat-suggestions" aria-label="建议回复">
            {suggestions.map(suggestion)}
          </div>
        )}
        <form
          className="chat-composer"
          onSubmit={(e) => {
            e.preventDefault()
            submit(input)
          }}
        >
          {contexts.length > 0 && (
            <div className="chat-context-chips">
              {contexts.map((c) => (
                <span key={c}>
                  <Link2 size={12} />
                  {c}
                  <button
                    type="button"
                    aria-label={'移除 ' + c}
                    onClick={() => setContexts(contexts.filter((x) => x !== c))}
                  >
                    <X size={11} />
                  </button>
                </span>
              ))}
            </div>
          )}
          {notice && (
            <div role="status" className="chat-input-notice">
              {notice}
              <button
                type="button"
                aria-label="关闭提示"
                onClick={() => setNotice('')}
              >
                <X size={12} />
              </button>
            </div>
          )}
          <textarea
            ref={entry}
            aria-label="消息输入框"
            rows={1}
            placeholder={
              working ? '补充要求，或询问当前进度…' : '给 Sandbox Agent 发消息…'
            }
            value={input}
            onChange={(e) => setInput(e.target.value)}
            onKeyDown={(e) => {
              if (
                e.key === 'Enter' &&
                !e.shiftKey &&
                !e.nativeEvent.isComposing &&
                e.keyCode !== 229
              ) {
                e.preventDefault()
                submit(input)
              }
            }}
          />
          <div className="chat-compose-tools">
            <div className="chat-context-picker" ref={pop}>
              <button
                className={'chat-add' + (menu ? ' active' : '')}
                type="button"
                aria-expanded={menu}
                title="添加上下文"
                aria-label="添加上下文"
                onClick={() => setMenu(!menu)}
              >
                <Plus size={17} />
              </button>
              {menu && (
                <div
                  className="chat-popover"
                  role="group"
                  aria-label="添加上下文"
                >
                  <div className="chat-pop-label">添加到消息</div>
                  {options.map((opt) => (
                    <button type="button" key={opt} onClick={() => add(opt)}>
                      <Link2 size={13} />
                      <span>{opt}</span>
                      {contexts.includes(opt) && <Check size={12} />}
                    </button>
                  ))}
                  <button
                    type="button"
                    onClick={() => {
                      file.current?.click()
                      setMenu(false)
                    }}
                  >
                    <Paperclip size={13} />
                    附加本地文本文件
                  </button>
                </div>
              )}
            </div>
            <input
              type="file"
              hidden
              ref={file}
              accept=".txt,.md,.json,.yaml,.yml,.sql,.ts,.tsx,.js,.go,.py,.log"
              onChange={async (e) => {
                const picked = e.currentTarget.files?.[0]
                e.currentTarget.value = ''
                if (!picked) return
                if (picked.size > 16 * 1024) {
                  setNotice('请选择小于 16 KB 的文本文件。')
                  return
                }
                try {
                  fileText.current.set(picked.name, await picked.text())
                  add(picked.name)
                  setNotice('')
                } catch {
                  setNotice('文件读取失败，请重新选择。')
                }
              }}
            />
            <span className="chat-composer-divider" />
            <span className="chat-skill">
              <SquareTerminal size={14} />
              Sandbox Skill
            </span>
            <div className="chat-compose-right">
              <span className="chat-enter-hint">↵</span>
              <button
                type="submit"
                className="chat-send"
                aria-label="发送消息"
                aria-disabled={!hasInput}
                title="发送消息（Enter）"
                onClick={() => {
                  if (!hasInput) entry.current?.focus()
                }}
              >
                <ArrowUp size={17} strokeWidth={2.1} />
              </button>
            </div>
          </div>
        </form>
        <div className="chat-foot-meta">
          <span>
            <GitBranch size={12} />
            main
          </span>
          <span className="chat-foot-separator" />
          <span>
            <Terminal size={12} />
            本地工作区
          </span>
          <span className="chat-keyhint">Shift + Enter 换行</span>
        </div>
      </div>
    </footer>
  )
}
