import { useEffect, useRef, useState } from 'react'
import {
  AlertCircle,
  Boxes,
  Bell,
  Check,
  ChevronRight,
  CircleHelp,
  Clapperboard,
  ChevronDown,
  FolderOpen,
  FolderClosed,
  History,
  MessageSquare,
  Moon,
  PanelLeftClose,
  PanelLeftOpen,
  PanelRight,
  Play,
  Plus,
  RotateCcw,
  Search,
  SkipForward,
  SquarePen,
  SquareTerminal,
  Sun,
  X,
} from 'lucide-react'
import { Avatar } from './Avatar'
import { approvedIntakeRequest, bitsIntakePrefix } from './psmIntake'
import Chat from './Chat'
import Platform from './Platform'
import type { LeaveGuard } from './platform/EnvironmentDetail'
import { PreheatNotice } from './platform/PreheatNotice'
import {
  catalogGroups,
  taskCatalog,
  taskForEntry,
  type CatalogEntry,
  type CatalogRun,
} from './taskCatalog'
import { actions, useDemo, visibleTemplates } from './engine'
import type { DemoState, IntakeAccessRequest, Note, Task, TaskStatus, User } from './types'
import type { Section } from './platform/ui'
import { conversationTurns } from './turnModel'
import './shell.css'
import { EnvironmentNav, SandboxSearch } from './BitsNavigation'
import './bitsShell.css'

type Route = { page: 'agent' | 'bits'; section: Section; target?: string }
type Dialog = 'scenes' | 'search' | 'help' | 'reset' | null
const sections: Record<Section, string> = {
  assets: 'PSM 默认配置',
  templates: '业务环境',
  instances: '实例列表',
  records: '接入与权限记录',
}
const wideChat = '(min-width: 1200px)'
function defaultFilesOpen() {
  return (
    window.matchMedia(wideChat).matches &&
    localStorage.getItem('sandbox.v2.files') !== 'closed'
  )
}
const userNames: User[] = ['RD A', 'RD B', '业务 POC']
const roles = {
  'RD A': '研发工程师',
  'RD B': '研发工程师',
  '业务 POC': '业务接入负责人',
}
const statuses: Record<TaskStatus, string> = {
  completed: '已完成',
  running: '执行中',
  blocked: '需要介入',
  waiting: '等待中',
  idle: '待输入',
}
function readRoute(): Route {
  const raw = location.hash.slice(1) || location.pathname
  const [, page, section, target] = raw.split('/')
  return {
    page: page === 'agent' ? 'agent' : 'bits',
    section:
      section && Object.hasOwn(sections, section) && (section !== 'records' || target)
        ? (section as Section)
        : 'templates',
    target: target ? decodeURIComponent(target) : undefined,
  }
}
function Status({ status }: { status: TaskStatus }) {
  return (
    <span className={'task-status ' + status}>
      <i />
      {statuses[status]}
    </span>
  )
}
function menuDismiss(e: React.MouseEvent) {
  e.stopPropagation()
}
function searchTasks(tasks: Task[], text: string, state: DemoState) {
  return tasks
    .flatMap((task) => {
      const titleMatches = task.title.toLocaleLowerCase().includes(text)
      if (titleMatches) return [{ task, excerpt: '', rank: 0 }]
      const match = conversationTurns(task, state)
        .flatMap((turn) => turn.parts)
        .find(
          (part) =>
            part.kind === 'text' &&
            part.text.toLocaleLowerCase().includes(text),
        )
      const excerpt = match?.kind === 'text' ? match.text : undefined
      if (!excerpt) return []
      const at = excerpt.toLocaleLowerCase().indexOf(text)
      return [
        {
          task,
          excerpt:
            (at > 14 ? '…' : '') +
            excerpt.slice(Math.max(0, at - 14), at + text.length + 18),
          rank: 1,
        },
      ]
    })
    .sort((a, b) => a.rank - b.rank)
}

function App() {
  const state = useDemo()
  const [route, setRoute] = useState<Route>(readRoute)
  const leaveGuard = useRef<LeaveGuard | null>(null)
  const [dialog, setDialog] = useState<Dialog>(null)
  const [workspaceGeneration, setWorkspaceGeneration] = useState(0)
  const resetOrigin = useRef<Dialog>(null)
  const [internalViewer, setInternalViewer] = useState<User>()
  useEffect(() => setInternalViewer(undefined), [state.user, workspaceGeneration])
  const [menu, setMenu] = useState<'user' | 'notif' | null>(null)
  const [dark, setDark] = useState(
    () => localStorage.getItem('sandbox.v2.theme') === 'dark',
  )
  const [rail, setRail] = useState(() => window.innerWidth > 760)
  const [filesOpen, setFilesOpen] = useState(defaultFilesOpen)
  const [reportTarget, setReportTarget] = useState<{
    taskId: string
    instanceId: string
  }>()
  const changeFilesOpen = (open: boolean) => {
    setFilesOpen(open)
    if (window.matchMedia(wideChat).matches)
      localStorage.setItem('sandbox.v2.files', open ? 'open' : 'closed')
  }
  useEffect(() => {
    const screen = window.matchMedia(wideChat)
    const adapt = () => setFilesOpen(defaultFilesOpen())
    screen.addEventListener('change', adapt)
    return () => screen.removeEventListener('change', adapt)
  }, [])
  const [q, setQ] = useState('')
  const [toast, setToast] = useState('')
  const modalElement = useRef<HTMLElement>(null)
  const useRequests = new Map(state.useAccess?.filter(r => r.owner === state.user).map(r => [r.id, r]))
  const pendingIntake = [...(state.intakeAccess ?? []), ...useRequests.values()].filter(
    (request) => request.owner === state.user && request.status === 'pending',
  )
  const notices = state.notices.filter((n) => {
    if (n.environment) return n.environment.owner === state.user
    if (n.useAccessId) return useRequests.get(n.useAccessId)?.status === 'approved'
    if (n.intakeAccessId) return !!approvedIntakeRequest(state, n.intakeAccessId)
    if (n.analysis) return state.tasks.some(t => t.id === n.analysis?.taskId && t.owner === state.user)
    if (n.templateId) return visibleTemplates(state).some(t => t.id === n.templateId)
    return !n.batchId || state.batches.some((b) => b.id === n.batchId && b.owner === state.user)
  })
  const imports = new Map(state.batches.filter(b =>
    b.owner === state.user && b.intakeKey?.startsWith(bitsIntakePrefix)).map(b => [b.id, b]))
  const latestNotice = notices[0]
  const importToast = latestNotice?.text === toast && latestNotice.batchId ? imports.get(latestNotice.batchId) : undefined
  const analysisToast = latestNotice?.text === toast ? latestNotice.analysis : undefined
  const accessToast = latestNotice?.text === toast ? latestNotice.intakeAccessId ?? latestNotice.useAccessId : undefined
  const noticePhase = latestNotice?.analysis?.progress?.phase
  const previousNotice = useRef({ user: state.user, id: latestNotice?.id, phase: noticePhase })
  const task =
    state.tasks.find((t) => t.id === state.activeTaskId) ||
    state.tasks.find((t) => t.owner === state.user)
  const mine = state.tasks.filter((t) => t.owner === state.user)
  const isAgent = route.page === 'agent'
  const toRoute = (
    page: 'agent' | 'bits',
    section: Section = 'templates',
    target?: string,
    replace = false,
  ) => {
    const next = { page, section, target }
    const hash =
      page === 'agent'
        ? '#/agent'
        : '#/bits/' + section + (target ? '/' + encodeURIComponent(target) : '')
    if (location.hash !== hash) {
      if (leaveGuard.current) {
        leaveGuard.current(() => toRoute(page, section, target, replace))
        return
      }
      if (replace) history.replaceState(null, '', hash)
      else history.pushState(null, '', hash)
    }
    setRoute(next)
    setMenu(null)
    if (innerWidth <= 760) setRail(false)
  }
  const openPlatform = (path = 'templates') => {
    const [section, target] = path.split('/')
    toRoute(
      'bits',
      Object.hasOwn(sections, section) ? (section as Section) : 'assets',
      target,
    )
  }
  const openAgent = (id?: string, instanceId?: string) => {
    setReportTarget(id && instanceId ? { taskId: id, instanceId } : undefined)
    if (id && instanceId) setFilesOpen(true)
    if (id) actions.selectTask(id)
    toRoute('agent')
    setDialog(null)
  }
  const openAnalysisNotice = (notice: NonNullable<Note['analysis']>) => {
    setToast('')
    openAgent(notice.taskId)
  }
  function openBatchNotice(id: string) {
    setToast('')
    const batch = imports.get(id)
    if (!batch) return openPlatform('records/' + id)
    toRoute('bits', 'assets', batch.items.length === 1 ? batch.items[0].psm : 'results@' + id)
  }
  function openAccessNotice(id: string) {
    const usage = useRequests.get(id)
    const request = approvedIntakeRequest(state, id)
    const psm = usage?.psm ?? request?.psm
    const group = psm && visibleTemplates(state).find(t =>
      t.environment?.failure?.draft.owner===state.user && t.environment.failure.draft.psms.includes(psm))
    if (group && (request?.forConfig || usage?.status === 'approved')) {
      setToast('')
      toRoute('bits','templates',group.id)
      return
    }
    if (usage?.status === 'approved') {
      setToast('')
      toRoute('bits', 'assets', state.assets.some(asset => asset.psm === usage.psm)
        ? usage.psm : 'use@' + usage.psm)
      return
    }
    if (!request) return
    setToast('')
    toRoute('bits', 'assets', request.forConfig ? request.psm : 'approved@' + id)
  }
  const startExample = (run: CatalogRun) =>
    openAgent(
      typeof run === 'number'
        ? actions.startCase(run)
        : actions.startVariant(run),
    )
  function selectExample(entry: CatalogEntry) {
    const existing = taskForEntry(entry, state.tasks, task)
    if (existing) openAgent(existing.id)
    else startExample(entry.run)
  }
  const openDialog = (name: Dialog) => {
    if (name === 'reset') resetOrigin.current = dialog
    setQ('')
    setMenu(null)
    setDialog(name)
  }
  function simulateIntakeReview(request: IntakeAccessRequest, decision: 'approved' | 'rejected') {
    try {
      if (useRequests.has(request.id)) actions.reviewUseAccess(request.id, decision)
      else actions.reviewIntakeAccess(request.id, decision)
      setDialog(null)
      if (decision === 'rejected') setToast(request.psm + ' 的申请未通过，可在原处重新申请。')
    } catch (error) {
      setToast(error instanceof Error ? error.message : '请刷新后查看申请状态。')
    }
  }
  function replayScene(current: Task) {
    actions.replay(current.id)
    openAgent()
    setToast('已从头重播「' + current.title + '」')
  }
  function resetWorkspace() {
    actions.reset()
    Object.keys(sessionStorage)
      .filter((key) => key.startsWith('sandbox.bits.v2.draft.') || key.startsWith('sandbox.bits.v2.review.'))
      .forEach((key) => sessionStorage.removeItem(key))
    setWorkspaceGeneration((n) => n + 1)
    toRoute('agent')
    openDialog('scenes')
    setToast('已恢复初始演示数据，请选择场景')
  }
  useEffect(() => {
    const sync = () => {
      const next = readRoute()
      if (leaveGuard.current) leaveGuard.current(() => setRoute(next))
      else setRoute(next)
    }
    const click = () => setMenu(null)
    const key = (e: KeyboardEvent) => {
      if (e.defaultPrevented || document.querySelector('dialog[open]')) return
      if (e.key === 'Escape') {
        setMenu(null)
        setDialog(null)
        if (innerWidth <= 760) {
          setRail(false)
        }
      }
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'k') {
        e.preventDefault()
        setQ('')
        setDialog((d) => (d === 'scenes' ? null : 'scenes'))
        setMenu(null)
      }
    }
    window.addEventListener('popstate', sync)
    window.addEventListener('hashchange', sync)
    window.addEventListener('keydown', key)
    window.addEventListener('click', click)
    return () => {
      window.removeEventListener('popstate', sync)
      window.removeEventListener('hashchange', sync)
      window.removeEventListener('keydown', key)
      window.removeEventListener('click', click)
    }
  }, [])
  useEffect(() => {
    if (!dialog || !modalElement.current) return
    const previous = document.activeElement as HTMLElement | null
    const modal = modalElement.current
    const controls = () =>
      Array.from(
        modal.querySelectorAll<HTMLElement>(
          'input,button:not(:disabled),[href]',
        ),
      )
    const first =
      dialog === 'search' ? modal.querySelector('input') : controls()[0]
    first?.focus()
    const trap = (e: KeyboardEvent) => {
      if (e.key !== 'Tab') return
      const items = controls()
      if (e.shiftKey && document.activeElement === items[0]) {
        e.preventDefault()
        items.at(-1)?.focus()
      } else if (!e.shiftKey && document.activeElement === items.at(-1)) {
        e.preventDefault()
        items[0]?.focus()
      }
    }
    modal.addEventListener('keydown', trap)
    return () => {
      modal.removeEventListener('keydown', trap)
      if (previous?.isConnected) previous.focus()
    }
  }, [dialog])
  useEffect(() => {
    const mobile = window.matchMedia('(max-width: 760px)')
    const adaptRail = () => setRail(!mobile.matches)
    mobile.addEventListener('change', adaptRail)
    return () => {
      mobile.removeEventListener('change', adaptRail)
    }
  }, [])
  useEffect(() => {
    document.documentElement.dataset.theme = dark ? 'dark' : 'light'
    localStorage.setItem('sandbox.v2.theme', dark ? 'dark' : 'light')
  }, [dark])
  useEffect(() => {
    document.title =
      (isAgent ? 'Coding Agent' : route.target ? sections[route.section] : '仿真沙箱') + ' · Bits · V2'
  }, [isAgent, route.section, route.target])
  useEffect(() => {
    if (previousNotice.current.user !== state.user) setToast('')
    else if (latestNotice && noticePhase !== 'starting' &&
      !(isAgent && task && latestNotice.analysis?.taskId === task.id) &&
      !(route.page === 'bits' && latestNotice.environment?.path === route.section + '/' + route.target) &&
      (previousNotice.current.id !== latestNotice.id || previousNotice.current.phase !== noticePhase))
      setToast(latestNotice.text)
    previousNotice.current = { user: state.user, id: latestNotice?.id, phase: noticePhase }
  }, [state.user, latestNotice?.id, latestNotice?.text, latestNotice?.analysis?.taskId, noticePhase, isAgent, task?.id, route.page, route.section, route.target])
  useEffect(() => {
    if (!toast) return
    const t = setTimeout(() => setToast(''), 4300)
    return () => clearTimeout(t)
  }, [toast])
  const toggleMenu = (m: typeof menu, e: React.MouseEvent) => {
    e.stopPropagation()
    setMenu(menu === m ? null : m)
  }
  const represented = new Set<string>()
  const catalogRows = taskCatalog.map((entry) => {
    const thread = taskForEntry(entry, state.tasks, task)
    if (thread) represented.add(thread.id)
    const children =
      entry.run === 8 && thread?.parallelGroup
        ? state.tasks.filter((t) => t.parallelGroup === thread.parallelGroup)
        : []
    children.forEach((t) => represented.add(t.id))
    return { entry, thread, children }
  })
  const otherTasks = mine.filter((t) => !represented.has(t.id))
  const needle = q.trim().toLocaleLowerCase()
  const foundExamples =
    dialog === 'search'
      ? taskCatalog.filter((e) =>
          [e.group, e.kind, e.name, e.detail, e.owner]
            .join(' ')
            .toLocaleLowerCase()
            .includes(needle),
        )
      : []
  const foundThreads =
    dialog === 'search'
      ? searchTasks(mine, needle, state).filter(
          ({ task: t }) =>
            !foundExamples.some(
              (e) => taskForEntry(e, state.tasks, task)?.id === t.id,
            ),
        )
      : []
  const panelRef = useRef<HTMLElement>(null)
  useEffect(() => {
    panelRef.current?.scrollTo(0, 0)
  }, [route.target, route.section, route.page])
  const taskRow = (t: Task) => {
    return (
      <button
        key={t.id}
        title={[t.title, statuses[t.status]]
          .filter(Boolean)
          .join(' · ')}
        className={
          'task-row ' +
          (isAgent && task?.id === t.id ? 'active' : '')
        }
        onClick={() => openAgent(t.id)}
      >
        <MessageSquare size={14} />
        <span className="task-row-title">{t.title}</span>
        <i
          className={'history-status ' + t.status}
          aria-label={statuses[t.status]}
        />
      </button>
    )
  }
  const profileMenu = (
    <div className="pop-menu profile-pop" onClick={menuDismiss}>
      <button onClick={() => openAgent()}><SquareTerminal size={15} />Coding Agent 对话</button>
      <button onClick={() => openDialog('scenes')}><Clapperboard size={15} />演示场景</button>
      <button onClick={() => openDialog('scenes')}><Play size={15} />模拟运行</button>
      <div className="menu-sep" />
      <div className="menu-label">切换演示身份</div>
      {userNames.map((u) => (
        <button
          key={u}
          onClick={() => {
            setMenu(null)
            const switchUser = () => {
              actions.setUser(u)
              if (!isAgent) toRoute('bits', route.section)
            }
            if (leaveGuard.current) leaveGuard.current(switchUser)
            else switchUser()
          }}
        >
          <Avatar user={u} small />
          <span>
            {u} <small>{roles[u]}</small>
          </span>
          {u === state.user && <Check size={14} />}
        </button>
      ))}
      <div className="menu-sep" />
      <button
        onClick={() => {
          setDark(!dark)
          setMenu(null)
        }}
      >
        {dark ? <Sun size={15} /> : <Moon size={15} />}
        <span>切换{dark ? '浅色' : '深色'}主题</span>
      </button>
      <button onClick={() => openDialog('help')}>
        <CircleHelp size={15} />
        <span>使用说明</span>
      </button>
      <button onClick={() => openDialog('reset')}>
        <RotateCcw size={15} />
        <span>重置演示数据</span>
      </button>
    </div>
  )
  return (
    <div className={'app' + (rail ? ' rail-open' : ' rail-hidden')}>
        <header className="topbar bits-topbar">
          <div className="bits-brand-group">
            <button className="glyph-btn" onClick={() => setRail(!rail)}
              aria-label={rail ? '收起侧边栏' : '展开侧边栏'} aria-expanded={rail}>
              {rail ? <PanelLeftClose size={17} /> : <PanelLeftOpen size={17} />}
            </button>
            <button className="bits-brand" aria-label="Bits 仿真沙箱" onClick={() => openPlatform()}>
              <Boxes size={23} />Bits
            </button>
          </div>
          <div className="top-tools">
            <SandboxSearch state={state} />
            <span className="bits-zone">中国/新加坡 UTC+8</span>
            <div className="menu-wrap">
              <button
                className="glyph-btn"
                title="通知"
                aria-label="通知"
                onClick={(e) => {
                  toggleMenu('notif', e)
                  if (analysisToast || accessToast || importToast || latestNotice?.environment) setToast('')
                  actions.readNotices(notices.map((n) => n.id))
                }}
              >
                <Bell size={16} />
                {notices.some((n) => !n.read) && <i className="notice-dot" />}
              </button>
              {menu === 'notif' && (
                <div
                  className="pop-menu notification-pop"
                  onClick={menuDismiss}
                >
                  <div className="pop-heading">飞书通知（模拟）</div>
                  {notices.length ? (
                    notices.map((n) => {
                      const { analysis, batchId } = n
                      const batch = batchId && imports.get(batchId)
                      const navigate = (path: string) => { setToast(''); openPlatform(path) }
                      if (n.environment) return (
                        <PreheatNotice key={n.id} source={n.environment} failed={n.failed}
                          open={() => navigate(n.environment!.path)} navigate={navigate} />
                      )
                      if (analysis?.progress) return (
                        <PreheatNotice key={n.id} source={{ ...analysis, progress: analysis.progress }}
                          open={() => openAnalysisNotice(analysis)} navigate={navigate} />
                      )
                      if (batch) return (
                        <PreheatNotice key={n.id} source={batch}
                          open={() => openBatchNotice(batch.id)} navigate={navigate} />
                      )
                      return (
                        <button
                          key={n.id}
                          onClick={() => {
                            if (n.useAccessId)
                              openAccessNotice(n.useAccessId)
                            else if (n.intakeAccessId)
                              openAccessNotice(n.intakeAccessId)
                            else if (n.analysis)
                              openAnalysisNotice(n.analysis)
                            else if (n.templateId)
                              openPlatform('templates/' + n.templateId)
                            else if (n.batchId)
                              openBatchNotice(n.batchId)
                            else {
                              setMenu(null)
                              setToast(n.text)
                            }
                          }}
                        >
                          {n.failed || n.analysis?.failurePath ? <AlertCircle className="notice-error" size={14} /> : <Check size={14} />}
                          {n.intakeAccessId || n.useAccessId ? (
                            <span className="intake-notice">
                              <span>{n.useAccessId ? '使用' : approvedIntakeRequest(state, n.intakeAccessId!)?.forConfig ? '配置查看' : '分析'}权限已通过</span>
                              <span>{n.useAccessId ? useRequests.get(n.useAccessId)?.psm : approvedIntakeRequest(state, n.intakeAccessId!)?.psm}</span>
                            </span>
                          ) : <span>{n.text}</span>}
                          {(n.batchId || n.templateId || n.analysis || n.intakeAccessId || n.useAccessId) && (
                            <ChevronRight size={13} />
                          )}
                        </button>
                      )
                    })
                  ) : (
                    <p>暂无新通知</p>
                  )}
                </div>
              )}
            </div>
            <button className="glyph-btn" aria-label="使用说明" onClick={() => openDialog('help')}><CircleHelp size={17} /></button>
            <div className="menu-wrap bits-account">
              <button className="bits-avatar" aria-label={'用户菜单 · ' + state.user} aria-expanded={menu === 'user'}
                onClick={e => toggleMenu('user', e)}><Avatar user={state.user} /></button>
              {menu === 'user' && profileMenu}
            </div>
            {isAgent && task && (
              <button
                type="button"
                className={'file-panel-toggle' + (filesOpen ? ' is-open' : '')}
                aria-label={filesOpen ? '收起文件面板' : '展开文件面板'}
                title={filesOpen ? '收起文件面板' : '展开文件面板'}
                aria-expanded={filesOpen}
                aria-controls="sandbox-artifact-panel"
                onClick={() => changeFilesOpen(!filesOpen)}
              >
                <PanelRight size={16} />
                <span>文件</span>
              </button>
            )}
          </div>
        </header>
      <div className="bits-body">
      {rail && (
        <>
          <button
            className="mobile-rail-scrim"
            aria-label="关闭侧边栏"
            onClick={() => setRail(false)}
          />
          <aside className="sidebar">
            {isAgent ? <div className="bits-agent-heading">
              <strong>Coding Agent</strong>
              <button onClick={() => openPlatform()}>返回仿真沙箱</button>
            </div> : <EnvironmentNav openSandbox={() => openPlatform()} />}
            {isAgent ? (
              <>
                <div className="side-rule" />
                <div className="new-actions">
                  <button
                    className="new-task"
                    onClick={() => openAgent(actions.newTask())}
                  >
                    <SquarePen size={15} />
                    <span>新建任务</span>
                    <Plus size={13} />
                  </button>
                  <button
                    className="search-tasks"
                    title="搜索任务"
                    aria-label="搜索任务"
                    onClick={() => openDialog('search')}
                  >
                    <Search size={16} />
                  </button>
                </div>
                <nav className="task-history" aria-label="任务列表">
                  {catalogGroups.map((group) => (
                    <section className="catalog-group" key={group}>
                      <h2>
                        {group === '首次接入' ? (
                          <FolderOpen size={14} />
                        ) : (
                          <FolderClosed size={14} />
                        )}{' '}
                        {group}
                        <span>
                          {
                            catalogRows.filter(
                              (row) => row.entry.group === group,
                            ).length
                          }
                        </span>
                      </h2>
                      {catalogRows
                        .filter((row) => row.entry.group === group)
                        .map(({ entry, thread, children }) => (
                          <div key={entry.run}>
                            <div className="catalog-line">
                              <button
                                type="button"
                                className={
                                  'task-row catalog-row ' +
                                  (thread && thread.id === task?.id
                                    ? 'active'
                                    : '')
                                }
                                aria-current={
                                  thread && thread.id === task?.id
                                    ? 'page'
                                    : undefined
                                }
                                aria-label={entry.kind + ' · ' + entry.name}
                                title={entry.detail + '（' + entry.owner + '）'}
                                onClick={() => selectExample(entry)}
                              >
                                <span className="task-row-title">
                                  <em>{entry.kind}</em>
                                  <b>·</b>
                                  {entry.name}
                                </span>
                                {thread?.owner === state.user &&
                                  thread.status === 'running' && (
                                    <i
                                      className="history-status running"
                                      aria-label="执行中"
                                    />
                                  )}
                              </button>
                              {thread && isAgent && thread.id === task?.id && (
                                <button
                                  className="scene-replay"
                                  title="从头重播此场景"
                                  aria-label={'从头重播「' + entry.name + '」'}
                                  onClick={() => replayScene(thread)}
                                >
                                  <RotateCcw size={13} />
                                </button>
                              )}
                            </div>
                            {children.length > 0 && (
                              <div className="parallel-conversations">
                                {children.map((t) => (
                                  <button
                                    key={t.id}
                                    className={
                                      t.id === task?.id ? 'current' : ''
                                    }
                                    title={t.sandbox?.id}
                                    onClick={() => openAgent(t.id)}
                                  >

                                    {t.title.replace(/^验证/, '')}
                                    {t.sandbox?.status === 'reclaimed' ? (
                                      <small className="parallel-reclaimed">
                                        已回收
                                      </small>
                                    ) : (
                                      <i
                                        className={'history-status ' + t.status}
                                        aria-label={statuses[t.status]}
                                      />
                                    )}
                                  </button>
                                ))}
                              </div>
                            )}
                          </div>
                        ))}
                    </section>
                  ))}
                  {otherTasks.length > 0 && (
                    <details
                      className="task-archive"
                      key={
                        task && otherTasks.some((t) => t.id === task.id)
                          ? 'active'
                          : 'archive'
                      }
                      open={
                        otherTasks.some((t) => t.id === task?.id) || undefined
                      }
                    >
                      <summary>
                        <History size={14} />
                        其他会话<span>{otherTasks.length}</span>
                        <ChevronDown size={12} />
                      </summary>
                      {otherTasks.map(taskRow)}
                    </details>
                  )}
                </nav>
              </>
            ) : null}
          </aside>
        </>
      )}
      <div className="main-shell">

        {isAgent && task ? (
          <main className="chat-pane" aria-label={task.title}>
            <Chat
              key={workspaceGeneration}
              taskId={task.id}
              initialInstance={
                reportTarget?.taskId === task.id
                  ? reportTarget.instanceId
                  : undefined
              }
              onPlatform={openPlatform}
              filesOpen={filesOpen}
              onFilesOpenChange={changeFilesOpen}
            />
          </main>
        ) : !isAgent ? (
          <main className="platform-pane" ref={panelRef}>
            <Platform
              leaveGuard={leaveGuard}
              onStart={prompt => openAgent(actions.newTask(prompt))}
              internalPreview={internalViewer === state.user}
              section={route.section}
              onNavigate={(s, t, replace) => toRoute('bits', s, t, replace)}
              onSection={(s) => toRoute('bits', s)}
              target={route.target}
              onTarget={(target) =>
                toRoute('bits', readRoute().section, target)
              }
            />
          </main>
        ) : (
          <main className="no-task">
            <SquareTerminal size={30} />
            <h1>开始新任务</h1>
            <button
              className="solid-button"
              onClick={() => openAgent(actions.newTask())}
            >
              新建任务
            </button>
          </main>
        )}
      </div>
      </div>
      {dialog && (
        <div
          className="modal-mask"
          onMouseDown={(e) => {
            if (e.target === e.currentTarget) setDialog(null)
          }}
        >
          <section
            ref={modalElement}
            role="dialog"
            aria-modal="true"
            aria-label={
              dialog === 'scenes'
                ? '演示场景'
                : dialog === 'reset'
                  ? '重置演示数据'
                  : dialog === 'search'
                    ? '搜索任务'
                    : '使用说明'
            }
            className={'shell-modal modal-' + dialog}
          >
            <header>
              <div className="modal-icon">
                {dialog === 'scenes' ? (
                  <Clapperboard size={19} />
                ) : dialog === 'search' ? (
                  <Search size={18} />
                ) : dialog === 'reset' ? (
                  <RotateCcw size={18} />
                ) : (
                  <CircleHelp size={19} />
                )}
              </div>
              <h2>
                {dialog === 'scenes'
                  ? '演示场景'
                  : dialog === 'reset'
                    ? '重置演示数据'
                    : dialog === 'search'
                      ? '搜索任务'
                      : 'Sandbox 使用说明'}
              </h2>
              <button
                className="glyph-btn"
                title="关闭"
                onClick={() => setDialog(null)}
              >
                <X size={17} />
              </button>
            </header>
            {dialog === 'scenes' && (
              <>
                {pendingIntake.length > 0 && (
                  <section className="scene-permission" aria-label="模拟资源方审批">
                    <h3>模拟资源方审批</h3>
                    {pendingIntake.map((request) => (
                      <div className="scene-permission-row" key={request.id}>
                        <div>
                          <code>{request.psm}</code>
                          <small>{request.owner} 申请服务{useRequests.has(request.id) ? '使用' : request.forConfig ? '配置查看' : '分析'}权限</small>
                        </div>
                        <button onClick={() => simulateIntakeReview(request, 'rejected')}>模拟拒绝</button>
                        <button className="solid-button" onClick={() => simulateIntakeReview(request, 'approved')}>模拟通过</button>
                      </div>
                    ))}
                  </section>
                )}
                {task?.prompt && (
                  <div className="playback-bar">
                    <div>
                      <small>当前会话</small>
                      <strong>

                        {task.title}
                      </strong>
                    </div>
                    <button onClick={() => replayScene(task)}>
                      <RotateCcw size={14} />
                      从头重播
                    </button>
                    {task.status === 'running' && (
                      <button
                        onClick={() => {
                          actions.fastForward(task.id)
                          openAgent(task.id)
                        }}
                      >
                        <SkipForward size={14} />
                        快速完成
                      </button>
                    )}
                  </div>
                )}
                <div className="scene-select-groups">
                  {catalogGroups.map((group) => (
                    <section key={group}>
                      <h3>{group}</h3>
                      {taskCatalog
                        .filter((e) => e.group === group)
                        .map((e) => (
                          <button
                            key={e.run}
                            onClick={() => {
                              const previous = taskForEntry(
                                e,
                                state.tasks,
                                task,
                              )
                              if (previous) replayScene(previous)
                              else startExample(e.run)
                            }}
                            title={e.detail}
                          >

                            <span className="scene-title">
                              {e.kind} · {e.name}
                            </span>
                            <Play size={12} />
                          </button>
                        ))}
                    </section>
                  ))}
                </div>
                <div className="replay-checkpoint">
                  <label className="internal-preview">
                    <input type="checkbox" checked={internalViewer === state.user}
                      onChange={e => setInternalViewer(e.target.checked ? state.user : undefined)} />
                    内部演示 · 显示分析记录和模拟审批
                  </label>
                  {([true, false] as const).map(pass => <button key={String(pass)} onClick={() => {
                    try {
                      const id = actions.replayDeliveryRelease(pass)
                      openPlatform('assets/flux.ai.delivery?attempt=' + id)
                      setDialog(null)
                    } catch (e) { setToast(e instanceof Error ? e.message : '无法重播服务发布') }
                  }}>{pass ? '3.3 服务发布 · 自动更新 Latest' : '3.3 服务发布 · 检查失败保留旧基准'}</button>)}
                  <button onClick={() => startExample('template-api-decision')}>

                    重播保存路径需要确认的分支
                  </button>
                  <button onClick={() => startExample(5)}>
                    从 IAM
                    首轮验证失败处重播
                  </button>
                  <button onClick={() => openDialog('reset')}>
                    <RotateCcw size={13} />
                    全部重新开始
                  </button>
                </div>
              </>
            )}
            {dialog === 'search' && (
              <>
                <label className="search-field">
                  <Search size={16} />
                  <input
                    autoFocus
                    value={q}
                    onChange={(e) => setQ(e.target.value)}
                    placeholder="搜索任务名称或对话内容"
                  />
                </label>
                <div className="search-results">
                  {foundExamples.length > 0 && (
                    <h3 className="search-subtitle">演示任务</h3>
                  )}
                  {foundExamples.map((e) => (
                    <button key={e.run} onClick={() => selectExample(e)}>
                      <span>
                        {e.kind} · {e.name}
                      </span>
                      <small>{e.group}</small>
                    </button>
                  ))}
                  {foundThreads.length > 0 && (
                    <h3 className="search-subtitle">会话记录</h3>
                  )}
                  {foundThreads.map(({ task: t, excerpt }) => (
                      <button key={t.id} onClick={() => openAgent(t.id)}>
                        <MessageSquare size={15} />
                        <span>
                          {t.title}
                          {excerpt && <small>{excerpt}</small>}
                        </span>
                        <Status status={t.status} />
                      </button>
                  ))}
                  {!foundThreads.length && !foundExamples.length && (
                    <p>没有找到匹配的任务。</p>
                  )}
                </div>
              </>
            )}
            {dialog === 'reset' && (
              <>
                <p className="confirm-copy">
                  恢复后会回到初始场景选择。本次演示新增的对话、实例、资产、权限申请和草稿都会清除。
                </p>
                <div className="modal-actions">
                  <button onClick={() => setDialog(resetOrigin.current)}>
                    取消
                  </button>
                  <button className="solid-button" onClick={resetWorkspace}>
                    确认全部重新开始
                  </button>
                </div>
              </>
            )}
            {dialog === 'help' && (
              <div className="help-text">
                <h3>Coding Agent</h3>
                <p>
                  在左侧选择首次接入或日常使用任务。右上角「文件」可以展开本次任务的产物树。点击回复里的文件名，可以读到该轮的报告或检查结果。点击输入框上方的建议，会按顺序发送新消息并记录回复。
                </p>
                <h3>Bits 资产平台</h3>
                <p>
                  从资产管理页复制创建指令到 Coding Agent。点 PSM 可看分析状态和有权限的配置，点实例可核对部署版本和配置快照。
                </p>
                <h3>演示范围</h3>
                <p>
                  服务树、资产分析、权限审批和实例运行均使用模拟数据。通过「演示场景」可以重播单个案例，也可以重置整套数据。
                </p>
              </div>
            )}
          </section>
        </div>
      )}
      {toast && (
        <div className="shell-toast" role="status">
          {analysisToast?.failurePath || (latestNotice?.text === toast && latestNotice.failed) ? <AlertCircle className="notice-error" size={16} /> : <Check size={16} />}
          <span>{toast}</span>
          {accessToast && (
            <button className="notice-action" onClick={() => {
              actions.readNotices([latestNotice.id])
              openAccessNotice(accessToast)
            }}>
              查看 PSM
            </button>
          )}
          {latestNotice?.environment && latestNotice.text===toast && (
            <button className="notice-action" onClick={()=>{
              setToast('')
              actions.readNotices([latestNotice.id])
              openPlatform(latestNotice.environment!.path)
            }}>查看环境</button>
          )}
          {importToast && (
            <button className="notice-action" onClick={() => {
              actions.readNotices([latestNotice.id])
              openBatchNotice(importToast.id)
            }}>
              查看结果
            </button>
          )}
          {analysisToast && (
            <button className="notice-action" onClick={() => {
              actions.readNotices([latestNotice.id])
              openAnalysisNotice(analysisToast)
            }}>
              回到任务
            </button>
          )}
          <button onClick={() => setToast('')} aria-label="关闭提示">
            <X size={13} />
          </button>
        </div>
      )}
    </div>
  )
}
export default App
