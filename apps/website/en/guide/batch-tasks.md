# Batch tasks

A batch task starts several scripts together — typically a backend, a frontend and a mock server, possibly from different projects. Create one under **批量** (Batch) in the sidebar.

![A batch task: start the backend, wait until it reports it has started, then start the frontend](../../../../docs/assets/batch.png)

## Parallel or sequential

- **Parallel** starts every step at once and waits for each to complete or become ready.
- **Sequential** starts one step, waits until it completes or becomes ready, then starts the next.

## Step types and readiness conditions

Each step first declares its type:

- **One-shot**: completes when the process exits with code 0; use for installs, builds and migrations.
- **Persistent**: becomes "ready" when one of the conditions below is met and keeps running; use for servers, watchers and queue consumers. Legacy steps without a type keep the old behaviour until saved in the editor.

Persistent steps can pick one readiness condition:

| Condition      | Ready when                                                                       | Typical use       |
| -------------- | -------------------------------------------------------------------------------- | ----------------- |
| Text in output | The output contains the text (or matches a regular expression), ignoring colours | Server ready logs |
| Open port      | A TCP connection to the port succeeds on localhost                               | Listening servers |
| HTTP success   | A GET to the URL answers 2xx                                                     | Health endpoints  |
| Wait N seconds | The time has passed                                                              | Fallback          |

All conditions except the fixed wait have a timeout (120 seconds by default). A non-zero exit for a one-shot step, or an exit before readiness (or an unexpected exit after readiness) for a persistent step, fails the step and the task; **Stop all** records a stopped state instead. A task containing persistent steps shows "ready" once all steps are ready, even while their processes are still alive.

## When something fails

When a step fails, the remaining steps are not started and the reason is shown; steps already running keep running. Click the task in the sidebar to see each step's progress, its type and readiness condition, and the reason for a failure, and to open the log of each step.

A script that is already running is reused rather than started twice, and its completion/readiness is still checked.

**Stop all** cancels the remaining steps and stops every script of the task, each with its whole process tree.

## History

The result of each task's latest run, with the reason for a failure, is kept across restarts.
