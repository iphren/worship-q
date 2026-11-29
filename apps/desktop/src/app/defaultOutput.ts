/**
 * The system's default audio output, where a presented website or YouTube video plays on the
 * computer whose slideshow is open: the output chosen in the app does not reach its webview.
 */

/** How often the name is read again: neither system tells a page that its default changed. */
export const DEFAULT_OUTPUT_EVERY_MS = 2000;

/**
 * Reads the name now and every two seconds, until stopped. `show` is given null when there is
 * no name, and nothing after stopping. One read at a time, so a slow one is never overtaken.
 */
export function watchDefaultOutput(
  read: () => Promise<string | null>,
  show: (name: string | null) => void,
): () => void {
  let stopped = false;
  let reading = false;
  const update = async () => {
    if (reading) return;
    reading = true;
    const name = await read().catch(() => null);
    reading = false;
    if (!stopped) show(name);
  };
  void update();
  const timer = setInterval(() => void update(), DEFAULT_OUTPUT_EVERY_MS);
  return () => {
    stopped = true;
    clearInterval(timer);
  };
}
