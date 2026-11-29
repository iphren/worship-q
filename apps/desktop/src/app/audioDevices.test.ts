import { beforeEach, describe, expect, it, vi } from 'vitest';

const emitTo = vi.hoisted(() => vi.fn(async () => undefined));
vi.mock('@tauri-apps/api/event', () => ({ emitTo, listen: vi.fn() }));

import { chooseAudioDevice, resolveAudioDevice, type AudioDeviceKey } from './audioDevices';
import { deviceSettings } from './deviceSettings';
import { AUDIO_OUTPUT_EVENT, OUTPUT_WINDOW } from './output';

const KEYS: AudioDeviceKey[] = ['audioOutput', 'audioInput', 'audioMonitor'];
const hall = { id: 'hall', name: 'Hall' };

describe('finding the saved device', () => {
  it('finds it by id, then by name, for every kind', () => {
    for (const key of KEYS) {
      expect(resolveAudioDevice(key, [{ id: 'hall', name: 'Renamed' }], hall)).toEqual({
        found: { id: 'hall', name: 'Renamed' },
        missing: false,
      });
      expect(resolveAudioDevice(key, [{ id: 'new', name: 'Hall' }], hall)).toEqual({
        found: { id: 'new', name: 'Hall' },
        missing: false,
      });
      expect(resolveAudioDevice(key, [], hall)).toEqual({ found: null, missing: true });
    }
  });

  it('finds only an input on another USB port', () => {
    const saved = { id: 'old', name: 'Microphone (2- Scarlett)' };
    const moved = { id: 'new', name: 'Microphone (3- Scarlett)' };
    expect(resolveAudioDevice('audioInput', [moved], saved).found).toEqual(moved);
    expect(resolveAudioDevice('audioOutput', [moved], saved).missing).toBe(true);
    expect(resolveAudioDevice('audioMonitor', [moved], saved).missing).toBe(true);
  });

  it('misses nothing before the devices are listed, or on the system default', () => {
    expect(resolveAudioDevice('audioOutput', undefined, hall)).toEqual({
      found: hall,
      missing: false,
    });
    expect(resolveAudioDevice('audioOutput', [], null)).toEqual({ found: null, missing: false });
  });
});

describe('choosing a device', () => {
  beforeEach(() => {
    const stored = new Map<string, string>();
    vi.stubGlobal('localStorage', {
      getItem: (key: string) => stored.get(key) ?? null,
      setItem: (key: string, value: string) => void stored.set(key, value),
    });
    emitTo.mockClear();
    return () => vi.unstubAllGlobals();
  });

  it.each(KEYS)('saves and applies only %s, and the system default as null', (key) => {
    const inputChosen = vi.fn();
    const monitorChanged = vi.fn(async () => undefined);
    const users = { audio: { inputChosen }, listen: { monitorChanged } };
    const before = deviceSettings.get();
    for (const [index, device] of [hall, null].entries()) {
      expect(chooseAudioDevice(users, key, device)).toEqual({ ...before, [key]: device });
      expect(deviceSettings.get()).toEqual({ ...before, [key]: device });
      const times = (applied: AudioDeviceKey) => (applied === key ? index + 1 : 0);
      expect(emitTo).toHaveBeenCalledTimes(times('audioOutput'));
      expect(inputChosen).toHaveBeenCalledTimes(times('audioInput'));
      expect(monitorChanged).toHaveBeenCalledTimes(times('audioMonitor'));
      if (key === 'audioInput') expect(inputChosen).toHaveBeenLastCalledWith(device);
      if (key === 'audioOutput')
        expect(emitTo).toHaveBeenLastCalledWith(OUTPUT_WINDOW, AUDIO_OUTPUT_EVENT);
    }
  });
});
