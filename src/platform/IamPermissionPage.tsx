import { StatusIndicator } from './ui'
import { actions } from '../engine'
import { iamPermissionEligible, iamPermissionFor } from '../permissions'
import type { DemoState, IamRequest } from '../types'
import { PermissionForm, type PermissionSummary } from './PermissionForm'
import { WorkPage } from './workflow'

function summary(
  request: IamRequest | undefined,
  eligible: boolean,
  previousRunPassed: boolean,
): PermissionSummary {
  if (!request)
    return {
      label: '待提交',

      tone: 'neutral',
      detail: previousRunPassed
        ? '会话中已保存上一轮 IAM 验证结果。提交本次实例的调用权限申请后，Agent 可在获批时再次复验。'
        : '验证被 IAM 调用权限阻塞。审批通过后，Agent 将在本次任务的原实例上复验。',
    }
  if (request.status === 'pending')
    return {
      label: '等待 IAM 资源负责人审批',

      tone: 'warning',
      detail: eligible
        ? '申请已提交。获批后会自动复验，结果会发回原会话。'
        : '原实例或验证范围已变化。本单仍可审批，获批后会跳过本次真实 IAM 调用。',
    }
  if (request.status === 'rejected')
    return {
      label: '权限申请未通过',

      tone: 'error',
      detail: eligible
        ? '真实 IAM 调用仍受阻。你可以重新申请，或回到原会话继续其他验证。'
        : '审批方已拒绝本次权限申请。可以在原会话查看当时的验证记录。',
    }
  if (request.verification === 'succeeded')
    return {
      label: '权限已通过，原实例复验通过',

      tone: 'success',
      detail: 'Agent 已用原实例的调用身份复验真实 IAM 路径。验证结果已写回原会话。',
    }
  if (request.verification === 'skipped')
    return {
      label: '权限已通过，原实例复验已跳过',

      tone: 'neutral',
      detail: request.reason ?? '原实例或验证范围已变化。可以回到原会话查看处理记录。',
    }
  return {
    label: '权限已通过，正在原实例复验',

    tone: 'active',
    detail: 'Agent 正在原实例检查调用身份并复验真实 IAM 路径，完成后会更新本单。',
  }
}

export function IamPermissionPage({
  internalPreview,
  state,
  taskId,
  instanceId,
  back,
}: {
  internalPreview?: boolean
  state: DemoState
  taskId: string
  instanceId: string
  back: () => void
}) {
  const task = state.tasks.find((t) => t.id === taskId && t.owner === state.user)
  const request = iamPermissionFor(state, taskId, instanceId)
  const eligible = !!task && iamPermissionEligible(task, instanceId)
  if (!task || (!eligible && !request)) {
    const ownInstance = task?.caseId === 7 && task.sandbox?.id === instanceId
    const unavailable =
      ownInstance && task.sandbox?.status === 'reclaimed'
        ? '原实例已回收。本轮真实 IAM 验证已结束，可以回到原会话查看记录。'
        : ownInstance && task.branch === 'mock'
          ? '该任务已改为验证 Mock，可以在原会话查看实际验证范围。'
          : '当前身份在该任务和实例中没有可处理的 IAM 权限申请。'
    return (
      <WorkPage
        title="申请不可用"
        subtitle={unavailable}
        back={back}
      >
        {null}
      </WorkPage>
    )
  }
  const permissionStatus = summary(request, eligible, task.branch === 'authorized')
  const history = (state.iamRequests ?? [])
    .filter((r) => r.owner === state.user && r.taskId === taskId && r.instanceId === instanceId)
    .sort((a, b) => b.attempt - a.attempt)
  return (
    <WorkPage
      title="真实 IAM 调用权限申请"
      subtitle="为本次 Sandbox 实例的调用身份申请下游权限"
      back={back}
      className="pf-permission-page"
    >
      <PermissionForm
        summary={permissionStatus}
        request={request}
        history={history}
        eligible={eligible}
        reviewDescription="选择 IAM 资源负责人对本次实例调用权限申请的处理结果。"
        onSubmit={() => actions.requestIamPermission(taskId, instanceId)}
        onReview={internalPreview ? actions.reviewIamPermission : undefined}
        fields={
          <>
            <div>
              <dt>申请权限</dt>
              <dd>
                <code>iam.authorize:invoke</code>
              </dd>
            </div>
            <div>
              <dt>适用实例</dt>
              <dd>
                <code>{instanceId}</code>
              </dd>
            </div>
            <div>
              <dt>申请人</dt>
              <dd>{task.owner}</dd>
            </div>
            <div>
              <dt>审批方</dt>
              <dd>IAM 资源负责人</dd>
            </div>
            <div>
              <dt>业务泳道</dt>
              <dd>
                <code>{request?.lane ?? task.sandbox?.lane}</code>
              </dd>
            </div>
            <div>
              <dt>关联会话</dt>
              <dd>{task.title}</dd>
            </div>
          </>
        }
      >
        {request?.status === 'approved' && (
          <section className="pf-permission-section">
            <h2>原实例验证</h2>
            <div className="pf-permission-progress">
              <div>
                <StatusIndicator tone={permissionStatus.tone} label={request.verification === 'succeeded'
                    ? '模拟真实下游调用通过'
                    : request.verification === 'skipped'
                      ? '本次未执行调用'
                      : '已启动 IAM 权限复查'} />
              </div>
              {request.verification === 'succeeded' && <p>HTTP 200 · Mock 命中 0 次</p>}
            </div>
          </section>
        )}
      </PermissionForm>
    </WorkPage>
  )
}
