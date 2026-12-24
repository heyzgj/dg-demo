import { useEffect, useMemo } from 'react'
import { X } from 'lucide-react'
import { PsmSearchField } from './PsmFields'
import {
  classifyIntake,
  directoryObject,
  isIntakeOnboarded,
  isIntakeSelectable,
  searchServices,
} from '../psmIntake'
import type { IntakeCandidate } from '../psmIntake'
import type { DemoState } from '../types'
import { StatusIndicator } from './ui'

type Props = {
  state: DemoState
  selected: string[]
  setSelected: (v: string[]) => void
  query: string
  setQuery: (v: string) => void
  paste: (psms: string[]) => void
}

export function CandidateStatus({ candidate }: { candidate: IntakeCandidate }) {
  if (isIntakeOnboarded(candidate)) return <StatusIndicator tone="neutral" label="已接入" />
  if (candidate.kind === 'processing') return <StatusIndicator tone="active" label="分析中" />
  return null
}

export function PsmInput({ state, selected, setSelected, query, setQuery, paste }: Props) {
  const chosen = useMemo(
    () => selected.map((psm) => classifyIntake(state, psm)).filter(isIntakeSelectable),
    [selected, state],
  )
  useEffect(() => {
    if (chosen.length !== selected.length) setSelected(chosen.map((c) => c.psm))
  }, [chosen, selected.length, setSelected])

  return (
    <div className="psm-input">
      <PsmSearchField
        paste={paste}
        selectedCount={chosen.length}
        value={query}
        onChange={setQuery}
        lookup={(term) =>
          intakeMatches(state, term).map(({ psm }) => {
            const candidate = classifyIntake(state, psm)
            return {
              key: psm,
              disabled: !isIntakeSelectable(candidate),
              priority: isIntakeSelectable(candidate) ? 0 : 1,
              selected: selected.includes(psm),
              status: <CandidateStatus candidate={candidate} />,
            }
          })
        }
        noMatch={(term) =>
          directoryObject(state, term)?.kind === 'dependency'
            ? '该对象是服务依赖，无需单独接入。'
            : '未找到匹配的业务服务'
        }
        add={(psms) => {
          setSelected([...selected, ...psms])
          setQuery('')
        }}
      />
      {chosen.length > 0 && (
        <ul className="psm-chosen" aria-label="已选择的 PSM">
          {chosen.map((info) => (
            <li key={info.psm}>
              <span>{info.psm}</span>
              <button
                type="button"
                className="psm-icon-btn"
                aria-label={'移除 ' + info.psm}
                onClick={() => setSelected(selected.filter((p) => p !== info.psm))}
              >
                <X size={14} />
              </button>
            </li>
          ))}
        </ul>
      )}
    </div>
  )
}

export function intakeMatches(state: DemoState, query: string) {
  const term = query.trim().toLowerCase()
  if (!term) return []
  return searchServices(state, term)
    .filter(({ psm }) => psm.includes(term))
    .sort((a, b) => Number(b.psm === term) - Number(a.psm === term))
}
