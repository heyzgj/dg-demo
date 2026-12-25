import { useMemo, useState, type ReactNode } from 'react'
import { ArrowLeft, CircleAlert, LoaderCircle, RefreshCw, Settings2 } from 'lucide-react'
import { actions, useDemo } from '../engine'
import {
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
import { TemplateCreate } from './TemplateCreate'
import { EnvironmentOverview } from './EnvironmentOverview'
import { EnvironmentFiles } from './EnvironmentFiles'
import { EnvironmentStatus } from './Lists'
import { copyValue, type Notify, StatusIndicator } from './ui'
import './psmDetail.css'
import './templateDetail.css'

type Props = {
  obj: EnvObject
  backLabel: string
  close: () => void
  notify: Notify
  onAccess?: (psm: string) => void
  analysis?: ReactNode
  showAnalysis?: boolean
  resources?: ReactNode
  activeAssetCheck?: boolean
}
export function EnvironmentDetail({
  obj,
  backLabel,
  close,
  notify,
  onAccess,
  analysis,
  resources,
  showAnalysis,
  activeAssetCheck,
}: Props) {
  const state = useDemo()
  const id = envId(obj)
  const group = 'psm' in obj ? undefined : obj
  const name = 'psm' in obj ? obj.psm : obj.name
  const owner = 'psm' in obj ? obj.createdBy : obj.owner
  const psms = useMemo(() => members(obj), [obj])
  const env = useMemo(() => initialEnvironment(state, obj), [obj, state])
  const { job, failure, version, files } = env
  const blocked = psms.find((p) => !canViewPsmConfig(state, p))
  const accessPsm = blocked || failure?.draft.psms.find((p) => !canViewPsmConfig(state, p))
  const [tab, setTab] = useState('环境概览')
  const [dialog, setDialog] = useState(showAnalysis ? '分析记录' : '')
  const [path, setPath] = useState('')
  const [opened, setOpened] = useState(false)
  const [edit, setEdit] = useState(false)
  const [confirmExit, setConfirmExit] = useState(false)
  const [dirty, setDirty] = useState(false)
  const [error, setError] = useState('')
  const busy = !!job || !!activeAssetCheck
  const canRead = !!version && !blocked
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
  const actionError = failure?.draft.operation === '修改配置' ? failure : undefined
  const retained = version && !blocked ? '当前仍可使用 v' + version + '。' : ''
  return (
    <article className="pf-work-page bd-page template-detail env-detail">
      <header className="bd-object-header">
        <button
          type="button"
          className="pf-back"
          onClick={() => (dirty && !busy ? setConfirmExit(true) : close())}
        >
          <ArrowLeft size={14} /> {backLabel}
        </button>
        <div className="psm-title-line">
          <div className="psm-title pf-starred-name">
            <h1>{name}</h1>
            <FavoriteButton id={id} name={name} detail />
            {activeAssetCheck ? (
              <StatusIndicator tone="active" label="更新中" />
            ) : (
              <EnvironmentStatus obj={obj} />
            )}
          </div>
          <div className="pf-actions">
            {canRead && (
              <button
                type="button"
                className="pf-btn"
                disabled={busy || dirty}
                title={dirty ? '请先处理未提交的修改' : '重新分析依赖并检查启动条件'}
                onClick={() => submit({ operation: '环境保鲜' })}
              >
                <RefreshCw size={14} />
                环境保鲜
              </button>
            )}
            {!!version && (
              <CopyAction
                className="pf-btn"
                label="复制使用指令"
                caption="复制使用指令"
                value={group ? environmentPrompt(id) : psmDetailUsePrompt(id)}
                notify={notify}
              />
            )}
          </div>
        </div>
        {group?.definition?.description && <p className="env-description">{group.definition.description}</p>}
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
          {!!version && (
            <div>
              <dt>环境版本</dt>
              <dd>v{version}</dd>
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
          {canRead && (
            <div className="env-logs">
              <dt hidden>记录</dt>
              <dd>
                <button type="button" className="pf-text-btn" onClick={() => setDialog('更新记录')}>
                  更新记录
                </button>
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
      {activeAssetCheck && !job && (
        <div className="env-job" role="status">
          <LoaderCircle size={16} />
          <div>
            <strong>正在分析服务依赖</strong>
            <span>{retained}分析完成后会通过飞书通知你。</span>
          </div>
        </div>
      )}
      {job && (
        <div className="env-job" role="status">
          <LoaderCircle size={16} />
          <div>
            <strong>{stageOf(job)}</strong>
            <span>{retained}可以离开此页，完成后会通过飞书通知你。</span>
          </div>
          {job.owner === state.user && (
            <button type="button" className="pf-text-btn" onClick={() => actions.finishEnvironment(id)}>
              快速完成
            </button>
          )}
        </div>
      )}
      {!job && (failure || blocked) && !(actionError && tab === '配置文件' && dirty) && (
        <div className="env-job failed" role="alert">
          <CircleAlert size={16} />
          <div>
            <strong>{failure ? failure.draft.operation + '失败' : '暂无查看权限'}</strong>
            <span>
              {blocked ? '请申请 ' + blocked + ' 的访问权限。' : failure?.reason}
              {retained}
            </span>
          </div>
          {accessPsm && onAccess ? (
            <button className="pf-text-btn" onClick={() => onAccess(accessPsm)}>
              申请权限
            </button>
          ) : actionError && tab === '配置文件' ? null : actionError ? (
            <button className="pf-text-btn" onClick={() => select('配置文件')}>
              检查配置
            </button>
          ) : (
            failure && (
              <button className="pf-text-btn" onClick={() => submit({ operation: '重试' })}>
                重新提交
              </button>
            )
          )}
        </div>
      )}
      {error && (
        <p role="alert" className="pf-error">
          {error}
        </p>
      )}
      {!canRead ? (
        <section className="env-members">
          <h2>环境服务 · {psms.length}</h2>
          <div className="bd-table-wrap">
            <table className="pf-table">
              <thead>
                <tr>
                  <th>PSM</th>
                  <th>代码版本</th>
                </tr>
              </thead>
              <tbody>
                {psms.map((p) => (
                  <tr key={p}>
                    <td>{p}</td>
                    <td>线上最新</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </section>
      ) : (
        <>
          <div className="bd-workbar">
            <DetailTabs label="环境详情" tabs={tabs} active={tab} onChange={select} />
            {resources && (
              <button type="button" className="pf-btn" onClick={() => setDialog('资源明细')}>
                资源明细
              </button>
            )}
            {group && (
              <button type="button" className="pf-btn" disabled={busy || dirty} onClick={() => setEdit(true)}>
                <Settings2 size={14} />
                调整服务
              </button>
            )}
          </div>
          <div role="tabpanel" aria-label={tab}>
            {tab === '环境概览' && (
              <EnvironmentOverview
                psms={psms}
                files={files}
                onFile={(f) => {
                  setPath(f)
                  select('配置文件')
                }}
                onPrompt={(text) => {
                  void copyValue(
                    '环境「' +
                      name +
                      '」' +
                      (group ? '（ID ' + id + '）' : '') +
                      ' · v' +
                      version +
                      '。' +
                      text +
                      ' 请先在独立沙箱验证并展示差异，经我确认后再更新共享环境。',
                    notify,
                    '已复制修改指令',
                  )
                }}
              />
            )}
            {opened && (
              <div hidden={tab !== '配置文件'}>
                <EnvironmentFiles
                  version={version}
                  files={files}
                  path={path}
                  onSelect={setPath}
                  onSubmit={(files) => submit({ operation: '修改配置', files })}
                  editable
                  busy={busy}
                  error={error || (dirty ? actionError?.reason : undefined)}
                  onDirtyChange={setDirty}
                  recovery={actionError?.draft.files}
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
              {dialog === '资源明细' && resources}
              {dialog === '分析记录' && analysis}
              {dialog === '更新记录' && (
                <div className="bd-table-wrap">
                  <table className="pf-table env-updates">
                    <thead>
                      <tr>
                        <th>环境版本</th>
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
          close={() => setConfirmExit(false)}
          actions={
            <>
              <button type="button" className="pf-btn" onClick={close}>
                放弃修改
              </button>
              <button
                type="button"
                className="pf-btn primary"
                data-initial-focus
                onClick={() => setConfirmExit(false)}
              >
                继续编辑
              </button>
            </>
          }
        >
          离开后，本次修改的配置将不会保存。
        </PlatformDialog>
      )}
      {edit && group && (
        <TemplateCreate
          editing={group}
          state={state}
          close={() => setEdit(false)}
          onCreated={() => {
            setEdit(false)
            select('环境概览')
          }}
        />
      )}
    </article>
  )
}
