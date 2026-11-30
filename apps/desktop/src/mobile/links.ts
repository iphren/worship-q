/** Where invitation links come from; the deep-link plugin and the native core in the app. */
export interface LinkSources {
  /** The links the deep-link plugin knows the app was opened with. */
  getCurrent(): Promise<string[] | null>;
  /** The link that started the app, read by the native core. */
  launchLink(): Promise<string | null>;
  /** Calls back with each link that opens the app from now on; resolves to a stop. */
  onOpenUrl(open: (urls: string[]) => void): Promise<() => void>;
}

/**
 * Follows invitation links (native apps M2.11): calls `start` once with the link that started
 * the app, or null, and `open` with each later one. Returns a stop.
 */
export function followLinks(
  sources: LinkSources,
  load: () => Promise<unknown>,
  start: (link: string | null) => void,
  open: (link: string) => void,
): () => void {
  let active = true;
  let started = false;
  let early: string | null = null;
  let stopLinks: (() => void) | null = null;
  void (async () => {
    // Listening first, so a link that arrives while the app starts is kept, not lost.
    const stop = await sources
      .onOpenUrl((urls) => {
        const link = urls[0];
        if (!active || !link) return;
        if (started) open(link);
        else early = link;
      })
      .catch(() => () => undefined);
    if (!active) return stop();
    stopLinks = stop;
    await load();
    const launched = await sources.getCurrent().catch(() => null);
    const link = launched?.[0] ?? (await sources.launchLink().catch(() => null));
    if (!active) return;
    started = true;
    start(link);
    // The newest link wins; the one that started the app may arrive both ways.
    if (early !== null && early !== link) open(early);
  })();
  return () => {
    active = false;
    stopLinks?.();
  };
}
