/**
 * Keeps the slideshow's videos on the chosen audio output (U24). macOS refuses `setSinkId`
 * outside the native script call, every time and for every new element: one call does not
 * unlock the page. Each video item shown is a new element, so each needs a call of its own.
 */
export class VideoSink {
  /** The output in use; null until it is first found. */
  private id: string | null = null;
  private newest = 0;

  constructor(
    /** Finds the chosen output's id; empty for the system default. */
    private readonly find: () => Promise<string>,
    /** Moves every video now on the page, through the native script call. */
    private readonly apply: (id: string) => Promise<void>,
  ) {}

  /** The window opened or the choice changed: finds the output and moves the videos to it. */
  async chosen(): Promise<void> {
    const request = ++this.newest;
    const id = await this.find();
    // A later choice is already being found.
    if (request !== this.newest) return;
    this.id = id;
    await this.apply(id);
  }

  /**
   * A video is now on the page. A new one starts on the system default, and before the
   * output is found, `chosen` is still to move it. The devices are not listed again, as that
   * may open the microphone and make the video stall.
   */
  async videoShown(): Promise<void> {
    if (this.id) await this.apply(this.id);
  }
}
