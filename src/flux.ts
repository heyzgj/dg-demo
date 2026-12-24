// Local simulation fixtures derived from the supplied Flux handoff records.
import { D,G,L,step,tool } from './scenarios'
import type { Task } from './types'
export const fluxServices = [G, D, L]
export const fluxData = [
  'agent-identity-0',
  'agent-identity-1',
  'agent-workspace-0',
  'agent-workspace-1',
  'operation-failed',
  'operation-succeeded',
  'iam-cache-states',
].map((key) => 'payloads/data/flux.ai.gateway/' + key + '.json')
export const fluxMocks = [
  'payloads/mock/flux.ai.gateway/paas-gw.http.json',
  'payloads/mock/flux.ai.lark_proxy/fsopen.http.json',
]
export const fluxTraffic = 'payloads/traffic/flux_ai.json'
export const okRuntime: Record<string, string> = {
  [G]: '1.0.4.473',
  [D]: '1.0.1.2691',
  [L]: '1.0.0.393',
}
export const blockedRuntime: Record<string, string> = {
  [G]: '1.0.4.16',
  [D]: '1.0.1.2430',
  [L]: '1.0.0.372',
}
export const fluxScript = (
  blocked: boolean,
): Pick<
  Task,
  'title' | 'prompt' | 'intro' | 'steps' | 'duration' | 'result'
> =>
  blocked
    ? {
        title: '排查 Flux 服务启动阻塞',
        prompt:
          '怎么还没起来？帮我看看，先别重新创建。',
        intro:
          '我会分别核对控制面生命周期、服务注册和 readiness。先保留原实例及当前材料，避免重复发布。',
        duration: '21m 模拟',
        result: '当前实例仍未就绪。',
        steps: [
          step(
            '核对 spec 与准备计划',
            '确认采用 flux_ai 的服务和材料来源。',
            tool(
              '读取运行材料',
              '0.6s',
              'sandbox-spec.yaml · preparation-plan.yaml',
              'Gateway、Delivery、Lark Proxy；12 份场景数据标为 fixture_only，本次未选择。',
            ),
          ),
          step(
            '创建实例并核验绑定',
            '取得生命周期回执并检查容器绑定。',
            tool(
              '读取实例与容器状态',
              '1.4s',
              'results/sandbox.json',
              'lifecycle=running · infrastructure_ready=true · 6 个容器可访问',
            ),
          ),
          step(
            '检查服务就绪与启动日志',
            '发现真实下游部署与留存注册规则冲突。',
            tool(
              '读取服务与依赖状态',
              '2.8s',
              'Delivery / Gateway / Lark Proxy',
              'delivery: registering / HTTP 409 retained rules\ngateway: starting / readiness timeout; BCC 初始化等待\nlark_proxy: ready',
              true,
            ),
            tool(
              '复核当前路由与留存规则',
              '1.2s',
              'traffic / RPC Mock / service registration',
              '当前 RPC 规则为空；同 PSM 仍被 retained rules 保留。Gateway 的具体等待项尚未证实。',
              true,
            ),
          ),
        ],
      }
    : {
        title: '交付 Flux 联调环境',
        prompt:
          '用 flux_ai 给我准备一个可以继续联调的环境。先确认实际部署版本、启动状态和基础数据，业务接口我稍后再测。',
        intro:
          '我会复用 flux_ai 的完整配置，核对服务端初始化结果、三个服务的实际版本与基础数据，并留下可继续使用的泳道。',
        duration: '26m 模拟',
        result:
          '三个服务均已就绪，实际运行包与指定版本一致。六项 MySQL 查询及三组 Redis 值与 TTL 检查通过。业务请求尚未执行，后续联调可沿用此实例和泳道。',
        steps: [
          step(
            '核对 spec 与准备计划',
            '无局部覆盖，完整复用已检查配置。',
            tool(
              '读取配置与材料清单',
              '0.8s',
              'config_id=flux_ai',
              '11 项资源 · 3 个 TCE 服务 · 7 份 data · 2 份 HTTP Mock · 1 份 traffic\nstartup=config · applied_by=apisvr',
            ),
          ),
          step(
            '创建实例并核验绑定',
            '从模拟创建回执取得当前业务泳道。',
            tool(
              '读取初始化与实例回执',
              '1.8s',
              'results/sandbox.json · results/injection.yaml',
              '基础设施就绪，服务端已依次执行 traffic、data/load、mock 和业务启动。',
            ),
          ),
          step(
            '核验实际服务与数据',
            '核对运行包、服务就绪状态及选定的只读断言。',
            tool(
              '检查已运行版本',
              '2.4s',
              'results/startup.yaml',
              'Gateway 1.0.4.473 · Delivery 1.0.1.2691 · Lark Proxy 1.0.0.393\n3 个实际运行包均与创建时解析版本一致',
            ),
            tool(
              '核对数据回读证据',
              '1.7s',
              'results/injection.yaml',
              '6 个 SELECT 各返回 1 行；3 个 Redis GET 非空，首次回读 TTL 为 42、41、41 秒',
            ),
          ),
          step(
            '核验可用性并交付',
            '保留实际泳道、材料清单及验证边界。',
            tool(
              '整理环境交付报告',
              '0.4s',
              'results/readiness.yaml',
              'ready · 仅服务启动、版本和指定基础数据；业务调用与 Mock 命中未执行',
            ),
          ),
        ],
      }
