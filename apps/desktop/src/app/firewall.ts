/**
 * The Windows firewall and the venue network (native apps M3.4). Windows allows the app only
 * on the network type it was first asked on, so phones in the hall may find this computer
 * and still not reach it. This watches the native core's reading of the rules, says when
 * none covers this computer's network now, and allows it on every network type with one
 * administrator prompt. A rule only applies to a listener started after it, so the venue
 * network's listener starts again after that, and when the network type changes.
 */

export type Coverage = 'allowed' | 'blocked' | 'not-allowed';

export interface FirewallStatus {
  /** False away from Windows, and when the rules could not be read. */
  supported: boolean;
  coverage: Coverage | null;
  /** The network types this computer is on, as Windows' profile bits. */
  profiles: number;
}

export interface FirewallDeps {
  read(): Promise<FirewallStatus>;
  /** The administrator prompt; false when the operator said no. */
  allow(): Promise<boolean>;
  /** Starts the venue network's listener again, so the rules now in force apply to it. */
  relisten(): void;
}

export type AllowState = 'idle' | 'allowing' | 'refused' | 'failed';

/** How often the rules and the network type are read again. */
export const FIREWALL_EVERY_MS = 30_000;

/**
 * Whether the listener must start again (M3.4): the network type changed, or the app was
 * just allowed where it was not. Never on the first reading.
 */
export function shouldRelisten(before: FirewallStatus | null, after: FirewallStatus): boolean {
  if (!before?.supported || !after.supported) return false;
  if (before.profiles !== after.profiles) return true;
  return before.coverage !== 'allowed' && after.coverage === 'allowed';
}

/** Whether to warn: the firewall keeps phones on this network from this computer. */
export function needsAllowing(status: FirewallStatus | null): boolean {
  return !!status?.supported && status.coverage !== null && status.coverage !== 'allowed';
}

export class FirewallWatch {
  private status_: FirewallStatus | null = null;
  private allowState_: AllowState = 'idle';
  private timer: ReturnType<typeof setInterval> | undefined;
  private readonly listeners = new Set<() => void>();

  constructor(private readonly deps: FirewallDeps) {}

  get status(): FirewallStatus | null {
    return this.status_;
  }

  get allowState(): AllowState {
    return this.allowState_;
  }

  subscribe = (listener: () => void): (() => void) => {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  };

  private changed(): void {
    for (const listener of [...this.listeners]) listener();
  }

  /** Reads now and then every so often; nothing more away from Windows. */
  async start(): Promise<void> {
    await this.refresh();
    if (!this.status_?.supported) return;
    this.timer = setInterval(() => void this.refresh(), FIREWALL_EVERY_MS);
  }

  stop(): void {
    clearInterval(this.timer);
  }

  async refresh(): Promise<void> {
    const after = await this.deps.read().catch(() => null);
    if (!after) return;
    const before = this.status_;
    this.status_ = after;
    if (shouldRelisten(before, after)) this.deps.relisten();
    if (
      before?.coverage !== after.coverage ||
      before?.profiles !== after.profiles ||
      before?.supported !== after.supported
    ) {
      this.changed();
    }
  }

  /** The button: one administrator prompt, then the listener starts again. */
  async allow(): Promise<void> {
    if (this.allowState_ === 'allowing') return;
    this.allowState_ = 'allowing';
    this.changed();
    try {
      const allowed = await this.deps.allow();
      this.allowState_ = allowed ? 'idle' : 'refused';
    } catch {
      this.allowState_ = 'failed';
    }
    // The new reading starts the listener again once it says the app is allowed.
    await this.refresh();
    this.changed();
  }
}
