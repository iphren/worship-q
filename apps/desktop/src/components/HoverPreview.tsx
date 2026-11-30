import type { OutputClock } from '@worship-q/protocol';
import { EMPTY_FRAME, ScaledSlide } from '@worship-q/renderer';
import type { RunSheetEntry } from '@worship-q/session';
import { t } from '@worship-q/i18n/desktop';
import {
  useLayoutEffect,
  useState,
  type PointerEvent as ReactPointerEvent,
  type RefObject,
} from 'react';
import { useQuery, useSession } from '../app/context';
import { deviceSettings } from '../app/deviceSettings';
import {
  cornerPosition,
  nearestCorner,
  PREVIEW_HEADER,
  PREVIEW_SIZES,
  previewBox,
  type Point,
  type PreviewSize,
  type Size,
} from '../lib/hoverPreview';
import { native } from '../platform/native';
import { Icon } from './Icon';
import { useOutputStatus } from './OutputPanel';
import { SlideImage } from './SlideImage';
import { useVideoCopy, VideoTile } from './VideoStatus';

const SIZE_BUTTONS = {
  small: { icon: 'sizeSmall', label: 'present.previewSmall' },
  medium: { icon: 'sizeMedium', label: 'present.previewMedium' },
  large: { icon: 'sizeLarge', label: 'present.previewLarge' },
} as const;

type Piece = RunSheetEntry['pieces'][number];

/**
 * A larger look at the slide under the pointer, floating over the Present page. It can be
 * dragged, and snaps to the nearest corner, and has three sizes; this computer remembers
 * both. It only looks: it never presents anything or changes the live state, and clicks on it reach nothing below.
 */
export function HoverPreview(props: {
  entry: RunSheetEntry;
  piece: Piece;
  /** What it floats over, which it is positioned in. */
  area: RefObject<HTMLElement | null>;
  onClose(): void;
}) {
  const { entry, piece, area } = props;
  const status = useOutputStatus();
  const [page, setPage] = useState<Size>({ width: 0, height: 0 });
  const [corner, setCorner] = useState(() => deviceSettings.get().previewCorner);
  const [size, setSize] = useState(() => deviceSettings.get().previewSize);
  // Sliding to its corner after a drag. A change of size keeps to the corner, without sliding.
  const [sliding, setSliding] = useState(false);
  // While dragged: where the box is, and where it and the pointer started.
  const [drag, setDrag] = useState<{ at: Point; from: Point; x: number; y: number } | null>(null);

  useLayoutEffect(() => {
    const element = area.current;
    if (!element) return;
    const measure = () => setPage({ width: element.clientWidth, height: element.clientHeight });
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(element);
    return () => observer.disconnect();
  }, [area]);

  // The real output's shape, as in the live preview, so text wraps as it does there.
  const monitor = status.decision.kind === 'open' ? status.decision.monitor : null;
  const output = { width: monitor?.width ?? 1920, height: monitor?.height ?? 1080 };
  const box = previewBox(page, output, size);
  if (box.slideWidth === 0) return null;
  const position = drag?.at ?? cornerPosition(corner, page, box);

  function moveTo(event: ReactPointerEvent): Point | null {
    if (!drag) return null;
    return {
      left: drag.from.left + event.clientX - drag.x,
      top: drag.from.top + event.clientY - drag.y,
    };
  }

  function drop(event: ReactPointerEvent) {
    const at = moveTo(event);
    if (!at) return;
    const next = nearestCorner(at, page, box);
    setDrag(null);
    setSliding(true);
    setCorner(next);
    deviceSettings.set({ previewCorner: next });
  }

  function choose(next: PreviewSize) {
    setSliding(false);
    setSize(next);
    deviceSettings.set({ previewSize: next });
  }

  return (
    <section
      aria-label={t('present.hoverPreview')}
      // Above everything on the page, its pop-ups too, and below the simple view and dialogs.
      className={`absolute z-30 touch-none overflow-hidden rounded-lg border border-slate-400 bg-slate-800 shadow-2xl ring-4 shadow-black/70 ring-slate-400/15 select-none ${
        drag ? 'cursor-grabbing' : 'cursor-grab'
      } ${sliding && !drag ? 'transition-[left,top] duration-200' : ''}`}
      style={{ ...position, width: box.width, height: box.height }}
      // The focus stays where it was, so the slide keys keep working.
      onMouseDown={(event) => event.preventDefault()}
      onPointerDown={(event) => {
        if (event.button !== 0) return;
        event.currentTarget.setPointerCapture(event.pointerId);
        setDrag({ at: position, from: position, x: event.clientX, y: event.clientY });
      }}
      onPointerMove={(event) => {
        const at = moveTo(event);
        if (at) setDrag((now) => now && { ...now, at });
      }}
      onPointerUp={drop}
      // Interrupted, it goes back to its corner.
      onPointerCancel={() => {
        setDrag(null);
        setSliding(true);
      }}
    >
      <header className="flex items-center gap-2 pr-1 pl-3" style={{ height: PREVIEW_HEADER }}>
        <span className="label mb-0 shrink-0">{t('present.hoverPreview')}</span>
        <span className="min-w-0 flex-1 truncate text-sm text-slate-200">
          {entry.song.title || t('songs.untitled')}
        </span>
        {/* Which of the item's slides it is, counted as its cards are. */}
        {entry.pieces.length > 1 && (
          <span className="shrink-0 text-xs text-slate-400 tabular-nums">
            {`${entry.pieces.findIndex(({ id }) => id === piece.id) + 1} / ${entry.pieces.length}`}
          </span>
        )}
        <div
          role="group"
          aria-label={t('present.previewSize')}
          className="flex shrink-0 cursor-default rounded-md bg-slate-900/60 p-0.5"
          // Not the start of a drag.
          onPointerDown={(event) => event.stopPropagation()}
        >
          {PREVIEW_SIZES.map((option) => (
            <button
              key={option}
              type="button"
              title={t(SIZE_BUTTONS[option].label)}
              aria-label={t(SIZE_BUTTONS[option].label)}
              aria-pressed={option === size}
              className={`cursor-pointer rounded px-1.5 py-0.5 ${
                option === size
                  ? 'bg-slate-600 text-slate-50'
                  : 'text-slate-400 hover:text-slate-200'
              }`}
              onClick={() => choose(option)}
            >
              <Icon name={SIZE_BUTTONS[option].icon} className="h-4 w-4" />
            </button>
          ))}
        </div>
        <button
          type="button"
          className="btn btn-ghost btn-sm shrink-0"
          title={t('common.close')}
          aria-label={t('common.close')}
          // Not the start of a drag.
          onPointerDown={(event) => event.stopPropagation()}
          onClick={props.onClose}
        >
          ✕
        </button>
      </header>
      <div
        className="pointer-events-none flex items-center justify-center overflow-hidden bg-black"
        style={{ height: box.slideWidth * (output.height / output.width) }}
      >
        <PreviewContent entry={entry} piece={piece} output={output} displayWidth={box.slideWidth} />
      </div>
    </section>
  );
}

interface ContentProps {
  entry: RunSheetEntry;
  piece: Piece;
  output: Size;
  displayWidth: number;
}

function PreviewContent(props: ContentProps) {
  const { entry, piece } = props;
  const { song } = entry;
  if (song.video) {
    return <PreviewVideo key={`${entry.item.id}:${song.video.file}`} {...props} />;
  }
  // Only its address, for a YouTube video too: its player would report back to the app.
  if (song.website) {
    return (
      <span className="px-6 text-center text-sm break-all text-slate-300">
        🌐 {song.website.url}
      </span>
    );
  }
  if (song.deck && piece.image) {
    return <SlideImage key={piece.image} image={piece.image} className="h-full w-full" />;
  }
  return <PreviewText key={entry.item.id} {...props} />;
}

/** Lyrics or a Bible passage, drawn as the slideshow would draw them. */
function PreviewText({ entry, piece, output, displayWidth }: ContentProps) {
  const session = useSession();
  const frame = useQuery(async () => {
    // Named first, as only its background needs a file, and found after.
    const drawn = await session.previewFrame(entry.item.id, piece.id, (fileName) => fileName);
    const media = drawn?.background.media;
    if (!drawn || !media) return drawn;
    const url = await native.backgroundUrl(media.url);
    return { ...drawn, background: { ...drawn.background, media: url ? { ...media, url } : null } };
  }, [entry.item.id, piece.id]);
  if (!frame) return null;
  return (
    <ScaledSlide
      frame={{ ...frame, hideCursor: false }}
      width={output.width}
      height={output.height}
      displayWidth={displayWidth}
    />
  );
}

/** A video item: this computer's copy, muted; its tile until it loads, or without a copy. */
function PreviewVideo(props: ContentProps) {
  const session = useSession();
  const { item, song } = props.entry;
  const video = song.video!;
  const copy = useVideoCopy(video.file);
  // Only a copy already here: a preview neither downloads nor streams one.
  const url = useQuery(
    () => native.videoUrl(video.file).catch(() => null),
    [video.file, copy?.kind],
  );
  const live = session.videoClock(item.id);
  if (!url) return <VideoTile video={video} />;
  // Going on screen, or leaving it, starts the player again on the other clock.
  return <PreviewPlayer key={live ? 'live' : 'own'} {...props} url={url} live={live} />;
}

/**
 * Plays a video on one of two clocks. While it is on screen that is the live one, which it
 * follows through play, pause and seek as every screen does. Otherwise it is a clock of its
 * own, started once from where the video was left and thrown away afterwards. Either way the
 * player only follows: nothing is reported or saved, so the live progress cannot change.
 */
function PreviewPlayer(props: ContentProps & { url: string; live: OutputClock | null }) {
  const session = useSession();
  const { entry, output, live, url } = props;
  const itemId = entry.item.id;
  const { durationSeconds } = entry.song.video!;
  // Made once for each time it is previewed: a new clock would move the video.
  const [own] = useState<OutputClock>(() => ({
    playing: true,
    position: session.videoResumesAt(itemId, durationSeconds),
    at: new Date().toISOString(),
    durationSeconds,
  }));
  const { playing, position, at, durationSeconds: length } = live ?? own;
  return (
    <ScaledSlide
      frame={{
        ...EMPTY_FRAME,
        pieceId: props.piece.id,
        video: { url, playing, position, at, durationSeconds: length },
      }}
      width={output.width}
      height={output.height}
      displayWidth={props.displayWidth}
      sound={false}
    />
  );
}
