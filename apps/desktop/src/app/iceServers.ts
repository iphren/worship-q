/**
 * The ICE servers for live audio connections (A10; task breakdown M5.2): asked of the church
 * server before every new connection and ICE restart, as a relay credential lasts ten
 * minutes, reusing one answer for at most five. With no server, or one that cannot answer,
 * the list is empty: devices on the venue network still connect by their own addresses.
 * A request with no internet may hang, and a listener waits only `OFFER_WAIT_MS` for its
 * offer, so a late answer is not waited for; it is kept for the next connection.
 */
import type { IceServer } from '@worship-q/protocol';

/** One answer is reused for at most this long. */
export const ICE_REUSE_MS = 5 * 60 * 1000;

/** How long a connection waits for the server; well within a listener's `OFFER_WAIT_MS`. */
export const ICE_WAIT_MS = 1500;

export class IceServers {
  private cached: { servers: IceServer[]; at: number } | null = null;
  /** Counts `forget`, so an answer asked for before it is not kept. */
  private generation = 0;

  constructor(
    /** Fetches `GET /api/v1/ice`; null when no server is joined. */
    private readonly fetchList: (() => Promise<{ iceServers: IceServer[] }>) | null,
    private readonly now: () => number = () => Date.now(),
  ) {}

  async get(): Promise<IceServer[]> {
    const now = this.now();
    if (this.cached && now - this.cached.at < ICE_REUSE_MS) return this.cached.servers;
    if (!this.fetchList) return [];
    let timer: ReturnType<typeof setTimeout> | undefined;
    const late = new Promise<IceServer[]>((resolve) => {
      timer = setTimeout(() => resolve([]), ICE_WAIT_MS);
    });
    const servers = await Promise.race([this.ask(this.fetchList), late]);
    clearTimeout(timer);
    return servers;
  }

  private async ask(fetchList: () => Promise<{ iceServers: IceServer[] }>): Promise<IceServer[]> {
    const asked = this.now();
    const generation = this.generation;
    try {
      const { iceServers } = await fetchList();
      const servers = Array.isArray(iceServers) ? iceServers : [];
      // Not one asked for before the settings changed, nor older than the one kept.
      const newest = !this.cached || this.cached.at <= asked;
      // Aged from when it was asked for, so a credential is never kept past its time.
      if (generation === this.generation && newest) this.cached = { servers, at: asked };
      return servers;
    } catch {
      return [];
    }
  }

  /** The server's settings may have changed: the next connection asks again. */
  forget(): void {
    this.cached = null;
    this.generation++;
  }
}
