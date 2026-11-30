import { t } from '@worship-q/i18n/desktop';
import { describe, expect, it } from 'vitest';
import { bibleNotOfferedKey, bibleOfflineKey, connectionKey, devicesNotice } from './serverText';

describe('text that names the server (M3.7, G)', () => {
  it('never names a church server on a public-server workspace', () => {
    const keys = [
      connectionKey('relay', true),
      devicesNotice(null, false, true)!,
      bibleOfflineKey(true),
      bibleNotOfferedKey(true),
    ];
    for (const key of keys) expect(t(key), key).not.toMatch(/church|administrator/i);
  });

  it('still names the church server on a church workspace', () => {
    expect(connectionKey('relay', false)).toBe('church.viaRelay');
    expect(devicesNotice(null, false, false)).toBe('church.remoteConnecting');
    expect(bibleOfflineKey(false)).toBe('bible.offline');
    expect(bibleNotOfferedKey(false)).toBe('bible.notOfferedAny');
    expect(connectionKey('lan', false)).toBe('church.viaLan');
  });

  it('shows the coordinator its connected devices with no internet', () => {
    expect(devicesNotice('coordinator', false, true)).toBeNull();
    expect(devicesNotice('coordinator', false, false)).toBeNull();
    // A follower's list comes from the coordinator, so it may be out of date.
    expect(devicesNotice('follower', false, false)).toBe('church.remoteConnecting');
  });
});
