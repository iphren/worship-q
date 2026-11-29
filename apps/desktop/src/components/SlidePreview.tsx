import type { OutputFrame } from '@worship-q/protocol';
import { ScaledSlide, SubtitleBar } from '@worship-q/renderer';
import { t } from '@worship-q/i18n/desktop';
import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { watchDefaultOutput } from '../app/defaultOutput';
import { native } from '../platform/native';
import { Icon } from './Icon';
import { useOutputStatus } from './OutputPanel';

/** The subtitle overlay's band of text, kept in the middle of the bar as on the admin page. */
export function SubtitlePreview(props: { frame: OutputFrame }) {
  return <SubtitleBar frame={props.frame} className="rounded-md border border-slate-600" />;
}

/** Where a website's sound plays: the system's default output, by name once it is known. */
function WebsiteSound() {
  const [name, setName] = useState<string | null>(null);
  useEffect(() => watchDefaultOutput(native.defaultAudioOutput, setName), []);
  const label = t('audio.systemDefault');
  const text = name ? t('audio.deviceButton', { label, device: name }) : label;
  return (
    <span
      className="flex max-w-full items-center gap-1 text-xs text-slate-400"
      // The name in full, as a long one is cut short.
      title={`${text}\n${t('output.websiteSound')}`}
    >
      <Icon name="speaker" className="h-3.5 w-3.5 shrink-0" />
      <span className="min-w-0 truncate">{text}</span>
    </span>
  );
}

/** The slideshow as the output draws it, scaled to the width available here. */
export function SlidePreview(props: { frame?: OutputFrame }) {
  const status = useOutputStatus();
  const holder = useRef<HTMLDivElement>(null);
  const [displayWidth, setDisplayWidth] = useState(0);

  useLayoutEffect(() => {
    const element = holder.current;
    if (!element) return;
    const observer = new ResizeObserver(() => setDisplayWidth(element.clientWidth));
    observer.observe(element);
    setDisplayWidth(element.clientWidth);
    return () => observer.disconnect();
  }, []);

  // Fit for the real output's size, so the preview wraps and sizes text exactly as it does.
  const monitor = status.decision.kind === 'open' ? status.decision.monitor : null;
  const width = monitor?.width ?? 1920;
  const height = monitor?.height ?? 1080;
  const frame = props.frame ?? status.frame;
  // A website plays its sound only on a computer whose slideshow is open.
  const soundHere = !props.frame && (status.windowed || status.decision.kind === 'open');

  return (
    <div
      ref={holder}
      className="relative w-full overflow-hidden rounded-md border border-slate-600 bg-black"
    >
      {displayWidth > 0 && (
        <ScaledSlide
          frame={frame}
          width={width}
          height={height}
          displayWidth={displayWidth}
          transition
        />
      )}
      {/* The page itself is only on the slideshow screen; here it is named by its address. */}
      {frame.website && (
        <div className="absolute inset-0 flex flex-col items-center justify-center gap-1 p-2">
          <span className="max-w-full truncate text-xs text-slate-400">🌐 {frame.website.url}</span>
          {soundHere && <WebsiteSound />}
        </div>
      )}
    </div>
  );
}
