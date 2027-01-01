export interface ThrottleScheduler {
  now(): number;
  schedule(delayMs: number, task: () => void): number;
  cancel(handle: number): void;
}

const browserScheduler: ThrottleScheduler = {
  now: () => performance.now(),
  schedule: (delayMs, task) => window.setTimeout(task, delayMs),
  cancel: (handle) => window.clearTimeout(handle),
};

/** Run immediately when eligible, then deliver only the latest sample at the trailing edge. */
export class LatestThrottle {
  private lastRunAt = Number.NEGATIVE_INFINITY;
  private pending: (() => void) | null = null;
  private timer: number | null = null;

  constructor(
    private readonly intervalMs: number,
    private readonly scheduler: ThrottleScheduler = browserScheduler,
  ) {}

  schedule(task: () => void): void {
    const remaining = this.intervalMs - (this.scheduler.now() - this.lastRunAt);
    if (this.timer === null && remaining <= 0) {
      this.lastRunAt = this.scheduler.now();
      task();
      return;
    }

    this.pending = task;
    if (this.timer !== null) return;

    this.timer = this.scheduler.schedule(Math.max(0, remaining), () => {
      this.timer = null;
      const latest = this.pending;
      this.pending = null;
      if (!latest) return;
      this.lastRunAt = this.scheduler.now();
      latest();
    });
  }

  cancel(): void {
    this.pending = null;
    if (this.timer === null) return;
    this.scheduler.cancel(this.timer);
    this.timer = null;
  }
}
