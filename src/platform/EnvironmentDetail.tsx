import { useLayoutEffect, useMemo, useState, type ReactNode, type RefObject } from 'react'
import { ArrowLeft, CircleAlert, LoaderCircle } from 'lucide-react'
import { actions, useDemo } from '../engine'
import {
  canMaintainEnvironment,
  envId,
  environmentPrompt,
  initialEnvironment,
  members,
  stageOf,
  type EnvObject,
  type UpdateRequest,
} from '../environment'
import { psmDetailUsePrompt } from '../psmDetailPrompts'
import { canViewPsmConfig } from '../psmIntake'
import { Creator } from '../Avatar'
import { FavoriteButton } from './AssetFavorites'
import { CopyAction } from './CopyAction'
import { DetailTabs } from './DetailUI'
import { PlatformDialog } from './PlatformDialog'
import { EnvironmentOverview } from './EnvironmentOverview'
import { EnvironmentFiles } from './EnvironmentFiles'
import { EnvironmentStatus } from './Lists'
import { type Notify, StatusIndicator } from './ui'
import './psmDetail.css'
import './templateDetail.css'

export type LeaveGuard = (proceed: () => void) => void

type Props = {
  leaveGuard?: RefObject<LeaveGuard | null>
  obj: EnvObject
  backLabel: string
  close: () => void
  notify: Notify
  onAccess?: (psm: string) => void
  analysis?: ReactNode
  showAnalysis?: boolean
  activeAssetCheck?: boolean
}
export function EnvironmentDetail({
  leaveGuard,
  obj,
  backLabel,
  close,
  notify,
  onAccess,
  analysis,
  showAnalysis,
  activeAssetCheck,
}: Props) {
  const state = useDemo()
  const id = envId(obj)
  const group = 'psm' in obj ? undefined : obj
  const name = 'psm' in obj ? obj.psm : obj.name
  const prompt = group ? environmentPrompt(id) : psmDetailUsePrompt(id)
  const owner = 'psm' in obj ? obj.createdBy : obj.owner
  const psms = useMemo(() => members(obj), [obj])
  const env = useMemo(() => initialEnvironment(state, obj), [obj, state])
  const { job, failure, version, files } = env
  const blocked = psms.find((p) => !canViewPsmConfig(state, p))
  const accessPsm = blocked || failure?.draft.psms.find((p) => !canViewPsmConfig(state, p))
  const [tab, setTab] = useState('环境概览')
  const [dialog, setDialog] = useState(showAnalysis ? '分析记录' : '')
  const [path, setPath] = useState('')
  const [overviewTools, setOverviewTools] = useState<HTMLDivElement | null>(null)
  const [opened, setOpened] = useState(false)
  const [confirmExit, setConfirmExit] = useState<() => void>()
  const [dirty, setDirty] = useState(false)
  const [error, setError] = useState('')
  const busy = !!job || !!activeAssetCheck
  const canRead = !!version && !blocked
  // Intercept navigation only while unpublished edits are still local to this view.
  useLayoutEffect(() => {
    if (!leaveGuard || !dirty || busy || !canRead) return
    const currentUrl = location.href
    leaveGuard.current = (proceed) => {
      // Browser back/forward has already changed the address, unlike a click in Bits.
      const targetUrl = location.href
      if (targetUrl !== currentUrl) history.pushState(null, '', currentUrl)
      // A single traversal can fire both popstate and hashchange. Keep its first destination.
      setConfirmExit(
        (pending) =>
          pending ??
          (() => {
            leaveGuard.current = null
            setConfirmExit(undefined)
            if (targetUrl !== currentUrl) history.back()
            else proceed()
          }),
      )
    }
    return () => {
      leaveGuard.current = null
    }
  }, [leaveGuard, dirty, busy, canRead])

  const tabs = ['环境概览', '配置文件']
  function select(value: string) {
    if (value === '配置文件') setOpened(true)
    setTab(value)
  }
  function submit(req: UpdateRequest) {
    try {
      setError('')
      actions.updateEnvironment(id, version, req)
    } catch (e) {
      setError(e instanceof Error ? e.message : '提交失败，请重试。')
    }
  }
  const canEdit = canRead && canMaintainEnvironment(state, obj)
  const editingJob = job?.operation === '修改配置'
  const editFailed = failure?.draft.operation === '修改配置'
  const draft = editFailed && canEdit && failure?.draft.owner === state.user ? failure : undefined
  const fileView = canRead && tab === '配置文件'
  const showProgress = (activeAssetCheck || job) && !(editingJob && fileView)
  const showFailure = !busy && (blocked || (failure && !editFailed) || (draft && !fileView))
  return (
    <article className="pf-work-page bd-page template-detail env-detail">
      <header className="bd-object-header">
        <button type="button" className="pf-back" onClick={close}>
          <ArrowLeft size={14} /> {backLabel}
        </button>
        <div className="psm-title-line">
          <div className="psm-title pf-starred-name">
            <h1>{name}</h1>
            <FavoriteButton id={id} name={name} detail />
            {!showProgress && !editingJob && <EnvironmentStatus obj={obj} />}
          </div>
          <div className="pf-actions">
            {canRead && (
              <CopyAction
                className="pf-btn"
                label="复制使用指令"
                caption="复制使用指令"
                value={prompt}
                title="复制后发给 Agent，启动沙箱实例"
                successMessage="指令已复制。发给项目中的 Agent，启动后可在「实例列表」查看沙箱。"
                notify={notify}
              />
            )}
          </div>
        </div>
        {group && (
          <p className="env-description">
            {group.definition?.description || (
              <>
                包含 {psms.length} 个服务的业务环境。
                {canRead && '复制使用指令，发给 Agent 启动沙箱。'}
              </>
            )}
          </p>
        )}
        {!group && <p className="env-description">只提供这个 PSM 时，Agent 会用这份默认配置启动沙箱。</p>}
        <dl className="psm-meta template-meta">
          {group && (
            <div>
              <dt>环境 ID</dt>
              <dd>
                <CopyAction
                  className="template-copy-id"
                  label="复制环境 ID"
                  value={id}
                  notify={notify}
                  iconSize={12}
                >
                  <code>{id}</code>
                </CopyAction>
              </dd>
            </div>
          )}
          {owner && (
            <div>
              <dt>创建者</dt>
              <dd className="template-creator">
                <Creator user={owner} />
              </dd>
            </div>
          )}
          <div>
            <dt>更新时间</dt>
            <dd>{obj.updated}</dd>
          </div>
          {canRead && (group || analysis) && (
            <div className="env-logs">
              <dt hidden>记录</dt>
              <dd>
                {group && (
                  <button type="button" className="pf-text-btn" onClick={() => setDialog('更新记录')}>
                    更新记录
                  </button>
                )}
                {analysis && (
                  <button type="button" className="pf-text-btn" onClick={() => setDialog('分析记录')}>
                    分析记录
                  </button>
                )}
              </dd>
            </div>
          )}
        </dl>
      </header>
      {showProgress && !blocked && (
        <div className="env-job" role="status">
          <LoaderCircle size={16} />
          <div>
            <strong>{job ? stageOf(job) : '正在更新默认配置'}</strong>
            <span>{editingJob || canRead ? '当前配置仍可使用。' : '可先离开，稍后在「业务环境」查看进度。完成后会通过飞书通知你。'}</span>
          </div>
        </div>
      )}
      {showFailure && (
        <div className="env-job failed" role="alert">
          <CircleAlert size={16} />
          <div>
            <strong>{blocked ? '暂无查看权限' : version ? '配置检查未通过' : '环境尚未就绪'}</strong>
            <span>
              {blocked ? '请申请 ' + blocked + ' 的访问权限。' : failure?.reason}
              {canRead && '原配置仍可用。'}
            </span>
          </div>
          {accessPsm && onAccess ? (
            <button className="pf-text-btn" onClick={() => onAccess(accessPsm)}>
              申请权限
            </button>
          ) : draft ? (
            <button className="pf-text-btn" onClick={() => select('配置文件')}>
              查看修改
            </button>
          ) : (
            group?.owner === state.user &&
            failure && (
              <button className="pf-text-btn" onClick={() => submit({ operation: '重试' })}>
                重新分析
              </button>
            )
          )}
        </div>
      )}
      {error && !fileView && (
        <p role="alert" className="pf-error">
          {error}
        </p>
      )}
      {!canRead ? (
        !blocked && (
          <section className="env-members">
            <h2>已选服务（{psms.length}）</h2>
            <ul>
              {psms.map((psm) => (
                <li key={psm}>{psm}</li>
              ))}
            </ul>
          </section>
        )
      ) : (
        <>
          <div className="bd-workbar">
            <DetailTabs label="环境详情" tabs={tabs} active={tab} onChange={select} />
            <div className="eo-tools" hidden={fileView} ref={setOverviewTools} />
          </div>
          <div role="tabpanel" aria-label={tab}>
            <div hidden={fileView}>
              <EnvironmentOverview
                toolbar={overviewTools}
                psms={psms}
                files={files}
                onFile={(f) => {
                  setPath(f)
                  select('配置文件')
                }}
              />
            </div>
            {opened && (
              <div hidden={!fileView}>
                <EnvironmentFiles
                  version={version}
                  files={files}
                  path={path}
                  onSelect={setPath}
                  onSubmit={(files) => submit({ operation: '修改配置', files })}
                  editable={canEdit}
                  busy={!!editingJob}
                  error={error || draft?.reason}
                  onDirtyChange={setDirty}
                  recovery={draft?.draft.files}
                />
              </div>
            )}
          </div>
          {dialog && (
            <PlatformDialog
              className="env-record-dialog"
              title={dialog}
              subtitle={name}
              close={() => setDialog('')}
              wide
            >
              {dialog === '分析记录' && analysis}
              {dialog === '更新记录' && (
                <div className="bd-table-wrap">
                  <table className="pf-table env-updates">
                    <thead>
                      <tr>
                        <th>配置版本</th>
                        <th>操作</th>
                        <th>更新内容</th>
                        <th>操作人</th>
                        <th>更新时间</th>
                      </tr>
                    </thead>
                    <tbody>
                      {env.history.map((change, i) => (
                        <tr key={i}>
                          <td>
                            {change.version ? (
                              'v' + change.version
                            ) : (
                              <StatusIndicator label="失败" tone="error" />
                            )}
                          </td>
                          <td>{change.operation}</td>
                          <td>
                            {change.summary}
                            {change.error && <div className="pf-error">{change.error}</div>}
                          </td>
                          <td>{change.actor && <Creator user={change.actor} />}</td>
                          <td className="pf-date-cell">{change.time}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </PlatformDialog>
          )}
        </>
      )}
      {confirmExit && (
        <PlatformDialog
          className="pf-preheat"
          title="放弃未提交的修改？"
          close={() => setConfirmExit(undefined)}
          actions={
            <>
              <button type="button" className="pf-btn" onClick={confirmExit}>
                放弃修改
              </button>
              <button
                type="button"
                className="pf-btn primary"
                data-initial-focus
                onClick={() => setConfirmExit(undefined)}
              >
                继续编辑
              </button>
            </>
          }
        >
          离开后，本次修改的配置将不会保存。
        </PlatformDialog>
      )}
    </article>
  )
}
