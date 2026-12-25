const scopes = [
  ['favorites', '我收藏的'],
  ['managed', '我管理的'],
  ['all', '全部'],
]
const resultsScopes = [['batch', '本次预热'], ...scopes]

export function AssetFilter({ scope, onChange }: { scope: string; onChange: (scope: string) => void }) {
  const options = scope === 'batch' ? resultsScopes : scopes
  return (
    <div className="pf-section-bar">
      <div role="tablist" aria-label="环境范围">
        {options.map(([key, label], index) => (
          <button
            key={key}
            type="button"
            role="tab"
            aria-selected={scope === key}
            aria-controls="env-directory"
            id={'env-scope-' + key}
            title={key === 'managed' ? '我创建的业务环境和默认配置' : undefined}
            className={scope === key ? 'selected' : ''}
            tabIndex={scope === key ? 0 : -1}
            onClick={() => onChange(key)}
            onKeyDown={event => {
              const next = event.key === 'ArrowRight' ? (index + 1) % options.length
                : event.key === 'ArrowLeft' ? (index + options.length - 1) % options.length
                : event.key === 'Home' ? 0
                : event.key === 'End' ? options.length - 1
                : null
              if (next === null) return
              event.preventDefault()
              const target = event.currentTarget.parentElement?.children[next] as HTMLButtonElement
              target.focus()
              target.click()
            }}
          >
            {label}
          </button>
        ))}
      </div>
    </div>
  )
}
