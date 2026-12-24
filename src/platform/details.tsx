import { Creator } from '../Avatar'
import { AssetCheckResult, changeText, checkTitle } from './AssetCheckResult'
import { TemplateUsage } from './TemplateUsage'
import { TccPermissionAction } from './TccPermissionAction'
import { permissionFor, tccBlocked } from '../permissions'
import { useEffect, useState, type ReactNode } from 'react'
import {
  Box,
  ChevronRight,
  Code2,
  Database,
  FileCode2,
  Globe2,
  Layers2,
  LockKeyhole,
  RotateCw,
  Server,
  Waypoints,
} from 'lucide-react'
import type { Asset, History, Template, TemplateRepair, User, Visibility } from '../types'
import { assetAvailability, templateAvailability } from './catalog'
import { actions, hasActiveAsset, useDemo } from '../engine'
import { CheckLine, RawFile, Status } from './ui'
import type { Notify } from './ui'
import { WorkPage, JobPanel, jobBusy } from './workflow'

function Meta({ name, value }: { name: string; value: ReactNode }) {
  return (
    <div>
      <dt>{name}</dt>
      <dd>{value}</dd>
    </div>
  )
}
function SectionHead({ children }: { children: string }) {
  return <h4 className="pf-subhead">{children}</h4>
}

function ActivityHistory({ history }: { history: History[] }) {
  return (
    <>
      <SectionHead>维护记录</SectionHead>
      <div className="pf-timeline">
        {history.map((entry, index) => (
          <div key={index}>
            <i />
            <div>
              <strong>{entry.text}</strong>
              <small>{entry.time}{entry.actor && ' · 发起人 ' + entry.actor}</small>
            </div>
          </div>
        ))}
        {!history.length && <p>暂无维护记录。</p>}
      </div>
    </>
  )
}

function Resource({ name }: { name: string }) {
  const key = name.toLowerCase()
  const Icon = key.includes('mysql')
    ? Database
    : key.includes('redis')
      ? Layers2
      : key.includes('tcc')
        ? FileCode2
        : key.includes('.')
          ? Waypoints
          : Server
  const desc = key.includes('mysql')
    ? '关系型数据库'
    : key.includes('redis')
      ? '缓存组件'
      : key.includes('tcc')
        ? '运行时配置'
        : key.includes('.')
          ? '服务依赖'
          : '基础运行组件'
  return (
    <div className="pf-resource">
      <Icon size={17} />
      <strong>{name}</strong>
      <span>{desc}</span>
    </div>
  )
}

export function AssetDetail({
  asset,
  close,
  onAgent,
  onTemplate,
  onBatch,
  notify,
}: {
  asset: Asset
  close: () => void
  onAgent: (id: string) => void
  onTemplate: (id: string) => void
  onBatch: (id: string) => void
  notify: Notify
}) {
  const [tab, setTab] = useState('Overview')
  useEffect(() => setTab('Overview'), [asset.psm])
  const state = useDemo()
  const availability = assetAvailability(asset, state)
  const { psm, version, status, components, history, repo, updated, description } = asset
  const originBatch = state.batches.find((b) => b.id === asset.analysis?.batchId)
  const relatedBatches = state.batches.filter(
    (b) => b.owner === state.user && b.items.some((item) => item.psm === psm),
  )
  const permissionBatch =
    originBatch?.owner === state.user
      ? originBatch
      : state.batches.find(
          (b) =>
            b.owner === state.user &&
            b.items.some((i) => i.psm === psm && (tccBlocked(i) || !!permissionFor(state, b.id, psm))),
        )
  const permissionItem = permissionBatch?.items.find((i) => i.psm === psm)
  const blockedOnTcc = !!permissionItem && tccBlocked(permissionItem)
  const pendingRequest =
    permissionBatch && permissionFor(state, permissionBatch.id, psm)?.status === 'pending'
  const service = psm.split('.').at(-1) ?? 'service'
  const ready = status === 'ready',
    busy = status === 'analyzing'
  const settings = Object.entries(asset.config ?? {})
    .map(([key, value]) => '  ' + key + ': ' + JSON.stringify(value))
    .join('\n')
  const configSection = settings ? '\nstartup_config:\n' + settings : ''
  const usesSql = components.some((x) => x.toLowerCase().includes('mysql'))
  const usesRedis = components.some((x) => x.toLowerCase().includes('redis'))
  const isGateway = service === 'gateway',
    isDelivery = service === 'delivery'
  const dependencyNames = isGateway
    ? ['flux.ai.delivery']
    : isDelivery
      ? ['flux.ai.lark_proxy', 'flux.ai.router']
      : []
  const mockTargets = isDelivery ? dependencyNames : isGateway ? ['iam.authorize'] : []
  const dependencies = dependencyNames.length
    ? '\ndependencies:\n' + dependencyNames.map((p) => '  - ' + p).join('\n')
    : ''
  const uses = state.tasks.filter(
    (t) => t.owner === state.user && t.sandbox?.services.some((service) => service.psm === psm),
  )
  const seedData = usesSql
    ? `-- sandbox / seed.sql\nINSERT INTO ${service}_fixtures (id, tenant, state)\nVALUES (1, 'flux_sandbox', 'ready');`
    : usesRedis
      ? `# sandbox / redis.seed\nSET sandbox:${service}:tenant flux_sandbox\nEXPIRE sandbox:${service}:tenant 3600`
      : `service: ${psm}\nfixtures:\n  tenant: flux_sandbox\n  mode: isolated`
  const job = asset.analysis
  const currentVersion = hasActiveAsset(asset) ? version : undefined
  const check =
    originBatch?.items.find((i) => i.psm === psm)?.check ?? (jobBusy(job) ? undefined : asset.lastCheck)
  const impact =
    job?.status === 'ready'
      ? job.kind === 'refresh'
        ? (check?.status === 'published' && check.changes.length ? changeText(check.changes[0]) + '。' : '') +
          '新任务可采用此版本，已运行实例继续使用原版本。'
        : '有相应资源权限的成员可直接使用此 PSM 准备环境。'
      : currentVersion
        ? '当前有效版本 ' + currentVersion + ' 仍可引用，运行中的实例沿用原版本。'
        : jobBusy(job)
          ? '分析在后台运行。完成后可在这里查看结果。'
          : undefined
  return (
    <WorkPage
      title={psm}
      back={close}
      className="pf-object-page"
      subtitle={description}
      actions={
        !blockedOnTcc && (
          <button
            className="pf-btn"
            disabled={busy || jobBusy(asset.analysis)}
            onClick={() => {
              try {
                if (hasActiveAsset(asset)) actions.refreshAsset(psm)
                else actions.startBatch([psm])
                close()
                notify('已提交后台检查，可从资产列表查看进度')
              } catch (e) {
                notify(e instanceof Error ? e.message : '提交失败')
              }
            }}
          >
            <RotateCw size={14} />
            {hasActiveAsset(asset) ? '检查更新' : '提交分析'}
          </button>
        )
      }
    >
      <div className="pf-object-meta">
        <span>PSM 环境资产</span>
        <span className="pf-mono">{version === '—' ? '尚无有效版本' : version}</span>
        <Status status={availability.kind} label={availability.label} />
        {availability.note && <span>{availability.note}</span>}
      </div>
      {asset.analysis && (
        <JobPanel
          job={asset.analysis}
          title={
            check && !jobBusy(job)
              ? checkTitle(check)
              : job?.status === 'ready'
                ? '检查通过 · 有效版本 ' + version
                : undefined
          }
          detail={impact}
          onFinish={
            originBatch?.owner === state.user ? () => actions.fastForwardBatch(originBatch.id) : undefined
          }
          action={
            asset.analysis.status === 'failed' &&
            asset.analysis.batchId &&
            originBatch?.owner === state.user &&
            !pendingRequest &&
            !blockedOnTcc ? (
              <button
                className="pf-btn"
                onClick={() => {
                  actions.retryBatch(originBatch.id, psm)
                  notify('已重新提交分析')
                }}
              >
                <RotateCw size={13} />
                重试分析
              </button>
            ) : undefined
          }
        />
      )}
      {permissionBatch && (
        <TccPermissionAction state={state} batch={permissionBatch} psm={psm} />
      )}
      <div className="pf-tabs" role="tablist" aria-label="PSM 资产详情">
        {['Overview', 'Resources', 'Data', 'Mock', 'Traffic', '检查与记录'].map((t) => (
          <button
            key={t}
            role="tab"
            aria-selected={t === tab}
            className={t === tab ? 'selected' : ''}
            onClick={() => setTab(t)}
          >
            {t}
          </button>
        ))}
      </div>
      <div className="pf-pane" role="tabpanel">
        {version === '—' && !['Overview', '检查与记录'].includes(tab) && (
          <div className="pf-notice">以下为候选配置，通过试运行检查后可保存为有效版本。</div>
        )}
        {tab === 'Overview' && (
          <>
            <SectionHead>资产信息</SectionHead>
            <dl className="pf-meta">
              <Meta name="关联仓库" value={repo} />
              {asset.createdBy && <Meta name="创建者" value={<Creator user={asset.createdBy} />} />}
              <Meta name="有效版本" value={version === '—' ? '等待首次检查通过' : version} />
              <Meta name="最近更新" value={updated} />
              <Meta name="可用范围" value="有资源权限的成员可复用" />
            </dl>
            <SectionHead>基础运行条件</SectionHead>
            <div className="pf-box">
              {components.length ? (
                components.map((c) => <Resource key={c} name={c} />)
              ) : (
                <div className="pf-box-text">等待服务依赖分析</div>
              )}
            </div>
          </>
        )}
        {tab === 'Resources' && (
          <>
            <SectionHead>服务依赖与组件</SectionHead>
            <div className="pf-box">
              {components.length || dependencyNames.length ? (
                [...dependencyNames, ...components].map((c) => <Resource key={c} name={c} />)
              ) : (
                <div className="pf-box-text">依赖尚未识别</div>
              )}
            </div>
            <SectionHead>资源定义</SectionHead>
            <RawFile
              name="sandbox/resources.yaml"
              body={`service: ${psm}\nasset_version: ${version || 'pending'}\nresources:\n${components.map((c) => '  - ' + c).join('\n')}\nisolation: per_sandbox${dependencies}${configSection}`}
            />
          </>
        )}
        {tab === 'Data' && (
          <>
            <SectionHead>基础数据</SectionHead>
            <CheckLine
              label={usesSql ? '数据库初始化数据' : usesRedis ? '缓存初始化数据' : '启动测试数据'}
              detail="实例创建时按泳道初始化，后续任务数据只在该实例内生效。"
              state={ready ? 'passed' : 'waiting'}
            />
            <RawFile
              name={
                usesSql
                  ? 'sandbox/data/seed.sql'
                  : usesRedis
                    ? 'sandbox/data/redis.seed'
                    : 'sandbox/data/fixtures.yaml'
              }
              body={seedData}
            />
          </>
        )}
        {tab === 'Mock' && (
          <>
            <SectionHead>基础 Mock 规则</SectionHead>
            <div className="pf-box">
              {mockTargets.length ? (
                mockTargets.map((target) => (
                  <div key={target} className="pf-box-text">
                    <strong>{target}</strong>
                    <small>任务可选用基础响应。组合检查将核对 Mock 与实际调用路径。</small>
                  </div>
                ))
              ) : (
                <div className="pf-box-text">此资产未定义基础 Mock。</div>
              )}
            </div>
            {mockTargets.length > 0 && (
              <RawFile
                name="sandbox/mock/downstream.yaml"
                body={`source: ${psm}\nrules:\n${mockTargets.map((target) => '  - target: ' + target + '\n    fixture: success.json').join('\n')}`}
              />
            )}
          </>
        )}
        {tab === 'Traffic' && (
          <>
            <SectionHead>流量与路由</SectionHead>
            <CheckLine
              label="按实例泳道路由"
              detail="请求透传泳道标记，优先访问本次 Sandbox 内的实际服务。"
              state={ready ? 'passed' : 'waiting'}
            />
            <RawFile
              name="sandbox/traffic/routes.yaml"
              body={`service: ${psm}\nmatch:\n  header: x-sandbox-lane\nroute:\n  target: lane_instance\n  namespace: task\nfallback: none`}
            />
          </>
        )}
        {tab === '检查与记录' && (
          <>
            <SectionHead>当前检查</SectionHead>
            {check ? (
              <>
                <CheckLine
                  label={checkTitle(check)}
                  detail={
                    check.previousVersion !== '—' && check.previousVersion !== check.effectiveVersion
                      ? check.previousVersion + ' → ' + check.effectiveVersion
                      : (check.checkedAt ?? '后台检查中')
                  }
                  state={
                    check.status === 'failed' ? 'warning' : check.status === 'checking' ? 'running' : 'passed'
                  }
                />
                <AssetCheckResult check={check} state={state} onTemplate={onTemplate} />
              </>
            ) : (
              <CheckLine
                label={
                  job?.status === 'failed'
                    ? job.stage
                    : jobBusy(job)
                      ? job!.stage
                      : ready
                        ? '试运行检查已通过'
                        : busy
                          ? '分析进行中'
                          : status === 'failed'
                            ? '分析中断'
                            : status === 'stale'
                              ? '检测到主干变更'
                              : '等待试运行检查'
                }
                detail={
                  job?.error ??
                  (jobBusy(job)
                    ? (impact ?? '等待完成检查。')
                    : ready
                      ? '服务启动、基础配置和健康端点检查完成。'
                      : history[0]?.text || '暂无有效检查结果。')
                }
                state={ready ? 'passed' : busy ? 'running' : 'warning'}
              />
            )}
            {!!asset.checkHistory?.some((c) => c.id !== check?.id) && (
              <details className="pf-check-archive">
                <summary>以往检查结果</summary>
                {asset.checkHistory
                  .filter((c) => c.id !== check?.id)
                  .map((c) => (
                    <details key={c.id}>
                      <summary>
                        {c.checkedAt} · {checkTitle(c)}
                      </summary>
                      <AssetCheckResult check={c} state={state} onTemplate={onTemplate} />
                    </details>
                  ))}
              </details>
            )}
            <ActivityHistory history={history.filter((h) => !h.text.startsWith('实例 sbx-'))} />
            {relatedBatches.length > 0 && (
              <details className="pf-check-archive">
                <summary>我的相关操作（{relatedBatches.length}）</summary>
                {relatedBatches.map((b) => (
                  <div key={b.id}>
                    <button className="pf-text-btn" onClick={() => onBatch(b.id)}>
                      {b.kind === 'refresh' ? '更新检查' : '接入批次'} · {b.created} <ChevronRight size={13} />
                    </button>
                  </div>
                ))}
              </details>
            )}
            <SectionHead>我的使用记录</SectionHead>
            <div className="pf-box">
              {uses.length ? (
                uses.map((t) => (
                  <button key={t.id} className="pf-resource link" onClick={() => onAgent(t.id)}>
                    <Code2 size={14} />
                    <strong>{t.title}</strong>
                    <span>{t.sandbox?.services.find((service) => service.psm === psm)?.version}</span>
                    <ChevronRight size={13} />
                  </button>
                ))
              ) : (
                <div className="pf-box-text">当前身份尚无引用此资产的实例。</div>
              )}
            </div>
          </>
        )}
      </div>
    </WorkPage>
  )
}

export function TemplateDetail({
  template,
  user,
  close,
  onAgent,
  onAsset,
  notify,
}: {
  template: Template
  user: User
  close: () => void
  onAgent: (id: string, instanceId?: string) => void
  onAsset: (id: string) => void
  notify: Notify
}) {
  const t = template,
    canEdit = t.owner === user
  const availability = templateAvailability(t)
  const state = useDemo()
  const refChanges = t.refs.flatMap((ref) => {
    const current = state.assets.find((a) => a.psm === ref.psm)
    if (!current || !hasActiveAsset(current)) return []
    if (ref.version !== current.version) return [{ psm: ref.psm, version: current.version, stale: false }]
    return current.status === 'stale' ? [{ psm: ref.psm, version: current.version, stale: true }] : []
  })
  const newRefs = refChanges.filter((ref) => !ref.stale)
  const publishedRun = state.tasks.find(
    (task) =>
      task.repair?.templateId === t.id && task.repair.publishedVersion === t.version && task.repair.trial,
  )
  const trial =
    t.lastRepairTrial?.publishedVersion === t.version ? t.lastRepairTrial : publishedRun?.repair?.trial
  const archivedTrial = !trial ? t.lastRepairTrial : undefined
  const checkedBaseline = t.repairBaseline?.version === t.version
  const candidate = t.repairCandidate
  const candidateTask = state.tasks.find((task) => task.id === candidate?.taskId && task.owner === state.user)
  const checking = !!candidate || jobBusy(t.analysis)
  const failed = t.analysis?.status === 'failed'
  const templateImpact =
    t.analysis?.status === 'ready'
      ? '新实例可采用 ' + t.version + '，已运行实例继续使用创建时的版本。'
      : t.checked
        ? '当前可复用 ' + t.version + '。本次候选组合通过检查后才会保存。'
        : checking
          ? '首次组合检查在后台运行。通过后可从资产管理页复制模板使用指令。'
          : failed && !canEdit
            ? '请由模板创建者 ' + t.owner + ' 处理失败项后重新检查。'
            : undefined

  const visibility = (v: Visibility) => {
    if (v !== t.visibility) {
      actions.setVisibility(t.id, v)
      notify('模板可见范围已更新')
    }
  }
  return (
    <WorkPage
      title={t.name}
      back={close}
      className="pf-object-page"
      subtitle={t.id}
      actions={
        canEdit &&
        t.checked && (
          <button
            className="pf-btn"
            disabled={checking || !t.checked}
            onClick={() => {
              try {
                actions.queueTemplateUpdate(t.id)
                close()
                notify('已提交组合复检，请在模板列表查看进度')
              } catch (e) {
                notify(e instanceof Error ? e.message : '提交失败')
              }
            }}
          >
            <RotateCw size={14} />
            重新检查组合
          </button>
        )
      }
    >
      <div className="pf-object-meta">
        <span>Env Template</span>
        <span>{t.checked ? t.version : '待生成有效版本'}</span>
        <Status status={availability.kind} label={availability.label} />
        {availability.note && <span>{availability.note}</span>}
      </div>
      {candidate && (
        <div className="pf-notice">
          <RotateCw size={15} />
          <span>
            候选组合正在独立试运行，当前有效版本为 {t.version}。通过后保存新版，已有实例沿用原引用。
          </span>
          {candidateTask && (
            <button className="pf-text-btn" onClick={() => onAgent(candidateTask.id)}>
              查看试运行
              <ChevronRight size={13} />
            </button>
          )}
        </div>
      )}
      {!candidate && t.analysis && (
        <JobPanel
          job={t.analysis}
          detail={templateImpact}
          onFinish={canEdit ? () => actions.fastForwardJob('template', t.id) : undefined}
          action={
            t.analysis.status === 'failed' && canEdit ? (
              <>
                <button
                  className="pf-btn"
                  onClick={() => {
                    try {
                      actions.retryTemplate(t.id)
                      notify('已提交重试')
                    } catch (e) {
                      notify(e instanceof Error ? e.message : '重试失败')
                    }
                  }}
                >
                  <RotateCw size={13} />
                  重试组合检查
                </button>
                {t.analysis.stage === '资源访问受限' &&
                  t.analysis.draft?.psms.some((p) => p.endsWith('.audit')) && (
                    <button
                      className="pf-btn"
                      onClick={() => onAsset(t.analysis!.draft!.psms.find((p) => p.endsWith('.audit'))!)}
                    >
                      查看受限 PSM
                      <ChevronRight size={13} />
                    </button>
                  )}
                {t.analysis.stage === '调用路由冲突' && (
                  <button
                    className="pf-btn primary"
                    onClick={() => {
                      try {
                        onAgent(actions.repairTemplate(t.id))
                      } catch (e) {
                        notify(e instanceof Error ? e.message : '暂时无法继续')
                      }
                    }}
                  >
                    <Code2 size={13} />在 Coding Agent 中处理
                  </button>
                )}
              </>
            ) : undefined
          }
        />
      )}
      {t.checked && !!refChanges.length && !checking && (
        <p className="pf-notice">
          <RotateCw size={15} />
          <span>
            {newRefs.length > 0
              ? newRefs.length +
                ' 项 PSM 引用有新版本。' +
                (canEdit
                  ? '可重新检查组合，通过后保存新引用。'
                  : '你可继续使用 ' +
                    t.version +
                    '。如需采用新引用，请由模板创建者 ' +
                    t.owner +
                    ' 重新检查组合。')
              : '引用的 PSM 有主干变更，可先进入对应资产检查更新。当前模板仍使用 ' + t.version + '。'}
          </span>
        </p>
      )}
      <div className="pf-pane">
        <dl className="pf-meta">
          <Meta name="创建者" value={<Creator user={t.owner} />} />
          <Meta name="最近更新" value={t.updated} />
          <div>
            <dt>可见范围</dt>
            <dd>
              {canEdit ? (
                <select
                  className="pf-small-select"
                  aria-label="修改模板可见范围"
                  value={t.visibility}
                  onChange={(e) => visibility(e.target.value as Visibility)}
                >
                  <option>Public</option>
                  <option>Private</option>
                </select>
              ) : (
                <span className="pf-inline-icon">
                  {t.visibility === 'Public' ? <Globe2 size={13} /> : <LockKeyhole size={13} />}{' '}
                  {t.visibility}
                </span>
              )}
            </dd>
          </div>
          <div>
            <dt>当前有效版本</dt>
            <dd>{t.checked ? t.version : '等待首次检查通过'}</dd>
          </div>
        </dl>
        <SectionHead>引用的 PSM 环境资产</SectionHead>
        <div className="pf-box">
          {(t.refs.length
            ? t.refs
            : (t.analysis?.refs ?? t.analysis?.draft?.psms.map((psm) => ({ psm, version: '待检查' })) ?? [])
          ).map((r) => {
            const change = refChanges.find((c) => c.psm === r.psm)
            return (
              <button key={r.psm} className="pf-resource link" onClick={() => onAsset(r.psm)}>
                <Box size={15} />
                <strong>{r.psm}</strong>
                <span className="pf-ref-versions">
                  <span>{(t.checked ? '已引用 ' : '待检查 ') + r.version}</span>
                  {change && <small>{change.stale ? '主干待检查' : '可用 ' + change.version}</small>}
                </span>
                <ChevronRight size={14} />
              </button>
            )
          })}
        </div>
        <SectionHead>Template 自有配置</SectionHead>
        <p className="pf-help">此处仅保存组合级 Data、Mock 和 Traffic。服务的基础运行条件由上方资产提供。</p>
        {t.checked ? (
          <RawFile name="template/composition.json" body={t.config ?? ''} />
        ) : (
          <p className="pf-help">组合试运行通过后保存有效配置。</p>
        )}
        <SectionHead>组合检查结果</SectionHead>
        <CheckLine
          label={
            t.checked
              ? t.version + (checkedBaseline ? ' 基础检查已通过' : ' 组合试运行已通过')
              : failed
                ? '首次组合试运行未通过'
                : '等待组合试运行'
          }
          detail={
            trial
              ? '独立试运行 ' + trial.id + ' · 基于模板 ' + trial.baseVersion
              : checkedBaseline
                ? '本版检查覆盖服务启动和基础初始化。保存接口的数据写入需要在任务中另行验证。'
                : t.checked
                  ? '引用版本、组合资源及调用路径已完成组合检查。业务 API 的实际结果见使用记录。'
                  : failed
                    ? (t.analysis?.error ?? '请修复失败项后重试。')
                    : '通过首次检查后，有资源权限的成员可使用模板。'
          }
          state={t.checked ? 'passed' : failed ? 'warning' : 'waiting'}
        />
        {trial && <TrialEvidence trial={trial} />}
        {archivedTrial && (
          <details className="pf-check-archive">
            <summary>历史独立试运行 · {archivedTrial.publishedVersion ?? archivedTrial.id}</summary>
            <TrialEvidence trial={archivedTrial} />
          </details>
        )}
        <TemplateUsage template={t} state={state} />
        {!!t.history?.length && <ActivityHistory history={t.history} />}
      </div>
    </WorkPage>
  )
}

function TrialEvidence({ trial }: { trial: NonNullable<TemplateRepair['trial']> }) {
  return (
    <div className="pf-check-facts">
      <ul aria-label="模板独立试运行结果">
        {trial.checks.map((e, i) => (
          <li key={i}>
            <strong>
              {e.name} · <Status status={e.status} label={e.status === 'passed' ? '通过' : e.status === 'failed' ? '失败' : '未执行'} />
            </strong>
            <small>{e.detail}</small>
          </li>
        ))}
      </ul>
    </div>
  )
}
