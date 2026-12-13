import { getVersion } from '@tauri-apps/api/app';
import { open, save } from '@tauri-apps/plugin-dialog';
import {
  MAX_LINES_PER_PIECE,
  MAX_SCALE,
  MIN_LINES_PER_PIECE,
  MIN_SCALE,
  type BackgroundAsset,
  type OutputFrame,
  type Song,
  type SongBackground,
} from '@worship-q/protocol';
import { SCHEMA_VERSION } from '@worship-q/store';
import { useEffect, useRef, useState, type ReactNode } from 'react';
import { useApp, useCloud, useQuery, useSession } from '../app/context';
import {
  BackgroundPicker,
  ImportBackgroundButton,
  SongBackgroundFields,
} from '../components/BackgroundPicker';
import { deviceSettings } from '../app/deviceSettings';
import { ChurchConnection } from '../components/ChurchConnection';
import { ConnectedDevices } from '../components/ConnectedDevices';
import { ViewerModeDialog } from '../components/LiveRole';
import { ConfirmDialog } from '../components/Dialog';
import { ObsSettings } from '../components/ObsSettings';
import { OutputLinks } from '../components/OutputLinks';
import { OutputPanel, useOutputStatus } from '../components/OutputPanel';
import { SlidePreview, SubtitlePreview } from '../components/SlidePreview';
import { UpdateStatusLine } from '../components/UpdateBanner';
import { WorkspaceList } from '../components/WorkspaceSwitcher';
import { languageChoices, meetingDaysLabel, t, weekdayName } from '@worship-q/i18n/desktop';
import { setLanguage } from '../app/language';
import { layoutKeysMismatch } from '../lib/presentLayout';
import { useScrollMemory } from '../lib/scrollMemory';
import { native } from '../platform/native';
import { AudioSettings } from '../components/AudioSettings';

const BACKUP_EXTENSION = 'worshipq';

function Section(props: { title: string; hint?: string; children: ReactNode }) {
  return (
    <section className="panel space-y-3 p-4">
      <div>
        <h2 className="text-sm font-semibold">{props.title}</h2>
        {props.hint && <p className="mt-0.5 text-xs text-slate-400">{props.hint}</p>}
      </div>
      {props.children}
    </section>
  );
}

function errorText(error: unknown): string {
  const code = String(error);
  if (code.includes('not-a-backup')) return t('settings.restoreNotBackup');
  if (code.includes('backup-too-new')) return t('settings.restoreTooNew');
  return t('settings.failed', { error: code });
}

/**
 * The background of the song on screen. Changes are saved after a short pause, so dragging
 * the color picker does not save the setting for every step. It is the workspace's setting,
 * so a church song keeps a single version.
 */
function OnScreenSongBackground(props: { song: Song }) {
  const session = useSession();
  const { song } = props;
  const [value, setValue] = useState(song.background);
  const timer = useRef<number | undefined>(undefined);
  const pending = useRef<(() => void) | null>(null);
  // Save what is still waiting when the page is left.
  useEffect(() => () => pending.current?.(), []);

  function change(background: SongBackground | null) {
    setValue(background);
    window.clearTimeout(timer.current);
    pending.current = () => {
      window.clearTimeout(timer.current);
      pending.current = null;
      void session.setSongBackground(song.id, background);
    };
    timer.current = window.setTimeout(() => pending.current?.(), 400);
  }

  return <SongBackgroundFields value={value} onChange={change} />;
}

/** The background of every Bible passage, saved after a short pause as a song's is. */
function BibleBackground(props: { value: SongBackground | null }) {
  const session = useSession();
  const [value, setValue] = useState(props.value);
  const timer = useRef<number | undefined>(undefined);
  const pending = useRef<(() => void) | null>(null);
  useEffect(() => () => pending.current?.(), []);

  function change(background: SongBackground | null) {
    setValue(background);
    window.clearTimeout(timer.current);
    pending.current = () => {
      window.clearTimeout(timer.current);
      pending.current = null;
      void session.setBibleBackground(background);
    };
    timer.current = window.setTimeout(() => pending.current?.(), 400);
  }

  return (
    <SongBackgroundFields
      value={value}
      onChange={change}
      own={{
        label: t('settings.bibleBackgroundOwn'),
        hint: t('settings.bibleBackgroundOwnHint'),
      }}
    />
  );
}

export function SettingsPage() {
  const { output } = useApp();
  const session = useSession();
  const status = useOutputStatus();
  // A viewer follows a church's presentation; without a church there is nothing to follow.
  const joined = Boolean(useCloud().state?.joinedAt);
  const workspaceId = session.workspace.id;
  const mainRef = useRef<HTMLDivElement>(null);
  const asideRef = useRef<HTMLElement>(null);
  useScrollMemory(mainRef, 'settings.main');
  useScrollMemory(asideRef, 'settings.preview');
  const settings = useQuery(() => session.store.getPresentationSettings(workspaceId), []);
  const own = useQuery(() => session.store.getWorkspaceSettings(workspaceId), []);
  const church = useQuery(() => session.store.getChurchSettings(), []);
  const profile = useQuery(() => session.store.getOutputProfile(workspaceId), []);
  const subtitleProfile = useQuery(
    () => session.store.getOutputProfile(workspaceId, 'subtitle'),
    [],
  );
  const [overlay, setOverlay] = useState<{ url: string; error: string | null } | null>(null);
  const [viewerMode] = useState(() => deviceSettings.get().viewerMode);
  const [swapArrows, setSwapArrows] = useState(() => deviceSettings.get().swapArrows);
  const [presentLayout, setPresentLayout] = useState(() => deviceSettings.get().presentLayout);
  const [language, setLanguageChoice] = useState(() => deviceSettings.get().language);
  const mismatch = layoutKeysMismatch(presentLayout, swapArrows);
  const [viewerChange, setViewerChange] = useState<boolean | null>(null);
  const [copied, setCopied] = useState<string | null>(null);
  const onScreenId = session.isLive ? (session.live?.presented?.songId ?? null) : null;
  const presentedSong = useQuery(
    async () => (onScreenId ? await session.store.getSong(onScreenId) : null),
    [onScreenId],
  );
  // Only a song of lyrics has a background of its own: slides and websites are shown on
  // black, and passages on the Bible background.
  const onScreen = useQuery(async () => {
    const song = presentedSong;
    if (!song || song.deck || song.website || song.video || song.passage) return null;
    // The background it is shown on: the workspace's choice, not only what the song carries.
    return { ...song, background: await session.store.getSongBackground(song) };
  }, [presentedSong]);
  const passageOnScreen = !!presentedSong?.passage;
  const bibleBackground = useQuery(() => session.store.getBibleBackground(workspaceId), []);
  const [fonts, setFonts] = useState<string[]>([]);
  const [version, setVersion] = useState('');
  const [missing, setMissing] = useState('');
  const [restoreFrom, setRestoreFrom] = useState<string | null>(null);
  const [removingBackground, setRemovingBackground] = useState<BackgroundAsset | null>(null);
  const [message, setMessage] = useState<{ text: string; error: boolean } | null>(null);
  const [chosenBackgroundTab, setBackgroundTab] = useState<'workspace' | 'bible' | 'song'>(
    'workspace',
  );
  // The song tab only exists while a song is on screen.
  const backgroundTab =
    chosenBackgroundTab === 'song' && !onScreen ? 'workspace' : chosenBackgroundTab;
  const backgroundTabs = onScreen
    ? (['workspace', 'bible', 'song'] as const)
    : (['workspace', 'bible'] as const);
  // Which background the screen shows now, for the tab's dot.
  const backgroundInUse: 'workspace' | 'bible' | 'song' | null = passageOnScreen
    ? bibleBackground
      ? 'bible'
      : 'workspace'
    : onScreen
      ? onScreen.background
        ? 'song'
        : 'workspace'
      : null;

  useEffect(() => {
    void native.listFontFamilies().then(setFonts);
    void getVersion().then(setVersion);
    void native.overlayStatus().then(([url, error]) => setOverlay({ url, error }));
  }, []);

  // Warn when the font in use lacks characters the songs use.
  const fontFamily = profile?.fontFamily ?? church?.slideshowFontFamily ?? null;
  useEffect(() => {
    let cancelled = false;
    (async () => {
      if (!fontFamily) return '';
      const songs = await session.store.listSongs(workspaceId);
      return native.fontMissingChars(fontFamily, songs.map((song) => song.lyrics).join('\n'));
    })().then((chars) => !cancelled && setMissing(chars));
    return () => {
      cancelled = true;
    };
  }, [fontFamily, session, workspaceId]);

  if (!settings || !profile || !own || !church || !subtitleProfile) return null;

  /** Says where a setting comes from, and offers to go back to the church default. */
  function inheritance(key: 'linesPerPiece' | 'wrapLongLines' | 'bigText') {
    const churchValue = church![key];
    if (churchValue === undefined) return null;
    const shown =
      typeof churchValue === 'boolean'
        ? t(churchValue ? 'settings.yes' : 'settings.no')
        : String(churchValue);
    if (own![key] === undefined) {
      return <p className="text-xs text-slate-400">{t('settings.inheritedHint')}</p>;
    }
    return (
      <p className="flex items-center gap-2 text-xs text-slate-400">
        {t('settings.overriddenHint', { value: shown })}
        <button
          className="btn btn-ghost btn-sm"
          onClick={() => void session.updatePresentationSettings({ [key]: null })}
        >
          {t('settings.useChurchDefault')}
        </button>
      </p>
    );
  }

  function fontOptions(current: string | null, churchFont: string | null | undefined) {
    return (
      <>
        <option value="">
          {churchFont
            ? t('settings.churchDefaultValue', { value: churchFont })
            : t('settings.fontDefault')}
        </option>
        {current && !fonts.includes(current) && <option value={current}>{current}</option>}
        {fonts.map((family) => (
          <option key={family} value={family}>
            {family}
          </option>
        ))}
      </>
    );
  }

  const days = session.workspace.meetingDays;
  const toggleDay = (day: number) =>
    void session.setMeetingDays(
      days.includes(day) ? days.filter((d) => d !== day) : [...days, day],
    );

  async function removeBackground(asset: BackgroundAsset) {
    await session.removeBackground(asset.id);
    await native.removeBackgroundFile(asset.fileName).catch(() => undefined);
    output.forgetFiles();
  }

  async function exportBackup() {
    const destination = await save({
      defaultPath: `worship-q-${session.today()}.${BACKUP_EXTENSION}`,
      filters: [{ name: 'Worship Q', extensions: [BACKUP_EXTENSION] }],
    });
    if (!destination) return;
    try {
      await native.exportBackup(destination);
      setMessage({ text: t('settings.exported'), error: false });
    } catch (error) {
      setMessage({ text: errorText(error), error: true });
    }
  }

  async function chooseRestore() {
    const source = await open({
      multiple: false,
      filters: [{ name: 'Worship Q', extensions: [BACKUP_EXTENSION] }],
    });
    if (typeof source === 'string') setRestoreFrom(source);
  }

  async function restore(source: string) {
    setRestoreFrom(null);
    try {
      await native.restoreBackup(source, SCHEMA_VERSION);
      // Start again from the restored data, exactly as after reopening the app.
      window.location.reload();
    } catch (error) {
      setMessage({ text: errorText(error), error: true });
    }
  }

  // Show sample lyrics when nothing is being presented, so settings can be judged. A slide
  // counts as presented: the previews then show it, and an empty subtitle overlay.
  const presenting = status.frame.song !== null || status.frame.pieceId !== null;
  const sample: OutputFrame = presenting
    ? status.frame
    : {
        ...status.frame,
        blank: false,
        song: {
          id: 'sample',
          pieces: [{ id: 'sample', lines: [t('settings.sampleLine1'), t('settings.sampleLine2')] }],
        },
        pieceId: 'sample',
      };
  const missingCount = Array.from(missing).length;

  return (
    <div className="flex h-full min-h-0 gap-4 p-4">
      <div ref={mainRef} className="min-w-0 flex-1 space-y-4 overflow-auto pr-1">
        <Section title={t('settings.about')}>
          <p className="text-sm text-slate-300">
            {t('app.name')} · {t('settings.version', { version })}
          </p>
          <UpdateStatusLine />
          <p className="text-xs text-slate-400">
            {t('settings.timezone', { timezone: session.workspace.timezone })}
          </p>
        </Section>

        <Section title={t('language.label')} hint={t('settings.languageHint')}>
          <select
            className="field max-w-sm"
            aria-label={t('language.label')}
            value={language}
            onChange={(e) => {
              const next = e.target.value as typeof language;
              setLanguageChoice(next);
              setLanguage(next);
            }}
          >
            {languageChoices().map((choice) => (
              <option key={choice.value} value={choice.value}>
                {choice.label}
              </option>
            ))}
          </select>
        </Section>

        <Section
          title={t('settings.background')}
          hint={
            backgroundTab === 'song'
              ? t('settings.songBackgroundHint')
              : backgroundTab === 'bible'
                ? t('settings.bibleBackgroundHint')
                : onScreen?.background
                  ? t('settings.backgroundCovered')
                  : t('settings.backgroundWorkspaceHint')
          }
        >
          <div role="tablist" className="flex gap-1 border-b border-slate-700">
            {backgroundTabs.map((key) => {
              // The background the item on screen is shown on now.
              const inUse = key === backgroundInUse;
              return (
                <button
                  key={key}
                  type="button"
                  role="tab"
                  aria-selected={backgroundTab === key}
                  title={inUse ? t('settings.backgroundInUse') : undefined}
                  className={`relative -mb-px flex items-center gap-1.5 border-b-2 px-3 py-1.5 text-xs font-medium tracking-wide uppercase ${
                    // Only the song's title gives way to a narrow window.
                    key === 'song' ? 'min-w-0' : 'shrink-0'
                  } ${
                    backgroundTab === key
                      ? 'border-sky-500 text-slate-100'
                      : 'border-transparent text-slate-400 hover:text-slate-200'
                  }`}
                  onClick={() => setBackgroundTab(key)}
                >
                  {inUse && (
                    <span aria-hidden className="h-2 w-2 shrink-0 rounded-full bg-emerald-400" />
                  )}
                  <span className="min-w-0 truncate">
                    {key === 'workspace'
                      ? t('settings.backgroundWorkspace')
                      : key === 'bible'
                        ? t('settings.bibleBackground')
                        : t('settings.songBackground', {
                            title: onScreen?.title || t('songs.untitled'),
                          })}
                  </span>
                  {inUse && <span className="sr-only">{t('settings.backgroundInUse')}</span>}
                </button>
              );
            })}
          </div>
          {backgroundTab === 'bible' ? (
            <div role="tabpanel" className="space-y-3">
              {bibleBackground !== undefined && <BibleBackground value={bibleBackground} />}
            </div>
          ) : backgroundTab === 'song' && onScreen ? (
            <div role="tabpanel" className="space-y-3">
              <OnScreenSongBackground key={onScreen.id} song={onScreen} />
            </div>
          ) : (
            <div role="tabpanel" className="space-y-3">
              <BackgroundPicker
                color={profile.backgroundColor}
                assetId={profile.backgroundAssetId}
                onColor={(backgroundColor) => void session.updateOutputProfile({ backgroundColor })}
                onAsset={(backgroundAssetId) =>
                  void session.updateOutputProfile({ backgroundAssetId })
                }
                onRemove={setRemovingBackground}
              />
              <ImportBackgroundButton
                onImported={(backgroundAssetId) =>
                  void session.updateOutputProfile({ backgroundAssetId })
                }
              />
            </div>
          )}
        </Section>

        <Section title={t('settings.lyrics')}>
          <label className="flex items-center gap-3 text-sm">
            <span className="w-40">{t('settings.linesPerPiece')}</span>
            <select
              className="field w-24"
              value={settings.linesPerPiece}
              onChange={(e) =>
                void session.updatePresentationSettings({ linesPerPiece: Number(e.target.value) })
              }
            >
              {Array.from(
                { length: MAX_LINES_PER_PIECE - MIN_LINES_PER_PIECE + 1 },
                (_, i) => i + MIN_LINES_PER_PIECE,
              ).map((count) => (
                <option key={count} value={count}>
                  {count}
                </option>
              ))}
            </select>
          </label>
          {inheritance('linesPerPiece')}
          <label className="flex items-start gap-3 text-sm">
            <input
              type="checkbox"
              className="mt-1 h-4 w-4"
              checked={settings.wrapLongLines}
              onChange={(e) =>
                void session.updatePresentationSettings({ wrapLongLines: e.target.checked })
              }
            />
            <span>
              {t('settings.wrap')}
              <span className="block text-xs text-slate-400">{t('settings.wrapHint')}</span>
            </span>
          </label>
          {inheritance('wrapLongLines')}
        </Section>

        <Section title={t('settings.text')}>
          <h3 className="label">{t('settings.slideshow')}</h3>
          <label className="flex items-center gap-3 text-sm">
            <span className="w-40">{t('settings.font')}</span>
            <select
              className="field max-w-sm"
              value={profile.fontFamily ?? ''}
              onChange={(e) =>
                void session.updateOutputProfile({ fontFamily: e.target.value || null })
              }
            >
              {fontOptions(profile.fontFamily, church.slideshowFontFamily)}
            </select>
          </label>
          {missingCount > 0 && (
            <p className="notice border-amber-500 bg-amber-900/30 text-amber-100">
              {t('settings.fontMissing', { count: missingCount })}
            </p>
          )}
          <label className="flex items-center gap-3 text-sm">
            <span className="w-40">{t('settings.scale')}</span>
            <input
              type="range"
              className="max-w-sm flex-1"
              min={MIN_SCALE * 100}
              max={MAX_SCALE * 100}
              step={5}
              value={Math.round(profile.scale * 100)}
              onChange={(e) =>
                void session.updateOutputProfile({ scale: Number(e.target.value) / 100 })
              }
            />
            <span className="w-12 text-right tabular-nums">{Math.round(profile.scale * 100)}%</span>
          </label>
          <p className="text-xs text-slate-400">{t('settings.scaleHint')}</p>
          <label className="flex items-start gap-3 text-sm">
            <input
              type="checkbox"
              className="mt-1 h-4 w-4"
              checked={settings.bigText}
              onChange={(e) =>
                void session.updatePresentationSettings({ bigText: e.target.checked })
              }
            />
            <span>
              {t('settings.bigText')}
              <span className="block text-xs text-slate-400">{t('settings.bigTextHint')}</span>
            </span>
          </label>
          {inheritance('bigText')}
          <label className="flex items-start gap-3 text-sm">
            <input
              type="checkbox"
              className="mt-1 h-4 w-4"
              checked={profile.hideCursor}
              onChange={(e) => void session.updateOutputProfile({ hideCursor: e.target.checked })}
            />
            <span>
              {t('settings.hideCursor')}
              <span className="block text-xs text-slate-400">{t('settings.hideCursorHint')}</span>
            </span>
          </label>
          <div className="pt-2">
            <h3 className="label">{t('subtitle.title')}</h3>
            <p className="mt-0.5 text-xs text-slate-400">{t('subtitle.hint')}</p>
          </div>
          <label className="flex items-center gap-3 text-sm">
            <span className="w-40">{t('settings.font')}</span>
            <select
              className="field max-w-sm"
              value={subtitleProfile.fontFamily ?? ''}
              onChange={(e) =>
                void session.updateOutputProfile({ fontFamily: e.target.value || null }, 'subtitle')
              }
            >
              {fontOptions(subtitleProfile.fontFamily, church.subtitleFontFamily)}
            </select>
          </label>
          <label className="flex items-center gap-3 text-sm">
            <span className="w-40">{t('settings.scale')}</span>
            <input
              type="range"
              className="max-w-sm flex-1"
              min={MIN_SCALE * 100}
              max={MAX_SCALE * 100}
              step={5}
              value={Math.round(subtitleProfile.scale * 100)}
              onChange={(e) =>
                void session.updateOutputProfile(
                  { scale: Number(e.target.value) / 100 },
                  'subtitle',
                )
              }
            />
            <span className="w-12 text-right tabular-nums">
              {Math.round(subtitleProfile.scale * 100)}%
            </span>
          </label>
        </Section>

        <Section title={t('outputs.title')} hint={t('outputs.hint')}>
          <div>
            <h3 className="label">{t('outputs.local')}</h3>
            <p className="mt-0.5 text-xs text-slate-400">{t('outputs.localHint')}</p>
          </div>
          {overlay?.error ? (
            <p className="notice border-amber-500 bg-amber-900/30 text-amber-100">
              {t('subtitle.unavailable', { error: overlay.error })}
            </p>
          ) : (
            overlay && (
              <div className="space-y-2 text-sm">
                {[
                  { label: t('outputs.kind.subtitle'), url: overlay.url },
                  {
                    label: t('outputs.kind.slideshow'),
                    url: overlay.url.replace(/\/overlay\/subtitle$/, '/slideshow'),
                  },
                ].map((page) => (
                  <div key={page.url} className="flex items-center gap-2">
                    <span className="w-32 shrink-0">{page.label}</span>
                    <code className="min-w-0 truncate rounded bg-slate-900 px-2 py-1 text-xs select-all">
                      {page.url}
                    </code>
                    <button
                      className="btn btn-sm shrink-0 whitespace-nowrap"
                      onClick={() => {
                        void navigator.clipboard
                          .writeText(page.url)
                          .then(() => setCopied(page.url));
                        window.setTimeout(() => setCopied(null), 1500);
                      }}
                    >
                      {copied === page.url ? t('subtitle.copied') : t('subtitle.copy')}
                    </button>
                  </div>
                ))}
              </div>
            )
          )}

          <div className="pt-2">
            <h3 className="label">{t('outputs.links')}</h3>
            <p className="mt-0.5 text-xs text-slate-400">{t('outputs.linksHint')}</p>
          </div>
          <OutputLinks />
        </Section>

        <Section title={t('obs.title')} hint={t('obs.hint')}>
          <ObsSettings />
        </Section>

        <Section title={t('audio.title')} hint={t('audio.hint')}>
          <AudioSettings />
        </Section>

        <Section
          title={t('settings.meetingDays')}
          hint={t('settings.meetingDaysHint', { label: meetingDaysLabel(days) })}
        >
          <div className="flex flex-wrap gap-2">
            {[0, 1, 2, 3, 4, 5, 6].map((day) => (
              <label
                key={day}
                className={`btn relative cursor-pointer ${days.includes(day) ? 'btn-primary' : ''}`}
              >
                <input
                  type="checkbox"
                  className="sr-only"
                  checked={days.includes(day)}
                  onChange={() => toggleDay(day)}
                />
                {weekdayName(day, 'short')}
              </label>
            ))}
          </div>
        </Section>

        <Section title={t('workspaces.title')} hint={t('workspaces.hint')}>
          <WorkspaceList />
        </Section>

        <Section title={t('church.title')} hint={t('church.hint')}>
          <ChurchConnection />
        </Section>

        <Section title={t('keys.title')} hint={t('keys.hint')}>
          <div className="space-y-1.5">
            <div className="flex flex-wrap gap-2" role="radiogroup" aria-label={t('keys.layout')}>
              {(['horizontal', 'vertical'] as const).map((layout) => (
                <label
                  key={layout}
                  className={`btn relative cursor-pointer ${presentLayout === layout ? 'btn-primary' : ''}`}
                >
                  <input
                    type="radio"
                    name="presentLayout"
                    className="sr-only"
                    checked={presentLayout === layout}
                    onChange={() => {
                      deviceSettings.set({ presentLayout: layout });
                      setPresentLayout(layout);
                    }}
                  />
                  {t(layout === 'horizontal' ? 'keys.horizontal' : 'keys.vertical')}
                </label>
              ))}
            </div>
            <p className="text-xs text-slate-400">
              {t(presentLayout === 'horizontal' ? 'keys.horizontalHint' : 'keys.verticalHint')}
            </p>
          </div>
          <label className="flex items-start gap-3 text-sm">
            <input
              type="checkbox"
              className="mt-1 h-4 w-4"
              checked={swapArrows}
              onChange={(e) => {
                deviceSettings.set({ swapArrows: e.target.checked });
                setSwapArrows(e.target.checked);
              }}
            />
            <span>
              {t('keys.swap')}
              <span className="block text-xs text-slate-400">
                {t(swapArrows ? 'keys.swappedHint' : 'keys.defaultHint')}
              </span>
            </span>
          </label>
          {mismatch && (
            <p className="notice border-amber-500 bg-amber-900/40 text-amber-100">
              {t(
                mismatch === 'vertical-default'
                  ? 'keys.mismatchVertical'
                  : 'keys.mismatchHorizontal',
              )}
            </p>
          )}
        </Section>

        <Section title={t('viewer.title')} hint={t('viewer.hint')}>
          {/* Turning it off stays possible, as when the church connection was removed. */}
          <label
            className={`flex items-start gap-3 text-sm ${!joined && !viewerMode ? 'text-slate-500' : ''}`}
          >
            <input
              type="checkbox"
              className="mt-1 h-4 w-4"
              checked={viewerMode}
              disabled={!joined && !viewerMode}
              onChange={(e) => setViewerChange(e.target.checked)}
            />
            <span>{t('viewer.toggle')}</span>
          </label>
          {(viewerMode ? !session.following : !joined) && (
            <p className="text-xs text-slate-400">{t('viewer.notConnected')}</p>
          )}
        </Section>

        <Section title={t('devices.title')} hint={t('devices.hint')}>
          <ConnectedDevices />
        </Section>

        <Section title={t('settings.backup')} hint={t('settings.backupHint')}>
          <div className="flex gap-2">
            <button className="btn" onClick={() => void exportBackup()}>
              {t('settings.export')}
            </button>
            <button className="btn" onClick={() => void chooseRestore()}>
              {t('settings.restore')}
            </button>
          </div>
          {message && (
            <p
              className={`notice ${
                message.error
                  ? 'border-rose-600 bg-rose-900/30 text-rose-100'
                  : 'border-emerald-700 bg-emerald-900/30 text-emerald-200'
              }`}
            >
              {message.text}
            </p>
          )}
        </Section>
      </div>

      <aside ref={asideRef} className="w-64 shrink-0 space-y-4 overflow-auto">
        <section className="panel space-y-2 p-3">
          <h2 className="label">{t('present.preview')}</h2>
          <SlidePreview frame={sample} />
        </section>
        <section className="panel space-y-2 p-3">
          <h2 className="label">{t('subtitle.preview')}</h2>
          <SubtitlePreview
            frame={
              presenting
                ? status.subtitle
                : {
                    ...status.subtitle,
                    blank: false,
                    song: sample.song,
                    pieceId: sample.pieceId,
                  }
            }
          />
        </section>
        <section className="panel p-3">
          <h2 className="label">{t('output.title')}</h2>
          <OutputPanel />
        </section>
      </aside>

      {viewerChange !== null && (
        <ViewerModeDialog viewer={viewerChange} onCancel={() => setViewerChange(null)} />
      )}
      {removingBackground && (
        <ConfirmDialog
          title={t('settings.backgroundRemoveTitle', { name: removingBackground.originalName })}
          body={t('settings.backgroundRemoveBody')}
          confirmLabel={t('common.remove')}
          danger
          onCancel={() => setRemovingBackground(null)}
          onConfirm={() => {
            void removeBackground(removingBackground);
            setRemovingBackground(null);
          }}
        />
      )}
      {restoreFrom && (
        <ConfirmDialog
          title={t('settings.restoreTitle')}
          body={t('settings.restoreBody')}
          confirmLabel={t('settings.restoreConfirm')}
          danger
          onCancel={() => setRestoreFrom(null)}
          onConfirm={() => void restore(restoreFrom)}
        />
      )}
    </div>
  );
}
