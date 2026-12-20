/** How many of the latest messages another computer's clock is learned from. */
const CLOCK_SAMPLES = 20;

/**
 * How far this device's clock is ahead of another computer's, learned from messages that say
 * when they were sent: the smallest gap seen lately, which is the clock difference plus the
 * quickest delivery. Until one says so, as from an older version, the clocks are taken as the
 * same.
 */
export class ClockGap {
  private samples: number[] = [];
  private source: string | null = null;

  /** As `learn`, from the computer named `source`; another one's clock is learned afresh. */
  learnFrom(source: string, sentAt: string | undefined, receivedAt: number): void {
    if (source !== this.source) this.forget();
    this.source = source;
    this.learn(sentAt, receivedAt);
  }

  /** A message sent at `sentAt`, by the other computer's clock, arrived at `receivedAt`. */
  learn(sentAt: string | undefined, receivedAt: number): void {
    const sample = sentAt === undefined ? NaN : receivedAt - Date.parse(sentAt);
    if (Number.isFinite(sample)) this.samples = [...this.samples, sample].slice(-CLOCK_SAMPLES);
  }

  /** Starts again, for messages from a computer with a clock of its own. */
  forget(): void {
    this.samples = [];
  }

  /** Something timed `at` by the other computer's clock, on this device's. */
  toHere<T extends { at: string }>(timed: T): T {
    if (this.samples.length === 0) return timed;
    const at = Date.parse(timed.at) + Math.min(...this.samples);
    return { ...timed, at: new Date(at).toISOString() };
  }
}
