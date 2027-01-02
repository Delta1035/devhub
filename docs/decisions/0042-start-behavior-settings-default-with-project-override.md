# 0042 启动行为改为「全局默认 + 项目覆盖」

- 状态：已采纳
- 日期：2027-01-02

## 背景

issue #225 原本要求把项目设置里的「启动前检查端口占用」「脚本已在运行时再次启动」做成真实设置，落点是全局 settings。PR #229 先把它们实现成 `.devhub.yaml` 的 `start` 段（ADR 0041），并明确写下「不要把启动行为存到全局设置」。合并后复核发现两点：

- 全局设置里没有这两项，用户无法改变机器默认行为，每台新设备都要在每个项目里重写一遍；
- ADR 0041 的顾虑（配置文件随仓库共享，团队看到的行为应一致）确实成立，直接搬到全局会丢掉这个好处。

同时客户端预检 `shared/start-script.ts` 仍只看 `portConflictPolicy`，不看 `start.checkPorts`：关掉检查的项目在桌面端和手机上仍会被预检拦住。

## 决策

两项行为都分两层，**项目覆盖 > 全局默认**：

- `settings.checkPortsOnStart`（默认 `true`）与 `settings.duplicateRunPolicy`（默认 `error`）是这台机器的默认值，界面在「设置 → 进程」，与既有的 `portConflictPolicy` 并排；`Settings` 输出仍是必填字段，旧设置文件由 zod `.default()` 补齐。
- `.devhub.yaml` 的 `start` 变成覆盖：两个字段都可缺省，缺省的字段跟随设置。文件里因此只记录这个项目与众不同的地方。
- 唯一的解析点是 `ScriptService.find`：它把 `startBehaviorOf(settings)` 与配置文件的覆盖交给 `resolveStartBehavior` 合成 `StartBehavior` 返回，`RunManager` 与 `reportPortConflict` 只用解析结果，不再各自判断优先级。`listScripts` 返回的是原始覆盖 `start`（可为缺省），界面据此区分「跟随设置」和「本项目覆盖」。
- `patchProjectConfig` 的 `start` 字段接受 `null` 表示删除覆盖；删掉最后一个覆盖时整段 `start` 一起移除，不会留下 `start: {}` 让下一次读取失败。
- 客户端预检同样先解析行为：`checkPorts` 为 false 时不发 `checkScriptPorts`，也不弹「端口被占用」。核心仍是权威，预检只是提前给出占用详情。

## 备选与理由

- **只有项目级（ADR 0041 的原方案）**：机器默认值无处可设，`duplicate` 这种与仓库无关的个人偏好被迫写进共享配置文件，产生无意义的 diff。
- **只有全局级**：回到 #225 字面要求，但同一个项目在不同机器上启动行为不同，克隆仓库后每个人的端口检查都不一样，正是 ADR 0041 想避免的。
- **在每个脚本上再加一层**：三层优先级（脚本 / 项目 / 全局）带来的解释成本高于收益；脚本级已有 `portConflictPolicy`，`duplicate` 与「每个脚本一个运行」的约定绑定，放在脚本上语义不清。
- **覆盖时用当前默认值写回文件**：会把瞬时默认固化进仓库，之后设置变了也不生效，且文件里出现看不出意图的冗余项。因此引入 `null` 删除语义。
