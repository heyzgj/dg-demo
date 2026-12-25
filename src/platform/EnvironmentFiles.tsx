import { useEffect, useLayoutEffect, useRef, useState } from 'react'
import {
  ChevronDown,
  ChevronRight,
  CircleAlert,
  CircleCheck,
  File,
  FileCode2,
  FileJson,
  Folder,
  Pencil,
} from 'lucide-react'
import { isMap, parseDocument } from 'yaml'
import { SourceCode } from '../SourceCode'
import { CopyAction } from './CopyAction'
import { PlatformDialog } from './PlatformDialog'
import './fileConfigViewer.css'
import './psmConfigDialog.css'
import './environmentDocument.css'
import './environmentFiles.css'

type Entry = { path: string; raw: string }
type Props = {
  files: Entry[]
  version: number
  path: string
  onSelect: (path: string) => void
  onSubmit: (files: Entry[]) => void
  editable: boolean
  busy: boolean
  error?: string
  onDirtyChange?: (dirty: boolean) => void
  recovery?: Entry[]
}

function language(path: string) {
  if (/\.ya?ml$/i.test(path)) return 'YAML'
  if (/\.json$/i.test(path)) return 'JSON'
  if (/\.sql$|\/rds\.dat$/i.test(path)) return 'SQL'
  return '文本'
}

// Validate changed source files only. References and shared resources are checked together on submit.
function checkFile({ path, raw }: Entry) {
  const type = language(path)
  if (type !== 'YAML' && type !== 'JSON') return
  if (!raw.trim()) return { message: '文件内容不能为空', line: 1 }
  if (type === 'YAML') {
    const doc = parseDocument(raw)
    const issue = doc.errors[0]
    if (issue)
      return {
        message: issue.code === 'DUPLICATE_KEY' ? '存在重复的配置项' : 'YAML 格式有误，请检查缩进和键值',
        line: issue.linePos?.[0]?.line,
      }
    if (/\/sandbox(-spec)?\.ya?ml$/i.test(path) && !isMap(doc.contents)) {
      return { message: '环境配置应为 YAML 键值对', line: 1 }
    }
  } else {
    let value: unknown
    try {
      value = JSON.parse(raw)
    } catch (e) {
      const msg = e instanceof Error ? e.message : ''
      const position = msg.match(/position (\d+)/i)?.[1]
      const line = position
        ? raw.slice(0, Number(position)).split('\n').length
        : Number(msg.match(/line (\d+)/i)?.[1])
      return { message: 'JSON 格式有误，请检查引号、逗号和括号', line: line || undefined }
    }
    if (/\/traffic\.json$/i.test(path) && (!value || typeof value !== 'object' || Array.isArray(value))) {
      return { message: '流量配置应为 JSON 对象', line: 1 }
    }
  }
}

function Directory({
  paths,
  active,
  changes,
  choose,
}: {
  paths: string[]
  active: string
  changes: Map<string, string> | null
  choose: (path: string) => void
}) {
  const nav = useRef<HTMLElement>(null)
  const [collapsed, setCollapsed] = useState(
    () => new Set(paths.map((path) => path.split('/')[0]).filter((psm) => !active.startsWith(psm + '/'))),
  )
  useLayoutEffect(() => {
    setCollapsed((prev) => {
      const hidden = [...prev].filter((dir) => !active.startsWith(dir + '/'))
      return hidden.length === prev.size ? prev : new Set(hidden)
    })
  }, [active])
  useLayoutEffect(() => {
    nav.current?.querySelector('[aria-current]')?.scrollIntoView({ block: 'nearest' })
  }, [active, collapsed])

  function branch(items: string[], prefix = ''): React.ReactNode {
    const groups = new Map<string, string[]>()
    for (const item of items) {
      const name = item.slice(prefix.length).split('/')[0]
      if (!groups.has(name)) groups.set(name, [])
      groups.get(name)!.push(item)
    }
    return [...groups].map(([name, children]) => {
      const key = prefix + name
      const file = key === children[0]
      const open = !collapsed.has(key)
      const Icon = file
        ? language(name) === 'YAML'
          ? FileCode2
          : language(name) === 'JSON'
            ? FileJson
            : File
        : open
          ? ChevronDown
          : ChevronRight
      const dirty = (file || !open) && children.some((path) => changes?.has(path))
      function toggle() {
        if (file) return choose(key)
        const next = new Set(collapsed)
        if (open) next.add(key)
        else next.delete(key)
        setCollapsed(next)
      }
      return (
        <div key={key}>
          <button
            type="button"
            title={key}
            onClick={toggle}
            aria-current={file && active === key ? 'true' : undefined}
            aria-description={dirty ? '已修改' : undefined}
            aria-expanded={file ? undefined : open}
            data-selected={(!open && active.startsWith(key + '/')) || undefined}
          >
            <Icon size={file ? 15 : 14} aria-hidden />
            {!file && prefix.split('/').length > 2 && <Folder size={15} aria-hidden />}
            <span>{name}</span>
            {dirty && <i className="env-change" aria-hidden />}
          </button>
          {!file && open && (
            <div className="psm-branch" role="group" aria-label={name}>
              {branch(children, key + '/')}
            </div>
          )}
        </div>
      )
    })
  }
  return (
    <nav className="psm-directory" aria-label="配置文件目录" ref={nav}>
      <h3>文件目录</h3>
      <div className="pf-file-list">{branch(paths)}</div>
    </nav>
  )
}

export function EnvironmentFiles({
  files,
  version,
  path,
  onSelect,
  onSubmit,
  editable,
  busy,
  error,
  onDirtyChange,
  recovery,
}: Props) {
  const [changes, setChanges] = useState<Map<string, string> | null>(null)
  const [confirm, setConfirm] = useState(false)
  const [problem, setProblem] = useState<{ path: string; message: string; line?: number }>()
  const [submitted, setSubmitted] = useState(false)
  const [saved, setSaved] = useState<{ version: number; path: string }>()
  const baseVersion = useRef(version)
  function beginEdit(draft: Map<string, string>) {
    baseVersion.current = version
    setSaved(undefined)
    setStaleError(draft.size ? undefined : error)
    setChanges(draft)
  }
  const [staleError, setStaleError] = useState<string>()
  const source = useRef<HTMLDivElement>(null)
  const input = useRef<HTMLTextAreaElement>(null)
  const gutter = useRef<HTMLDivElement>(null)
  const positions = useRef(new Map<string, ScrollToOptions>())
  const file = files.find((f) => f.path === path) ?? files[0]
  const active = file?.path ?? ''
  const editing = editable && changes !== null
  const savedHere = saved?.version === version && saved.path === active && !busy && !editing
  const changedCount = changes?.size ?? 0
  const dirty = changedCount > 0
  const recoverable = new Map<string, string>()
  if (editable && !editing && recovery) {
    const originals = new Map(files.map((f) => [f.path, f.raw]))
    for (const draft of recovery) {
      if (originals.has(draft.path) && originals.get(draft.path) !== draft.raw) {
        recoverable.set(draft.path, draft.raw)
      }
    }
  }
  useEffect(() => {
    onDirtyChange?.(dirty)
  }, [dirty, onDirtyChange])

  function reset() {
    setConfirm(false)
    setProblem(undefined)
    setChanges(null)
    setStaleError(error)
    setSubmitted(false)
  }

  useEffect(() => {
    if (!submitted || busy || !changes) return
    if (error) {
      setSubmitted(false)
      const target = [...changes.keys()].find((key) => error.includes(key))
      if (target && target !== active) onSelect(target)
    }
    // The parent may enqueue the check after the click. Wait for the published
    // files before clearing the draft, even if the busy flag hasn't arrived yet.
    else if (
      version > baseVersion.current &&
      [...changes].every(([key, raw]) => files.some((f) => f.path === key && f.raw === raw))
    ) {
      reset()
      setSaved({ version, path: active })
    }
  }, [submitted, busy, error, files, changes, active, onSelect, version])
  useEffect(() => {
    if (!dirty || busy) return
    function warn(e: BeforeUnloadEvent) {
      e.preventDefault()
      e.returnValue = true
    }
    window.addEventListener('beforeunload', warn)
    return () => window.removeEventListener('beforeunload', warn)
  }, [dirty, busy])
  useLayoutEffect(() => {
    const pane = editing ? input.current : source.current
    if (!pane) return
    pane.scrollTo(positions.current.get(active) ?? { top: 0, left: 0 })
    if (editing) input.current?.focus({ preventScroll: true })
  }, [active, editing])
  useLayoutEffect(() => {
    const field = input.current
    if (!field || !problem || active !== problem.path) return
    field.focus({ preventScroll: true })
    if (problem.line) {
      const lines = field.value.split('\n')
      const start = lines.slice(0, problem.line - 1).reduce((n, line) => n + line.length + 1, 0)
      field.setSelectionRange(start, start + (lines[problem.line - 1]?.length ?? 0))
      field.scrollTop = (problem.line - 3) * parseFloat(getComputedStyle(field).lineHeight)
    }
  }, [problem, active])

  if (!file) return <p className="pf-help">暂无配置文件</p>
  const root = active.split('/').slice(0, 2).join('/') + '/'
  const refs = new Set(files.filter((f) => f.path.startsWith(root)).map((f) => f.path.slice(root.length)))
  const raw = editing ? (changes.get(active) ?? file.raw) : file.raw
  function remember(target: HTMLElement) {
    positions.current.set(active, { top: target.scrollTop, left: target.scrollLeft })
    if (gutter.current) gutter.current.scrollTop = target.scrollTop
  }
  function modify(value: string) {
    const next = new Map(changes)
    if (value === file.raw) next.delete(active)
    else next.set(active, value)
    setChanges(next)
    if (problem?.path === active) setProblem(undefined)
    setSubmitted(false)
    setStaleError(error)
  }
  function submit() {
    if (!changes?.size || !editable || busy) return
    const updated = files.map((f) => ({ ...f, raw: changes.get(f.path) ?? f.raw }))
    for (const f of updated) {
      if (!changes.has(f.path)) continue
      const issue = checkFile(f)
      if (issue) {
        setProblem({ ...issue, path: f.path })
        if (active !== f.path) onSelect(f.path)
        return
      }
    }
    setProblem(undefined)
    setStaleError(undefined)
    setSubmitted(true)
    onSubmit(updated)
  }
  const stale = editing && !submitted && baseVersion.current !== version
  const failure = stale
    ? '配置版本已更新，请复制需要保留的修改，再取消编辑并重新打开最新配置。'
    : problem
      ? (problem.path !== active ? problem.path + ' · ' : '') +
        (problem.line ? '第 ' + problem.line + ' 行，' : '') +
        problem.message
      : error && (!editing || error !== staleError) && !busy
        ? error + (recovery ? '原配置仍可用。' : '')
        : undefined
  return (
    <div className="env-doc config-browser env-files">
      <div className="pf-file-viewer">
        <Directory paths={files.map((f) => f.path)} active={active} changes={changes} choose={onSelect} />
        <section className="pf-file-reader" aria-label="配置原文" aria-busy={busy}>
          <header>
            <code title={active}>
              <span className="env-file-prefix">{active.slice(0, active.lastIndexOf('/') + 1)}</span>
              {active.slice(active.lastIndexOf('/') + 1)}
            </code>
            {!editing && (
              <CopyAction
                key={active}
                className="pf-text-btn"
                label="复制原文"
                caption="复制"
                value={raw}
                iconSize={13}
              />
            )}
            {editable && !editing && !busy && (
              <button type="button" className="pf-btn" onClick={() => beginEdit(new Map())}>
                <Pencil size={13} aria-hidden />
                编辑
              </button>
            )}
            {editing && (
              <>
                {!busy && (
                  <button
                    type="button"
                    className="pf-btn"
                    onClick={() => (dirty ? setConfirm(true) : reset())}
                  >
                    取消
                  </button>
                )}
                <button
                  type="button"
                  className="pf-btn primary"
                  disabled={busy || !dirty || stale}
                  onClick={submit}
                >
                  {busy ? '检查中…' : '保存并检查'}
                </button>
              </>
            )}
          </header>
          {editing ? (
            <div className="env-editor" key={active}>
              <div className="env-lines" aria-hidden ref={gutter}>
                {raw
                  .split('\n')
                  .map((_, i) => i + 1)
                  .join('\n')}
              </div>
              <textarea
                ref={input}
                aria-label={'编辑 ' + active}
                wrap="off"
                spellCheck={false}
                readOnly={busy}
                value={raw}
                aria-invalid={problem?.path === active}
                onChange={(e) => modify(e.currentTarget.value)}
                onScroll={(e) => remember(e.currentTarget)}
              />
            </div>
          ) : (
            <div
              key={active}
              className="pf-source-scroll"
              tabIndex={0}
              aria-label={active}
              ref={source}
              onScroll={(e) => remember(e.currentTarget)}
            >
              <SourceCode
                body={raw}
                type={language(active)}
                references={refs}
                onOpen={(target) => onSelect(root + target)}
              />
            </div>
          )}
          {(editing || failure || busy || savedHere) && (
            <footer>
              {failure ? (
                <span role="alert" className="pf-error">
                  <CircleAlert size={15} />
                  {failure}
                </span>
              ) : savedHere ? (
                <span role="status" className="env-save-success">
                  <CircleCheck size={15} />
                  配置已更新，仅对新启动的实例生效。
                </span>
              ) : (
                <span role="status">
                  {busy
                    ? '正在检查配置，当前配置仍可使用。'
                    : (changedCount > 1 ? '已修改 ' + changedCount + ' 个文件。' : '') +
                      '检查通过后，新启动的实例将使用这份配置。'}
                </span>
              )}
              {recoverable.size > 0 && !busy && (
                <button
                  type="button"
                  className="pf-text-btn"
                  onClick={() => {
                    beginEdit(recoverable)
                    if (!recoverable.has(active)) onSelect([...recoverable.keys()][0])
                  }}
                >
                  恢复草稿
                </button>
              )}
            </footer>
          )}
        </section>
      </div>
      {confirm && (
        <PlatformDialog
          title="放弃未提交的修改？"
          className="pf-preheat"
          close={() => setConfirm(false)}
          actions={
            <>
              <button type="button" className="pf-btn" onClick={reset}>
                放弃修改
              </button>
              <button
                type="button"
                className="pf-btn primary"
                data-initial-focus
                onClick={() => setConfirm(false)}
              >
                继续编辑
              </button>
            </>
          }
        >
          已修改的 {changedCount} 个文件将恢复到编辑前的内容。
        </PlatformDialog>
      )}
    </div>
  )
}
