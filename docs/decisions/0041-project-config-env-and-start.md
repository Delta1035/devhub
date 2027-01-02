# 0041 项目配置支持环境变量与启动行为，项目设置直接读写配置文件

- 状态：已采纳
- 日期：2026-01-02

## 背景

项目设置页的「环境变量」「启动行为」「自定义脚本」只有界面：编辑器显示的是写死的示例，「保存」只改内存；三个启动开关不影响任何行为；`.devhub.yaml`（ADR 0008）也没有地方写环境变量。用户要求这些功能都是真实实现。

## 决策

`.devhub.yaml` 在 `scripts` 之外新增两个顶层段落，仍为严格模式：

```yaml
env:
  inherit: true # 默认 true：在系统环境变量基础上追加下面的变量
  values: { NODE_ENV: development }
start:
  checkPorts: true # 默认 true；false 时启动前不检查端口，也不释放端口
  duplicate: error # 脚本已在运行时再次启动：error（默认，提示已在运行）/ restart（先停止再启动）/ reuse（沿用）
scripts:
  web:
    command: vite
    env: { VITE_MOCK: '1' } # 脚本级，覆盖项目级同名变量
```

- **环境变量**：启动脚本时的环境 = 启动环境（ADR 0024）→ 项目级 `env.values` → 脚本级 `env`。`inherit: false` 时启动环境只保留程序启动必需的变量（Windows 的 `Path`、`SystemRoot` 等，Linux 的 `PATH`、`HOME` 等），再叠加配置的变量。Windows 下变量名不区分大小写，配置里的 `PATH` 会替换 `Path` 而不是产生两个。
- **启动行为**由 core 在每次启动时读取（`ScriptService.find`），批量任务、定时任务、远程客户端都遵循。`checkPorts: false` 等同于用户选择「仍然启动」；`duplicate` 不提供「并行运行」——DevHub 每个脚本只保留一个运行（批量任务、终端标签、恢复会话都依赖这一点）。
- **读写接口**：`readProjectConfig`（磁盘上的文件，含解析结果或错误）、`validateProjectConfig`（只校验文本）、`writeProjectConfig`（校验通过才写盘）、`patchProjectConfig`（只改 `start` / `env`，用 `yaml` 的 Document API 保留注释和其余内容）。文件无法解析时 `patch` 拒绝修改并提示先修复，避免覆盖用户正在编辑的内容。读取对远程客户端开放（`read`），写入仅限本机（`local`）。
- **界面**：「自定义脚本」编辑真实文件，输入时实时校验，保存写盘并刷新脚本列表；「启动行为」「环境变量」的每次修改立即写入文件；「自动滚动日志」是本机的显示偏好，按项目保存在 localStorage，不进入配置文件。
- 配置文件无法读取时，探测照旧给出警告，项目的 `env` / `start` 回退为默认值，其他来源的脚本仍可启动。

## 备选与理由

- **把启动行为存在 DevHub 的全局设置或 localStorage**：不能随仓库共享，团队成员和远程客户端看到的启动行为会不一致。
- **支持并行运行多个同名进程**：需要改掉「每个脚本一个运行」的约定，涉及批量任务、运行历史、会话恢复和终端标签，且带端口的脚本并行运行会互相冲突；需求不明确，暂不提供。
- **保存时不校验、由探测器报错**：会把错误写进仓库，并在下一次扫描时丢掉全部自定义脚本。
