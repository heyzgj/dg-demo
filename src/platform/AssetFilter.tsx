const kinds = ['templates', 'assets', 'instances'] as const
type Directory = (typeof kinds)[number]

export const directories = {
  templates: {
    label: '业务环境',
    search: '搜索名称、ID、PSM 或用途',
    help: '把一个或多个服务的配置保存为业务环境，供团队复用。',
  },
  assets: {
    label: 'PSM 默认配置',
    search: '搜索 PSM',
    help: '只给 Agent 一个 PSM 时，会使用该服务的默认配置。',
  },
  instances: {
    label: '实例列表',
    search: '搜索实例 ID 或创建者',
    help: '每次启动沙箱都会生成一个实例，记录本次运行状态和配置。',
  },
}

export function DirectoryTabs({
  active,
  onChange,
}: {
  active: Directory
  onChange: (section: Directory) => void
}) {
  return (
    <div className="pf-section-bar">
      <div role="tablist" aria-label="仿真沙箱">
        {kinds.map((key, index) => (
          <button
            key={key}
            type="button"
            role="tab"
            aria-selected={active === key}
            aria-controls="env-directory"
            id={'env-tab-' + key}
            className={active === key ? 'selected' : ''}
            tabIndex={active === key ? 0 : -1}
            onClick={() => {
              if (key !== active) onChange(key)
            }}
            onKeyDown={(event) => {
              const next =
                event.key === 'ArrowRight'
                  ? (index + 1) % kinds.length
                  : event.key === 'ArrowLeft'
                    ? (index + kinds.length - 1) % kinds.length
                    : event.key === 'Home'
                      ? 0
                      : event.key === 'End'
                        ? kinds.length - 1
                        : null
              if (next === null) return
              event.preventDefault()
              const target = event.currentTarget.parentElement?.children[next] as HTMLButtonElement
              target.focus()
              target.click()
            }}
          >
            {directories[key].label}
          </button>
        ))}
      </div>
      <span className="env-list-help" id="env-list-help">
        {directories[active].help}
      </span>
    </div>
  )
}

const scopes = [
  ['favorites', '我收藏的'],
  ['managed', '我管理的'],
  ['all', '全部'],
]
const resultsScopes = [['batch', '本次分析'], ...scopes]

export function AssetFilter({ scope, onChange }: { scope: string; onChange: (scope: string) => void }) {
  const options = scope === 'batch' ? resultsScopes : scopes
  return (
    <div className="env-scope" role="group" aria-label="筛选范围">
      {options.map(([key, label]) => (
        <button
          key={key}
          type="button"
          aria-pressed={scope === key}
          title={key === 'managed' ? '仅查看我创建的' : undefined}
          onClick={() => onChange(key)}
        >
          {label}
        </button>
      ))}
    </div>
  )
}
