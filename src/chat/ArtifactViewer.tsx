import { SourceCode } from '../SourceCode'
import { createContext, useContext, useEffect, useMemo, useRef, useState } from 'react'
import type { CSSProperties, KeyboardEvent } from 'react'
import {
  FolderClosed,
  Check,
  ChevronDown,
  ChevronRight,
  ChevronsDownUp,
  ChevronsUpDown,
  Code2,
  Copy,
  Database,
  Download,
  Eye,
  FileCode2,
  FileJson2,
  FileText,
  Folder,
  FolderOpen,
  FolderTree,
  History,
  PanelRightClose,
  Search,
  SlidersHorizontal,
  X,
} from 'lucide-react'
import type { RunFile } from './runFiles'
import { exportReportMarkdown, isBitsDetailHref } from '../bitsEntityLinks'
import './artifactPanel.css'

type FileNavigation = (path: string) => (() => void) | undefined
const ReportFiles = createContext<FileNavigation | undefined>(undefined)

export function InlineText({ text }: { text: string }) {
  const navigateFile = useContext(ReportFiles)
  const tokens = text.split(
    /(\[[^\]\n]+\]\((?:#\/bits\/[^)\s]+|(?:\.\.?\/)?[\w./-]+)\)|`[^`\n]+`|\*\*[^*\n]+\*\*|flux\.ai\.[\w-]+|sandbox-flux-[\w-]+|sbx-flux-[\w-]+|flux_ai\b)/g,
  )
  return (
    <>
      {tokens.map((part, i) => {
        // Odd entries are matched tokens. Plain text may also begin with a bracket.
        if (i % 2 === 0) return part
        if (part.startsWith('[')) {
          const boundary = part.indexOf('](')
          const href = part.slice(boundary + 2, -1)
          const open = navigateFile?.(href)
          if (open) return <button type="button" className="art-file-inline" key={i} onClick={open}>{part.slice(1, boundary)}</button>
          if (!isBitsDetailHref(href)) return part
          return (
            <a className="art-permission-link" key={i} href={href}>
              {part.slice(1, boundary)}
            </a>
          )
        }
        if (part.startsWith('**')) return <strong key={i}>{part.slice(2, -2)}</strong>
        if (part.startsWith('`')) {
          const path = part.slice(1, -1)
          const open = navigateFile?.(path)
          if (open) return <button type="button" className="art-file-inline" key={i} onClick={open}><code>{path}</code></button>
        }
        return <code key={i}>{part.replace(/^`|`$/g, '')}</code>
      })}
    </>
  )
}
function linesBody(text: string) {
  const lines = text.split('\n'),
    nodes = []
  for (let i = 0; i < lines.length; i++) {
    const line = lines[i]
    if (!line.trim()) continue
    if (/^```/.test(line)) {
      const language = line.slice(3).trim(),
        code: string[] = []
      while (++i < lines.length && !/^```/.test(lines[i])) code.push(lines[i])
      nodes.push(
        <pre key={i} className="art-md-code" aria-label={language || '代码'}>
          <code>{code.join('\n')}</code>
        </pre>,
      )
      continue
    }
    if (line.startsWith('### ')) {
      nodes.push(<h4 key={i}>{line.slice(4)}</h4>)
      continue
    }
    if (line.startsWith('## ')) {
      nodes.push(<h3 key={i}>{line.slice(3)}</h3>)
      continue
    }
    if (line.startsWith('# ')) {
      nodes.push(<h2 key={i}>{line.slice(2)}</h2>)
      continue
    }
    if (line.startsWith('|')) {
      const table: string[][] = []
      while (i < lines.length && lines[i].startsWith('|')) {
        if (!/^\|[\s|:-]+\|$/.test(lines[i]))
          table.push(
            lines[i]
              .split('|')
              .slice(1, -1)
              .map((s) => s.trim()),
          )
        i++
      }
      i--
      if (!table.length) continue
      nodes.push(
        <div key={i} className="artifact-table">
          <table>
            <thead>
              <tr>
                {table[0].map((s, j) => (
                  <th key={j}>
                    <InlineText text={s} />
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {table.slice(1).map((row, r) => (
                <tr key={r}>
                  {row.map((s, j) => (
                    <td key={j}>
                      <InlineText text={s} />
                    </td>
                  ))}
                </tr>
              ))}
            </tbody>
          </table>
        </div>,
      )
      continue
    }
    if (line.startsWith('- ')) {
      const entries = []
      while (i < lines.length && lines[i].startsWith('- ')) {
        entries.push(lines[i].slice(2))
        i++
      }
      i--
      nodes.push(
        <ul key={i}>
          {entries.map((s, j) => (
            <li key={j}>
              <InlineText text={s} />
            </li>
          ))}
        </ul>,
      )
      continue
    }
    nodes.push(
      <p key={i}>
        <InlineText text={line} />
      </p>,
    )
  }
  return nodes
}
export function DocumentText({ text }: { text: string }) {
  return <div className="document-text">{linesBody(text)}</div>
}
export function FileReference({ file, onOpen }: { file: RunFile; onOpen: (path: string) => void }) {
  const I = file.path.endsWith('.md') ? FileText : FileCode2
  return (
    <button type="button" className="chat-file-ref" title={file.path} onClick={() => onOpen(file.path)}>
      <I size={14} />
      <span>{file.title}</span>
      <code>{file.path.split('/').at(-1)}</code>
    </button>
  )
}
type ArtifactFile = RunFile & { versions?: { id: string; label: string; body: string }[] }
type ArchivedEntry = { path: string; relative: string; title: string; turnId: string }
type TreeEntry = { path: string; title: string }
interface ViewerProps {
  otherFiles: ArchivedEntry[]
  onSnapshot: (path: string, turnId: string) => void
  workspace?: { directory: string; instance?: { id: string; status: 'running' | 'reclaimed' } }
  files: ArtifactFile[]
  path: string | null
  onSelect: (path: string | null) => void
  linkToFile?: (path: string, turnId?: string) => (() => void) | undefined
  onClose: () => void
  historical?: boolean
  snapshotId?: string
  onLive?: (path?: string | null) => void
}
type DirNode = { name: string; path: string; directories: Map<string, DirNode>; files: TreeEntry[] }
type TreeRow = {
  path: string
  name: string
  depth: number
  parent: string
  file?: TreeEntry
  expanded?: boolean
}
const basename = (path: string) => path.split('/').filter(Boolean).at(-1) ?? path
function ext(path: string) {
  return (basename(path).split('.').at(-1) ?? '').toLowerCase()
}
function fileType(path: string) {
  switch (ext(path)) {
    case 'md':
      return 'Markdown'
    case 'json':
      return 'JSON'
    case 'yaml':
    case 'yml':
      return 'YAML'
    case 'sql':
      return 'SQL'
    default:
      return '文本'
  }
}
function FileIcon({ path, size = 15 }: { path: string; size?: number }) {
  const suffix = ext(path),
    Icon =
      suffix === 'md'
        ? FileText
        : suffix === 'json'
          ? FileJson2
          : suffix === 'sql'
            ? Database
            : /ya?ml/.test(suffix)
              ? SlidersHorizontal
              : FileCode2
  return (
    <Icon aria-hidden="true" size={size} className={'art-file-icon art-ext-' + suffix} strokeWidth={1.65} />
  )
}
function directory(path: string, name: string): DirNode {
  return { path, name, directories: new Map(), files: [] }
}
function makeTree(files: TreeEntry[]) {
  const root = directory('', ''),
    folders: string[] = []
  for (const file of files) {
    const parts = file.path.split('/').filter(Boolean)
    let node = root
    for (const name of parts.slice(0, -1)) {
      const path = node.path ? node.path + '/' + name : name
      let next = node.directories.get(name)
      if (!next) {
        next = directory(path, name)
        node.directories.set(name, next)
        folders.push(path)
      }
      node = next
    }
    node.files.push(file)
  }
  return { root, folders }
}
function defaultOpen(path: string) {
  return path.split('/').length <= 2
}
function visibleRows(root: DirNode, overrides: Record<string, boolean>, searching: boolean) {
  const rows: TreeRow[] = []
  function visit(dir: DirNode, depth: number) {
    for (const folder of [...dir.directories.values()].sort((a, b) => a.name.localeCompare(b.name))) {
      const expanded = overrides[folder.path] ?? (searching || defaultOpen(folder.path))
      rows.push({ name: folder.name, path: folder.path, parent: dir.path, depth, expanded })
      if (expanded) visit(folder, depth + 1)
    }
    for (const file of [...dir.files].sort((a, b) => basename(a.path).localeCompare(basename(b.path)))) {
      rows.push({ name: basename(file.path), path: file.path, parent: dir.path, depth, file })
    }
  }
  visit(root, 1)
  return rows
}
function ArtifactTree({
  files,
  onOpen,
  lastRead,
  directory, otherFiles, onSnapshot,
}: {
  files: ArtifactFile[]
  onOpen: (file: string) => void
  lastRead?: string
  directory: string
  otherFiles: ArchivedEntry[]
  onSnapshot: ViewerProps['onSnapshot']
}) {
  const [query, setQuery] = useState(''),
    [overrides, setOverrides] = useState<Record<string, boolean>>({}),
    [searchOverrides, setSearchOverrides] = useState<Record<string, boolean>>({}),
    [focused, setFocused] = useState(lastRead ?? '')
  const treeRoot = useRef<HTMLDivElement>(null)
  const q = query.toLowerCase().trim()
  const matched = useMemo(
    () => [...files.map(file => ({ title: file.title, path: directory + '/' + file.path })), ...otherFiles]
      .filter(file => !q || (file.path + ' ' + file.title).toLowerCase().includes(q)),
    [files, directory, q, otherFiles],
  )
  const tree = useMemo(() => makeTree(matched), [matched])
  const currentOverrides = q ? searchOverrides : overrides
  const changeOverrides = q ? setSearchOverrides : setOverrides
  const rows = useMemo(() => visibleRows(tree.root, currentOverrides, !!q), [tree, currentOverrides, q])
  useEffect(() => {
    if (!lastRead) return
    const parts = lastRead.split('/').slice(0, -1)
    const parents = Object.fromEntries(parts.map((_, i) => [parts.slice(0, i + 1).join('/'), true]))
    setOverrides((previous) => ({ ...previous, ...parents }))
    setFocused(lastRead)
  }, [lastRead])
  const active = rows.some((r) => r.path === focused) ? focused : rows[0]?.path
  const expanded = tree.folders.some((p) => currentOverrides[p] ?? (!!q || defaultOpen(p)))
  function folderState(path: string, open: boolean) {
    changeOverrides((previous) => ({ ...previous, [path]: open }))
  }
  function jump(index: number) {
    const next = rows[index]
    if (!next) return
    setFocused(next.path)
    treeRoot.current?.querySelectorAll<HTMLButtonElement>('[role="treeitem"]')[index]?.focus()
  }
  function keys(e: KeyboardEvent, idx: number, row: TreeRow) {
    switch (e.key) {
      case 'ArrowDown':
        e.preventDefault()
        jump(Math.min(rows.length - 1, idx + 1))
        break
      case 'ArrowUp':
        e.preventDefault()
        jump(Math.max(0, idx - 1))
        break
      case 'Home':
        e.preventDefault()
        jump(0)
        break
      case 'End':
        e.preventDefault()
        jump(rows.length - 1)
        break
      case 'ArrowRight':
        if (row.file) break
        e.preventDefault()
        if (row.expanded) jump(idx + 1)
        else folderState(row.path, true)
        break
      case 'ArrowLeft':
        e.preventDefault()
        if (row.expanded) folderState(row.path, false)
        else if (row.parent) jump(rows.findIndex((r) => r.path === row.parent))
        break
    }
  }
  if (!files.length && !otherFiles.length)
    return (
      <div className="art-empty">
        <FolderOpen size={28} strokeWidth={1.4} />
        <strong>暂时没有文件</strong>
        <p>本次任务生成的计划、材料与验证结果会显示在这里。</p>
      </div>
    )
  return (
    <>
      <div className="art-tree-tools">
        <label>
          <Search size={14} />
          <input
            type="search"
            aria-label="查找任务文件"
            placeholder="查找文件…"
            value={query}
            onChange={(e) => {
              setQuery(e.target.value)
              setSearchOverrides({})
            }}
          />
        </label>
        <button
          className="art-icon"
          aria-label={expanded ? '折叠所有文件夹' : '展开所有文件夹'}
          title={expanded ? '折叠所有文件夹' : '展开所有文件夹'}
          disabled={!tree.folders.length}
          onClick={() => changeOverrides(Object.fromEntries(tree.folders.map((p) => [p, !expanded])))}
        >
          {expanded ? <ChevronsDownUp size={15} /> : <ChevronsUpDown size={15} />}
        </button>
      </div>
      <div className="art-tree-scroll" ref={treeRoot} role="tree" aria-label="任务文件目录">
        {rows.map((row, idx) => {
          const isFile = !!row.file,
            Glyph = row.expanded ? FolderOpen : Folder
          return (
            <button
              key={row.path}
              role="treeitem"
              data-path={row.path}
              aria-level={row.depth}
              aria-expanded={isFile ? undefined : row.expanded}
              aria-selected={row.file ? row.path === lastRead : undefined}
              tabIndex={active === row.path ? 0 : -1}
              className={
                'art-tree-row ' + (isFile ? 'leaf' : 'folder') + (row.path === lastRead ? ' last-read' : '')
              }
              style={{ '--art-depth': row.depth - 1 } as CSSProperties}
              title={row.file ? row.file.title + ' · ' + row.path : row.path}
              onFocus={() => setFocused(row.path)}
              onKeyDown={(e) => keys(e, idx, row)}
              onClick={() => {
                const archived = otherFiles.find(f => f.path === row.path)
                if (archived) onSnapshot(archived.relative, archived.turnId)
                else if (isFile) onOpen(row.path.slice(directory.length + 1))
                else folderState(row.path, !row.expanded)
              }}
            >
              {row.depth > 1 && <i className="art-tree-guide" aria-hidden="true" />}
              {isFile ? (
                <>
                  <i className="art-spacer" />
                  <FileIcon path={row.path} />
                </>
              ) : (
                <>
                  {row.expanded ? <ChevronDown size={12} /> : <ChevronRight size={12} />}
                  <Glyph className="art-folder-icon" size={15} strokeWidth={1.6} />
                </>
              )}
              <span>{row.name}</span>

            </button>
          )
        })}
        {!rows.length && <p className="art-no-results">没有匹配的文件</p>}
      </div>
    </>
  )
}
type Json = null | string | number | boolean | Json[] | { [key: string]: Json }
function JsonNode({ name, value, depth }: { name: string; value: Json; depth: number }) {
  if (value === null || typeof value !== 'object')
    return (
      <div className="art-json-value">
        <b>{name}</b>
        <code className={typeof value === 'string' ? 'art-syntax-string' : 'art-syntax-literal'}>
          {JSON.stringify(value)}
        </code>
      </div>
    )
  const entries = Object.entries(value)
  return (
    <details className="art-json-group" open={depth === 0}>
      <summary>
        <ChevronRight size={12} />
        <b>{name}</b>
        <small>{Array.isArray(value) ? '[' + entries.length + ']' : '{' + entries.length + '}'}</small>
      </summary>
      <div>
        {entries.map(([key, val]) => (
          <JsonNode key={key} name={key} value={val} depth={depth + 1} />
        ))}
      </div>
    </details>
  )
}
function Preview({ file, body }: { file: ArtifactFile; body: string }) {
  const type = fileType(file.path)
  if (type === 'Markdown') return <DocumentText text={body} />
  if (type === 'JSON') {
    try {
      const value: Json = JSON.parse(body)
      return (
        <div className="art-json">
          <JsonNode name={basename(file.path)} value={value} depth={0} />
        </div>
      )
    } catch {
      /* Malformed JSON is still readable in text form. */
    }
  }
  return <SourceCode body={body} type={type} preview />
}
async function copyBody(body: string) {
  if (navigator.clipboard?.writeText)
    try {
      await navigator.clipboard.writeText(body)
      return true
    } catch {
      /* Use selection copying when Clipboard API is unavailable. */
    }
  const input = document.createElement('textarea'),
    previous = document.activeElement as HTMLElement | null
  input.value = body
  input.style.position = 'fixed'
  input.style.opacity = '0'
  const host = document.querySelector('dialog.artifact-dock[open]') ?? document.body
  host.append(input)
  try {
    input.select()
    return document.execCommand('copy')
  } catch {
    return false
  } finally {
    input.remove()
    previous?.focus()
  }
}
function ArtifactReader({ file, historical, linkToFile }: {
  file: ArtifactFile
  historical: boolean
  linkToFile?: ViewerProps['linkToFile']
}) {
  const [raw, setRaw] = useState(false),
    [revision, setRevision] = useState(''),
    [notice, setNotice] = useState('')
  const selected = file.versions?.find((v) => v.id === revision)
  const body = selected?.body ?? file.body,
    type = fileType(file.path),
    name = basename(file.path)
  const exportBody = type === 'Markdown' && typeof window !== 'undefined'
    ? exportReportMarkdown(body, window.location.href) : body
  const fileLink: FileNavigation = (path) => {
    if (!/^(?:\.\.?\/)?[\w.-]+(?:\/[\w.-]+)*\.[\w]+$/.test(path)) return
    const target = path.startsWith('.') ? new URL(path, 'https://workspace.invalid/' + file.path).pathname.slice(1) : path
    return linkToFile?.(target, revision || undefined)
  }
  const contentRef = useRef<HTMLDivElement>(null)
  useEffect(() => {
    contentRef.current?.scrollTo(0, 0)
    setNotice('')
  }, [file.path, revision, raw, body])
  useEffect(() => {
    if (!notice) return
    const timer = window.setTimeout(() => setNotice(''), 1900)
    return () => clearTimeout(timer)
  }, [notice])
  function download() {
    const mime = type === 'JSON' ? 'application/json' : type === 'Markdown' ? 'text/markdown' : 'text/plain'
    const href = URL.createObjectURL(new Blob([exportBody], { type: mime + ';charset=utf-8' })),
      anchor = document.createElement('a')
    anchor.href = href
    anchor.download = name
    document.body.append(anchor)
    anchor.click()
    anchor.remove()
    window.setTimeout(() => URL.revokeObjectURL(href), 1000)
    setNotice('已下载 ' + name)
  }
  return (
    <>
      <div className="art-reader-heading">
        <div>
          <FileIcon path={file.path} size={17} />
          <h2 title={name} tabIndex={-1}>
            {name}
          </h2>
        </div>
        <p title={file.path}>{file.path.includes('/') ? file.path : file.title}</p>
      </div>
      <div className="art-reader-tools">
        <div className="art-display-mode" role="group" aria-label="文件显示方式">
          <button aria-pressed={!raw} onClick={() => setRaw(false)}>
            <Eye size={13} />
            预览
          </button>
          <button aria-pressed={raw} onClick={() => setRaw(true)}>
            <Code2 size={13} />
            源码
          </button>
        </div>
        <div className="art-operations">
          <button
            className="art-icon"
            title="复制文件内容"
            aria-label="复制文件内容"
            onClick={async () =>
              setNotice((await copyBody(exportBody)) ? '已复制文件内容' : '请在源码视图中选中并复制内容')
            }
          >
            {notice === '已复制文件内容' ? <Check size={14} /> : <Copy size={14} />}
          </button>
          <button className="art-icon" title="下载文件" aria-label="下载文件" onClick={download}>
            <Download size={15} />
          </button>
        </div>
      </div>
      {!!file.versions?.length && (
        <label className="art-revisions">
          <History size={13} />
          文件版本
          <select
            aria-label="文件版本"
            value={selected?.id ?? ''}
            onChange={(e) => setRevision(e.target.value)}
          >
            <option value="">{[historical ? '此轮' : '当前', file.revisionLabel || '版本'].join(' · ')}</option>
            {file.versions.map((v) => (
              <option key={v.id} value={v.id}>
                {v.label}
              </option>
            ))}
          </select>
        </label>
      )}
      {selected && (
        <div className="art-historical">
          <History size={13} />
          <span>正在查看历史版本</span>
          <button onClick={() => setRevision('')}>{historical ? '返回此轮版本' : '查看当前版本'}<ChevronRight size={12} /></button>
        </div>
      )}
      <div
        className="art-reader-content"
        ref={contentRef}
        tabIndex={0}
        aria-label={raw ? '文件源码' : '文件预览'}
      >
        {raw ? <SourceCode body={exportBody} type={type} /> : <ReportFiles.Provider value={fileLink}><Preview file={file} body={body} /></ReportFiles.Provider>}
      </div>
      <footer className="art-file-stats">
        <span>{type}</span>
        <span>{body.replace(/\n$/, '').split('\n').length} 行</span>
        <span>{new Blob([body]).size.toLocaleString()} B</span>
      </footer>
      {!!notice && (
        <div className="art-feedback" role="status">
          {notice}
        </div>
      )}
    </>
  )
}
export default function ArtifactViewer({
  files,
  workspace, otherFiles, onSnapshot,
  path,
  onSelect,
  linkToFile,
  onClose,
  historical = false,
  snapshotId,
  onLive,
}: ViewerProps) {
  const [compact, setCompact] = useState(() => window.matchMedia('(max-width: 900px)').matches)
  const [treeHidden, setTreeHidden] = useState(false)
  const directory = workspace?.directory ?? '.capsid'
  const modal = useRef<HTMLDialogElement>(null)
  const panel = useRef<HTMLElement>(null)
  const previousPath = useRef<string | undefined>(undefined)
  const opener = useRef(document.activeElement instanceof HTMLElement ? document.activeElement : null)
  const selected = path ? files.find((f) => f.path === path) : undefined
  useEffect(() => {
    const query = window.matchMedia('(max-width: 900px)')
    const sync = () => setCompact(query.matches)
    query.addEventListener('change', sync)
    return () => query.removeEventListener('change', sync)
  }, [])
  useEffect(() => {
    if (compact) {
      const el = modal.current
      el?.showModal()
      return () => {
        el?.close()
      }
    }
  }, [compact])
  useEffect(() => {
    const host = compact ? modal.current : panel.current
    if (selected) {
      previousPath.current = selected.path

      host?.querySelector<HTMLElement>('.art-reader-heading h2')?.focus({ preventScroll: true })
    } else if (previousPath.current) {
      const item = Array.from(host?.querySelectorAll<HTMLButtonElement>('[role="treeitem"]') ?? []).find(
        (el) => el.dataset.path === directory + '/' + previousPath.current,
      )
      ;(item ?? host?.querySelector<HTMLInputElement>('.art-tree-tools input'))?.focus({
        preventScroll: true,
      })
      previousPath.current = undefined
    }
  }, [selected?.path, compact])
  function closePanel() {
    onClose()
    const preferred = opener.current
    requestAnimationFrame(() => {
      const target =
        preferred?.isConnected && preferred !== document.body && !preferred.closest('.artifact-dock')
          ? preferred
          : document.querySelector<HTMLElement>('[aria-controls="sandbox-artifact-panel"]')
      target?.focus({ preventScroll: true })
    })
  }
  function body() {
    return (
      <>
        <header className="art-panel-head">
          <div>
            <FolderTree size={16} />
            <h2>任务文件</h2>
          </div>
          <small>{files.length + otherFiles.length}</small>
          {selected && <button className="art-icon art-tree-switch" title={compact ? '返回文件树' : treeHidden ? '显示文件树' : '收起文件树'}
            aria-label={compact ? '返回文件树' : treeHidden ? '显示文件树' : '收起文件树'}
            onClick={() => compact ? onSelect(null) : setTreeHidden(!treeHidden)}><FolderClosed size={16}/></button>}
          <button
            aria-label="关闭文件面板"
            className="art-close art-icon"
            title="关闭文件面板"
            onClick={closePanel}
          >
            {compact ? <X size={17} /> : <PanelRightClose size={16} />}
          </button>
        </header>
        {historical && (
          <div className="art-historical">
            <History size={13} />
            <span>{selected?.revisionLabel ? '此轮快照 · ' + selected.revisionLabel : '此轮文件快照'}</span>
            {onLive && (
              <button onClick={() => onLive(selected?.path ?? null)}>
                {selected ? '查看当前版本' : '返回当前文件树'}
                <ChevronRight size={12} />
              </button>
            )}
          </div>
        )}
        <div className="art-split">
          <div className="art-tree-container" hidden={!!selected && (compact || treeHidden)}>
            <ArtifactTree files={files} otherFiles={otherFiles} onSnapshot={onSnapshot} directory={directory} onOpen={onSelect} lastRead={selected && directory + '/' + selected.path} />
          </div>
          <div className="art-preview-pane" hidden={compact && !selected}>
            {!selected && <div className="art-empty"><FolderOpen size={25} /><strong>选择文件以预览</strong></div>}
            {selected && (
          <ArtifactReader
            key={(snapshotId ?? (historical ? 'snapshot' : 'current')) + '|' + selected.path}
            file={selected}
            linkToFile={linkToFile}
            historical={historical}
          />
        )}
          </div>
        </div>
      </>
    )
  }
  return compact ? (
    <dialog
      id="sandbox-artifact-panel"
      ref={modal}
      className="artifact-dock art-mobile"
      aria-label="任务文件"
      onCancel={(e) => {
        e.preventDefault()
        closePanel()
      }}
      onClick={(e) => {
        if (e.target === modal.current) {
          const rect = modal.current.getBoundingClientRect()
          if (
            e.clientX < rect.left ||
            e.clientX > rect.right ||
            e.clientY < rect.top ||
            e.clientY > rect.bottom
          )
            closePanel()
        }
      }}
    >
      {body()}
    </dialog>
  ) : (
    <aside
      id="sandbox-artifact-panel"
      ref={panel}
      aria-label="任务文件"
      className="artifact-dock"
      onKeyDown={(e) => {
        if (e.key === 'Escape') {
          e.preventDefault()
          closePanel()
        }
      }}
    >
      {body()}
    </aside>
  )
}
