# Custom scripts (`.devhub.yaml`)

When DevHub cannot detect a command — `docker compose`, a command with arguments, one module of a larger build, a Python mock server — describe it in a `.devhub.yaml` (or `.devhub.yml`) file in the project root. Commit it, and everyone on the team gets the same scripts.

```yaml
scripts:
  api:
    command: mvnw.cmd spring-boot:run -pl server
    description: Backend
    port: 8081
    health: /actuator/health
  db:
    command: docker compose up postgres
    cwd: deploy
    port: 5432
```

Custom scripts are listed first. Changes apply on refresh or when the window regains focus.

## Fields

| Field                | Required | Meaning                                                                                                            |
| -------------------- | -------- | ------------------------------------------------------------------------------------------------------------------ |
| `command`            | yes      | The command to run, or one per platform (see below).                                                               |
| `cwd`                | no       | Working directory, relative to the project. It cannot point outside the project.                                   |
| `description`        | no       | Shown next to the script name.                                                                                     |
| `port`               | no       | Port the script listens on. Used to warn about port conflicts and for health checks.                               |
| `ports`              | no       | Several ports, e.g. `[8081, 8082]`. Use either `port` or `ports`.                                                  |
| `health`             | no       | An HTTP path string or a probe object (`ports` / `http` / `output` / `alive`). See below.                          |
| `portConflictPolicy` | no       | What to do on a port conflict: `error` (report it, the default) or `terminate` (stop the managed task). See below. |

Script names are up to 60 characters. Unknown keys are reported as errors rather than ignored, so a typo such as `comand` does not silently do nothing.

## Per-platform commands

```yaml
scripts:
  api:
    command:
      windows: mvnw.cmd spring-boot:run
      linux: ./mvnw spring-boot:run
```

A script with a command for only one platform is hidden on the other.

## Ports

When neither `port` nor `ports` is given, DevHub infers ports from the command (for example `--port 3000` or well-known tools). Write `port` when the inference is wrong or finds nothing; a script without a port gets an `alive` probe by default (ready after staying alive for 2000 ms), and you can also configure an explicit `health` probe.

## Port conflicts

The default is `error`: report the conflict and do not start. In **Settings → Process → Port conflicts** you can choose to stop the task managed by this DevHub instance before starting, or set `portConflictPolicy: terminate` on one script only:

```yaml
scripts:
  api:
    command: mvnw.cmd spring-boot:run
    port: 8081
    portConflictPolicy: terminate
```

A script's `error` / `terminate` overrides the global setting, for both single and batch starts. Automatic handling applies only to ports explicitly declared with `port` / `ports` in `.devhub.yaml`; inferred ports still only report conflicts. DevHub stops only the task and process tree managed by this instance and waits for the port to be free. It reports conflicts from other instances, external processes, or unidentified holders without stopping them.

The desktop **Port Usage** view lists listening ports associated with registered project scripts. You can select one or more identifiable listener processes and confirm termination of those processes and their trees; tasks managed by this instance use the normal stop flow. Some processes may be hidden by system permissions, so check the port result after stopping. Protected processes and processes without sufficient permissions cannot be stopped.

Add a port under **Protected Ports** to protect both TCP and UDP on that local port; the setting persists across restarts. DevHub checks process trees before manual termination, task stop or restart, automatic takeover, and orphan cleanup. It refuses when the target tree uses a protected port or ownership cannot be verified. If quitting or updating would stop a protected task, remove the protection first. Windows conservatively refuses when shared socket ownership cannot be verified. Protection does not prevent a process from exiting on its own or intercept commands entered directly in a terminal.

## Health checks

`health` accepts a path string or a multi-modal probe object:

- A path string (for example `/actuator/health`): an HTTP check on the script's first port, ready on a 2xx response. Redirects are not followed, so a redirect to a login page does not count.
- `{ type: http, path: string, port?: number }`: requests `path` on `port` (or the script's first port when omitted), ready on a 2xx response.
- `{ type: output, pattern: string, regex?: boolean }`: ready once the process output matches `pattern` (regular expression when `regex: true`).
- `{ type: ports, ports: number[] }`: ready once every listed port accepts connections. This sends **no HTTP request**, so non-HTTP services such as databases or gRPC are not misjudged.
- `{ type: alive, delayMs?: number }`: ready once the process has stayed alive for `delayMs` (default `2000` ms, range 500–30000 ms).

With known or inferred ports and no explicit `health`, a `ports` check is used by default; with neither ports nor `health`, an `alive` check (2000 ms) is used. An `http` probe with no `port` and no known port is a configuration error; `output` and `alive` probes need no port.

## Errors

Mistakes are shown in the script list: YAML syntax errors with their line number, invalid content with the field path (for example `scripts.api.command`). Scripts detected from `package.json`, Maven or Gradle are not affected.

## Security

Commands from `.devhub.yaml` are treated like `package.json` scripts: they run only when you click run.
