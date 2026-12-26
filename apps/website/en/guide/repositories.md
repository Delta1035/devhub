# Repository manager

The repository manager turns your daily routine into one flow: connect an account → sync → bind or clone a local project → open your IDE → start services with DevHub. Open it from the **Repositories** section in the sidebar.

The first version supports GitHub, Gogs, Gitee, Gitea and GitLab using personal access tokens (PATs); no OAuth app registration is required.

## How it works

- **Read-only**: DevHub only issues `GET` requests to read repositories, issues, pull/merge requests and pipelines. It never writes to the remote platform.
- **Credential safety**: the token is entered once in the connection form, then encrypted by the desktop app's OS-backed secure storage into a dedicated credential file. It never appears in renderer responses, logs, plain JSON config or remote API responses.
- **Explicit sync**: data is cached locally in `repositories.json` and replaced per connection. A sync writes only when every remote read succeeds; otherwise the old cache is kept and the error is shown. You trigger sync from the account card.
- **Instance isolation**: separate self-hosted instances of the same provider are isolated by `connectionId`; remote IDs stay stable only within a connection, so identities cannot collide.
- **Address rules**: plain HTTP is rejected for non-loopback hosts; HTTPS is required. Addresses must not contain credentials, query strings or fragments.
- **Clone and bind**: HTTPS clones receive the token through a temporary `GIT_ASKPASS` helper — it is never embedded in the URL or command line. SSH clones use your own configured key. Binding only links a remote repository to an existing local project; unbinding removes the link, never the local directory.
- **Remote clients**: the web and Android clients can browse repositories and work items read-only; managing tokens, cloning and binding are desktop-only.

## Prepare a read-only token

On all five platforms the token is **shown only once** and cannot be viewed again. Also remember that **scopes are not repository grants**: private repositories still require the account itself to have access.

### GitHub

1. Open [Fine-grained tokens](https://github.com/settings/personal-access-tokens/new) and click **Generate new token**.
2. Under **Repository permissions**, set **Contents**, **Issues** and **Pull requests** to **Read**. **Metadata** is attached automatically.
3. For private repositories, explicitly choose them under **Only select repositories**. Leave everything else at `No access`.
4. Set an expiration, then generate and copy the token.

`https://github.com` is the default and needs no change. For GitHub Enterprise, enter the instance root (for example `https://ghe.example.com`); DevHub appends `/api/v3` itself.

### Gogs

1. In your instance, go to your avatar → **Your Settings** → **Applications** → **Generate New Token**, or open `<instance>/user/settings/applications` directly.
2. Give it a name and generate it. The token is shown only once.

**Stock Gogs has no scope model**: a token inherits all permissions of the account and cannot expire. Register a dedicated read-only account, add it only to the repositories you want to browse with a Read role, and delete it when it is no longer needed.

Gogs has no default instance URL — enter the full root, for example `https://git.example.com`. Non-loopback addresses must use HTTPS.

### Gitee

1. Open [Personal access tokens](https://gitee.com/profile/personal_access_tokens), or go to avatar → Settings → Security settings → Personal access tokens.
2. Click **Generate new token** and select `projects`, `issues` and `pull_requests`; prefer a read-only sub-option if the UI offers one. Add `notes` if you need to read comments.
3. Set an expiration, submit and copy the token as prompted.

`https://gitee.com` is the default. For Gitee Enterprise, enter the instance root and keep HTTPS. Gitee scopes are coarse and vary between versions; if no read-only sub-option exists, treat the token as coarse-grained and use a dedicated account.

### Gitea

1. In your instance, go to avatar → **Settings** → **Applications** → **Manage Access Tokens**, or open `<instance>/user/settings/applications` directly.
2. Enter a name, select `read:repository`, `read:issue` and `read:user`, leave everything else at `No access`, then generate and copy the token.
3. Older instances may not show scopes; in that case follow the Gogs dedicated-account approach.

Scopes only gate API routes — **they do not grant repository access**. A 403 still occurs when the account itself cannot access the repository.

Gitea also has no default instance URL; enter the full root and use HTTPS for non-loopback hosts.

### GitLab

1. Avatar → **Edit profile** → **Access** → **Personal access tokens**, then choose **Legacy token** from the **Generate token** dropdown. Older instances use Settings → Access Tokens.
2. Select `read_api` and `read_repository`. **Do not select `api`** — it grants full account-level read/write.
3. `read_api` covers issues and merge requests; `read_repository` is needed for HTTPS clones. Unlike GitHub fine-grained tokens, `read_api` cannot be narrowed to specific repositories.
4. Set an expiration, then generate and copy the token.

`https://gitlab.com` is the default. For self-managed instances, enter the instance root (for example `https://gitlab.example.com`); DevHub appends `/api/v4` itself.

## Connect in DevHub

1. Open **Repositories** in the sidebar and click **Connect account**.
2. Choose the provider; keep the default address for hosted services, or enter the full instance root for self-hosted ones.
3. The dialog shows where to create a token, which permissions to select and the address rules for that platform. Use **Create token** to open the provider's page and **Connection guide** to open this page.
4. Paste the token and click **Connect**. Once connected, click **Sync** on the account card to fetch repositories and work items.
5. In a repository's details you can **Clone** it locally (automatically registering a project) or **Bind** it to an existing local project. Both let you open an IDE and list scripts you can start.

## Troubleshooting

| Symptom                          | Cause and fix                                                                                                                                 |
| -------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------- |
| Token invalid or expired (401)   | The token was revoked or expired; create a new one and connect again.                                                                         |
| Permission denied (403)          | The account lacks access to the repository, or scopes/roles are insufficient. Check account permissions, especially for private repositories. |
| Rate limited                     | The platform API is throttling requests; click **Sync** again later.                                                                          |
| Invalid instance address         | Enter the instance **root** (without `/api/vN`), use HTTPS for non-loopback hosts and omit credentials, query strings and fragments.          |
| Self-hosted instance unreachable | Verify the instance is reachable and the address has no extra path segments; DevHub builds the API path itself.                               |

Design decisions: [ADR 0034](https://github.com/Delta1035/devhub/blob/main/docs/decisions/0034-repository-manager.md).
