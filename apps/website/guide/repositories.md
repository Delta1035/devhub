# 多平台仓库管理器

仓库管理器把每天的待办入口串成一条线：连接账号 → 同步 → 绑定或克隆本地项目 → 打开 IDE → 用 DevHub 启动脚本。从侧栏「仓库」进入。

首版支持 GitHub、Gogs、Gitee、Gitea 和 GitLab，使用个人访问令牌（PAT）连接，不需要注册 OAuth 应用。

## 工作原理

- **只读**：DevHub 只调用平台 API 的 `GET` 读取仓库、Issue、PR / MR 与 Pipeline，不做任何写操作。
- **凭据安全**：令牌只在连接表单中出现一次，随后由桌面端用系统安全存储加密并写入独立凭据文件；它不会进入 renderer 的返回模型、日志、普通 JSON 配置或远程 API 响应。
- **显式同步**：数据缓存在本机 `repositories.json`，按连接整体替换；只有一次同步的远端读取全部成功才写入，失败时保留旧缓存并显示错误。同步由你在账号卡片上手动触发。
- **实例隔离**：同一平台的不同自建实例通过 `connectionId` 隔离，远端 ID 只在连接内保持稳定，不会互相冲突。
- **地址限制**：非本机的 HTTP 地址会被拒绝，必须使用 HTTPS；地址不能包含账号、查询参数或片段。
- **克隆与绑定**：HTTPS 克隆通过临时 `GIT_ASKPASS` 提供令牌，不把令牌拼进 URL 或命令行；SSH 克隆使用你本机配置的密钥。绑定只是把远端仓库与已有本地项目关联，解绑只删除关联，不会删本地目录或项目。
- **远程端**：网页版与 Android 客户端只能只读浏览仓库与待办，不能管理令牌、克隆或绑定。

## 准备一个只读令牌

五个平台的令牌都**只在创建时显示一次**，离开页面就无法再查看。另外要注意：**权限范围不等于仓库授权**——即使 scope 正确，私有仓库仍要求该账号本身有访问权。

### GitHub

1. 打开 [Fine-grained tokens](https://github.com/settings/personal-access-tokens/new)，点「Generate new token」。
2. 在 **Repository permissions** 中把 **Contents**、**Issues**、**Pull requests** 都设为 **Read**。**Metadata** 会被自动附加，无法去掉。
3. 如果是私有仓库，在 **Only select repositories** 中显式勾选对应仓库；其他权限保持 `No access`。
4. 设置过期时间后生成并复制令牌。

`https://github.com` 是默认值，不用改。GitHub Enterprise 填实例根地址（如 `https://ghe.example.com`），DevHub 会自动追加 `/api/v3`。

### Gogs

1. 进入你的实例 → 头像 → **Your Settings** → **Applications** → **Generate New Token**，也可以直接打开 `<实例地址>/user/settings/applications`。
2. 填一个名称后生成。令牌只显示一次。

**标版 Gogs 没有 scope 概念**，令牌拥有该账号的全部权限，也没有过期时间。建议专门注册一个只读用途的账号，只把它加入需要浏览的仓库并授予 Read 角色，不再使用时删除该账号。

Gogs 没有默认实例地址，必须在「实例地址」里填完整根地址，例如 `https://git.example.com`。非本机地址必须使用 HTTPS。

### Gitee

1. 打开 [私人令牌](https://gitee.com/profile/personal_access_tokens)，或在头像 → 设置 → 安全设置 → 私人令牌中进入。
2. 点「生成新令牌」，勾选 `projects`、`issues`、`pull_requests`；如果界面提供 read 子选项，优先选只读。需要读评论时可加 `notes`。
3. 设置过期时间，提交后按提示复制令牌。

`https://gitee.com` 是默认值，不用改。企业版填实例根地址并保留 HTTPS。Gitee 的 scope 粒度较粗，且不同版本界面可能不同，若界面没有只读子选项，就按「粗粒度令牌 + 专用账号」处理。

### Gitea

1. 进入你的实例 → 头像 → **Settings** → **Applications** → **Manage Access Tokens**，或直接打开 `<实例地址>/user/settings/applications`。
2. 填写名称，勾选 `read:repository`、`read:issue`、`read:user`，其余保持 `No access`，生成后复制令牌。
3. 如果实例较旧、页面没有 scope 选择，就按 Gogs 的方式用专用只读账号处理。

注意 scope 只是 API 路由的开关，**不会放大账号权限**：账号本身对该仓库无权限时依然会拿到 403。

Gitea 也没有默认实例地址，必须填完整根地址；非本机地址必须使用 HTTPS。

### GitLab

1. 头像 → **Edit profile** → **Access** → **Personal access tokens**，从 **Generate token** 下拉选 **Legacy token**。旧版界面的入口是 Settings → Access Tokens。
2. 勾选 `read_api` 和 `read_repository`；**不要勾 `api`**，它等于账户级全读写。
3. `read_api` 用来读 Issue 与 MR，`read_repository` 用来通过 HTTPS 克隆；前者无法按仓库收窄，这是它与 GitHub 细粒度令牌的主要差别。
4. 设置过期时间后生成并复制令牌。

`https://gitlab.com` 是默认值，不用改。自建实例填实例根地址（如 `https://gitlab.example.com`），DevHub 会自动追加 `/api/v4`。

## 在 DevHub 中连接

1. 打开侧栏「仓库」，点「连接账号」。
2. 选择服务商；公共平台保留默认实例地址，自建平台填完整根地址。
3. 弹窗里会按平台显示创建令牌的入口、需要勾选的权限和地址规则，可以点「创建令牌」直接打开对应页面，点「连接说明」打开本页。
4. 粘贴令牌后点「连接」。成功后在账号卡片点「同步」拉取仓库与待办。
5. 在仓库详情里可以「克隆」到本机并自动注册为项目，也可以「绑定」已有本地项目；两者都能打开 IDE 并列出可启动脚本。

## 排错

| 现象                        | 原因与处理                                                                                 |
| --------------------------- | ------------------------------------------------------------------------------------------ |
| 提示令牌无效或已过期（401） | 令牌被撤销或已过期；重新创建并连接。                                                       |
| 提示没有权限（403）         | 账号本身没有该仓库的访问权，或 scope / 角色不足。私有仓库尤其要检查账号权限。              |
| 提示限流                    | 平台 API 触发限流；稍后再点「同步」。                                                      |
| 实例地址报错                | 必须填实例**根地址**（不含 `/api/vN`），非本机必须是 HTTPS，且不能带账号、查询参数或片段。 |
| 自建实例连不上              | 确认实例可访问、地址末尾没有多余路径；DevHub 会自行拼接 API 路径。                         |

设计决策见 [ADR 0034](https://github.com/Delta1035/devhub/blob/main/docs/decisions/0034-repository-manager.md)。
