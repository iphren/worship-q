import { invoke } from '@tauri-apps/api/core';
import { getCurrentWindow } from '@tauri-apps/api/window';
import { NewerDatabaseError } from '@worship-q/store';
import { useEffect, useMemo, useState } from 'react';
import { boot, type Booted } from './app/boot';
import {
  AppContext,
  useApp,
  useCloud,
  useRemoteHost,
  useSession,
  type AppServices,
  type Page,
} from './app/context';
import { FirewallWarning } from './components/FirewallWarning';
import { Icon, type IconName } from './components/Icon';
import { InstanceBanner } from './components/InstanceBanner';
import { LiveBanners } from './components/LiveBanners';
import { LiveRoleBadge } from './components/LiveRole';
import {
  RemoteControlDialog,
  RemoteEditsBanner,
  RemoteRequestsBanner,
} from './components/RemoteControl';
import { UpdateBanner } from './components/UpdateBanner';
import { VideoCleanupBanner } from './components/VideoCleanup';
import { WorkspaceButton, useWorkspaceName } from './components/WorkspaceSwitcher';
import { useMediaPaste } from './lib/mediaPaste';
import { formatDateWithYear, t, type MessageKey } from '@worship-q/i18n/desktop';
import { CalendarPage } from './pages/CalendarPage';
import { PresentPage } from './pages/PresentPage';
import { SettingsPage } from './pages/SettingsPage';
import { SongsPage } from './pages/SongsPage';

const PAGES: { page: Page; label: MessageKey; icon: IconName }[] = [
  { page: 'present', label: 'nav.present', icon: 'screen' },
  { page: 'calendar', label: 'nav.calendar', icon: 'calendar' },
  { page: 'songs', label: 'nav.songs', icon: 'songs' },
  { page: 'settings', label: 'nav.settings', icon: 'settings' },
];

// Started once per window, also when React mounts the app twice in development.
let booting: Promise<Booted> | undefined;

type BootState =
  | { status: 'loading' }
  | { status: 'ready'; booted: Booted }
  | { status: 'failed'; message: string; newer: boolean };

export function App() {
  const [state, setState] = useState<BootState>({ status: 'loading' });
  useEffect(() => {
    booting ??= boot();
    booting.then(
      (booted) => setState({ status: 'ready', booted }),
      (error) => {
        console.error(error);
        const newer = error instanceof NewerDatabaseError;
        setState({
          status: 'failed',
          message: newer ? t('app.newerData') : `${t('app.failed')} ${String(error)}`,
          newer,
        });
      },
    );
  }, []);

  if (state.status === 'loading') return <Centered>{t('app.loading')}</Centered>;
  if (state.status === 'failed') return <Centered website={state.newer}>{state.message}</Centered>;
  return <Shell booted={state.booted} />;
}

/** A message in place of the app; `website` adds where to get the latest version. */
function Centered(props: { children: string; website?: boolean }) {
  return (
    <div className="flex h-full flex-col items-center justify-center gap-4 p-8 text-center text-slate-400">
      <span>{props.children}</span>
      {props.website && (
        <button
          className="text-sky-400 underline underline-offset-4 hover:text-sky-300"
          title={t('app.websiteHint')}
          onClick={() => void invoke('open_website').catch((error) => console.error(error))}
        >
          worship-q.com
        </button>
      )}
    </div>
  );
}

function Shell({ booted }: { booted: Booted }) {
  // Something is always live once the app has opened, so it opens on presenting.
  const [page, setPage] = useState<Page>('present');
  const services = useMemo<AppServices>(
    () => ({
      session: booted.session,
      output: booted.output,
      cloud: booted.cloud,
      updates: booted.updates,
      navigate: setPage,
    }),
    [booted],
  );
  // Copied files' names are never typed in the main window, on any page (C2).
  useMediaPaste();

  return (
    <AppContext.Provider value={services}>
      <WindowTitle />
      <div className="flex h-full">
        <Sidebar page={page} />
        <div className="flex min-w-0 flex-1 flex-col">
          <InstanceBanner />
          <LiveBanners />
          {/* A viewer takes no connections from phones or other computers. */}
          {!booted.session.isViewer && <FirewallWarning banner />}
          <RemoteRequestsBanner />
          <RemoteEditsBanner />
          <UpdateBanner />
          <VideoCleanupBanner />
          <div className="min-h-0 flex-1">
            {page === 'songs' && <SongsPage />}
            {page === 'calendar' && <CalendarPage />}
            {page === 'present' && <PresentPage />}
            {page === 'settings' && <SettingsPage />}
          </div>
        </div>
      </div>
    </AppContext.Provider>
  );
}

/** Names the workspace and the run sheet being worked on in the window's title bar. */
function WindowTitle() {
  const { openDate } = useSession();
  const workspace = useWorkspaceName();
  const title = t('app.windowTitle', {
    workspace,
    // Only the title bar carries the year: "Sunday 1st Nov 2026".
    date: formatDateWithYear(openDate),
  });
  useEffect(() => {
    getCurrentWindow()
      .setTitle(title)
      .catch((error) => console.error(error));
  }, [title]);
  return null;
}

function Sidebar({ page }: { page: Page }) {
  const session = useSession();
  const { liveDate } = session;
  const cloud = useCloud();
  const host = useRemoteHost();
  const [remoteOpen, setRemoteOpen] = useState(false);
  const remoteActive = cloud.relay.kind === 'connected' && host.connected.length > 0;
  // A viewer only shows the presentation (D16): no library, no calendar, no phones.
  const pages = session.isViewer
    ? PAGES.filter((entry) => entry.page === 'present' || entry.page === 'settings')
    : PAGES;
  return (
    <nav className="flex w-14 shrink-0 flex-col items-center gap-1 border-r border-slate-700 bg-slate-950/60 py-3">
      {pages.map((entry) => (
        <NavButton
          key={entry.page}
          target={entry.page}
          label={t(entry.label)}
          current={page === entry.page}
          className={`rounded-md p-2 ${
            page === entry.page ? 'bg-sky-700 text-white' : 'text-slate-300 hover:bg-slate-800'
          }`}
        >
          <span className="relative block">
            <Icon name={entry.icon} />
            {entry.page === 'present' && liveDate && (
              <span
                className="absolute -top-1 -right-1 h-2 w-2 rounded-full bg-emerald-400"
                title={t('nav.liveNow')}
              />
            )}
          </span>
        </NavButton>
      ))}
      <span className="flex-1" />
      <WorkspaceButton />
      {!session.isViewer && (
        <button
          className={`relative flex h-11 w-11 items-center justify-center rounded-md ${
            remoteActive ? 'text-sky-300 hover:bg-slate-800' : 'text-slate-400 hover:bg-slate-800'
          }`}
          title={t('remote.title')}
          aria-label={t('remote.title')}
          onClick={(event) => {
            event.currentTarget.blur();
            setRemoteOpen(true);
          }}
        >
          <Icon name="phone" />
          {host.connected.length > 0 && (
            <span className="absolute -top-0.5 -right-0.5 rounded-full bg-sky-600 px-1 text-[10px] leading-4 font-semibold text-white">
              {host.connected.length}
            </span>
          )}
        </button>
      )}
      {remoteOpen && <RemoteControlDialog onClose={() => setRemoteOpen(false)} />}
      <LiveRoleBadge />
    </nav>
  );
}

function NavButton(props: {
  target: Page;
  label: string;
  current?: boolean;
  className: string;
  children: React.ReactNode;
}) {
  const { navigate } = useApp();
  return (
    <button
      className={props.className}
      title={props.label}
      aria-label={props.label}
      aria-current={props.current ? 'page' : undefined}
      onClick={(event) => {
        // Leave the keyboard free for the presentation shortcuts.
        event.currentTarget.blur();
        navigate(props.target);
      }}
    >
      {props.children}
    </button>
  );
}
