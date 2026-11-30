import { t } from '@worship-q/i18n/desktop';
import { useSyncExternalStore } from 'react';
import { useApp } from '../app/context';
import { needsAllowing } from '../app/firewall';

/**
 * Says when the Windows firewall keeps phones and other computers on this network from this
 * computer, with the button that allows it on every network type (native apps M3.4). Nothing
 * elsewhere, or once allowed. With `banner`, it runs across the top of the main window.
 */
export function FirewallWarning(props: { banner?: boolean }) {
  const { cloud } = useApp();
  const firewall = cloud.firewall;
  const status = useSyncExternalStore(firewall.subscribe, () => firewall.status);
  const allowState = useSyncExternalStore(firewall.subscribe, () => firewall.allowState);
  if (!needsAllowing(status)) return null;
  return (
    <div
      className={`notice flex-wrap border-amber-500 text-amber-100 ${
        props.banner ? 'm-0 rounded-none border-x-0 border-t-0 bg-amber-900/40' : 'bg-amber-900/30'
      }`}
    >
      {/* Wide enough that the button goes below it rather than squeezing it. */}
      <p className="min-w-64 flex-1">
        {t(status?.coverage === 'blocked' ? 'firewall.blocked' : 'firewall.notAllowed')}
      </p>
      <div className="flex flex-wrap items-center gap-3">
        <button
          className="btn btn-sm"
          disabled={allowState === 'allowing'}
          onClick={() => void firewall.allow()}
        >
          {allowState === 'allowing' ? t('firewall.allowing') : t('firewall.allow')}
        </button>
        {allowState === 'refused' && (
          <span className="text-xs text-amber-200">{t('firewall.refused')}</span>
        )}
        {allowState === 'failed' && (
          <span className="text-xs text-amber-200">{t('firewall.failed')}</span>
        )}
      </div>
    </div>
  );
}
