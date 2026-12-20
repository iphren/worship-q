import { ClockGap, type LiveSnapshot, type RelayToOutput } from '@worship-q/protocol';

type SnapshotMessage = Extract<RelayToOutput, { type: 'snapshot' }>;

/**
 * Takes the coordinator's snapshots as this page shows them: with the video's clock, taken by
 * the coordinator, moved onto the page's, so both play the same moment however far their
 * clocks are apart.
 */
export class SnapshotReader {
  private readonly gap = new ClockGap();

  read(message: SnapshotMessage, receivedAt: number): LiveSnapshot {
    const { snapshot } = message;
    this.gap.learnFrom(snapshot.coordinatorId, message.sentAt, receivedAt);
    const { video } = snapshot.state;
    if (!video) return snapshot;
    const here = this.gap.toHere(video);
    return here === video ? snapshot : { ...snapshot, state: { ...snapshot.state, video: here } };
  }
}
