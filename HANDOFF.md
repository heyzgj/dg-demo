# DevGround 第二版交接

> **接手分支** [feature/environment-v2](https://github.com/heyzgj/dg-demo/tree/feature/environment-v2) · **截图与验收对应的代码** [45d6c50](https://github.com/heyzgj/dg-demo/commit/45d6c5078a0ea24f4e48ef4b674075674b564b24) · **原版** [main](https://github.com/heyzgj/dg-demo/tree/main)
>
> 这是一个可交互的前端原型。目录、分析、审批、飞书通知、Agent 对话、实例、请求和数据库回读均为模拟。可以完全在本地走完主流程，无需登录、模型密钥或安装 Skill。

**本轮最重要的验收问题**　一个第一次来的研发，手里有一串服务名，能否自己完成联调，最后说清哪次请求写了几条数据？

[启动](#启动) · [演示脚本](#演示脚本) · [失败与重试](#失败与重试) · [产品规则](#产品规则) · [代码地图](#代码地图) · [测试与排障](#测试与排障) · [待确认事项](#待确认事项) · [协作与发布](#协作与发布)

## 启动

使用 Node.js 22 或 24 和 npm。交接时用 Node.js 24.18.0、npm 11.16.0 从全新克隆安装并通过验证。默认克隆会落在旧版，请指定分支。

```bash
git clone --branch feature/environment-v2 https://github.com/heyzgj/dg-demo.git
cd dg-demo
npm ci
npm run dev -- --port 4405 --strictPort
```

已克隆仓库的同事可先运行 `git status` 检查自己的改动，再执行 `git fetch origin` 和 `git switch feature/environment-v2`。若本地分支尚不存在且有多个远端，使用 `git switch --track origin/feature/environment-v2`。不要覆盖手上的未提交内容。

| 入口 | 用户目标 | 对应对象 |
| --- | --- | --- |
| [业务环境](http://127.0.0.1:4405/#/bits/templates) | 保存一套可复用的联调场景，可含一个或多个服务 | 具名配置，自动生成环境 ID |
| [PSM 默认配置](http://127.0.0.1:4405/#/bits/assets) | 只有服务标识 PSM 时，查看或生成该服务的通用配置 | 每个 PSM 一份，批量提交分别分析 |
| [实例列表](http://127.0.0.1:4405/#/bits/instances) | 找到某次启动，核对来源、资源状态和配置快照 | 一次运行，独立的实例 ID 和泳道 |
| [Coding Agent](http://127.0.0.1:4405/#/agent) | 用指定环境启动实例、发起业务请求、查看证据 | 会话、任务、实例、报告 |

本地链接仅在启动后可用。请在同一浏览器、同一用户配置、同一地址和端口完成演示。`localhost` 与 `127.0.0.1` 的浏览器数据分开。首次体验建议新开无痕会话，使用默认身份 **RD A**。只想看效果时可直接浏览下方截图。

## 演示脚本

**目标**　验证一次工作区保存是否真的到达 Delivery，并且只写入一条记录。示例中的 Gateway 接收请求，Delivery 负责保存，Worker 同时部署。这个用例只核验正常保存。

**判断进度**　已提交 → 配置可用 → Agent 启动实例 → 服务就绪 → 验证业务结果。前四步都不能单独证明写入成功。

| 步骤与实测截图 | 现场操作 | 应该看到什么 |
| --- | --- | --- |
| [01 选择入口](handoff/screens/01-home.png) | 在「业务环境」搜索团队已有环境，点「创建业务环境」 | 顶部有三个固定 Tab。前两个列表各自提供收藏、管理、全部筛选 |
| [02 选择服务](handoff/screens/02-create.png) | 名称填「保存与交付联调」，用途填「验证保存工作区后能否触发交付任务」。点「批量输入」→「填入 Flux 示例」→「添加到已选」 | 右侧有 Gateway、Delivery、Worker 三项。首次打开时一项可用，两项未分析，能直接创建 |
| [03 提交](handoff/screens/03-receipt.png) | 点「创建环境」 | 提示本次分析对象、首次耗时较长、可以离开、回看进度和飞书通知方式。此时还没有创建实例 |
| [04 看进度](handoff/screens/04-running.png) | 点「查看进度」，再回列表，切到「实例列表」并刷新 | 详情保留已选服务和当前阶段。切换到实例时仍能看见顶部引导与全部三个 Tab |
| [05 回到结果](handoff/screens/05-note.png) | 等右上角铃铛出现通知，点对应环境的「查看业务环境」 | 模拟飞书卡片说明结果和下一步，可从其他列表直接回来 |
| [06 读懂配置](handoff/screens/06-ready.png) | 浏览「环境概览」，必要时切到「配置文件」。点击「复制使用指令」 | 可见三个服务及其组件、初始数据和出站流量规则。指令里包含本次生成的环境 ID |
| [07 启动实例](handoff/screens/07-agent-result.png) | 在同一浏览器打开 [模拟 Agent](http://127.0.0.1:4405/#/agent)，粘贴刚复制的指令并发送 | 回复引用「保存与交付联调」，返回独立实例和泳道。服务探针及路由检查通过，尚未发业务请求 |
| [08 验证保存](handoff/screens/08-save-result.png) | 发送「测试一次正常保存，核对响应和写入记录。」 | HTTP 200，Delivery 收到 1 次请求，`saved=true`，按同一业务键回读 1 条记录，有 LogID |
| [09 查输入](handoff/screens/09-data.png) | 点回复里的「查看数据材料」 | 打开本次实例的「配置快照」并定位到「铺底数据」。这是启动时加载的输入，保存后的记录数以回读结果为准 |
| [10 查运行](handoff/screens/10-instance-resources.png) | 切到「资源状态」，查看来源配置和服务状态 | 实例页头可追溯到原业务环境及版本，资源表列出本次运行的服务和中间件 |

如果不用示例按钮，可以原样粘贴下列三行。环境 ID、实例 ID、时间和 LogID 每次都可能不同，请复制本次生成的指令。

```text
flux.ai.gateway
flux.ai.delivery
flux.ai.worker
```

![创建业务环境时，已选的三个服务中有两个尚未分析](handoff/screens/02-create.png)

**讲解详情页时**，从中间的服务开始，向左看 Redis、TCC 与初始数据，向右看授权请求命中 Mock、用户资料请求透传、未命中规则时拒绝。连线表示配置中有依据的关系。要判断实际请求走了哪条路径，需要查看运行证据。

![配置可用后的环境概览](handoff/screens/06-ready.png)

<details>
<summary>展开对照服务就绪与业务验证通过的区别</summary>

![服务就绪但尚未发业务请求](handoff/screens/07-agent-result.png)

![正常保存后核对响应、下游接收次数与回读结果](handoff/screens/08-save-result.png)

</details>

## 失败与重试

每个案例从初始数据单独开始。多个无痕窗口可能共享同一份数据。尤其是 Router 已经成功后，再建业务环境可能直接通过。可使用不同浏览器用户配置，或在专用演示窗口重置数据。

### 分别生成默认配置

1. 在「PSM 默认配置」点「分析 PSM」→「批量输入」，粘贴下方五行，点「添加到已选」。
2. 已可用的 Gateway 被跳过，`bad-name` 留给用户修正。点「跳过未识别项」，确认已选三项，再点「开始分析」。
3. 打开「本次分析」或从右上角铃铛点「查看本批结果」。预期为 [2 个可用、1 个失败](handoff/screens/11-batch-notice.png)。Delivery 和 Worker 可独立使用。
4. 点 [flux.ai.router](handoff/screens/12-batch-failed.png)，确认提示缺少 `router_bootstrap`，点「重新分析」。Demo 会模拟补齐配置，成功后可以复制指令，无需重复提交其余服务。

```text
flux.ai.gateway
flux.ai.delivery
flux.ai.router
flux.ai.worker
bad-name
```

### 整套业务环境未就绪

在另一份初始数据里创建「网关与路由联调」，仅选择 `flux.ai.gateway` 和 `flux.ai.router`。首次应看到[环境分析失败及具体原因](handoff/screens/13-failed.png)。此时整套环境不可启动。点「重新分析」，[恢复后返回原环境](handoff/screens/14-retried.png)，服务清单和名称保留。真实产品还需由服务维护人补齐缺失项。

### 权限不足

1. 用 RD A 在创建弹窗填写环境名称，搜索并选择 `flux.ai.restricted_service`。此时「创建环境」不可用。点已选服务旁的「申请权限」，保留原标签页。
2. 在新标签页点「申请使用权限」。打开右上角账户菜单 →「演示场景」→「模拟资源方审批」，找到此条申请，点「模拟通过」。
3. 回到原标签页，确认名称和所选服务保留，「创建环境」已可点击。未获批时也可以移除该服务继续。

`flux.demo.restricted_api` 可用于检查同时缺少配置和使用权限的情况。

## 产品规则

当前页面采用以下做法，后续评审时请把原型行为和正式产品承诺分开。

| 决策 | 当前实现及原因 |
| --- | --- |
| 用途决定入口 | PSM 是服务标识。一个服务也能单独保存为业务场景。只想为多个服务各准备一份通用配置时，选「分析 PSM」。无需先逐个分析再建业务环境 |
| 固定导航 | 三个 Tab 始终显示。「我管理的」指我创建的。收藏由用户手动操作，分析成功不会自动收藏。批量分析结果多一个临时的「本次分析」范围 |
| 共用选服务交互 | 左侧可直接切换搜索、批量输入、引用服务树，右侧始终展示已选清单。空搜索不弹候选。批量文本有未处理项时先修正或跳过。依赖组件随服务分析 |
| 重复判断 | 业务环境点创建后才检查可见范围内的同一服务集合，顺序不影响匹配。同集合、同名称、同用途时拦截并提供复用链接。名称或用途不同可确认后继续。当前未对所有数据、版本和 Mock 做内容级比对 |
| 分析结果 | 业务环境整体检查，不回写每个 PSM 的默认配置。单项默认配置可以独立成功、失败和重试。用户可离开当前页面，无固定耗时承诺 |
| 查看与编辑 | 两类配置共用环境概览和按 PSM、集群、文件分层的阅读方式。默认配置在 Web 只读。业务环境目前由有对应权限的创建者维护。编辑与检查有现成原型，本轮优先验证首次使用 |
| 配置与运行 | 保存配置、复制指令均不启动实例。Agent 启动时选择可用配置。本次实例保留来源和快照，新配置仅供后续启动使用。已结束实例只展示已留存材料，实时查询和 Webshell 受运行状态与权限限制 |

**首页接入和详情使用是两个动作。** 首页「在 Flux 中开始」进入模拟 Agent，首次指令由 [devGround.ts](src/devGround.ts) 生成。TRAE 入口尝试启动客户端并保留剪贴板内容，用户在目标项目中自行发送。详情「复制使用指令」携带目标环境或 PSM，适合已经确定要使用哪套配置的开发者。

[public/install.md](public/install.md) 维护真实接入说明，包含 Skill 说明文本。安装脚本、平台可执行文件和相关参考资料仍依赖组织内渠道。网页演示无需安装这些工具。首页指令使用代码中配置的已发布地址，在本地修改文件不会同步更新该地址。

## 代码地图

技术栈为 React 19、TypeScript、Vite 6、YAML 和 Lucide。路由放在 URL 的 `#` 后面。应用没有独立后端，组件通过 `useDemo()` 订阅状态，通过 `actions` 提交变化。

| 要改什么 | 从这里进入 | 关键点 |
| --- | --- | --- |
| 页面和返回路径 | [App.tsx](src/App.tsx)、[Platform.tsx](src/Platform.tsx)、[BitsNavigation.tsx](src/BitsNavigation.tsx) | `readRoute`、`toRoute`、列表和详情分发、返回批次、通知跳转。老链接仍有兼容逻辑 |
| 列表与入口 | [AssetFilter.tsx](src/platform/AssetFilter.tsx)、[Lists.tsx](src/platform/Lists.tsx)、[AssetFavorites.tsx](src/platform/AssetFavorites.tsx) | `directories` 管理三个 Tab 名称、搜索占位和解释。收藏按身份、目录分开 |
| 服务选择 | [ServicePicker.tsx](src/platform/ServicePicker.tsx)、[psmDirectory.ts](src/psmDirectory.ts)、[psmIntake.ts](src/psmIntake.ts) | `business` 允许选未分析服务，`preheat` 跳过已可用及分析中服务。`addServiceInput` 处理粘贴、去重和未识别项 |
| 业务环境 | [TemplateCreate.tsx](src/platform/TemplateCreate.tsx)、[businessEnvironment.ts](src/businessEnvironment.ts)、[environment.ts](src/environment.ts) | `submitBusiness` 校验身份、权限、重复和重复提交，`createGroup` 创建，`advanceEnvironment` 更新任务、历史及通知 |
| PSM 批次与权限 | [BatchFlow.tsx](src/platform/BatchFlow.tsx)、[PsmDetail.tsx](src/platform/PsmDetail.tsx)、[PsmAccessPage.tsx](src/platform/PsmAccessPage.tsx) | `startIntakeBatch` 和 `batchTick` 在引擎内。权限分配置查看、服务使用等，批次结果可通过 `results@` 加批次 ID 找回 |
| 提交与通知 | [AnalysisReceipt.tsx](src/platform/AnalysisReceipt.tsx)、[PreheatNotice.tsx](src/platform/PreheatNotice.tsx) | 提交反馈读取当前任务。批次结果跟随每个服务的最新状态，支持重试后更新 |
| 概览和原文 | [EnvironmentDetail.tsx](src/platform/EnvironmentDetail.tsx)、[EnvironmentOverview.tsx](src/platform/EnvironmentOverview.tsx)、[environmentMap.ts](src/platform/environmentMap.ts)、[EnvironmentFiles.tsx](src/platform/EnvironmentFiles.tsx) | 先查 `initialEnvironment` 和 `groupFiles` 的内容，再查图的关系解析。文件按 `PSM/集群/sandbox.yaml`、`traffic.json`、`data/` 组织 |
| 实例与证据 | [InstanceDetail.tsx](src/platform/InstanceDetail.tsx)、[instanceRuntime.ts](src/platform/instanceRuntime.ts)、[instanceFiles.ts](src/platform/instanceFiles.ts)、[instanceSnapshot.ts](src/platform/instanceSnapshot.ts)、[queryRuntime.ts](src/platform/queryRuntime.ts) | `readRuntimeInstance` 合并运行资料。`canInspectInstance` 负责查看条件，`snapshotSection` 兼容旧的 Data、Mock、Traffic 深链 |
| 首次接入 | [SkillHub.tsx](src/platform/SkillHub.tsx)、[SkillGuide.tsx](src/platform/SkillGuide.tsx)、[devGround.ts](src/devGround.ts)、[skillEntry.ts](src/skillEntry.ts) | 使用文档与市场链接在 `SkillHub`。修改首次指令或示例时同步核对 Agent 的识别逻辑 |
| Agent 对话和交付 | [Chat.tsx](src/Chat.tsx)、[handoff.ts](src/chat/handoff.ts)、[replyLinks.ts](src/chat/replyLinks.ts)、[reports.ts](src/chat/reports.ts)、[scenarios.ts](src/scenarios.ts) | `environmentPrompt` 生成环境使用指令。模拟 Agent 根据预设意图响应。`src/chat/handoff.ts` 生成给用户的运行交付信息 |
| 共享状态与模型 | [engine.ts](src/engine.ts)、[types.ts](src/types.ts) | 先搜索具体 action 或 `batchTick`、`resolveTemplateRun`、`instance`，再读上下游。`update` 拷贝数据，`publish` 写回并通知视图 |

**命名兼容**　业务环境对应旧模型 `Template` 和 `state.templates`，PSM 默认配置对应 `Asset` 和 `state.assets`。旧的模板演示、路径、类型及对话文案还在。改页面时先从 `Platform.tsx` 确认实际渲染的组件，避免只改到旧详情页。其他预设任务、报告文件和编辑验证见 [README](README.md)。

### 界面约定

- 跟随 Bits 现有布局。主导航保持稳定，收藏和管理属于列表筛选。长任务显示当前阶段、离开后的回看位置和下一步。
- [base.css](src/base.css) 管字体、明暗主题和基础色。[bitsShell.css](src/bitsShell.css) 管外壳及 Bits 蓝色。[platform.css](src/platform.css) 提供 `--pf-*` 变量，含正文 13px、辅助文字 12px、控件 32px、输入框 36px。`--pf-green` 在 Bits 下映射到蓝色强调色。
- 优先复用 [PlatformDialog](src/platform/PlatformDialog.tsx)、[DetailUI](src/platform/DetailUI.tsx)、[CopyAction](src/platform/CopyAction.tsx) 和 [ui](src/platform/ui.tsx)。检查键盘切换、无数据、无权限、失败、重试中和长服务名。
- 概览用于理解配置关系，原文用于核查具体值。未知版本保留未知状态。环境配置版本、服务部署版本和实际请求结果分别展示。

### 数据和时钟

- `localStorage` 中的 `sandbox.studio.demo.v2` 保存当前工作区。收藏另存于 `sandbox.bits.v2.review.stars.*`。同源标签页通过存储事件同步。切换浏览器或把实例链接发给同事，不会带上本地创建的实例。
- `sessionStorage` 的 `sandbox.bits.v2.review.*` 和 `sandbox.bits.v2.draft.*` 用于列表和部分草稿。业务环境创建表单的已选清单保存在组件中，提交前刷新可能丢失。
- 浏览器定时推进任务，每个模拟步约 1.25 秒。页面重新打开可按已过时间补进度。关闭所有页面后没有独立后台进程，也不会真的发送飞书消息。这里的耗时不能作为线上承诺。
- 右上角账户菜单可切换身份、重置演示数据。重置会清掉当前工作区新增内容，收藏单独保存。要保留手上的演示，请另用新的浏览器用户配置。

## 测试与排障

```bash
npm test
npm run build
npm run preview -- --port 4406 --strictPort
```

`npm test` 运行 Node 测试，`npm run build` 执行 TypeScript 检查和 Vite 构建。预览地址为 [4406 端口](http://127.0.0.1:4406/#/bits/templates)，与开发端口的数据分开。

**交接时已复验**　干净克隆后 `npm ci`、240 项测试和构建通过。用构建产物在 Chrome 走完本页的正常保存、批量部分失败和整套失败重试，检查了刷新后通知跳转、独立筛选和窄屏三个主 Tab。另用开发服务验证了跨标签页申请和模拟通过后继续创建。浏览器走查是额外验收，`npm test` 不会自动重放这些点击。截图来自模拟数据，未验证外部系统。

| 修改范围 | 建议先跑的测试文件 |
| --- | --- |
| Tab、筛选、分析反馈 | [firstVisit](tests/firstVisit.test.mjs)、[assetDirectory](tests/assetDirectory.test.mjs) |
| 批量输入、校验、权限 | [batchCreate](tests/batchCreate.test.mjs)、[psmIntake](tests/psmIntake.test.mjs)、[intakeAccessPersistence](tests/intakeAccessPersistence.test.mjs) |
| 业务环境、重复、关系图 | [environment](tests/environment.test.mjs)、[environmentOverview](tests/environmentOverview.test.mjs)、[environmentMapRelations](tests/environmentMapRelations.test.mjs) |
| 实例快照与回读 | [instanceInspection](tests/instanceInspection.test.mjs)、[reportDetails](tests/reportDetails.test.mjs) |
| 首次接入与对话 | [agentColdStart](tests/agentColdStart.test.mjs)、[skillEntry](tests/skillEntry.test.mjs)、[conversation](tests/conversation.test.mjs) |

单跑示例为 `node --test tests/firstVisit.test.mjs tests/environment.test.mjs`。本机并行测试资源紧张时可用 `node --test --test-concurrency=1 tests/*.test.mjs`。

### 常见问题

| 现象 | 先查哪里 |
| --- | --- |
| 打开看到旧的模板或资产列表 | `git branch --show-current` 确认分支，再核对终端实际端口。`npm run dev` 未指定端口时可能打开另一地址 |
| 4405 已被占用 | 换一个空闲端口，所有页面和 Agent 统一使用新地址。不要随意关闭别人的开发服务 |
| Agent 找不到环境或启动了别的案例 | 检查同源、身份和本次环境 ID。使用详情页刚复制的完整指令。首页首次接入指令、预设会话和指定环境启动是三条不同路径 |
| 分析没有新增实例 | 分析仅准备配置。复制使用指令并在 Agent 里发送后，才能观察新实例 |
| 复制受阻或创建时报 `randomUUID` 错误 | 使用本机回环地址或 HTTPS，检查浏览器剪贴板权限与安全上下文 |
| 看不到「查询数据」 | 核对实例是否运行、有查看权限且存在可读的数据源。快照仅展示保留的内容，实例结束后无法执行实时查询 |
| 上次的失败案例不再失败 | 检查 Router 是否已成功、权限是否已批准。在独立初始工作区重跑 |

## 待确认事项

以下是接手后的讨论建议。优先验证首次使用，再扩展编辑和自动更新。

| 优先顺序 | 需要决定的事 | 建议怎样验收 |
| --- | --- | --- |
| 先做用户走查 | 「业务环境 / PSM 默认配置」是否好懂 | 不介绍按钮，让首次使用者分别完成「保存三个服务联调」与「给三个服务分别生成默认配置」。记录在哪一步犹豫 |
| 对齐异步分析 | 后端任务 ID、状态、失败原因、重试范围、飞书接收人及回跳地址 | 关闭页面仍能完成任务。核对通知与页面一致，部分失败只重试受影响项。耗时预期用实际数据确定 |
| 对齐权限与服务目录 | 服务树允许的检索范围、可选服务类型、查看与分析及启动权限、审批回调 | 用实际账号验证审批前后、被拒后申请、权限收回及旧链接访问。前端可见性无法替代服务端鉴权 |
| 明确配置所有权 | 谁维护默认配置、线上版本如何跟随、场景定制如何保留、何时视为重复 | 用同服务不同 Mock 或数据的两个环境验证更新边界，确认既有实例不被覆盖 |
| 明确快照来源 | Agent 实际采用的原文、集群、脱敏、留存周期和过期状态 | 同一实例运行时及结束后核对快照，清楚标明缺失材料，避免用后来变更的默认配置补历史 |
| 后续再评 | 编辑后的校验是否拉起真实实例、图和文件联动、使用效果统计 | 与研发确认能力、资源成本和指标定义后单独拆分，避免影响首次使用流程 |

## 协作与发布

**建议协作方式**　基于 `feature/environment-v2` 新建自己的分支，修改后提 Pull Request 给第二版分支，方便独立评审。`main` 暂留原样。以下示例在按上方命令克隆的仓库中执行，`origin` 指向上游。

```bash
git fetch origin
git switch -c work/first-use origin/feature/environment-v2
# 完成修改后
npm test
npm run build
git diff --check
```

核对并提交预期文件后，有上游写权限时执行 `git push -u origin HEAD`。没有写权限时，先在 GitHub Fork，再把自己的 Fork 添加为单独的远端，推送工作分支。

```bash
# 将 YOUR_ACCOUNT 替换成自己的 GitHub 用户名
git remote add fork https://github.com/YOUR_ACCOUNT/dg-demo.git
git push -u fork HEAD
```

发起 PR 时确认目标为 `heyzgj/dg-demo` 的 `feature/environment-v2`。描述改动、复现数据、验收结果及仍为模拟的部分。界面改动附关键状态截图。仓库公开，请勿带入内部会议记录、真实用户信息、访问凭证或生产数据。

**静态发布**　构建产物在 `dist/`，入口文件 `index.html` 内联应用资源。若使用 Cloudflare Pages，构建命令为 `npm run build`，输出目录为 `dist`。发布完整目录以保留 `install.md` 和 [响应头配置](public/_headers)。外部平台项目、部署分支和域名需在发布平台核实，仓库推送与网站发布分别验收。

发布后分别打开首页、`#/agent`、实例详情深链，直接请求 `/install.md` 确认返回 Markdown 内容。再核对首页复制指令里的域名是否就是预期发布地址。仅替换网页不会自动修改 [安装指引地址](src/devGround.ts)。
