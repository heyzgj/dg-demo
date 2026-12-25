# DevGround · 在当前项目完成第一次验证

用户把这份接入指引交给你时，请在当前项目中使用 `sandbox-cp`。先检查已有工具和项目，提出一个能观察到结果的业务验证，再按用户确认的范围执行。用用户的语言回复，只报告实际完成的步骤。再次使用时直接复用已就绪的工具和上下文。

## 1. 检查并接入

1. 优先使用当前 Agent 能调用的 `sandbox-cp`。检查它的 SKILL.md、references/、scripts/capsid.sh、scripts/init-run.sh 和本机平台的 CLI。TRAE 国内版通常在 `~/.trae-cn/skills/sandbox-cp`，TRAE 在 `~/.trae/skills/sandbox-cp`，共享目录为 `~/.agents/skills/sandbox-cp`。以当前宿主实际加载路径为准。已有可用版本就跳过安装，不覆盖用户定制。
2. 若缺少完整包，使用组织内的 Node.js 包源和 Skill 市场。说明将给当前 Agent 安装用户级 Skill，遵守宿主授权。以下为 TRAE 国内版的安装命令。使用 TRAE 时将 `trae-cn` 换成 `trae`，使用 Codex 时换成 `codex`。其他宿主先用同版本的 `agentbuddy skill root -g` 确认标识，不能确认时使用宿主的 Skill 市场，勿安装到所有 Agent。

```sh
npm_config_registry=https://bnpm.byted.org npx --yes agentbuddy@1.7.17 skill add skills.byted.org/env/sandbox --skill sandbox-cp --version 1.0.22 --global --agent trae-cn --strict
```

3. 安装需要内网和团队权限。如果没有登录，引导用户在本机完成 `npm_config_registry=https://bnpm.byted.org npx --yes agentbuddy@1.7.17 login` 后继续。无法访问内网、缺少权限或不支持当前系统时，指出阻塞点和恢复方式。不要从公开镜像获取同名包，不要索取或输出令牌、密钥、Cookie、环境变量值。
4. 将 `SKILL_DIR` 设为上面发现的真实目录。读取本机包的 SKILL.md，按需读取其引用文件。在 macOS 或 Linux 上检查 `sh "$SKILL_DIR/scripts/capsid.sh" version` 和 `sh "$SKILL_DIR/scripts/capsid.sh" sandbox --help`。离线检查通过只代表工具可用。只有受权的服务端请求成功后才报告已通过认证。若宿主需要刷新才能识别新 Skill，提示刷新后发送「继续刚才的 DevGround 验证」并附上任务上下文。

## 2. 确认真正要验证的问题

- 在获准范围内只读检查当前项目的服务声明、已有环境配置、分支及相关改动。引用路径说明判断依据，避免读取无关文件或敏感值。优先使用用户已提供的 PSM、集群、业务环境 ID 和验证目标。
- 如果新会话没有打开仓库，先让用户选择项目，或直接提供 PSM 或环境 ID。有环境 ID 时优先使用指定的业务环境，核对用途、服务和配置版本。业务环境可以包含一个或多个服务。只有 PSM 时查询该服务的默认配置。多服务联调先核对是否已有适用的团队环境，不能只根据服务名单判断数据和 Mock 是否相同。以工具能查询到的实际环境为准，不能直接把页面环境 ID 当作 CLI 的 config-id，也不要自行拼接各个单 PSM 的配置。
- 给出简短反馈，写明找到的服务、改动可能影响的行为、拟使用的数据与流量条件、判断对错的依据。多个候选无法区分时请用户选择。无有效上下文时只问一个关键问题，例如「要验证哪个服务的什么行为？」不要假定项目一定是示例中的 Gateway。
- 首次验证建议一个正常路径和一个最能暴露风险的异常路径。例如保存重试可在隔离环境让鉴权先超时，检查失败响应与零写入，再恢复鉴权、用同一业务键重试并回读记录。仅在项目确实适用时使用。未确认前不创建实例、不执行写入、不修改代码或共享配置。
- 用户同意后，按下方 Skill 约定准备环境。必须核对实际部署版本与待测改动，未部署的本地改动不能算已验证。

## 3. 等待、验证和交付

同一次请求优先复用已有分析任务和实例，独立验证使用独立实例。仅对本次生效的数据或 Mock 调整不得回写共享配置。需要首次预热时告诉用户哪项在等待、是否可离开、如何查询或恢复。只有确认平台支持通知时才承诺飞书提醒。区分「已受理」「预热完成」「服务就绪」「业务验证完成」。中断时保存恢复点和可安全分享的任务标识。失败时说明原因、缺少的权限或配置，以及可执行的下一步，恢复后只重试受影响的步骤。

逐项给出预期、实测、证据和未覆盖范围。用请求回执、流量命中记录和数据回读交叉核验。只有存在真实入口时才给出实例和日志链接。验证失败先报告原始结果，用户授权后才修改和复验。后续会话直接使用已安装的 `sandbox-cp`。

## 附录 · 内置 sandbox-cp 1.0.22

以下为对应版本的完整 SKILL.md。相对路径均从已安装的 Skill 包根目录解析。脚本、平台可执行文件和参考资料由上面的内部安装渠道提供。若本机已有其他版本，按该版本随附说明和实际命令帮助执行。

````markdown
---
name: sandbox-cp
description: 根据用户输入或 sandbox-spec 准备和恢复 Sandbox 开发测试环境。需要搭建、准备或恢复环境时使用，支持配置复用、PSM 多集群部署、指定服务版本、数据与流量准备及按集群操作服务和容器，并核验环境是否满足用户的使用要求。
metadata:
  version: "1.0.22"
---

# Sandbox CP

PostgreSQL 使用 `postgresql` 资源与原生 SQL 数据命令，按 [PostgreSQL 资源与数据操作](references/postgresql.md) 核实库名、凭据、启动顺序及业务就绪。

为 Agent 准备符合用户使用目的的 Sandbox 环境。

开始或恢复时，按 [运行与恢复](references/run-artifacts.md) 定位运行目录，固定 CLI 入口并记录版本。命令和参数读取实际 `--help`；文件格式和返回语义按需读取 `capsid <命令> --doc`，入口索引为 `capsid doc`。文档由当前 CLI 离线返回，按需读取，不预加载全部协议。

## 流程

| 步骤 | 工作 | 产出 |
| --- | --- | --- |
| Step 1. 用户场景、意图与上下文获取 | 汇总已提供的资源、材料和使用要求 | `sandbox-spec.yaml` |
| Step 2. 资源与启动材料准备 | 合并资源，选择和取得 data/mock/traffic/script | `preparation-plan.yaml` 与材料 |
| Step 3. Sandbox 初始化与数据注入 | 选择创建路径，完成准备并核验实际启动 | 实例、注入与启动结果 |
| Step 4. 可用性评估与交付使用 | 验证用户标准，交付环境及限制 | 可用性结论与使用信息 |

## Step 1. 用户场景、意图与上下文获取

按 [输入约定](references/input.md) 汇总已提供的信息。已有 sandbox-spec 时校验、保留来源。按执行规则选择路径。有 config-id 时默认直接复用，需要在首次放行前手动设置材料时选择 deferred。无 config-id 的单 PSM 一键启动选择 auto，需要人工编排时选择 deferred。
服务配置来源 `environment.base_site` 未指定或 null 时默认 cn，显式 boe 和恢复运行保留原站点；其他缺省信息保持缺省；本步骤不分析代码、扩展资源或将开发仓库 revision 自动用作部署版本。

先区分创建、恢复和局部修复。已有运行按保存的配置来源、实例及版本恢复；用户明确 config-id 时不自动搜索或替换。无 config-id 的单 PSM auto 由后端复用成功任务或等待活动任务，Agent 不另外调用启动准备或 service-knowledge。只有需要明确补齐依赖/数据/Mock 时才交接分析；只要服务启动就限定启动闭包，用户明确业务场景或整服务覆盖才深挖相应范围。

用户希望从历史配置中选择但没有明确 ID 时，按现有 `env-config list/resources list` 有界查询候选摘要，记录配置 ID、目标 PSM/集群、来源及已知适用范围。多个实质不同候选请用户选择，不仅按更新时间挑最新；未知版本或场景覆盖不能标成兼容。当前配置列表没有按版本/场景检索接口，不枚举全部空间和文件冒充自动匹配。选定结果固定在计划 startup.reason 和 evidence，执行前不静默换源。

## Step 2. 资源、数据与流量准备

config 和 auto 跳过本步骤的资源探查、下载及材料编排，直接把用户选择交给 CLI。deferred 按 [准备规则](references/preparation.md) 确定最终资源，优先采用用户材料，并按配置专属与公共材料的选择规则补齐。
保留 data/mock 的独立文件、目标、用途及依赖，traffic 使用唯一完整配置。按业务 PSM、集群和文件名保存用户指定的 `env.map` 和 `prepare_startup.sh`。将实际采用的资源和文件写入准备计划，依据和缺口保存到 evidence。

本地 data 按 [用户材料](assets/data/user/README.md) 提供，接受能说明目标和注入内容的自然语言或文件；需要生成供远端自动铺底使用的 data 时，按 [远端配置](assets/data/remote/README.md) 的后端协议生成。

## Step 3. Sandbox 初始化与数据注入

按 [执行规则](references/execution.md) 选择 config、auto 或 deferred，记录选择依据。

- auto：无 config-id、单个 TCE 服务且无显式中间件或自定义材料时，使用 `capsid sandbox create --service <psm> --startup-mode auto --wait --timeout 2h`；版本通过 service-revision 或 JSON services 指定。CLI/后端负责固定版本、复用或创建分析任务、展开依赖、注入和启动，Agent 保存 preparation 元信息并核验结果，不重复分析、注入或 start。
- config：按用户明确的 config-id 创建，核验服务端自动执行范围和初始化结果，不重复注入或放行。
- deferred：确认基础设施及实际目标，按材料说明和 CLI 协议转换并执行数据操作；先发布 traffic，再逐文件增量应用 mock。逐文件设置并回读已选的启动材料，必需准备核验后才放行业务。

核验所有目标服务及对应集群实际 ready。创建受理、注入回执、制品 ready 或放行成功都不能代替最终结果。

## Step 4. 可用性评估与交付使用

按 [评估与交付](references/handoff.md) 核验服务、材料和声明版本，逐项验证用户提供的可用性标准。未提供业务标准时，只核验服务和必需准备。
说明泳道使用方式：Sandbox 外部上游可按业务 PSM 与实际业务 env，通过正常服务发现调用其中的 TCE 服务；交付泳道、目标及已核验的调用方式。
记录 ready、not-ready 或 unknown，交付真实实例、资源、材料、版本、验证证据、使用方式、限制及恢复点。默认保留实例。

````
