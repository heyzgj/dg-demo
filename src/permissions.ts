import type {
  Batch,
  BatchItem,
  ChatTurn,
  DemoState,
  PermissionRequest,
  IamRequest,
  Task,
} from './types'

export const permissionPath = (batchId: string, psm: string) =>
  'records/permission@' + batchId + '@' + psm

export const tccBlocked = (item: BatchItem) =>
  item.status === 'failed' &&
  /TCC.*(?:权限|授权)|(?:权限|授权).*TCC/.test(item.reason ?? '')

export function scopedRequest(s: DemoState, batch: Batch, psm: string) {
  return s.permissionRequests?.find(
    (r) => r.owner === batch.owner && r.batchId === batch.id && r.psm === psm,
  )
}

export function permissionFor(s: DemoState, batchId: string, psm: string) {
  const batch = s.batches.find((b) => b.id === batchId && b.owner === s.user)
  return batch && scopedRequest(s, batch, psm)
}

export function permissionLinks(s: DemoState, b: Batch): ChatTurn['links'] {
  return b.items.flatMap((it) => {
    const req = scopedRequest(s, b, it.psm)
    if (!tccBlocked(it) && !req) return []
    const label = req ? '在 Bits 查看权限申请' : '在 Bits 自行申请 TCC 读取权限'
    return [
      { label: label + ' · ' + it.psm, path: permissionPath(b.id, it.psm) },
    ]
  })
}

export function applicationReceipt(req: PermissionRequest) {
  const prefix = req.psm + ' 的 TCC 读取权限申请 ' + req.id
  if (req.status === 'pending')
    return (
      prefix +
      ' 已提交给配置负责人，正在等待审批。通过后会自动重试这个服务。' +
      (req.taskId
        ? '结果会发回原会话，并更新接入记录。'
        : '结果可在该服务的详情页查看。')
    )
  if (req.status === 'rejected')
    return prefix + ' 未获批准，这个服务仍缺少读取权限。可以重新提交申请。'
  const retry =
    req.retryStatus === 'succeeded'
      ? '该服务已自动重试并完成接入。'
      : req.retryStatus === 'failed'
        ? '自动重试未通过，可在该服务的详情页查看状态。'
        : '已启动该服务的自动重试。'
  return prefix + ' 已通过审批，' + retry
}

export function permissionHelp(s: DemoState, b: Batch) {
  return b.items
    .filter(tccBlocked)
    .map((it) => {
      const r = scopedRequest(s, b, it.psm)
      return r
        ? applicationReceipt(r)
        : it.psm +
            ' 缺少 TCC 配置读取权限。可在 Bits 申请，或让我代为申请。获批后只需复查这个服务。'
    })
    .join('\n')
}

export function submitPermission(
  s: DemoState,
  batchId: string,
  psm: string,
  source: PermissionRequest['source'],
  now: string,
  origin?: { taskId: string; turnId: string },
) {
  const b = s.batches.find((x) => x.id === batchId && x.owner === s.user)
  const item = b?.items.find((it) => it.psm === psm)
  if (!b || !item) throw Error('当前身份没有这个批次和服务的申请记录。')
  const previous = scopedRequest(s, b, psm)
  if (previous && previous.status !== 'rejected')
    return { request: previous, created: false }
  if (!tccBlocked(item))
    throw Error('该服务当前没有因 TCC 读取权限受阻的接入项。')
  const request: PermissionRequest = {
    id: 'TCC-' + (++s.sequence).toString().padStart(4, '0'),
    batchId,
    psm,
    owner: b.owner,
    source,
    status: 'pending',
    attempt: (previous?.attempt ?? 0) + 1,
    created: now,
    taskId: origin?.taskId ?? b.taskId,
    turnId: origin?.turnId ?? b.confirmationTurnId,
  }
  ;(s.permissionRequests ??= []).unshift(request)
  return { request, created: true }
}

export const iamPermissionPath = (taskId: string, instanceId: string) =>
  'records/iam-permission@' + taskId + '@' + instanceId

export function iamPermissionFor(
  s: DemoState,
  taskId: string,
  instanceId: string,
) {
  return s.iamRequests?.find(
    (r) =>
      r.owner === s.user && r.taskId === taskId && r.instanceId === instanceId,
  )
}

export function iamPermissionEligible(t: Task, instanceId: string) {
  return (
    t.caseId === 7 &&
    t.sandbox?.id === instanceId &&
    t.sandbox.status === 'running' &&
    t.branch !== 'mock' &&
    (['blocked', 'waiting'].includes(t.status) ||
      t.branch === 'other' ||
      t.branch === 'authorized')
  )
}

export function iamForTask(t: Task, s: DemoState) {
  return s.iamRequests?.find(
    (r) =>
      r.owner === t.owner &&
      r.taskId === t.id &&
      r.instanceId === t.sandbox?.id,
  )
}

export function iamReceipt(r: IamRequest) {
  const title = '真实 IAM 调用权限申请 ' + r.id + '（' + r.instanceId + '）'
  if (r.status === 'pending' && r.reason)
    return title + ' 仍在等待审批。' + r.reason + '即使获批也不会继续这次调用。'
  if (r.status === 'pending')
    return (
      title +
      ' 已提交，等待资源负责人审批。通过后会在原实例复查 iam.authorize:invoke 并验证真实下游路径，结果会发回原会话。'
    )
  if (r.status === 'rejected')
    return (
      title + ' 已被拒绝。真实 IAM 调用未执行，原实例仍在使用时可以重新申请。'
    )
  if (r.verification === 'skipped')
    return (
      title +
      ' 已获批。' +
      (r.reason ?? '原验证条件已变化。') +
      '本次没有执行新的 IAM 调用。'
    )
  if (r.verification === 'succeeded')
    return (
      title +
      ' 已获批并在原实例完成复验。模拟真实 IAM 调用返回 HTTP 200，mock_hits=0。'
    )
  return title + ' 已获批，正在安排原实例复验。'
}

export function iamHelp(t: Task, s: DemoState) {
  const r = iamForTask(t, s)
  if (r?.status === 'pending' && !iamPermissionEligible(t, r.instanceId)) {
    return (
      '申请 ' +
      r.id +
      ' 仍在等待审批。' +
      (t.sandbox?.status === 'reclaimed'
        ? '原实例已回收。'
        : '验证范围已调整。') +
      '即使获批也不会在这个实例继续真实 IAM 调用。'
    )
  }
  if (r) return iamReceipt(r)
  if (!t.sandbox || !iamPermissionEligible(t, t.sandbox.id)) return ''
  const prefix =
    t.branch === 'authorized'
      ? '原来已完成一次模拟 IAM 验证。这一轮重新调用需要本实例的审批记录。'
      : '当前调用身份缺少 iam.authorize:invoke，真实 IAM 调用尚未执行。'
  return (
    prefix +
    '可在 Bits 申请，获批后在本对话继续验证原实例。你也可以让我代为提交。'
  )
}

export function iamLinks(t: Task, s: DemoState): ChatTurn['links'] {
  const r = iamForTask(t, s),
    sb = t.sandbox
  if (!sb || (!r && !iamPermissionEligible(t, sb.id))) return []
  return [
    {
      label: r
        ? '在 Bits 查看真实 IAM 权限申请'
        : '在 Bits 自行申请真实 IAM 调用权限',
      path: iamPermissionPath(t.id, sb.id),
    },
  ]
}

export function submitIamPermission(
  s: DemoState,
  t: Task,
  instanceId: string,
  source: IamRequest['source'],
  now: string,
  turnId?: string,
) {
  if (s.user !== t.owner) throw Error('当前身份无权为该任务申请 IAM 权限。')
  const previous = iamPermissionFor(s, t.id, instanceId)
  if (previous && previous.status !== 'rejected')
    return { request: previous, created: false }
  if (!iamPermissionEligible(t, instanceId) || !t.sandbox)
    throw Error('该实例当前没有可申请的真实 IAM 调用验证。')
  const request: IamRequest = {
    id: 'IAM-' + (++s.sequence).toString().padStart(4, '0'),
    owner: t.owner,
    taskId: t.id,
    instanceId,
    lane: t.sandbox.lane,
    scope: 'iam.authorize:invoke',
    source,
    status: 'pending',
    turnId,
    attempt: (previous?.attempt ?? 0) + 1,
    created: now,
  }
  ;(s.iamRequests ??= []).unshift(request)
  return { request, created: true }
}
