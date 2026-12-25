import { useState } from 'react'
import { actions } from '../engine'
import { missingPsmPermissions } from '../psmIntake'
import type { DemoState } from '../types'
import { StatusIndicator } from './ui'
import { WorkPage } from './workflow'

type Props = { state: DemoState; psm: string; usageOnly?: boolean; groupName?:string; back: () => void }

export function PsmAccessPage({ state, psm, usageOnly, groupName, back }: Props) {
  const [error, setError] = useState('')
  const missing = missingPsmPermissions(state, psm, usageOnly)
  function apply(use: boolean) {
    setError('')
    try {
      if (use) actions.requestUseAccess(psm)
      else actions.requestIntakeAccess(psm, true)
    } catch (e) {
      setError(e instanceof Error ? e.message : '申请提交失败，请重试。')
    }
  }

  return (
    <WorkPage title="权限申请" back={back} backLabel={groupName ? '返回环境 · '+groupName : usageOnly ? '单 PSM 环境' : '返回 PSM 详情'}
      className="psm-access-page" subtitle={psm}>
      <div aria-live="polite">
        {missing.map(({ scope, request }) => {
          const pending = request?.status === 'pending'
          const rejected = request?.status === 'rejected'
          const use = scope === 'use'
          return (
            <section className="psm-access-row" key={scope}>
              <div>
                <h2>{use ? '服务使用权限' : '配置查看权限'}</h2>
                <p className="pf-help">{pending ? '申请已提交，审批通过后会收到飞书通知。'
                  : rejected ? '申请未通过，可重新申请。'
                  : usageOnly ? '在沙箱中启动该服务需要使用权限。'
                  : use ? '查看该服务的配置需要使用权限。' : '申请通过后可查看资源、数据和流量配置。'}</p>
              </div>
              {pending ? <StatusIndicator tone="active" label="审批中" /> :
                <button className="pf-btn primary" onClick={() => apply(use)}>
                  {rejected ? '重新申请' : use ? '申请使用权限' : '申请查看权限'}
                </button>}
            </section>
          )
        })}
        {usageOnly && !missing.length && <p className="pf-help">已有使用权限，可回到 Agent 重试。</p>}
        {error && <p className="pf-error" role="alert">{error}</p>}
      </div>
    </WorkPage>
  )
}
