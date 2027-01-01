import { ClockGap, type AdminLiveView } from '@worship-q/protocol';

/**
 * Takes the server's live views as this page shows them: with the video's clock, which the
 * server gives by its own, moved onto the browser's, so the preview plays the same moment as
 * the screens however far the clocks are apart.
 */
export class LiveViewReader {
  private readonly gap = new ClockGap();

  read(view: AdminLiveView, receivedAt: number): AdminLiveView {
    if (!view.live) return view;
    this.gap.learn(view.sentAt, receivedAt);
    const { snapshot } = view;
    const { video } = snapshot.state;
    if (!video) return view;
    const here = this.gap.toHere(video);
    if (here === video) return view;
    return { ...view, snapshot: { ...snapshot, state: { ...snapshot.state, video: here } } };
  }
}
