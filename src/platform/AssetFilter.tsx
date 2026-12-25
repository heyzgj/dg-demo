import { statusOptions } from '../environment'
import { Select } from './ui'

type Props = {
  scope: string
  filter: string
  onChange: (scope: string, filter: string) => void
}

export function AssetFilter({ scope, filter, onChange }: Props) {
  const scopes = [
    ['favorites', '我收藏的'],
    ['managed', '我管理的'],
    ['all', '全部'],
  ]
  if (scope === 'batch') scopes.unshift(['batch', '本次分析'])
  return (
    <>
      <div className="env-scopes" role="group" aria-label="环境范围">
        {scopes.map(([key, label]) => (
          <button key={key} type="button" aria-pressed={scope === key} onClick={() => onChange(key, filter)}>
            {label}
          </button>
        ))}
      </div>
      <Select
        label="按状态筛选"
        value={filter}
        options={statusOptions}
        onChange={(value) => onChange(scope, value)}
      />
    </>
  )
}
