import { useEffect, useRef, useState, type KeyboardEvent } from 'react'
import { ArrowUpRight, Check, ChevronDown, X } from 'lucide-react'
import codex from '../assets/agents/codex-64.png'
import doubao from '../assets/agents/doubao-64.png'
import flux from '../assets/agents/flux.png'
import trae from '../assets/agents/trae.png'
import { firstRunPrompt as task } from '../devGround'
import { copyValue, type Notify } from './ui'
import './skillHub.css'
import { SkillGuide } from './SkillGuide'

const docsUrl = 'https://bytedance.larkoffice.com/wiki/XCj2w5xvVib230kLCmsceB3kn46'
const marketUrl =
  'https://skills.bytedance.net/skill/skills:skills.byted.org/env/sandbox/sandbox-cp?fromSpaceId=skills.byted.org%2Fenv%2Fsandbox&fromSpaceName=skills.byted.org%2Fenv%2Fsandbox'
const icons = { Flux: flux, TRAE: trae }
type Agent = keyof typeof icons
const agents = Object.keys(icons) as Agent[]

function Install({
  agent,
  choose,
  launch,
}: {
  agent: Agent
  choose: (agent: Agent) => void
  launch: () => void
}) {
  const [open, setOpen] = useState(false)
  const box = useRef<HTMLDivElement>(null)
  const arrow = useRef<HTMLButtonElement>(null)

  useEffect(() => {
    if (!open) return
    function dismiss(event: Event) {
      if (!box.current?.contains(event.target as Node)) setOpen(false)
    }
    document.addEventListener('pointerdown', dismiss)
    document.addEventListener('focusin', dismiss)
    box.current?.querySelector<HTMLButtonElement>('[aria-checked=true]')?.focus({ preventScroll: true })
    return () => {
      document.removeEventListener('pointerdown', dismiss)
      document.removeEventListener('focusin', dismiss)
    }
  }, [open])

  function close() {
    setOpen(false)
    arrow.current?.focus()
  }

  function keydown(event: KeyboardEvent<HTMLDivElement>) {
    if (event.key === 'Escape' && open) {
      event.preventDefault()
      close()
      return
    }
    if (event.key !== 'ArrowDown' && event.key !== 'ArrowUp') return
    event.preventDefault()
    if (!open) {
      setOpen(true)
      return
    }
    const options = Array.from(event.currentTarget.querySelectorAll<HTMLButtonElement>('[role=menuitemradio]'))
    const index = options.findIndex((button) => button === document.activeElement)
    const offset = event.key === 'ArrowDown' ? 1 : -1
    options[(index + offset + options.length) % options.length]?.focus()
  }

  return (
    <div ref={box} className="qs-install" onKeyDown={keydown}>
      <button
        type="button"
        className="qs-act"
        onClick={() => {
          setOpen(false)
          launch()
        }}
        title={agent === 'Flux' ? '用示例项目体验首次验证' : '复制指令并打开 TRAE 国内版，在项目会话中粘贴发送'}
        aria-label={'在 ' + agent + ' 中开始'}
      >
        在 <img src={icons[agent]} alt="" />{agent} 中开始
      </button>
      <button
        type="button"
        ref={arrow}
        className="qs-choose"
        aria-label="选择 Agent"
        aria-haspopup="menu"
        aria-expanded={open}
        onClick={() => setOpen(!open)}
      >
        <ChevronDown size={15} />
      </button>
      {open && (
        <div role="menu" aria-label="选择 Agent" className="qs-menu">
          {agents.map((name) => (
            <button
              key={name}
              type="button"
              tabIndex={-1}
              role="menuitemradio"
              aria-checked={name === agent}
              onClick={() => {
                choose(name)
                close()
              }}
            >
              <img src={icons[name]} alt="" />
              <span>{name}</span>
              {agent === name && <Check size={14} />}
            </button>
          ))}
        </div>
      )}
    </div>
  )
}

function AgentReel() {
  return (
    <span className="sk-reel" aria-hidden="true">
      <span>
        {[codex, trae, doubao, flux, codex].map((src, i) => (
          <img key={i} alt="" src={src} />
        ))}
      </span>
    </span>
  )
}

export function SkillHub({ notify, onStart }: { notify: Notify; onStart: (prompt: string) => void }) {
  const [agent, setAgent] = useState<Agent>('Flux')
  const [feedback, setFeedback] = useState<'copied' | 'trae' | 'manual' | null>(null)
  const copied = feedback === 'copied' || feedback === 'trae'

  useEffect(() => {
    if (!feedback || feedback === 'manual') return
    const timer = window.setTimeout(() => setFeedback(null), 9000)
    return () => window.clearTimeout(timer)
  }, [feedback])

  async function copy(launchTrae = false) {
    if (!(await copyValue(task, () => setFeedback('manual'), null))) return
    setFeedback(launchTrae ? 'trae' : 'copied')
    // The app launcher has no project context. Keep the prompt on the clipboard.
    if (launchTrae) window.location.href = 'trae-cn://'
  }

  return (
    <div className="sk-frame">
      <section className="sk-hero" aria-label="Sandbox 快速上手">
        <div className="sk-main">
          <h1>Agent-first 的业务仿真沙箱</h1>
          <p>
            <span>单 PSM 环境适合快速验证一个服务的改动。</span>
            <span>
              多 PSM 环境适合跨服务联调和回归测试。{' '}
              <a className="sk-link sk-docs" href={docsUrl} target="_blank" rel="noopener noreferrer">
                使用文档
                <ArrowUpRight size={14} aria-hidden="true" />
              </a>
            </span>
          </p>
          <div className="sk-actions">
            <Install
              agent={agent}
              launch={() => agent === 'Flux' ? onStart(task) : copy(true)}
              choose={(name) => {
                setAgent(name)
                setFeedback(null)
              }}
            />
            <button
              type="button"
              aria-label="复制指令到 Agent"
              className="sk-copy"
              data-done={copied}
              onClick={() => copy()}
              title={task}
            >
              <span aria-live="polite">{copied ? '已复制指令' : '复制指令到 Agent'}</span>
              {copied ? <Check size={16} strokeWidth={2.2} /> : <AgentReel />}
            </button>
            <a className="sk-link sk-market" href={marketUrl} target="_blank" rel="noopener noreferrer">
              Skill 详情
              <ArrowUpRight size={14} aria-hidden="true" />
            </a>
            {feedback === 'manual' && (
              <div className="sk-manual" onKeyDown={e => {
                if (e.key === 'Escape') setFeedback(null)
              }}>
                <button type="button" aria-label="关闭" onClick={() => setFeedback(null)}>
                  <X size={14} />
                </button>
                <p>请手动复制到项目会话。未打开项目时，请补充要验证的 PSM。</p>
                <textarea aria-label="首次验证指令" readOnly value={task} autoFocus onFocus={(e) => e.currentTarget.select()} />
              </div>
            )}
          </div>
          <div className="sk-handoff" role="status">
            {copied && (feedback === 'trae'
              ? '在 TRAE 项目中粘贴发送。若未启动，请手动打开 TRAE。'
              : '粘贴到项目会话。没有打开项目时，请补充要验证的 PSM。')}
          </div>
        </div>
        <SkillGuide notify={notify} />
      </section>
    </div>
  )
}
