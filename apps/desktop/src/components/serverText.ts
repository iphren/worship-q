import type { MessageKey } from '@worship-q/i18n/desktop';
import type { ConnectedDevice } from '@worship-q/protocol';

/**
 * The text that names the server in use: the church's, or, for a workspace without one, the
 * public server.
 */

/** How a device in the connected-devices list is connected. */
export function connectionKey(
  connection: ConnectedDevice['connection'],
  isPublic: boolean,
): MessageKey {
  if (connection === 'lan') return 'church.viaLan';
  return isPublic ? 'devices.viaPublic' : 'church.viaRelay';
}

/**
 * What stands in for the connected-devices list, or null when it can be shown. The
 * coordinator keeps the list, so it has it with no internet too (native apps M3.2).
 */
export function devicesNotice(
  role: string | null,
  relayConnected: boolean,
  isPublic: boolean,
): MessageKey | null {
  if (role === 'coordinator' || (role && relayConnected)) return null;
  return isPublic ? 'remote.joiningPublic' : 'church.remoteConnecting';
}

/** Why a passage could not be fetched with no connection. */
export function bibleOfflineKey(isPublic: boolean): MessageKey {
  return isPublic ? 'bible.publicOffline' : 'bible.offline';
}

/** Said when the server offers no Bible. */
export function bibleNotOfferedKey(isPublic: boolean): MessageKey {
  return isPublic ? 'bible.publicNotOffered' : 'bible.notOfferedAny';
}
