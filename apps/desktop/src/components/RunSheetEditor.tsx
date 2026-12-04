import {
  formatReference,
  songSearchReference,
  typedWebsiteUrl,
  type IsoDate,
  type Reference,
  type RunSheetItem,
  type Song,
} from '@worship-q/protocol';
import { useEffect, useMemo, useRef, useState, type PointerEvent, type ReactNode } from 'react';
import { useApp, useCloud, useQuery, useSession } from '../app/context';
import { useWebsiteTitle, websiteFor, websiteTitle } from '../app/websiteTitle';
import { t } from '@worship-q/i18n/desktop';
import { useShowAddedAtEnd } from '../lib/addedAtEnd';
import { useEdgeScroll } from '../lib/edgeScroll';
import { scrollAlong, scroller, scrollToNearest, span } from '../lib/presentLayout';
import { dropIndex, inside, useFileDrop, type Point } from '../lib/fileDrop';
import { native } from '../platform/native';
import { BibleWindow } from './BibleWindow';
import { ItemEditDialog, NewSongDialog } from './ItemEditDialog';
import { PassageWarnings } from './PassageWarnings';
import { canReplace, downloadOriginal, originalNotKept, uploadNewVersion } from './MediaActions';
import { Menu, type MenuItem } from './Menu';
import { itemActions, mergeRows } from './runSheetRows';
import {
  chooseMediaFiles,
  refusedMessage,
  UploadBar,
  useMediaBlocked,
  useUploads,
} from './UploadProgress';
import { KindBadge } from './DeckBadge';
import { VideoCopyState } from './VideoStatus';
import { useScrollMemory } from '../lib/scrollMemory';
import { useSearchShortcut } from '../lib/searchShortcut';
import { Icon } from './Icon';
import { usePastedFiles } from './MediaPaste';
import { SongPeek } from './SongPeek';
import { DeckBadge } from './DeckBadge';

type Drag = { id: string; from: number; to: number; dy: number; step: number };

/**
 * Scrolls the run sheet just far enough to show an item's row, if it is out of view. Only the
 * list moves, never the panels around it.
 */
function scrollRowIntoView(list: HTMLElement | null, itemId: string | null | undefined) {
  const row = itemId && list?.querySelector(`li[data-item-id="${CSS.escape(itemId)}"]`);
  if (!list || !row) return;
  const to = scrollToNearest(scroller(list, 'y'), span(row, 'y'));
  if (Math.abs(to - list.scrollTop) >= 1) scrollAlong(list, 'y', to);
}

function reorder<T>(list: readonly T[], from: number, to: number): T[] {
  const next = [...list];
  next.splice(to, 0, ...next.splice(from, 1));
  return next;
}

/** The songs planned for a date. Editable only when the session has the date open. */
export function RunSheetEditor(props: {
  date: IsoDate;
  activeItemId?: string | null;
  /** The item moved to without presenting it, which the slide keys now act on. */
  keyedItemId?: string | null;
  /** Makes the rows clickable; the grip and the row's buttons keep their own actions. */
  onSelectItem?: (itemId: string) => void;
  /** On the Present tab, for the live run sheet. */
  live?: boolean;
  /** Kept at the bottom, under the song search. */
  footer?: ReactNode;
  /**
   * Shown under the song search while nothing is typed in it, where the results would go, or
   * straight under the items when there is no search.
   */
  preview?: ReactNode;
  /** Shows the song search for its `/` shortcut when it is on a tab that is not shown. */
  onRevealSearch?: () => void;
  /** Shows the items only: no search, no moving, no item menu (viewer mode). */
  readOnly?: boolean;
}) {
  const { onSelectItem } = props;
  const session = useSession();
  const { date } = props;
  const editable = !props.readOnly && session.canEdit(date);
  const [search, setSearch] = useState('');
  const searchRef = useRef<HTMLInputElement>(null);
  useSearchShortcut(searchRef, props.onRevealSearch);
  // Songs are listed only once searched for, leaving the room to the run sheet.
  const idle = search.trim() === '';
  const view = useQuery(() => session.viewDate(date), [date]);
  const songs = useQuery(
    () =>
      editable && !idle
        ? session.store.listSongs(session.workspace.id, search)
        : Promise.resolve([]),
    [search, editable, idle],
  );
  // The pinned items, a click away under the pin button whatever is searched.
  const pinnedSongs = useQuery(
    () => (editable ? session.store.pinnedSongs(session.workspace.id) : Promise.resolve([])),
    [editable],
  );
  const saved = view?.date === date ? view.entries : [];
  // A dropped item shows in its new place straight away, until the reloaded view replaces it.
  const [moved, setMoved] = useState<{ view: typeof view; ids: string[] } | null>(null);
  const entries =
    moved && moved.view === view && moved.ids.length === saved.length
      ? moved.ids.flatMap((id) => saved.find((entry) => entry.item.id === id) ?? [])
      : saved;
  const [drag, setDrag] = useState<Drag | null>(null);
  const listRef = useRef<HTMLOListElement>(null);
  const songsRef = useRef<HTMLUListElement>(null);
  const mode = props.live ? 'live' : 'plan';
  useScrollMemory(listRef, `runSheet:${mode}:${date}`);
  useScrollMemory(songsRef, `runSheet.songs:${mode}:${search}`);
  // Read, not watched: finishing a drag leaves the list where the row was dropped.
  const dragging = useRef(false);
  dragging.current = drag !== null;
  // On the Present tab the list keeps in view the item the keys have moved to and the presented
  // one, whether this computer or a phone moved it: each time either changes, the list scrolls
  // just far enough to show it. Rows already in view stay where they are.
  const rowShown = (id: string | null | undefined) =>
    !!id && entries.some((entry) => entry.item.id === id);
  const keyedShown = rowShown(props.keyedItemId);
  const activeShown = rowShown(props.activeItemId);
  useEffect(() => {
    if (props.live && !dragging.current) scrollRowIntoView(listRef.current, props.keyedItemId);
  }, [props.live, props.keyedItemId, keyedShown]);
  useEffect(() => {
    if (props.live && !dragging.current) scrollRowIntoView(listRef.current, props.activeItemId);
  }, [props.live, props.activeItemId, activeShown]);
  // After the two above, so an item added at the end and presented at once is shown whole.
  useShowAddedAtEnd(
    listRef,
    view?.date === date ? view : undefined,
    dragging,
    `${props.keyedItemId ?? ''} ${props.activeItemId ?? ''}`,
  );
  const grab = useRef<{
    y: number;
    scroll: number;
    rows: { top: number; bottom: number }[];
  } | null>(null);

  // A long run sheet scrolls while a row is held near its top or bottom edge.
  const dragEdgeScroll = useEdgeScroll(listRef, dragTo);

  function startDrag(event: PointerEvent<HTMLElement>, id: string, index: number) {
    const list = listRef.current;
    if (event.button !== 0 || !list) return;
    event.preventDefault();
    event.currentTarget.setPointerCapture(event.pointerId);
    const rows = [...list.querySelectorAll('li[data-item]')].map((row) => {
      const { top, bottom } = row.getBoundingClientRect();
      return { top, bottom };
    });
    const row = rows[index];
    if (!row) return;
    const gap = rows.length > 1 ? rows[1]!.top - rows[0]!.bottom : 0;
    grab.current = { y: event.clientY, scroll: list.scrollTop, rows };
    setDrag({ id, from: index, to: index, dy: 0, step: row.bottom - row.top + gap });
  }

  function moveDrag(event: PointerEvent<HTMLElement>) {
    const point = { x: event.clientX, y: event.clientY };
    dragEdgeScroll(drag ? point : null);
    dragTo(point);
  }

  function dragTo(point: Point) {
    const start = grab.current;
    const list = listRef.current;
    if (!drag || !start || !list) return;
    const dy = point.y - start.y + list.scrollTop - start.scroll;
    const top = start.rows[drag.from]!.top + dy;
    const bottom = start.rows[drag.from]!.bottom + dy;
    let to = drag.from;
    start.rows.forEach((row, index) => {
      const middle = (row.top + row.bottom) / 2;
      if (index < drag.from && top < middle) to--;
      if (index > drag.from && bottom > middle) to++;
    });
    setDrag({ ...drag, to, dy });
  }

  function endDrag(drop: boolean) {
    dragEdgeScroll(null);
    grab.current = null;
    setDrag(null);
    if (!drop || !drag || drag.to === drag.from) return;
    const ids = reorder(entries, drag.from, drag.to).map((entry) => entry.item.id);
    setMoved({ view, ids });
    void session.moveItem(drag.id, drag.to).catch((error: unknown) => {
      setMoved(null);
      throw error;
    });
  }

  /** How far a row is shifted while an item is dragged past it. */
  function offset(index: number): number {
    if (!drag) return 0;
    if (index === drag.from) return drag.dy;
    const { step } = drag;
    if (index >= drag.to && index < drag.from) return step;
    if (index <= drag.to && index > drag.from) return -step;
    return 0;
  }
  // The item just removed, which can be put back for a few seconds.
  const [removed, setRemoved] = useState<Removed | null>(null);
  useEffect(() => {
    if (!removed) return;
    const timer = window.setTimeout(() => setRemoved(null), UNDO_MS);
    return () => window.clearTimeout(timer);
  }, [removed]);

  function remove(itemId: string) {
    const index = entries.findIndex((entry) => entry.item.id === itemId);
    const entry = entries[index];
    if (!entry) return;
    setRemoved({
      item: entry.item,
      afterItemId: index === 0 ? null : (entries[index - 1]?.item.id ?? null),
      title: entry.song.title || t('songs.untitled'),
    });
    void session.removeItem(itemId);
  }

  function undoRemove() {
    if (!removed) return;
    setRemoved(null);
    void session.restoreItem(removed.item, removed.afterItemId);
  }

  // ── Media (media uploads plan, U16, U17, U26, U27) ──
  const { cloud } = useApp();
  const status = useCloud();
  const connected = !!status.state?.deviceToken && !!status.state.joinedAt;
  // The Bible needs a server that offers it (B17): the church's, or without one the public
  // server, joined when the window first asks (public server P2). The button says why not.
  const bibleUnavailable =
    !connected && cloud.usesPublicServer
      ? status.server && !status.server.bible
        ? t('bible.publicNotOffered')
        : null
      : !connected
        ? t('bible.needsChurch')
        : status.server?.bible
          ? null
          : t('bible.notOfferedAny');
  const [bible, setBible] = useState<{ initial: Reference | null } | null>(null);
  // A reference typed into the song search, found on this computer alone (B9).
  const searchReference = useMemo(() => songSearchReference(search), [search]);
  // A web address typed into the song search, added as a website in one click. Its title is
  // read from the site while the button shows, ready for the click.
  const searchWebsite = useMemo(() => typedWebsiteUrl(search), [search]);
  useWebsiteTitle(searchWebsite);
  const [addingWebsite, setAddingWebsite] = useState(false);

  async function addWebsite(url: string) {
    if (addingWebsite) return;
    setAddingWebsite(true);
    try {
      // A website already in the library is added again rather than made twice.
      const library = await session.store.listSongs(session.workspace.id);
      const song =
        library.find((song) => song.website?.url === url) ??
        (await session.createSong({
          title: (await websiteTitle(url)) || new URL(url).hostname,
          website: await websiteFor(url),
        }));
      await session.addSong(date, song.id);
      setSearch('');
    } finally {
      setAddingWebsite(false);
    }
  }
  const blocked = useMediaBlocked();
  const uploads = useUploads();
  const aimed = uploads.filter(
    (upload) => upload.target.kind === 'runSheet' && upload.target.date === date,
  );
  const rows = mergeRows(
    entries,
    aimed.filter((upload) => upload.stage.kind !== 'done'),
  );
  const notes = aimed.filter((upload) => upload.stage.kind === 'done' && upload.stage.note);
  // Media just added here is scrolled into view, so an upload landing below the visible part
  // of a long run sheet does not look as though nothing happened. Uploads already under way
  // when the run sheet opens are left where they are.
  const seenUploads = useRef<Set<string> | null>(null);
  const uploadKey = rows.flatMap((row) => (row.kind === 'upload' ? [row.upload.id] : [])).join();
  useEffect(() => {
    const ids = uploadKey ? uploadKey.split(',') : [];
    const seen = seenUploads.current;
    seenUploads.current = new Set(ids);
    const fresh = seen ? ids.filter((id) => !seen.has(id)) : [];
    const last = fresh.at(-1);
    if (!last) return;
    listRef.current
      ?.querySelector(`li[data-upload="${CSS.escape(last)}"]`)
      ?.scrollIntoView({ block: 'nearest', behavior: 'smooth' });
  }, [uploadKey]);
  // A ready upload becomes the ordinary item: its row is no longer needed.
  useEffect(() => {
    for (const upload of aimed) {
      if (upload.stage.kind === 'done' && !upload.stage.note) cloud.uploads.dismiss(upload.id);
    }
  }, [aimed, cloud]);
  const localVideos = useQuery(
    () =>
      native
        .listVideos()
        .then((files) => new Set(files))
        .catch(() => new Set<string>()),
    [uploads.length],
  );
  const [message, setMessage] = useState<string | null>(null);
  // Copied files pasted anywhere on the page go to the end of this run sheet (C1, C2).
  const pasteDialog = usePastedFiles({
    destination: { kind: 'runSheet', date },
    canAdd: editable,
    onMessage: setMessage,
  });
  const [editingSong, setEditingSong] = useState<Song | null>(null);
  const [writingSong, setWritingSong] = useState(false);
  const rootRef = useRef<HTMLDivElement>(null);
  const [dropAt, setDropAt] = useState<number | null>(null);

  const itemRects = () =>
    [...(listRef.current?.querySelectorAll('li[data-item]') ?? [])].map((row) => {
      const { top, bottom } = row.getBoundingClientRect();
      return { top, bottom };
    });
  const showDropAt = (point: Point) => setDropAt(dropIndex(itemRects(), point.y));
  // A long run sheet scrolls while files are held near its top or bottom edge.
  const edgeScroll = useEdgeScroll(listRef, showDropAt);
  useFileDrop(
    {
      over: (point) => {
        const over = point && inside(rootRef.current, point) ? point : null;
        edgeScroll(over);
        if (over) showDropAt(over);
        else setDropAt(null);
      },
      drop: (paths, point) => {
        if (!inside(rootRef.current, point)) return;
        const index = dropIndex(itemRects(), point.y);
        const afterItemId = index === 0 ? null : (entries[index - 1]?.item.id ?? undefined);
        void addMedia(paths, afterItemId);
      },
    },
    editable,
  );

  async function addMedia(paths: string[], afterItemId?: string | null) {
    if (paths.length === 0) return;
    if (blocked) return setMessage(blocked);
    setMessage(
      refusedMessage(await cloud.addMedia(paths, { kind: 'runSheet', date, afterItemId })),
    );
  }

  // The items whose slides or PDF are being converted again (U4).
  const [reconverting, setReconverting] = useState<ReadonlySet<string>>(new Set());

  async function reconvert(song: Song) {
    setMessage(null);
    setReconverting((ids) => new Set(ids).add(song.id));
    try {
      await cloud.reconvert(song);
    } catch (error) {
      const code = error instanceof Error ? error.message : String(error);
      setMessage(
        code === 'no-original' ? t('media.notKept') : t('media.reconvertFailed', { message: code }),
      );
    } finally {
      setReconverting((ids) => {
        const next = new Set(ids);
        next.delete(song.id);
        return next;
      });
    }
  }

  function menuItems(song: Song, itemId: string): MenuItem[] {
    const labels = {
      edit: `${t('runSheet.edit')}…`,
      autoplay: t('media.autoplay'),
      download: t('media.downloadOriginal'),
      // A video without a church server is replaced from a file here, never uploaded.
      replace: `${t(song.video && !connected ? 'media.useNewVersion' : 'media.uploadNewVersion')}…`,
      reconvert: t('media.reconvert'),
      remove: t('common.remove'),
    };
    return itemActions(song, {
      editable,
      connected,
      churchless: !connected && !session.isViewer,
      localVideo: !!song.video && !!localVideos?.has(song.video.file),
      canReplace: canReplace(session, song),
      notKept: originalNotKept(song.id),
      reconverting: reconverting.has(song.id),
      messages: {
        needsServer: t('media.needsServer'),
        notKept: t('media.notKept'),
        reconverting: t('media.processing'),
      },
    }).map(({ action, disabled, checked }) => ({
      key: action,
      label: labels[action],
      disabled,
      checked,
      danger: action === 'remove',
      separated: action === 'remove',
      onSelect: () => {
        if (action === 'edit') setEditingSong(song);
        else if (action === 'remove') remove(itemId);
        else if (action === 'autoplay') {
          // Autoplay is part of the video's record (U23).
          if (song.video) {
            void session.saveSong(song.id, {
              video: { ...song.video, autoplay: song.video.autoplay !== true },
            });
          }
        } else if (action === 'reconvert') void reconvert(song);
        else if (action === 'download') {
          void downloadOriginal(cloud, song).then(setMessage);
        } else void uploadNewVersion(cloud, song).then(setMessage);
      },
    }));
  }

  return (
    <div ref={rootRef} className="flex min-h-0 flex-1 flex-col gap-3">
      {(message || notes.length > 0 || removed) && (
        <div className="space-y-1">
          {removed && (
            <p
              className="flex items-center gap-2 rounded-md bg-slate-700/70 px-2 py-1 text-xs text-slate-100 ring-1 ring-slate-500/60"
              role="status"
            >
              <span className="min-w-0 flex-1 truncate">
                {t('runSheet.removed', { title: removed.title })}
              </span>
              <button
                type="button"
                className="btn btn-sm border-slate-500 bg-slate-600 hover:bg-slate-500"
                onClick={undoRemove}
              >
                {t('common.undo')}
              </button>
              <button
                type="button"
                className="text-slate-400 hover:text-slate-100"
                aria-label={t('media.dismiss')}
                onClick={() => setRemoved(null)}
              >
                ✕
              </button>
            </p>
          )}
          {message && <Note text={message} onDismiss={() => setMessage(null)} />}
          {pasteDialog}
          {notes.map((upload) => (
            <Note
              key={upload.id}
              text={`${upload.name}: ${(upload.stage as { note: string }).note}`}
              onDismiss={() => cloud.uploads.dismiss(upload.id)}
            />
          ))}
        </div>
      )}
      <ol ref={listRef} className="min-h-0 shrink space-y-1 overflow-auto">
        {view && entries.length === 0 && rows.length === 0 && (
          <li className="px-1 py-2 text-sm text-slate-500">
            {editable ? t('runSheet.empty') : t('calendar.nothingPlanned')}
          </li>
        )}
        {rows.map((row) => {
          if (row.kind === 'upload') {
            const { upload } = row;
            return (
              <li
                key={upload.id}
                data-upload={upload.id}
                className="rounded-md border border-dashed border-slate-600 bg-slate-900/40 px-2 py-1.5 text-sm"
              >
                <span className="mb-1 flex min-w-0 items-center">
                  <span className="w-5 shrink-0" />
                  <KindBadge kind={upload.kind} />
                  <span className="truncate text-slate-300">{upload.name}</span>
                </span>
                <UploadBar upload={upload} compact={upload.stage.kind === 'uploading'} />
              </li>
            );
          }
          const { entry, index } = row;
          const versions = uploads.filter(
            (upload) =>
              upload.target.kind === 'newVersion' &&
              upload.target.songId === entry.song.id &&
              upload.stage.kind !== 'done',
          );
          const actions = props.readOnly ? [] : menuItems(entry.song, entry.item.id);
          return (
            <DropLine key={entry.item.id} show={dropAt === index}>
              <li
                data-item
                data-item-id={entry.item.id}
                className={`flex items-center gap-2 rounded-md px-2 py-1.5 text-sm ${
                  entry.item.id === drag?.id
                    ? 'relative z-10 bg-slate-700 shadow-lg ring-1 ring-sky-500'
                    : entry.item.id === props.activeItemId
                      ? 'bg-sky-900/60'
                      : 'bg-slate-900/60'
                } ${entry.item.id === props.keyedItemId && !drag ? 'ring-2 ring-indigo-400 ring-inset' : ''} ${drag && entry.item.id !== drag.id ? 'transition-transform duration-150' : ''} ${
                  onSelectItem && !drag
                    ? 'cursor-pointer transition hover:bg-slate-700/70 active:scale-[0.98] active:bg-sky-800/70'
                    : ''
                }`}
                style={drag ? { transform: `translateY(${offset(index)}px)` } : undefined}
                onClick={(event) => {
                  if ((event.target as Element).closest('button, [data-grip]')) return;
                  onSelectItem?.(entry.item.id);
                }}
              >
                {editable && (
                  <span
                    data-grip
                    className={`-mx-1 shrink-0 touch-none rounded px-0.5 py-1 text-slate-500 select-none hover:text-slate-200 ${
                      drag ? 'cursor-grabbing' : 'cursor-grab'
                    }`}
                    title={t('runSheet.drag')}
                    onPointerDown={(event) => startDrag(event, entry.item.id, index)}
                    onPointerMove={moveDrag}
                    onPointerUp={() => endDrag(true)}
                    onPointerCancel={() => endDrag(false)}
                  >
                    <Icon name="grip" className="h-4 w-4" />
                  </span>
                )}
                <span className="w-5 shrink-0 text-right text-xs text-slate-500">{index + 1}</span>
                <span className="min-w-0 flex-1">
                  <span className="block truncate">
                    <DeckBadge song={entry.song} />
                    {entry.song.title || t('songs.untitled')}
                  </span>
                  {entry.song.removedAt && (
                    <span className="text-xs text-amber-400">{t('songs.removedBadge')}</span>
                  )}
                  {entry.song.video && <VideoCopyState file={entry.song.video.file} />}
                  <PassageWarnings song={entry.song} />
                  {versions.map((upload) => (
                    <span key={upload.id} className="mt-1 block">
                      <UploadBar upload={upload} compact={upload.stage.kind === 'uploading'} />
                    </span>
                  ))}
                </span>
                {editable && (
                  <span className="flex shrink-0">
                    <button
                      className="btn btn-ghost btn-sm"
                      title={t('runSheet.moveUp')}
                      disabled={index === 0}
                      onClick={() => void session.moveItem(entry.item.id, index - 1)}
                    >
                      ↑
                    </button>
                    <button
                      className="btn btn-ghost btn-sm"
                      title={t('runSheet.moveDown')}
                      disabled={index === entries.length - 1}
                      onClick={() => void session.moveItem(entry.item.id, index + 1)}
                    >
                      ↓
                    </button>
                  </span>
                )}
                {actions.length > 0 && <Menu label={t('runSheet.itemMenu')} items={actions} />}
              </li>
            </DropLine>
          );
        })}
        {dropAt !== null && dropAt >= entries.length && <DropMark />}
      </ol>
      {!editable && props.preview && <div className="mt-1.5">{props.preview}</div>}
      {editable && (
        <div className={`flex flex-col gap-1.5 ${idle ? '' : 'min-h-40 flex-1'}`}>
          {/* The search and the add buttons are one box: the search over a row of buttons. */}
          <div className="rounded-md border border-slate-600 bg-slate-800 has-[input:focus]:border-sky-500">
            <div className="flex items-center">
              <input
                ref={searchRef}
                className="min-w-0 flex-1 rounded-t-[5px] bg-transparent px-3 py-1.5 text-sm text-slate-100 placeholder:text-slate-500 focus:outline-none"
                type="search"
                autoCorrect="off"
                autoCapitalize="off"
                autoComplete="off"
                spellCheck={false}
                placeholder={t('runSheet.addSong')}
                title={t('common.searchShortcut')}
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                onKeyDown={(e) => {
                  // Enter does what the flashing button beside the search would.
                  if (e.key !== 'Enter' || e.nativeEvent.isComposing) return;
                  if (searchWebsite) void addWebsite(searchWebsite);
                  else if (searchReference && !bibleUnavailable) {
                    setBible({ initial: searchReference });
                  }
                }}
              />
              {searchWebsite && (
                <button
                  type="button"
                  className="appear-flash mr-2 shrink-0 rounded-sm text-fuchsia-400 hover:text-fuchsia-200 disabled:cursor-not-allowed disabled:opacity-40"
                  disabled={addingWebsite}
                  title={t('runSheet.addWebsite', { address: searchWebsite })}
                  aria-label={t('runSheet.addWebsite', { address: searchWebsite })}
                  onClick={() => void addWebsite(searchWebsite)}
                >
                  <Icon name="website" className="h-4 w-4" />
                </button>
              )}
            </div>
            <div className="flex divide-x divide-slate-600 border-t border-slate-600">
              <button
                type="button"
                className={`${toolButton} flex-1 rounded-bl-[5px]`}
                onClick={() => setWritingSong(true)}
              >
                <Icon name="add" className="h-4 w-4" />
                {t('songs.new')}
              </button>
              {/* With a reference typed, the button opens on it, its icon turning the Bible's
                teal while one is found. */}
              <button
                type="button"
                className={toolButton}
                disabled={!!bibleUnavailable}
                title={
                  bibleUnavailable ??
                  (searchReference
                    ? t('bible.reference', { reference: formatReference(searchReference) })
                    : t('bible.open'))
                }
                aria-label={t('bible.open')}
                onClick={() => setBible({ initial: searchReference })}
              >
                <Icon
                  name="bible"
                  className={`h-4 w-4 transition-colors ${searchReference && !bibleUnavailable ? 'text-teal-300' : ''}`}
                />
              </button>
              <button
                type="button"
                className={toolButton}
                disabled={!!blocked}
                title={blocked ?? t('media.addTitle')}
                aria-label={t('media.addTitle')}
                onClick={() => void chooseMediaFiles().then((paths) => addMedia(paths))}
              >
                <Icon name="addMedia" className="h-4 w-4" />
              </button>
              <Menu
                label={t(pinnedSongs?.length ? 'runSheet.addPinned' : 'runSheet.nothingPinned')}
                disabled={!pinnedSongs?.length}
                className="flex"
                buttonClassName={`${toolButton} rounded-br-[5px]`}
                trigger={<Icon name="pin" className="h-4 w-4" />}
                items={(pinnedSongs ?? []).map((song) => ({
                  key: song.id,
                  label: song.title || t('songs.untitled'),
                  badge: <DeckBadge song={song} />,
                  onSelect: () => void session.addSong(date, song.id),
                }))}
              />
            </div>
          </div>
          {idle && props.preview}
          {!idle && (
            <ul ref={songsRef} className="min-h-0 flex-1 space-y-1.5 overflow-auto">
              {searchReference && (
                <li>
                  <button
                    type="button"
                    className="flex w-full items-center gap-2 rounded-md px-2 py-1.5 text-left text-sm text-teal-200 hover:bg-slate-700/50 disabled:opacity-50"
                    disabled={!!bibleUnavailable}
                    title={bibleUnavailable ?? undefined}
                    onClick={() => setBible({ initial: searchReference })}
                  >
                    <Icon name="bible" className="h-4 w-4" />
                    {t('bible.reference', { reference: formatReference(searchReference) })}
                  </button>
                </li>
              )}
              {songs?.length === 0 && !searchReference && !searchWebsite && (
                <li className="px-1 py-2 text-sm text-slate-500">{t('runSheet.noSongs')}</li>
              )}
              {songs?.map((song) => (
                <li key={song.id}>
                  <SongPeek song={song}>
                    <div
                      className="flex w-full cursor-default items-stretch gap-2 rounded-md pr-2 text-sm hover:bg-slate-700/50"
                      onDoubleClick={(event) => {
                        // A double click on the button has already added the song twice.
                        if ((event.target as Element).closest('button')) return;
                        void session.addSong(date, song.id);
                      }}
                    >
                      <button
                        className="btn shrink-0 px-2 py-0"
                        title={t('runSheet.addHint')}
                        aria-label={t('runSheet.add')}
                        onClick={() => void session.addSong(date, song.id)}
                      >
                        <Icon name="add" className="h-4 w-4" />
                      </button>
                      <span className="truncate py-1.5">
                        <DeckBadge song={song} />
                        {song.title || t('songs.untitled')}
                      </span>
                    </div>
                  </SongPeek>
                </li>
              ))}
            </ul>
          )}
        </div>
      )}
      {props.footer && <div className="mt-auto">{props.footer}</div>}
      {editingSong && <ItemEditDialog song={editingSong} onClose={() => setEditingSong(null)} />}
      {writingSong && (
        <NewSongDialog
          onSaved={(song) => {
            setWritingSong(false);
            void session.addSong(date, song.id);
          }}
          onClose={() => setWritingSong(false)}
        />
      )}
      {bible && (
        <BibleWindow
          mode={{
            kind: 'add',
            date,
            // Present ▶ is on the Present tab only, for the live run sheet (B6).
            present: props.live === true && date === session.liveDate,
          }}
          initial={bible.initial}
          onClose={() => {
            // Opened from a reference typed into the song search: that search is done with.
            if (bible.initial) setSearch('');
            setBible(null);
          }}
        />
      )}
    </div>
  );
}

/** How long a removed item can be put back. */
const UNDO_MS = 8000;

/** A button in the row under the song search, borderless: the box around them both is the edge. */
const toolButton =
  'inline-flex items-center justify-center gap-1 px-3 py-1 text-xs font-medium bg-slate-700 text-slate-100 hover:bg-slate-600 disabled:cursor-not-allowed disabled:opacity-40 disabled:hover:bg-slate-700';

/** A removed item, with what is needed to put it back where it was. */
interface Removed {
  item: RunSheetItem;
  /** The item it followed, null when it was first. */
  afterItemId: string | null;
  title: string;
}

/** Where dropped files will land: a line above the row it wraps. */
function DropLine(props: { show: boolean; children: ReactNode }) {
  return (
    <>
      {props.show && <DropMark />}
      {props.children}
    </>
  );
}

function DropMark() {
  return <li aria-hidden className="h-0.5 rounded-full bg-sky-400" />;
}

/** A short message over the run sheet, with a button to close it. */
function Note(props: { text: string; onDismiss(): void }) {
  return (
    <p
      className="flex items-start gap-1 rounded-md bg-slate-900/60 px-2 py-1 text-xs text-amber-200"
      role="status"
    >
      <span className="flex-1">{props.text}</span>
      <button
        type="button"
        className="text-slate-400 hover:text-slate-100"
        aria-label={t('media.dismiss')}
        onClick={props.onDismiss}
      >
        ✕
      </button>
    </p>
  );
}
