/** Counting semaphore used to bound concurrent child runnables inside the report graph. */
export class Semaphore {
  private active = 0;
  private readonly waiters: Array<() => void> = [];
  constructor(private readonly limit: number) {}
  async run<T>(work: () => Promise<T>): Promise<T> {
    if (this.active >= this.limit) await new Promise<void>((resolve) => this.waiters.push(resolve));
    this.active++;
    try { return await work(); }
    finally {
      this.active--;
      this.waiters.shift()?.();
    }
  }
}
