export type User = 'RD A' | 'RD B' | '业务 POC'
export type VariantId =
  | 'startup-blocked'
  | 'daily-success'
  | 'poc-template'
  | 'template-api-repair'
  | 'template-api-decision'
export type CaseId = 1 | 2 | 3 | 4 | 5 | 6 | 7 | 8 | 9
export type TaskStatus =
  'running' | 'completed' | 'waiting' | 'blocked' | 'idle'
export type AssetStatus = 'ready' | 'analyzing' | 'failed' | 'pending' | 'stale'
export type AnalysisTrigger = 'scan' | 'maintainer'
export type Visibility = 'Public' | 'Private'
export interface History {
  time: string
  text: string
  actor?: User
}
export interface AnalysisJob {
  trigger?: AnalysisTrigger
  taskId?: string
  taskUrl?: string
  submissionTurnId?: string
  kind: 'create' | 'refresh'
  status: 'queued' | 'checking' | 'failed' | 'ready'
  stage: string
  elapsedMinutes: number
  totalMinutes: number
  error?: string
  sourceChanged?: boolean
  config?: string
  batchId?: string
  draft?: TemplateDraft
  refs?: Service[]
}
export interface Asset {
  environment?: import('./environment').Environment
  versions?: AssetVersion[]
  createdBy?: User
  updatedAtMs?: number
  lastCheck?: AssetCheck
  checkHistory?: AssetCheck[]
  analysis?: AnalysisJob
  psm: string
  version: string
  status: AssetStatus
  repo: string
  components: string[]
  description: string
  updated: string
  history: History[]
  config?: Record<string, string | number>
}
export interface Service {
  state?: string
  deployedVersion?: string
  error?: string
  ready?: boolean
  phase?: string
  runtimeVersion?: string
  psm: string
  version: string
  code: string
}
export interface EnvironmentDirectory {
  cluster?: string
  files: { path: string; raw?: string; language?: string }[]
}
export interface AssetVersion extends Service {
  components: string[]
  config: Record<string, string | number>
  data: string[]
  mocks: string[]
  traffic: string[]
  resourceDefinitions?: { name: string; kind: string; raw: string }[]
  environmentFile?: { name: string; raw: string }
  environmentDirectories?: EnvironmentDirectory[]
  dataFileContents?: Record<string, string>
  trafficFileContents?: Record<string, string>
  checkedAt?: string
  checks: Evidence[]
}
export type TemplateVersionRule = { kind: 'online' | 'fixed' } | { kind: 'branch'; name: string }
export interface TemplateServiceVersion {
  rule: TemplateVersionRule
  resolved?: { scmVersion?: string; commitSha?: string; commitSummary?: string }
}
export type TemplateServiceRef = Pick<Service, 'psm' | 'version' | 'runtimeVersion'> & {
  serviceVersion?: TemplateServiceVersion
}
export interface TemplateDefinition {
  id: string
  name: string
  description?: string
  visibility: Visibility
  refs: TemplateServiceRef[]
}
export interface TemplateRequest {
  fromBits?: boolean
  duplicateTemplateId?: string
  original?: TemplateDefinition
  definition: TemplateDefinition
  stage: 'editing' | 'review' | 'blocked' | 'cancelled' | 'saved'
  message: string
}
export interface Template {
  environment?: import('./environment').Environment
  demoScenario?: 'save-route'
  definition?: TemplateDefinition
  updatedAtMs?: number
  usages?: {
    taskId: string
    owner: User
    version?: string
    sandboxId: string
    lane: string
    created: string
    refs: Service[]
    evidence?: Evidence[]
    status?: Sandbox['status']
  }[]
  repairBaseline?: { version: string; config: string; refs: Service[] }
  repairCandidate?: { taskId: string; baseVersion: string; submittedAt: string }
  lastRepairTrial?: TemplateRepair['trial']
  analysis?: AnalysisJob
  needsRefresh?: boolean
  history?: History[]
  id: string
  name: string
  owner: User
  visibility: Visibility
  refs: Service[]
  version?: string
  updated: string
  checked: boolean
  config?: string
}
export interface TemplateDraft {
  id: string
  name: string
  psms: string[]
  visibility: Visibility
  resolved?: boolean
}
export interface ServiceLog {
  source: string
  level: 'ERROR' | 'WARN' | 'INFO'
  time?: string
  id?: string
  message: string
}
export interface Sandbox {
  state?: string
  webShellUrl?: string
  spec?: string | Record<string, unknown>
  creationConfigRaw?: string
  saveValidation?: import('./taskValidation').SaveFixture
  cacheValidation?: import('./taskValidation').CacheFixture
  isolatedRuntime?: import('./isolatedChecks').IsolatedRuntime
  routerRoute?: { target: string; lane: string }
  serviceLogs?: ServiceLog[]
  firstReadyAt?: string
  waitingForFirstReady?: boolean
  baselines?: AssetVersion[]
  observedAt?: string
  observedChecks?: Evidence[]
  saveRows?: string[]
  reclaimedAt?: string
  readiness?: 'ready' | 'not-ready' | 'unknown'
  startupPath?: 'config' | 'deferred'
  id: string
  lane: string
  services: Service[]
  status: 'running' | 'reclaimed'
  db: string
  data: string[]
  mocks: string[]
  checks: string[]
  created: string
  templateRef?: { id: string; version?: string }
  traffic?: string[]
}
export interface Evidence {
  name: string
  status: 'passed' | 'failed' | 'skipped'
  detail: string
}
export interface AssetCheck {
  taskUrl?: string
  elapsedMinutes?: number
  targetRelease?: string
  trigger?: AnalysisTrigger
  events?: PsmAnalysisEvent[]
  trialInstanceId?: string
  id: string
  psm: string
  kind: 'create' | 'refresh' | 'modify'
  status: 'checking' | 'candidate' | 'published' | 'unchanged' | 'failed'
  previousVersion: string
  effectiveVersion: string
  changes: { field: string; before: string; after: string }[]
  checks: Evidence[]
  pinnedInstances: { id: string; version: string }[]
  templateRefs: { id: string; version?: string; assetVersion: string }[]
  reason?: string
  checkedAt?: string
}
export interface TemplateRepair {
  mode: 'auto' | 'manual'
  stage:
    | 'preparing'
    | 'diagnosed'
    | 'needs-input'
    | 'verifying'
    | 'verified'
    | 'validating-template'
    | 'template-saved'
    | 'task-only'
    | 'blocked'
  templateId: string
  baseVersion?: string
  routeFile: string
  mockRule: string
  temporaryData: string
  temporaryMock?: string
  reuse: 'undecided' | 'task-only' | 'template'
  requestedTrace?: string
  firstTrace?: string
  verificationTrace?: string
  decision?: 'local-route' | 'retain-mock'
  publishedVersion?: string
  trial?: {
    id: string
    lane: string
    baseVersion: string
    publishedVersion?: string
    services: Service[]
    checks: Evidence[]
  }
}
export interface ToolEvent {
  name: string
  duration: string
  input: string
  output: string
  status?: 'error' | 'success'
}
export interface Step {
  title: string
  detail: string
  tools: ToolEvent[]
  parallel?: string[]
  diff?: string[]
}
export interface Message {
  role: 'user' | 'assistant'
  text: string
  files?: string[]
  afterStep?: number
}
export type TurnPart =
  | { kind: 'text'; text: string; runIntro?: boolean }
  | {
      kind: 'work'
      steps: Step[]
      completed: number
      toolProgress: number
      duration: string
    }
export interface ChatTurn {
  runDirectory?: string
  id: string
  role: 'user' | 'assistant'
  parts: TurnPart[]
  status?: TaskStatus
  live?: boolean
  replyTo?: string
  paths: string[]
  links: { label: string; path: string; secondary?: boolean }[]
  entityLinks?: ChatTurn['links']
  fileIds?: string[]
}
export interface LiveTurn {
  id: string
  replyTo?: string
  start: number
  messageStart: number
  intro: string
}
export interface SkillIntake {
  teamView?: 'choose' | 'records'
  mode: 'first' | 'daily'
  audience?: 'personal' | 'team'
  psms?: string[]
  templateId?: string
  goal?: 'readiness' | 'save' | 'retry'
}
export interface Task {
  initialPrompt?: string
  pendingFirstRun?: boolean
  coldStart?: {
    jobs: { psm: string; batchId: string }[]
    replyTo?: string
    receiptId?: string
  }
  pinnedPsm?: { psm: string; version: string }
  pendingCacheScope?: string
  pendingPsmChange?: string
  pendingRouteLookup?: string
  templateIntent?: string
  definitionRequest?: TemplateRequest
  skillIntake?: SkillIntake
  skillCheck?: 'save'

  priorSandboxes?: Sandbox[]
  startupProbeAt?: { delivery: number; gateway: number }
  startupRecheck?: { gateway: boolean; delivery: boolean }
  repair?: TemplateRepair
  assetCheck?: AssetCheck
  iamVerificationId?: string
  turns?: ChatTurn[]
  liveTurn?: LiveTurn
  turnNext?: number
  chatCursor?: number
  lastBatchId?: string
  intakeReusePsms?: string[]
  runTitle?: string
  runId?: string
  queue?: { text: string; turnId: string }[]
  parallelGroup?: string
  sourceTaskId?: string
  variant?: VariantId
  demoKey?: string
  startupMode?: 'config' | 'deferred'
  configId?: string
  id: string
  caseId: CaseId
  owner: User
  title: string
  prompt: string
  intro: string
  result: string
  status: TaskStatus
  steps: Step[]
  progress: number
  toolProgress?: number
  sandbox?: Sandbox
  evidence: Evidence[]
  firstEvidence?: Evidence[]
  prelude?: Message[]
  messages: Message[]
  created: string
  duration: string
  batchId?: string
  templateId?: string
  draft?: TemplateDraft
  templateSnapshot?: Template
  branch?: string
  targetPsms: string[]
  record: string[]
  promptTime: string
}
export type BatchItemState =
  'reused' | 'queued' | 'analyzing' | 'checking' | 'saved' | 'failed'
export interface BatchItem {
  taskUrl?: string
  priorAttempts?: Omit<BatchItem, 'priorAttempts'>[]
  events?: PsmAnalysisEvent[]
  stage?: string
  failedStage?: string
  suggestion?: string
  recheckAfterLinked?: boolean
  check?: AssetCheck
  requiresTccApproval?: boolean
  elapsedMinutes?: number
  totalMinutes?: number
  linkedBatchId?: string
  psm: string
  status: BatchItemState
  reason?: string
  retries: number
}
export interface PsmAnalysisEvent {
  time: string
  status: BatchItemState
  stage: string
  detail?: string
}
export interface Batch {
  coldStart?: boolean
  trigger?: AnalysisTrigger
  releaseScan?: { profile?: string }
  intakeKey?: string
  taskId?: string
  confirmationTurnId?: string
  reviewBeforePublish?: boolean
  change?: 'health-timeout' | 'delivery-tcc'
  targetRelease?: string
  kind?: 'create' | 'refresh'
  id: string
  owner: User
  items: BatchItem[]
  status: 'running' | 'completed'
  created: string
  tick: number
}
export interface Note {
  environment?: {owner:User; path:string; name:string; title:string; detail:string}
  intakeAccessId?: string
  useAccessId?: string
  failed?: boolean
  analysis?: {
    taskId: string
    failurePath?: string
    progress?: {
      runId: string
      service: string
      subject: string
      target: string
      phase: 'starting' | 'blocked' | 'ready' | 'checked' | 'issue'
      detail: string
      instanceId?: string
    }
  }
  templateId?: string
  id: string
  text: string
  batchId?: string
  read: boolean
}
export interface PermissionRequest {
  id: string
  batchId: string
  psm: string
  owner: User
  source: 'agent' | 'manual'
  status: 'pending' | 'approved' | 'rejected'
  attempt: number
  created: string
  decidedAt?: string
  taskId?: string
  turnId?: string
  retryStatus?: 'running' | 'succeeded' | 'failed'
}
export interface IamRequest {
  id: string
  owner: User
  taskId: string
  instanceId: string
  lane: string
  scope: 'iam.authorize:invoke'
  source: 'agent' | 'manual'
  status: 'pending' | 'approved' | 'rejected'
  verification?: 'running' | 'succeeded' | 'skipped'
  reason?: string
  turnId?: string
  attempt: number
  created: string
  decidedAt?: string
}
export interface DemoState {
  runtimeDemo?: { startedAt: string; previewCreatedAt?: string; deliveryRouteAt?: string }
  intakeAccess?: IntakeAccessRequest[]
  useAccess?: IntakeAccessRequest[]
  iamRequests?: IamRequest[]
  permissionRequests?: PermissionRequest[]
  turnFiles?: Record<
    string,
    {
      path: string
      title: string
      body: string
      primary?: boolean
      revisionLabel?: string
    }
  >
  schemaVersion?: number
  user: User
  tasks: Task[]
  activeTaskId: string
  assets: Asset[]
  templates: Template[]
  batches: Batch[]
  notices: Note[]
  sequence: number
  grants?: string[]
}
export interface IntakeAccessRequest {
  forConfig?: boolean
  id: string
  owner: User
  psm: string
  status: 'pending' | 'approved' | 'rejected'
  created: string
  decidedAt?: string
}
export interface Scenario {
  id: CaseId
  title: string
  short: string
  desc: string
  prompt: string
  owner: User
}
