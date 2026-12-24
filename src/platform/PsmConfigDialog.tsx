import { useId, useLayoutEffect, useRef, useState } from 'react'
import { ChevronDown, ChevronRight, File, FileCode2, FileJson, Folder } from 'lucide-react'
import type { EnvironmentDirectory } from '../types'
import { FileReader } from './FileConfigViewer'
import { PlatformDialog } from './PlatformDialog'
import './psmConfigDialog.css'

type DirectoryFile = EnvironmentDirectory['files'][number]
type Selection = { index: number; path: string }
type Props = {
  psm: string
  directories: EnvironmentDirectory[]
  handoff?: (path: string) => void
  close: () => void
}

const basename = (path: string) => path.split('/').at(-1) || path
const isData = (path: string) => /^(?:payloads\/)?data\//.test(path)

function initialSelection(directories: EnvironmentDirectory[]): Selection {
  const preferred = directories.findIndex(d => d.cluster === 'default' && d.files.length)
  const index = preferred >= 0 ? preferred : directories.findIndex(d => d.files.length)
  const files = directories[index]?.files ?? []
  const main = files.find(f => f.path === 'sandbox.yaml') ?? files.find(f => f.path === 'sandbox-spec.yaml')
  return { index, path: main?.path ?? files[0]?.path ?? '' }
}

export function PsmConfigDialog({ psm, directories, handoff, close }: Props) {
  const [selection, setSelection] = useState(() => initialSelection(directories))
  const [collapsed, setCollapsed] = useState<Set<string>>(() => new Set(
    directories.length <= 2 ? [] : directories.flatMap((_, i) => i === selection.index ? [] : [String(i)]),
  ))
  const nav = useRef<HTMLElement>(null)
  const focusTarget = useRef(false)
  const sectionId = useId()
  const { index, path } = selection
  const directory = directories[index]
  const file = directory?.files.find(item => item.path === path)
  const paths = new Set(directory?.files.map(item => item.path))
  const longNames = directories.some(d => d.files.some(f => basename(f.path).length > 18))

  // References must stay in the active cluster, even if another has the same path.
  function follow(target: string) {
    if (!paths.has(target)) return
    setCollapsed(prev => {
      const next = new Set(prev)
      next.delete(String(index))
      if (isData(target)) next.delete(index + '-data')
      return next
    })
    focusTarget.current = true
    setSelection({ index, path: target })
  }

  useLayoutEffect(() => {
    if (!focusTarget.current) return
    focusTarget.current = false
    nav.current?.querySelector<HTMLButtonElement>('[aria-current]')?.focus()
  }, [index, path])

  function disclosure(key: string, label: string, active: boolean, folder = false) {
    const open = !collapsed.has(key)
    const Chevron = open ? ChevronDown : ChevronRight
    return (
      <button type="button" aria-expanded={open} aria-controls={sectionId + key}
        data-selected={!open && active || undefined} onClick={() => {
          const next = new Set(collapsed)
          if (open) next.add(key)
          else next.delete(key)
          setCollapsed(next)
        }}>
        <Chevron size={14} aria-hidden />
        {folder && <Folder size={15} aria-hidden />}
        <span>{label}</span>
      </button>
    )
  }

  function clusterFiles({ files, cluster }: EnvironmentDirectory, i: number) {
    const label = cluster || (directories.length > 1 ? '未标注集群 ' + (i + 1) : '')
    const key = String(i)
    const dataKey = key + '-data'
    const names = new Set<string>()
    const duplicates = new Set<string>()
    const roots: DirectoryFile[] = []
    const data: DirectoryFile[] = []
    for (const item of files) {
      const name = basename(item.path)
      if (names.has(name)) duplicates.add(name)
      names.add(name)
      const group = isData(item.path) ? data : roots
      group.push(item)
    }
    function entry(item: DirectoryFile) {
      const name = basename(item.path)
      const Icon = /\.ya?ml$/i.test(name) ? FileCode2 : /\.json$/i.test(name) ? FileJson : File
      return (
        <button type="button" key={item.path} aria-current={index === i && path === item.path ? 'true' : undefined}
          onClick={() => setSelection({ index: i, path: item.path })} title={item.path}>
          <Icon size={15} aria-hidden />
          <span>{duplicates.has(name) ? item.path : name}</span>
        </button>
      )
    }

    return (
      <div className="psm-cluster" key={key} role="group" aria-label={label || psm}>
        {label && disclosure(key, label, index === i)}
        <div id={sectionId + key} className={label ? 'psm-branch' : undefined} hidden={!!label && collapsed.has(key)}>
          {roots.map(entry)}
          {data.length > 0 && <>
            {disclosure(dataKey, 'data', index === i && isData(path), true)}
            <div className="psm-branch" id={sectionId + dataKey} hidden={collapsed.has(dataKey)}>
              {data.map(entry)}
            </div>
          </>}
          {!files.length && <p className="pf-help">暂无配置</p>}
        </div>
      </div>
    )
  }

  return (
    <PlatformDialog title="完整配置" variant="reader" wide className="psm-config-dialog config-browser" close={close}>
      <div className="pf-file-viewer" data-long-names={longNames || undefined}>
        <nav aria-label="配置文件" className="psm-directory" ref={nav}>
          <h3 title={psm}>{psm}</h3>
          <div className="pf-file-list">{directories.map(clusterFiles)}</div>
        </nav>
        {file ? (
          <FileReader file={{ ...file, id: index + '/' + path, name: path }} references={paths} onOpen={follow}
            onHandoff={handoff && (() => handoff([psm, directories[index].cluster, path].filter(Boolean).join('/')))} />
        ) : <p className="pf-help">暂无配置</p>}
      </div>
    </PlatformDialog>
  )
}
