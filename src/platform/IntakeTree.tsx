import { useEffect, useRef } from 'react'
import { ServiceSearch } from './ServiceSearch'
import { classifyIntake, directoryNodes, isIntakeSelectable, servicesInNode } from '../psmIntake'
import type { DemoState } from '../types'
import { CandidateStatus } from './PsmInput'
import './intakeTree.css'

interface IntakeTreeProps {
  state: DemoState
  templateSelection?: ReadonlySet<string>
  query: string
  setQuery: (query: string) => void
  node: string
  setNode: (id: string) => void
  selected: string[]
  setSelected: (services: string[]) => void
}

const words = (value: string) =>
  value
    .toLocaleLowerCase()
    .trim()
    .split(/[\s/／>＞›\\]+/u)
    .filter(Boolean)
type DirectoryNode = (typeof directoryNodes)[number]

export function rankedNodes(query: string) {
  const tokens = words(query)
  if (!tokens.length) return []
  const term = tokens.join('/')
  const matches = directoryNodes.filter((item) => {
    const haystack = words(item.name + ' ' + item.path + ' ' + item.id)
    return tokens.every((token) => haystack.some((word) => word.includes(token)))
  })
  const exact = (item: DirectoryNode) =>
    [item.id, item.name, item.path].some((value) => words(value).join('/') === term)
  return matches.sort((a, b) => Number(exact(b)) - Number(exact(a)))
}

export function IntakeTree({
  state,
  query,
  setQuery,
  node,
  setNode,
  selected,
  setSelected,
  templateSelection,
}: IntakeTreeProps) {
  const selectAll = useRef<HTMLInputElement>(null)
  const current = directoryNodes.find((item) => item.id === node)
  // A template can reference any TCE service, including an active or published one.
  function nodeRows(id: string) {
    return servicesInNode(state, id).map((item) => {
      const candidate = templateSelection ? undefined : classifyIntake(state, item.psm)
      const added = !!templateSelection?.has(item.psm)
      return { item, candidate, added, canSelect: candidate ? isIntakeSelectable(candidate) : !added }
    })
  }
  const rows = current ? nodeRows(current.id) : []
  // Preserve directory order within each group, keeping actionable rows in view.
  if (templateSelection) rows.sort((a, b) => Number(a.added) - Number(b.added))
  const eligible = rows.filter((row) => row.canSelect).map((row) => row.item.psm)
  const picked = eligible.filter((psm) => selected.includes(psm))
  const allPicked = eligible.length > 0 && picked.length === eligible.length

  useEffect(() => {
    if (current && picked.length !== selected.length) setSelected(picked)
  }, [current, picked, selected.length, setSelected])

  useEffect(() => {
    if (selectAll.current) selectAll.current.indeterminate = picked.length > 0 && !allPicked
  }, [picked.length, allPicked])

  return (
    <section className="intake-tree" aria-label="引用服务树">
      <ServiceSearch
        label="服务树节点"
        placeholder="搜索服务树节点（仅 TCE 服务）"
        value={current?.path ?? query}
        completed={!!current}
        clearLabel="清空服务树节点"
        onChange={(next) => {
          if (current) {
            setNode('')
            setSelected([])
          }
          setQuery(next)
        }}
        lookup={(term) =>
          rankedNodes(term).map((item) => ({
            key: item.id,
            name: item.path,
            secondary: item.id,
          }))
        }
        choose={(id) => {
          setNode(id)
          setSelected(
            nodeRows(id)
              .filter((row) => row.canSelect)
              .map((row) => row.item.psm),
          )
          setQuery('')
        }}
        noMatch={() => '未找到匹配的服务树节点'}
      />
      {current && !rows.length && (
        <p className="intake-tree-empty" role="status">
          此节点下没有 TCE 服务
        </p>
      )}
      {current && rows.length > 0 && (
        <div className="intake-tree-services">
          <div className="intake-tree-services-head">
            <label>
              <input
                type="checkbox"
                ref={selectAll}
                aria-label="全选 TCE 服务"
                disabled={!eligible.length}
                checked={allPicked}
                onChange={() => setSelected(allPicked ? [] : eligible)}
              />
              TCE 服务
            </label>
            <span aria-live="polite">共 {rows.length} 项</span>
          </div>
          {rows.map(({ item, candidate, added, canSelect }) => {
            const hint = candidate?.kind === 'processing' ? '此服务已提交，无需重复选择。' : undefined
            return (
              <div className="intake-tree-service" key={item.psm}>
                <label title={hint}>
                  <input
                    type="checkbox"
                    aria-label={item.psm}
                    aria-description={hint}
                    checked={added || (canSelect && selected.includes(item.psm))}
                    disabled={!canSelect}
                    onChange={(e) =>
                      setSelected(
                        e.target.checked ? [...picked, item.psm] : picked.filter((p) => p !== item.psm),
                      )
                    }
                  />
                  <code>{item.psm}</code>
                </label>
                <div className="intake-tree-state">
                  {added ? '已添加' : candidate && <CandidateStatus candidate={candidate} />}
                </div>
              </div>
            )
          })}
        </div>
      )}
    </section>
  )
}

export default IntakeTree
