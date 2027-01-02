# 自定义脚本（`.devhub.yaml`）

DevHub 识别不到的命令——`docker compose`、带参数的启动命令、大型构建中的某个模块、Python mock 服务等——可以写在项目根目录的 `.devhub.yaml`（或 `.devhub.yml`）中。把它提交进仓库，团队成员就能看到同样的脚本。

```yaml
scripts:
  api:
    command: mvnw.cmd spring-boot:run -pl server
    description: 后端
    port: 8081
    health: /actuator/health
  db:
    command: docker compose up postgres
    cwd: deploy
    port: 5432
```

自定义脚本排在列表最前。保存后刷新或切回窗口即生效。 也可以在 DevHub 的「项目设置」中直接编辑这个文件：输入时即时校验，保存后立即生效。

## 字段

| 字段                 | 必填 | 说明                                                                                      |
| -------------------- | ---- | ----------------------------------------------------------------------------------------- |
| `command`            | 是   | 要执行的命令，也可以按平台分别填写（见下文）。                                            |
| `cwd`                | 否   | 工作目录，相对项目目录，不能跳出项目。                                                    |
| `description`        | 否   | 显示在脚本名旁边。                                                                        |
| `port`               | 否   | 脚本监听的端口，用于启动前端口冲突提示和健康检查。                                        |
| `ports`              | 否   | 多个端口，例如 `[8081, 8082]`。`port` 与 `ports` 二选一。                                 |
| `health`             | 否   | HTTP 路径字符串或探针对象（`ports` / `http` / `output` / `alive`），见下文。              |
| `portConflictPolicy` | 否   | 端口冲突时的策略：`error`（报告冲突，默认）或 `terminate`（先停本实例任务再启），见下文。 |
| `env`                | 否   | 这个脚本的环境变量，如 `{ DEBUG: "api:*" }`；覆盖项目级的同名变量，见下文。               |

脚本名最长 60 个字符。未知的键会报错而不是被忽略，拼错成 `comand` 不会悄悄失效。

## 按平台写命令

```yaml
scripts:
  api:
    command:
      windows: mvnw.cmd spring-boot:run
      linux: ./mvnw spring-boot:run
```

只写了一个平台命令的脚本，在另一个平台上不显示。

## 端口

没有写 `port` 或 `ports` 时，DevHub 从命令中推断端口（如 `--port 3000`，或常见工具的默认端口）。推断不对或推断不出时写上 `port`；没有端口的脚本默认应用 `alive` 存活检测（稳定存活 2000ms 即就绪），也可以显式配置 `health` 探针。

## 端口冲突策略

默认是 `error`：端口被占用时报告冲突，不启动脚本。可以在「设置 → 进程 → 端口被占用时」选择「停止占用端口的 DevHub 任务后启动」，也可以只对某个脚本写 `portConflictPolicy: terminate`：

```yaml
scripts:
  api:
    command: mvnw.cmd spring-boot:run
    port: 8081
    portConflictPolicy: terminate
```

脚本里的 `error` 或 `terminate` 覆盖全局设置，单项启动和批量启动都适用。自动处理只对 `.devhub.yaml` 中用 `port` / `ports` 明确声明的端口生效；推断出来的端口仍只报告冲突。DevHub 仅正常停止当前实例管理的占用任务及其进程树，并在端口释放后启动；其他实例、外部或无法识别的占用者只报告冲突，不会被终止。

桌面端的「端口占用」只列出已登记项目脚本涉及且正在监听的端口。可以单独或批量选择可识别的监听进程，确认后结束所选进程及其进程树；属于当前实例的任务会通过正常停止流程更新状态。系统可能隐藏部分进程，结束后仍需查看端口是否释放；权限不足或受保护的进程不能结束。

在「受保护端口」中输入端口号可添加保护，设置会在重启后保留，并同时适用于 TCP 和 UDP。DevHub 在手动结束、停止或重启任务、自动接管及残留进程清理前会检查进程树；占用受保护端口或无法确认时会拒绝操作。如果退出或更新需要停止受保护任务，先取消保护才能继续。Windows 无法可靠核验共享套接字时会保守拒绝。保护不阻止进程自行退出，也不拦截用户在终端中直接执行的命令。

## 环境变量

项目级变量写在顶层 `env` 中，会注入到本项目的每一个脚本（包括从 `package.json` 识别出的脚本）：

```yaml
env:
  inherit: true # 默认 true：在系统环境变量的基础上追加下面的变量，同名覆盖
  values:
    NODE_ENV: development
    DEBUG: api:*
```

单个脚本可以用自己的 `env` 覆盖项目级变量。`inherit: false` 表示脚本只拿到这里列出的变量，以及启动所必需的系统变量（Windows 的 `Path`、`SystemRoot`，Linux 的 `PATH`、`HOME` 等）。变量名只能包含字母、数字和下划线，且不能以数字开头。

## 启动行为

顶层 `start` 覆盖本项目的脚本如何启动，对单个启动、批量任务、定时任务和手机端都生效。没写的字段跟随「设置 → 进程」里这台机器的默认值，所以文件里只记录这个项目与众不同的地方：

```yaml
start:
  checkPorts: true # false 时启动前不检查端口，也不结束占用端口的进程；省略则跟随「启动前检查端口」
  duplicate: error # 脚本已在运行时再次启动：error（提示已在运行）、restart（先停止再启动）、reuse（沿用正在运行的进程）；省略则跟随设置里的默认值
```

项目设置的「启动行为」会标出每一项是「跟随设置」还是「本项目覆盖」，选「跟随设置」会把这一行从文件里删掉。

DevHub 为每个脚本保留一个运行，因此不提供并行运行多个同名进程。

## 健康检查

`health` 支持路径字符串和多模态探针对象：

- 路径字符串（如 `/actuator/health`）：在该脚本首个端口上做 HTTP 检查，返回 2xx 即为就绪；不跟随重定向，跳转到登录页不算健康。
- `{ type: http, path: string, port?: number }`：请求指定端口（`port` 省略时取脚本首个端口）的 `path`，返回 2xx 即为就绪。
- `{ type: output, pattern: string, regex?: boolean }`：进程输出匹配 `pattern` 时标记为就绪（`regex: true` 时按正则匹配）。
- `{ type: ports, ports: number[] }`：指定端口全部可连接时标记为就绪；只看端口时**不发 HTTP 请求**，数据库、gRPC 等非 HTTP 服务不会被误判。
- `{ type: alive, delayMs?: number }`：进程稳定存活 `delayMs`（默认 `2000` ms，范围 500～30000 ms）时标记为就绪。

有已知或推断端口且未显式配置 `health` 时，默认做 `ports` 检查；没有端口且未配置 `health` 时，默认应用 `alive` 检测（2000ms）。`http` 探针在未指定 `port` 且脚本没有已知端口时配置报错；`output` 与 `alive` 探针不需要端口。

## 错误提示

写错时在脚本列表中提示：YAML 语法错误给出行号，内容错误给出字段路径（如 `scripts.api.command`）。从 `package.json`、Maven、Gradle 识别的脚本不受影响。

## 安全

`.devhub.yaml` 中的命令与 `package.json` 的 scripts 同等对待：只有点击运行才会执行。
