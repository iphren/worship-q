import { emit, listen } from '@tauri-apps/api/event';
import { getCurrentWindow } from '@tauri-apps/api/window';
import { t } from '@worship-q/i18n/desktop';
import { EMPTY_FRAME, youtubeEmbedUrl, type OutputFrame } from '@worship-q/protocol';
import { Slide } from '@worship-q/renderer';
import { useEffect, useRef, useState } from 'react';
import {
  ACTION_EVENT,
  AUDIO_OUTPUT_EVENT,
  CLOSE_REQUEST_EVENT,
  FRAME_EVENT,
  READY_EVENT,
} from '../app/output';
import { keyPress, presentAction } from '../lib/shortcuts';
import { deviceSettings, findDevice } from '../app/deviceSettings';
import { needsSteadyPace, SteadyPace } from '../app/steadyPace';
import { listAudioDevices } from '../app/audioDevices';
import { native } from '../platform/native';
import { VideoSink } from './videoSink';

/** The slideshow window: draws whatever frame the operator window last sent. */
export function OutputApp() {
  const [frame, setFrame] = useState<OutputFrame>(EMPTY_FRAME);
  // A video item is live: the keys play, pause and move through it (M6.5).
  const videoLive = useRef(false);
  videoLive.current = !!frame.video;
  useAudioOutput(frame.video?.url || null);
  const [size, setSize] = useState({ width: window.innerWidth, height: window.innerHeight });
  const title = t('output.windowTitle');

  // The native core names the window in English when it opens it; this names it in the
  // interface language, as the window switcher shows it.
  useEffect(() => {
    getCurrentWindow()
      .setTitle(title)
      .catch((error) => console.error(error));
  }, [title]);

  // The slideshow keeps its pace out of view too, as the main window does (`boot`): it is open
  // only while presenting, so the tone plays for as long as it is.
  useEffect(() => {
    if (!needsSteadyPace(navigator.userAgent)) return;
    const pace = new SteadyPace();
    pace.set(true);
    return () => pace.set(false);
  }, []);

  useEffect(() => {
    let stop: (() => void) | undefined;
    let cancelled = false;
    void listen<OutputFrame>(FRAME_EVENT, (event) => setFrame(event.payload)).then((unlisten) => {
      if (cancelled) return unlisten();
      stop = unlisten;
      // Ask for the current frame now that this window can receive it.
      void emit(READY_EVENT);
    });
    const onResize = () => setSize({ width: window.innerWidth, height: window.innerHeight });
    const onKey = (event: KeyboardEvent) => {
      if (event.key === 'Escape') return void emit(CLOSE_REQUEST_EVENT);
      // The operator window owns the presentation and decides what a key does, as only it
      // knows where the slide keys are; this window only passes the keys on.
      if (!presentAction(event, { video: videoLive.current ? 'keyed' : null })) return;
      event.preventDefault();
      void emit(ACTION_EVENT, keyPress(event));
    };
    // A windowed slideshow has no title bar; it is moved by dragging anywhere on it.
    const onMouseDown = (event: MouseEvent) => {
      if (event.button === 0) void native.dragOutput();
    };
    // Nothing here scrolls, including the elastic pull a trackpad gives a page.
    const onScroll = (event: Event) => event.preventDefault();
    const root = document.documentElement;
    root.style.overflow = 'hidden';
    root.style.overscrollBehavior = 'none';
    window.addEventListener('wheel', onScroll, { passive: false });
    window.addEventListener('touchmove', onScroll, { passive: false });
    window.addEventListener('resize', onResize);
    window.addEventListener('keydown', onKey);
    window.addEventListener('mousedown', onMouseDown);
    return () => {
      cancelled = true;
      stop?.();
      root.style.overflow = '';
      root.style.overscrollBehavior = '';
      window.removeEventListener('wheel', onScroll);
      window.removeEventListener('touchmove', onScroll);
      window.removeEventListener('resize', onResize);
      window.removeEventListener('keydown', onKey);
      window.removeEventListener('mousedown', onMouseDown);
    };
  }, []);

  // A website is shown by a webview of its own over this page, opened by the native side.
  const websiteUrl = frame.website?.url ?? null;
  useEffect(() => {
    // A YouTube link shows its video alone, in place of YouTube's page.
    const embed = websiteUrl ? youtubeEmbedUrl(websiteUrl) : null;
    void native.outputWebsite(websiteUrl, embed).catch(console.error);
  }, [websiteUrl]);

  return (
    <div
      style={{
        position: 'fixed',
        inset: 0,
        background: '#000',
        cursor: frame.hideCursor ? 'none' : undefined,
      }}
    >
      {/* The slideshow window is the only place a video item's sound plays. */}
      <Slide
        frame={frame}
        width={size.width}
        height={size.height}
        transition
        sound
        soundLabel={t('video.clickForSound')}
      />
      {frame.message && (
        <div
          style={{
            position: 'absolute',
            inset: 0,
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
            color: 'rgba(255,255,255,0.55)',
            fontSize: Math.round(size.height / 24),
            fontFamily: 'system-ui, sans-serif',
          }}
        >
          {frame.message}
        </div>
      )}
    </div>
  );
}

declare global {
  interface Window {
    /** Called by the native core's script call, which macOS counts as a gesture (M0.3). */
    __worshipQSink?: (id: string) => Promise<void>;
  }
}

/**
 * Plays this window's video sound on the chosen audio output (U24). On opening, and whenever
 * the choice changes, the window asks for audio if it has to and stops it at once, which
 * makes the device ids usable here, and finds the device by id, then by name. The native core
 * applies it through a script call, as macOS allows `setSinkId` only in a gesture, then and
 * for every video shown (see `VideoSink`). A device that is not connected leaves the system
 * default.
 */
function useAudioOutput(videoUrl: string | null): void {
  const [sink] = useState(
    () =>
      new VideoSink(
        async () => {
          const chosen = deviceSettings.get().audioOutput;
          return chosen ? (findDevice((await listAudioDevices()).outputs, chosen)?.id ?? '') : '';
        },
        (id) => native.outputAudioSink(id).catch(() => window.__worshipQSink?.(id)),
      ),
  );
  useEffect(() => {
    let active = true;
    type Sinkable = HTMLMediaElement & { setSinkId?(id: string): Promise<void> };
    window.__worshipQSink = async (id: string) => {
      // Called inside the native script call, which counts as a gesture on macOS: the videos
      // are moved here, synchronously, before the gesture can lapse.
      const videos = Array.from(document.querySelectorAll<Sinkable>('video'));
      await Promise.all(
        videos.map((element) =>
          // A device that is gone leaves the system default.
          element
            .setSinkId?.(id)
            .catch(() => element.setSinkId?.(''))
            .catch(() => undefined),
        ),
      );
    };
    void sink.chosen();
    // A change of the output, in Settings or on the Present page, is told to this window.
    let stop: (() => void) | undefined;
    void listen(AUDIO_OUTPUT_EVENT, () => void sink.chosen()).then((unlisten) => {
      if (active) stop = unlisten;
      else unlisten();
    });
    return () => {
      active = false;
      stop?.();
    };
  }, [sink]);
  // Runs once the video is on the page.
  useEffect(() => {
    if (videoUrl) void sink.videoShown();
  }, [sink, videoUrl]);
}
