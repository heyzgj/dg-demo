import { useMemo } from 'react'
import type { DemoState } from '../types'
import { FileConfigViewer } from './FileConfigViewer'
import { InstanceQuery } from './InstanceQuery'
import { instanceConfigFiles } from './instanceFiles'
import type { RuntimeInstance, RuntimeTab } from './runtimeTypes'

export function InstanceRuntimeTabs({
  tab,
  model,
  state,
  onRetry,
}: {
  tab: RuntimeTab
  model: RuntimeInstance
  state: DemoState
  onRetry: () => void
}) {
  const traffic = useMemo(
    () => (tab === 'Traffic' ? instanceConfigFiles(state, model, tab) : undefined),
    [state, model, tab],
  )
  const error = model.errors?.Traffic
  return (
    <>
      <InstanceQuery model={model} active={tab === 'Data'} />
      {traffic && error && (
        <p className="ins-query-error" role="status">
          {error}{' '}
          <button className="bd-link" onClick={onRetry}>
            重试
          </button>
        </p>
      )}
      {traffic && (!error || traffic.files.length > 0) && (
        <FileConfigViewer key={model.id} files={traffic.files} listSingle empty="暂无流量配置" />
      )}
    </>
  )
}
