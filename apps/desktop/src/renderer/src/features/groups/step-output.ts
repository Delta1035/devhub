import { LogText, OutputCursor, type RunOutputSnapshot } from '@devhub/shared'

/** Where a `StepOutput` reads one run's output: a recent snapshot and the chunks that follow it. */
export interface StepOutputSource {
  read(): Promise<RunOutputSnapshot>
  subscribe(listener: (offset: number, data: string) => void): () => void
}

/** Output arrives every 16 ms while busy; readers are notified at most ~10 times a second. */
const notifyIntervalMs = 100

/** Matches the core snapshot limit (512 KB) so long-running steps cannot grow without bound. */
export const stepOutputMaxLength = 512 * 1024

/**
 * One run's output as plain text, live. Chunks received before the snapshot are held and applied
 * once it arrives; `OutputCursor` drops what was already written, so nothing is repeated.
 */
export class StepOutput {
  private readonly log = new LogText(stepOutputMaxLength)
  private readonly cursor = new OutputCursor()
  private readonly unsubscribe: () => void
  /** Live chunks that arrived before the snapshot; null once it has been applied. */
  private held: Array<{ offset: number; data: string }> | null = []
  private timer: ReturnType<typeof setTimeout> | null = null
  private disposed = false
  private current = ''

  constructor(
    private readonly source: StepOutputSource,
    private readonly notify: () => void
  ) {
    this.unsubscribe = source.subscribe((offset, data) => {
      if (this.held) this.held.push({ offset, data })
      else this.write(this.cursor.accept(offset, data))
    })
    this.source
      .read()
      .then(
        (snapshot) => this.write(this.cursor.acceptSnapshot(snapshot)),
        () => undefined // Unavailable meanwhile; live chunks (if any) still show.
      )
      .finally(() => this.release())
  }

  /** The output shown so far; changes only right before `notify` is called. */
  get text(): string {
    return this.current
  }

  dispose(): void {
    this.disposed = true
    this.unsubscribe()
    if (this.timer !== null) clearTimeout(this.timer)
  }

  private release(): void {
    const chunks = this.held ?? []
    this.held = null
    for (const chunk of chunks) this.write(this.cursor.accept(chunk.offset, chunk.data))
  }

  private write(data: string): void {
    if (!data || this.disposed) return
    this.log.append(data)
    this.timer ??= setTimeout(() => {
      this.timer = null
      this.current = this.log.text
      this.notify()
    }, notifyIntervalMs)
  }
}
