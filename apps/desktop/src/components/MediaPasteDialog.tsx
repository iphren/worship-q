/**
 * The check dialog for pasted files (media paste plan, M1.4; decisions C3–C6). It shows what
 * would be added, where, and why any file cannot be, before anything is queued. Cancel has
 * the focus when it opens, even with **Add** disabled, because Space and Enter are Live's
 * keys: pressing either out of habit closes the dialog and adds nothing. A pasted image is
 * shown with a name that can be changed before adding (M2.3, C9).
 */
import { formatDate, t, tp } from '@worship-q/i18n/desktop';
import type { IsoDate } from '@worship-q/protocol';
import { useEffect, useMemo, useState } from 'react';
import {
  addable,
  addOnce,
  addPasted,
  namedReview,
  type AddDeps,
  type Pasted,
  type Review,
  type ReviewFile,
} from '../app/mediaReview';
import { native, type SavedImage } from '../platform/native';
import { Dialog } from './Dialog';
import { Icon } from './Icon';
import { diskSize } from './VideoCleanup';

/** Where pasted files go: the end of a run sheet, or the library only (C1). */
export type PasteDestination = { kind: 'library' } | { kind: 'runSheet'; date: IsoDate };

export type { Pasted };

export type PasteDialogState =
  /** A pasted image is still being read and saved (M2.3). */
  | { kind: 'reading' }
  | { kind: 'checking' }
  | {
      kind: 'ready';
      review: Review;
      /** Add is being made: the files and destination are checked again. */
      adding?: boolean;
      /** Why the last Add queued nothing. */
      note?: string;
      /** The destination can no longer take files, so Add stays disabled. */
      refused?: boolean;
    }
  | { kind: 'failed'; message: string };

export interface PasteDialogView {
  title: string;
  /** Files listed, greyed ones included, in the order they would be added. */
  files: ReviewFile[];
  /** A line under the list: files that could not be read, or nothing to add. */
  notes: string[];
  addLabel: string;
  canAdd: boolean;
}

/**
 * What the dialog shows in each state, apart from the layout. For an image, `typedName` is
 * the name in its field: Add needs one that can be used.
 */
export function pasteDialogView(
  destination: PasteDestination,
  state: PasteDialogState,
  typedName = '',
): PasteDialogView {
  const title =
    destination.kind === 'library'
      ? t('paste.titleLibrary')
      : t('paste.titleRunSheet', { date: formatDate(destination.date) });
  if (state.kind === 'reading') {
    return {
      title,
      files: [],
      notes: [t('paste.readingImage')],
      addLabel: t('paste.addImage'),
      canAdd: false,
    };
  }
  if (state.kind !== 'ready') {
    return {
      title,
      files: [],
      notes: [state.kind === 'checking' ? t('paste.checking') : state.message],
      addLabel: t('paste.addNone'),
      canAdd: false,
    };
  }
  const { review } = state;
  const count = addable(review).length;
  const notes: string[] = state.note ? [state.note] : [];
  if (review.image) {
    const named = namedReview(review, typedName) !== null;
    if (!named) notes.push(t('paste.imageNameEmpty'));
    return {
      title,
      files: review.files,
      notes,
      addLabel: t('paste.addImage'),
      canAdd: count > 0 && named && !state.adding && !state.refused,
    };
  }
  if (review.unreadable > 0) notes.push(tp('paste.unreadable', review.unreadable));
  if (count === 0) notes.push(t('paste.nothingToAdd'));
  return {
    title,
    files: review.files,
    notes,
    addLabel: count === 0 ? t('paste.addNone') : tp('paste.add', count),
    canAdd: count > 0 && !state.adding && !state.refused,
  };
}

export function MediaPasteDialog(props: {
  destination: PasteDestination;
  pasted: Pasted;
  /** Prepares the list (`prepareReview`, `imageReview`); its reason shows if it fails. */
  prepare(pasted: Exclude<Pasted, { kind: 'reading' }>): Promise<Review>;
  /** Add's checks and the queue (M1.5). */
  add: AddDeps;
  /** The files were queued: the dialog closes. */
  onAdded(): void;
  onCancel(): void;
}) {
  const { pasted, prepare } = props;
  const [state, setState] = useState<PasteDialogState>({
    kind: pasted.kind === 'reading' ? 'reading' : 'checking',
  });
  const [name, setName] = useState(pasted.kind === 'image' ? pasted.name : '');
  useEffect(() => {
    if (pasted.kind === 'reading') return setState({ kind: 'reading' });
    // The image has arrived in the open dialog: its suggested name goes in the field.
    if (pasted.kind === 'image') setName(pasted.name);
    setState({ kind: 'checking' });
    let open = true;
    prepare(pasted).then(
      (review) => open && setState({ kind: 'ready', review }),
      (error: unknown) =>
        open &&
        setState({
          kind: 'failed',
          message: t('paste.failed', {
            message: error instanceof Error ? error.message : String(error),
          }),
        }),
    );
    // A late answer after Cancel changes nothing.
    return () => {
      open = false;
    };
  }, [pasted, prepare]);

  const { add, onAdded } = props;
  // One per dialog, so Add pressed twice queues each file once.
  const addChecked = useMemo(() => addOnce((review) => addPasted(review, add)), [add]);
  const onAdd = async () => {
    if (state.kind !== 'ready') return;
    // An image goes under the name typed, made usable.
    const review = state.review.image ? namedReview(state.review, name) : state.review;
    if (!review) return;
    setState({ ...state, adding: true, note: undefined });
    try {
      const outcome = await addChecked(review);
      if (!outcome) return;
      if (outcome.kind === 'queued') return onAdded();
      setState(
        outcome.kind === 'changed'
          ? { kind: 'ready', review: outcome.review, note: t('paste.changed') }
          : { kind: 'ready', review: state.review, note: outcome.reason, refused: true },
      );
    } catch (error) {
      setState({ ...state, adding: false, note: String(error) });
    }
  };

  const view = pasteDialogView(props.destination, state, name);
  const image = pasted.kind === 'image' ? pasted.image : null;
  return (
    <Dialog
      title={view.title}
      onClose={props.onCancel}
      actions={
        <>
          <button className="btn" onClick={props.onCancel} autoFocus>
            {t('common.cancel')}
          </button>
          <button className="btn btn-primary" disabled={!view.canAdd} onClick={() => void onAdd()}>
            {view.addLabel}
          </button>
        </>
      }
    >
      {image ? (
        <PastedImage
          image={image}
          name={name}
          onName={setName}
          problem={view.files[0]?.problem ?? null}
        />
      ) : (
        view.files.length > 0 && (
          <ul className="flex flex-col gap-2">
            {view.files.map((file, index) => (
              <PastedRow key={index} file={file} />
            ))}
          </ul>
        )
      )}
      {view.notes.map((note) => (
        <p key={note} className={view.files.length > 0 || image ? 'mt-3' : undefined} role="status">
          {note}
        </p>
      ))}
    </Dialog>
  );
}

/** The pasted image, its sizes, why it cannot be added if so, and its name (C9). */
function PastedImage(props: {
  image: SavedImage;
  name: string;
  onName(name: string): void;
  problem: string | null;
}) {
  const { image } = props;
  return (
    <div className="flex flex-col gap-3">
      <img
        src={native.pastedImageUrl(image.path)}
        alt=""
        className="max-h-48 max-w-full self-start rounded border border-slate-700 bg-slate-800 object-contain"
      />
      <p className="text-xs text-slate-400">
        {t('paste.imageSize', { width: image.width, height: image.height })} ·{' '}
        {diskSize(image.bytes)}
      </p>
      {props.problem && <p className="text-sm text-slate-400">{props.problem}</p>}
      <label className="block">
        <span className="label">{t('paste.imageNameLabel')}</span>
        <input
          className="field"
          value={props.name}
          spellCheck={false}
          onChange={(event) => props.onName(event.target.value)}
        />
      </label>
    </div>
  );
}

function PastedRow({ file }: { file: ReviewFile }) {
  const refused = file.problem !== null;
  return (
    <li className={`flex items-start gap-2 ${refused ? 'text-slate-500' : 'text-slate-200'}`}>
      {file.kind ? (
        <Icon name={file.kind} className="mt-0.5 h-4 w-4 shrink-0" />
      ) : (
        <span className="h-4 w-4 shrink-0" aria-hidden />
      )}
      <span className="min-w-0 flex-1">
        {/* Long names wrap: their ends often tell versions apart (C4). */}
        <span className="block break-words">{file.name}</span>
        {file.problem && <span className="block text-xs">{file.problem}</span>}
      </span>
      {file.bytes !== null && file.bytes > 0 && (
        <span className="shrink-0 text-xs whitespace-nowrap text-slate-400">
          {diskSize(file.bytes)}
        </span>
      )}
    </li>
  );
}
