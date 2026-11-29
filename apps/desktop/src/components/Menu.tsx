import {
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
  type CSSProperties,
  type ReactNode,
} from 'react';
import { createPortal } from 'react-dom';
import { Icon } from './Icon';

export interface MenuItem {
  key: string;
  label: string;
  /** Drawn before the label, as an item's kind badge. */
  badge?: ReactNode;
  onSelect(): void;
  /** Why it cannot be used now; shown disabled with this as its hint. */
  disabled?: string | null;
  danger?: boolean;
  /** Set apart from the items before it. */
  separated?: boolean;
  /** The current choice, marked with this text and not selectable. */
  current?: string | null;
  /** Makes it a checkbox, ticked when true; selecting it toggles it and keeps the menu open. */
  checked?: boolean;
}

/**
 * A **⋯** button opening a small menu (U27). It opens on a click and with Enter or Space,
 * moves with the arrow keys, and closes with Escape or a click outside. Near the bottom of
 * the window it opens upwards. It is drawn over the whole window, so a scrolling list cannot
 * hide it; scrolling or resizing closes it. Its items may change while it is open, as when a
 * list loads late: it is placed again, and the focus stays on the same item.
 */
export function Menu(props: {
  label: string;
  items: readonly MenuItem[];
  trigger?: ReactNode;
  /** Replaces the trigger's own look, as for the right end of a split button. */
  buttonClassName?: string;
  className?: string;
  disabled?: boolean;
  /** Called when it opens, and when it closes in any way. */
  onOpenChange?: (open: boolean) => void;
}) {
  const [open, setOpen] = useState(false);
  const [place, setPlace] = useState<CSSProperties>({ visibility: 'hidden' });
  const [active, setActive] = useState(0);
  const root = useRef<HTMLSpanElement>(null);
  const button = useRef<HTMLButtonElement>(null);
  const list = useRef<HTMLUListElement>(null);
  const enabled = props.items
    .map((item, index) => (item.disabled || item.current ? -1 : index))
    .filter((index) => index >= 0);
  /** Changes with the items' order, height and which can be selected. */
  const shape = JSON.stringify(
    props.items.map((item) => [item.key, item.disabled ?? null, !!item.current]),
  );
  /** The item the focus was last on, to find it again when the items change. */
  const activeKey = useRef<string | null>(null);
  const onOpenChange = useRef(props.onOpenChange);
  onOpenChange.current = props.onOpenChange;

  useEffect(() => {
    if (!open) return;
    onOpenChange.current?.(true);
    return () => onOpenChange.current?.(false);
  }, [open]);

  useEffect(() => {
    if (!open) return;
    const outside = (event: PointerEvent) => {
      const target = event.target as Node;
      if (!root.current?.contains(target) && !list.current?.contains(target)) setOpen(false);
    };
    const away = (event: Event) => {
      if (!list.current?.contains(event.target as Node)) setOpen(false);
    };
    window.addEventListener('pointerdown', outside, true);
    window.addEventListener('scroll', away, true);
    window.addEventListener('resize', away);
    return () => {
      window.removeEventListener('pointerdown', outside, true);
      window.removeEventListener('scroll', away, true);
      window.removeEventListener('resize', away);
    };
  }, [open]);

  useLayoutEffect(() => {
    if (!open) {
      setPlace({ visibility: 'hidden' });
      return;
    }
    if (!list.current || !button.current) return;
    const box = button.current.getBoundingClientRect();
    const margin = 8;
    const gap = 4;
    // The whole box, borders included, as `maxHeight` counts them too; its content's height,
    // as the box may already be held to an earlier `maxHeight`.
    const { scrollHeight, offsetHeight, clientHeight, offsetWidth } = list.current;
    const height = scrollHeight + offsetHeight - clientHeight;
    const below = window.innerHeight - box.bottom - margin - gap;
    const above = box.top - margin - gap;
    const upwards = height > below && above > below;
    setPlace({
      // In line with the button's right end, unless that would put its left end out of view.
      right: Math.max(
        margin,
        Math.min(window.innerWidth - box.right, window.innerWidth - margin - offsetWidth),
      ),
      maxHeight: Math.max(0, upwards ? above : below),
      ...(upwards ? { bottom: window.innerHeight - box.top + gap } : { top: box.bottom + gap }),
    });
  }, [open, shape]);

  // When the items change, the focus follows its item, or goes to the first that can be used.
  useLayoutEffect(() => {
    if (!open) {
      activeKey.current = null;
      return;
    }
    const same = props.items.findIndex((item) => item.key === activeKey.current);
    const at = same >= 0 ? same : active;
    const next = enabled.includes(at) ? at : (enabled[0] ?? 0);
    if (next !== active) setActive(next);
    // Only for a change of items: a move between them sets `active` itself.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, shape]);

  useLayoutEffect(() => {
    if (!open || !list.current) return;
    activeKey.current = props.items[active]?.key ?? null;
    const items = list.current.querySelectorAll<HTMLButtonElement>(
      '[role="menuitem"], [role="menuitemcheckbox"]',
    );
    const item = items[active];
    // With nothing to select yet, the menu itself takes the keys, so they move no slides.
    if (item && !item.disabled) item.focus({ preventScroll: true });
    else list.current.focus({ preventScroll: true });
    // The items only matter here when their shape changes.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, active, place, shape]);

  const close = () => {
    setOpen(false);
    button.current?.focus({ preventScroll: true });
  };
  const move = (by: 1 | -1) => {
    if (enabled.length === 0) return;
    const at = enabled.indexOf(active);
    setActive(enabled[(at + by + enabled.length) % enabled.length]!);
  };

  return (
    <span ref={root} className={`relative ${props.className ?? ''}`}>
      <button
        ref={button}
        type="button"
        className={props.buttonClassName ?? 'btn btn-ghost btn-sm'}
        disabled={props.disabled}
        aria-haspopup="menu"
        aria-expanded={open}
        aria-label={props.label}
        title={props.label}
        onClick={(event) => {
          event.stopPropagation();
          setActive(enabled[0] ?? 0);
          setOpen((value) => !value);
        }}
        onKeyDown={(event) => {
          if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
            event.preventDefault();
            setActive(event.key === 'ArrowDown' ? (enabled[0] ?? 0) : (enabled.at(-1) ?? 0));
            setOpen(true);
          }
        }}
      >
        {props.trigger ?? <Icon name="more" className="h-4 w-4" />}
      </button>
      {open &&
        createPortal(
          <ul
            ref={list}
            role="menu"
            tabIndex={-1}
            aria-label={props.label}
            style={place}
            className="fixed z-50 w-max max-w-sm min-w-48 overflow-y-auto rounded-md border border-slate-600 bg-slate-800 py-1 shadow-xl shadow-black/50 focus:outline-none"
            onKeyDown={(event) => {
              // The run sheet's own keys must not act while the menu is open.
              event.stopPropagation();
              if (event.key === 'Escape') {
                event.preventDefault();
                close();
              } else if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
                event.preventDefault();
                move(event.key === 'ArrowDown' ? 1 : -1);
              } else if (event.key === 'Tab') {
                setOpen(false);
              }
            }}
          >
            {props.items.map((item, index) => (
              <li
                key={item.key}
                role="none"
                className={item.separated ? 'mt-1 border-t border-slate-700 pt-1' : undefined}
              >
                <button
                  type="button"
                  role={item.checked === undefined ? 'menuitem' : 'menuitemcheckbox'}
                  aria-checked={item.checked}
                  tabIndex={index === active ? 0 : -1}
                  disabled={!!item.disabled || !!item.current}
                  title={item.disabled ?? undefined}
                  className={`flex w-full items-baseline gap-3 px-3 py-1.5 text-left text-sm ${
                    item.current
                      ? 'cursor-default'
                      : 'disabled:cursor-not-allowed disabled:text-slate-500'
                  } ${
                    item.danger ? 'text-rose-300' : 'text-slate-100'
                  } enabled:hover:bg-slate-700 focus:bg-slate-700 focus:outline-none`}
                  onClick={(event) => {
                    event.stopPropagation();
                    // A checkbox stays open, so its new state can be seen.
                    if (item.checked === undefined) setOpen(false);
                    item.onSelect();
                  }}
                >
                  {item.checked !== undefined && (
                    <span
                      aria-hidden
                      className={`-mr-1 flex h-4 w-4 shrink-0 items-center justify-center self-center rounded-[3px] border ${
                        item.checked ? 'border-sky-500 bg-sky-500' : 'border-slate-500 bg-slate-900'
                      }`}
                    >
                      {item.checked && (
                        <svg viewBox="0 0 16 16" className="h-3 w-3 text-white" fill="none">
                          <path
                            d="M3.5 8.5l3 3 6-7"
                            stroke="currentColor"
                            strokeWidth="2"
                            strokeLinecap="round"
                            strokeLinejoin="round"
                          />
                        </svg>
                      )}
                    </span>
                  )}
                  <span className="min-w-0 flex-1">
                    <span className="block truncate">
                      {item.badge}
                      {item.label}
                    </span>
                    {item.disabled && (
                      <span className="block text-[11px] text-slate-500">{item.disabled}</span>
                    )}
                  </span>
                  {item.current && (
                    <span className="shrink-0 text-xs font-medium text-emerald-400">
                      {item.current}
                    </span>
                  )}
                </button>
              </li>
            ))}
          </ul>,
          document.body,
        )}
    </span>
  );
}
