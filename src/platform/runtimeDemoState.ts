import type { DemoState } from '../types'

export const demoRouteInstance = 'sbx-flux-route-demo'
const legacyClockKey = 'sandbox.bits.v2.runtime-demo.started'
const sessionStart = new Date().toISOString()

// Older saved workspaces have no debugger clock. Persist its first tick across reloads.
export function startDemoClock(reset = false) {
  try {
    const saved = localStorage.getItem(legacyClockKey)
    if (!reset && saved && Number.isFinite(Date.parse(saved))) return saved
    const started = reset ? new Date().toISOString() : sessionStart
    localStorage.setItem(legacyClockKey, started)
    return started
  } catch {
    /* Keep the demo clock in memory when storage is unavailable. */
  }
  return sessionStart
}
export function demoStartedAt(state: DemoState) {
  return state.runtimeDemo?.startedAt ?? startDemoClock()
}

export function setDemoDeliveryRoute(state: DemoState) {
  state.runtimeDemo ??= { startedAt: demoStartedAt(state) }
  state.runtimeDemo.deliveryRouteAt ??= new Date().toISOString()
}
