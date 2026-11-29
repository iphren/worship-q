import { describe, expect, it, vi } from 'vitest';
import type { AudioDeviceKey } from '../app/audioDevices';
import type { AudioDevice } from '../app/deviceSettings';
import { audioDeviceItems } from './AudioDeviceButton';

const hall = { id: 'hall', name: 'Hall' };
const desk = { id: 'desk', name: 'Desk' };

const items = (
  key: AudioDeviceKey,
  available: AudioDevice[] | undefined,
  chosen: AudioDevice | null,
) => audioDeviceItems(key, available, chosen, () => undefined);
const selected = (list: ReturnType<typeof items>) =>
  list.filter((item) => item.current).map((item) => item.label);

describe('the items of a device button', () => {
  it('puts the system default first and marks the one choice in use', () => {
    const onDefault = items('audioOutput', [hall, desk], null);
    expect(onDefault.map((item) => item.label)).toEqual(['System default', 'Hall', 'Desk']);
    expect(selected(onDefault)).toEqual(['System default']);
    expect(selected(items('audioOutput', [hall, desk], desk))).toEqual(['Desk']);
    // Found by name, with a new id.
    expect(selected(items('audioMonitor', [hall, desk], { ...desk, id: 'old' }))).toEqual(['Desk']);
  });

  it('chooses the device, or null for the system default', () => {
    const choose = vi.fn();
    const list = audioDeviceItems('audioInput', [hall, desk], hall, choose);
    list[2]!.onSelect();
    list[0]!.onSelect();
    expect(choose.mock.calls).toEqual([[desk], [null]]);
  });

  it('names a device without a name', () => {
    expect(items('audioOutput', [{ id: 'x', name: '' }], null)[1]!.label).toBe('Unnamed device');
  });

  it('shows the saved device, not as missing, until the devices are listed', () => {
    const list = items('audioInput', undefined, hall);
    expect(list.map((item) => item.label)).toEqual(['System default', 'Hall']);
    expect(selected(list)).toEqual(['Hall']);
    expect(list.some((item) => item.disabled)).toBe(false);
    expect(items('audioInput', undefined, null)).toHaveLength(1);
  });

  it('keeps a missing device listed, and the system default selectable', () => {
    for (const key of ['audioOutput', 'audioMonitor'] as const) {
      const list = items(key, [desk], hall);
      expect(list.map((item) => item.label)).toEqual(['System default', 'Hall', 'Desk']);
      expect(list[1]!.disabled).toMatch(/Hall.*system default is used/);
      expect(selected(list)).toEqual([]);
    }
  });

  it('never says a missing input is replaced by the system default', () => {
    expect(items('audioInput', [desk], hall)[1]!.disabled).toBe('Not connected');
    for (const item of items('audioInput', [], hall)) {
      expect(item.disabled ?? '').not.toMatch(/system default/i);
    }
  });

  it('says so when no devices are listed', () => {
    const last = items('audioOutput', [], null).at(-1)!;
    expect(last.label).toBe('No devices found');
    expect(last.disabled).toMatch(/On Windows/);
  });
});
