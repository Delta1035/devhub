import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { RunOutputSnapshot } from '@devhub/shared'
import { StepOutput, stepOutputMaxLength, type StepOutputSource } from './step-output'

type Listener = (offset: number, data: string) => void

function harness(read: () => Promise<RunOutputSnapshot> = () => Promise.resolve(snapshot)) {
  const listeners = new Set<Listener>()
  const unsubscribed = vi.fn()
  const source: StepOutputSource = {
    read,
    subscribe(listener) {
      listeners.add(listener)
      return () => {
        unsubscribed()
        listeners.delete(listener)
      }
    }
  }
  const notify = vi.fn()
  const output = new StepOutput(source, notify)
  return {
    output,
    notify,
    unsubscribed,
    emit(offset: number, data: string): void {
      listeners.forEach((listener) => listener(offset, data))
    }
  }
}

const snapshot: RunOutputSnapshot = { data: '\u001b[32mready\u001b[0m\r\nlistening', end: 20 }

describe('StepOutput', () => {
  beforeEach(() => vi.useFakeTimers())
  afterEach(() => vi.useRealTimers())

  it('shows the snapshot as plain text and follows it with live chunks', async () => {
    const run = harness()
    run.emit(20, '\r\nnext')
    await vi.waitFor(() => expect(run.output.text).toBe('ready\nlistening\nnext'))
    // Snapshot and chunk were read within one interval, so readers were told once.
    expect(run.notify).toHaveBeenCalledTimes(1)
  })

  it('appends a chunk that arrived before the snapshot without repeating the snapshot', async () => {
    let resolveSnapshot: (value: RunOutputSnapshot) => void = () => undefined
    const run = harness(
      () =>
        new Promise((resolve) => {
          resolveSnapshot = resolve
        })
    )
    // Snapshot [0, 20); this chunk extends the stream while the snapshot is still on its way.
    run.emit(20, ' more')
    run.emit(0, '\u001b[32mready') // already inside the snapshot
    resolveSnapshot(snapshot)
    await vi.waitFor(() => expect(run.output.text).toBe('ready\nlistening more'))
    expect(run.notify).toHaveBeenCalledTimes(1)
  })

  it('still shows live chunks when the snapshot is unavailable', async () => {
    const run = harness(() => Promise.reject(new Error('removed')))
    run.emit(0, 'still here')
    await vi.waitFor(() => expect(run.output.text).toBe('still here'))
  })

  it('stops notifying and unsubscribes once disposed', async () => {
    const run = harness()
    run.output.dispose()
    run.emit(20, '\r\nlate')
    await vi.advanceTimersByTimeAsync(200)
    expect(run.output.text).toBe('')
    expect(run.notify).not.toHaveBeenCalled()
    expect(run.unsubscribed).toHaveBeenCalledOnce()
  })

  it('drops the oldest whole lines once the output exceeds the 512 KB cap', async () => {
    const run = harness(() => Promise.resolve({ data: '', end: 0 }))
    const line = `${'x'.repeat(1023)}\n`
    const count = Math.ceil(stepOutputMaxLength / line.length) + 10
    run.emit(0, `old-line\n${line.repeat(count)}last-line`)
    await vi.waitFor(() => expect(run.output.text.endsWith('last-line')).toBe(true))
    expect(run.output.text).not.toContain('old-line')
    expect(run.output.text.length).toBeLessThanOrEqual(stepOutputMaxLength + 'last-line'.length)
  })
})
