# ADR 0034：多平台仓库管理器与凭据安全

- 状态：已接受
- 日期：2026-11-27
- Issue：#150

## 背景

DevHub 希望成为开发者的每日入口：发现远端仓库和待办，绑定或克隆本地项目，打开 IDE，再用既有脚本能力启动服务。需要同时支持 GitHub、Gogs、Gitee、Gitea 和 GitLab，但不同平台的 Issue、Pull Request / Merge Request、Pipeline 与分页语义并不一致。

远端仓库与本地项目是两种不同实体：远端仓库可能尚未克隆，本地项目也可能不对应任何远端仓库。账号令牌则属于敏感凭据，不能进入 renderer、普通 JSON、事件、日志或远端 API 响应。

## 决策

### 1. 远端仓库与本地项目解耦

- `Repository` 表示远端仓库，持久化本地稳定 `id` 与平台 `remoteId`。
- `RepositoryBinding` 显式关联 `repositoryId` 与已有 `Project.id`，不改变任一实体的所有权。
- 克隆成功后先将目录注册为本地 `Project`，再建立绑定；解绑不删除本地目录。
- 同一平台不同实例通过 `connectionId` 隔离，远端 ID 只在连接内用于保持稳定身份。

### 2. 平台适配器与能力矩阵

- `RepositoryAdapter` 提供账号认证、仓库列表、工作项列表和可选 Pipeline 列表。
- GitHub、Gogs、Gitee、Gitea、GitLab 分别有独立配置；Gogs/Gitee/Gitea 共用 forge 风格实现，但保留各自 API 版本与分页参数。
- `RepositoryCapabilities` 声明 Issue、PR、MR、Pipeline 和克隆能力，UI 按能力隐藏不支持的操作。
- GitLab 使用 Namespace/Project、Merge Request 与 Pipeline 语义，不伪装成 GitHub 模型。

### 3. 首版使用 PAT，凭据只写不读

- 首版使用个人访问令牌（PAT），不依赖尚未注册的 OAuth 应用。
- renderer 只在连接表单中提交令牌；返回模型、事件与列表均不包含令牌。
- 核心通过 `CredentialVault` 抽象保存凭据；Electron 实现使用 `safeStorage` 加密后原子写入独立文件。
- Linux `basic_text` 后端不可接受；没有安全后端时拒绝保存令牌。
- Git HTTPS 克隆通过 `GIT_ASKPASS` 和一次性子进程环境提供令牌，不把令牌拼入 URL 或命令行。
- 非回环自建实例地址强制 HTTPS；地址不得包含账号、查询参数或片段。

### 4. 本地缓存与显式同步

- `repositories.json` 保存连接、仓库、绑定、工作项与 Pipeline，不保存令牌。
- 同步以连接为单位替换远端缓存，同时保留已有仓库的稳定 ID。
- 一次同步的远端读取全部成功后才写入缓存，避免列表成功但待办失败时产生半套数据；失败时保留旧缓存并记录 `lastError`。
- 同步由用户显式触发；首版不实现后台轮动或 Webhook。

### 5. 传输与权限

- 仓库 API 加入 `DevhubApi` 与 `devhubApiMethods`，IPC/preload 自动映射。
- 查看连接、仓库、详情和工作项为 `read`；同步为 `read`（虽然触发外部请求，但不改变本地持久化数据）。
- 连接/断开账号、克隆、绑定和解绑为 `local`，远程客户端不可调用。
- renderer 在远程端额外隐藏这些本地入口；远端仍可浏览仓库和待办。

## 备选与理由

- **直接复用 `Project` 表示远端仓库**：拒绝。远端仓库可能尚未克隆，本地项目也可能没有远端，强行合并会破坏现有项目/进程模型并造成删除耦合。
- **令牌写入 `settings.json` 或 `repositories.json`**：拒绝。这些文件可能被同步、诊断或远程设置读取，敏感边界不合适；独立加密凭据库更安全。
- **首版实现 OAuth 应用**：推迟。当前没有已注册的 GitHub OAuth 应用，设备流会阻塞交付；PAT 可先验证完整闭环，后续可在不改变适配器契约的前提下加入 OAuth。
- **后台轮询或 Webhook 同步**：推迟。首版显式同步即可满足每日入口，避免令牌权限、限流和后台生命周期复杂度；缓存与稳定 ID 已为后续增量同步预留。

## 影响

- 新增 provider 只需实现适配器并注册工厂，shared 契约与 UI 能力矩阵无需为每个平台重写。
- 缓存可离线浏览，但远端状态可能过期；UI 展示最近同步时间与错误。
- PAT 需要用户自行创建并配置最小权限；OAuth、自动刷新和组织级权限管理留待后续。
- 工作项仅覆盖分配的 Issue、创建的 PR/MR 和请求评审的 PR/MR，不实现完整 GitHub Projects、代码编辑或写操作。
- 真实平台联调需要相应账号或自建实例；适配器单测使用 mocked fetch，不能替代真实服务兼容性验收。
