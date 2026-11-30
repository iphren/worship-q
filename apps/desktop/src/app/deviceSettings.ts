/**
 * Settings that belong to this computer rather than to a workspace, so they are kept outside
 * the workspace databases: in the web view's storage, which survives restarts and switching
 * workspaces (plan M3.1).
 */

import { parsePreference, type LanguagePreference } from '@worship-q/i18n/desktop';
import {
  PREVIEW_CORNERS,
  PREVIEW_SIZES,
  type PreviewCorner,
  type PreviewSize,
} from '../lib/hoverPreview';

/** An audio device chosen on this computer, kept by its id and its name (U24). */
export interface AudioDevice {
  id: string;
  name: string;
}

export interface DeviceSettings {
  /** A viewer only shows the presentation; it never starts or coordinates one (spec §7). */
  viewerMode: boolean;
  /** A viewer shows only the previews, with the rest of the app covered. */
  simpleView: boolean;
  /**
   * Left and Right step through the slides and Up and Down move between items, the other way
   * round from the default, which comes from the app the operators used before.
   */
  swapArrows: boolean;
  /**
   * The Present page's slides: items as columns side by side (the default), or stacked down
   * the page as before. A narrow window stacks them either way.
   */
  presentLayout: 'vertical' | 'horizontal';
  /** The corner of the Present page the hover preview was last left in. */
  previewCorner: PreviewCorner;
  /** How big the hover preview is. */
  previewSize: PreviewSize;
  /** Where video items' sound plays; null for the system default (U24). */
  audioOutput: AudioDevice | null;
  /** The source for live audio broadcast; null for the system default. */
  audioInput: AudioDevice | null;
  /** Where **Listen** plays live audio (A11); null for the system default. */
  audioMonitor: AudioDevice | null;
  /** The interface language: `auto` follows the computer's (translation plan T2). */
  language: LanguagePreference;
}

const KEY = 'wq.device';
const DEFAULTS: DeviceSettings = {
  viewerMode: false,
  simpleView: false,
  swapArrows: false,
  presentLayout: 'horizontal',
  previewCorner: 'top-left',
  previewSize: 'medium',
  audioOutput: null,
  audioInput: null,
  audioMonitor: null,
  language: 'auto',
};

function audioDevice(value: unknown): AudioDevice | null {
  const device = value as Partial<AudioDevice> | null | undefined;
  return typeof device?.id === 'string' && device.id && typeof device.name === 'string'
    ? { id: device.id, name: device.name }
    : null;
}

/** A media device as the webview lists it. */
export interface ListedDevice {
  deviceId: string;
  label: string;
  kind: string;
}

/**
 * The devices of a kind a picker offers: real devices with an id, without the `default` and
 * `communications` entries, whose labels are localised and which **System default** covers
 * (M0.3).
 */
export function pickableDevices(
  devices: readonly ListedDevice[],
  kind: 'audiooutput' | 'audioinput',
): AudioDevice[] {
  return devices
    .filter(
      (device) =>
        device.kind === kind &&
        device.deviceId !== '' &&
        device.deviceId !== 'default' &&
        device.deviceId !== 'communications',
    )
    .map((device) => ({ id: device.deviceId, name: device.label }));
}

/**
 * The chosen device among those listed now: by its id, else by its name, as ids may change
 * between runs (M0.3). Null when it is not connected, so the system default is used.
 */
export function findDevice(
  available: readonly AudioDevice[],
  chosen: AudioDevice | null,
): AudioDevice | null {
  if (!chosen) return null;
  return (
    available.find((device) => device.id === chosen.id) ??
    available.find((device) => device.name !== '' && device.name === chosen.name) ??
    null
  );
}

/**
 * Whether an input is the computer's own microphone (A16), from its label: it picks up the
 * room rather than the mixer, and on a Mac its sound cuts out when another app starts
 * playing (L2). Settings warns, and never blocks the switch.
 */
export function isBuiltInInput(label: string): boolean {
  const name = label.toLowerCase();
  if (/\busb\b|scarlett|interface|vb-cable|virtual|loopback|blackhole/.test(name)) return false;
  return (
    /macbook (pro|air)? ?microphone|imac microphone|mac (mini|studio) microphone|built-in microphone/.test(
      name,
    ) || /microphone array|internal microphone|built-in mic|integrated microphone/.test(name)
  );
}

export interface SettingsStorage {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
}

export function createDeviceSettings(storage: () => SettingsStorage | null) {
  return {
    get(): DeviceSettings {
      try {
        const raw = storage()?.getItem(KEY);
        const parsed = raw ? (JSON.parse(raw) as Partial<DeviceSettings>) : {};
        return {
          viewerMode: parsed.viewerMode === true,
          simpleView: parsed.simpleView === true,
          swapArrows: parsed.swapArrows === true,
          // Saved before the setting existed, or anything unknown: the default.
          presentLayout: parsed.presentLayout === 'vertical' ? 'vertical' : 'horizontal',
          previewCorner:
            PREVIEW_CORNERS.find((corner) => corner === parsed.previewCorner) ??
            DEFAULTS.previewCorner,
          previewSize:
            PREVIEW_SIZES.find((size) => size === parsed.previewSize) ?? DEFAULTS.previewSize,
          audioOutput: audioDevice(parsed.audioOutput),
          audioInput: audioDevice(parsed.audioInput),
          audioMonitor: audioDevice(parsed.audioMonitor),
          language: parsePreference(parsed.language),
        };
      } catch {
        return { ...DEFAULTS };
      }
    },
    set(patch: Partial<DeviceSettings>): DeviceSettings {
      const next = { ...this.get(), ...patch };
      try {
        storage()?.setItem(KEY, JSON.stringify(next));
      } catch {
        // Storage unavailable: the setting lasts while the app is open.
      }
      return next;
    },
  };
}

/** The storage key, for windows that follow changes made in another (the slideshow). */
export const DEVICE_SETTINGS_KEY = KEY;

export const deviceSettings = createDeviceSettings(() =>
  typeof localStorage === 'undefined' ? null : localStorage,
);
