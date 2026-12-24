import { activeJob } from '../jobs'
import type { Batch, BatchItem, DemoState } from '../types'

export type PsmAttempt = { batch: Batch; item: BatchItem; rank: number }

// A reuse entry is evidence of consumption, not another analysis of the service.
export function latestPsmAttempts(state: DemoState) {
  const attempts = new Map<string, PsmAttempt>()
  const jobs = new Map(
    state.assets.map(
      (a) =>
        [
          a.psm,
          activeJob(a.analysis) ? a.analysis?.batchId : undefined,
        ] as const,
    ),
  )
  state.batches.forEach((batch, rank) => {
    for (const item of batch.items) {
      if (
        item.status === 'reused' ||
        item.linkedBatchId ||
        (!jobs.has(item.psm) && batch.owner !== state.user)
      )
        continue
      if (!attempts.has(item.psm) || jobs.get(item.psm) === batch.id)
        attempts.set(item.psm, { batch, item, rank })
    }
  })
  return attempts
}
