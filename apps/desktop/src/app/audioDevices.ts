/**
 * This computer's audio devices: listing them, finding a saved choice among them, and changing
 * it, for Settings and the device buttons on the Present page.
 */
import { emitTo } from '@tauri-apps/api/event';
import { findInput } from '@worship-q/audio';
import type { AudioListen } from './audioListen';
import type { AudioShare } from './audioShare';
import {
  deviceSettings,
  findDevice,
  pickableDevices,
  type AudioDevice,
  type DeviceSettings,
} from './deviceSettings';
import { AUDIO_OUTPUT_EVENT, OUTPUT_WINDOW } from './output';

/** Where video sound plays, the broadcast's input, and where **Listen** plays. */
export type AudioDeviceKey = 'audioOutput' | 'audioInput' | 'audioMonitor';

export interface ListedAudio {
  outputs: AudioDevice[];
  inputs: AudioDevice[];
  /** What **System default** is for inputs now, as the system names it. */
  defaultInput: string | null;
}

/**
 * Lists this computer's audio devices with their names. Names and usable ids need microphone
 * permission, so, while they cannot be read yet, it is asked for, and the track stopped at
 * once (M0.3). Opening the microphone makes a Mac's sound hiccup, which stalls a video
 * playing on the slideshow, so it is opened only when needed (see `unlockAudioDeviceNames`).
 * A computer with no audio input lists none on Windows. Asking in the main window while it
 * listens or broadcasts changes nothing there (L6, W3).
 */
export async function listAudioDevices(): Promise<ListedAudio> {
  const media = navigator.mediaDevices;
  if (!media) return { outputs: [], inputs: [], defaultInput: null };
  let devices = await media.enumerateDevices().catch(() => []);
  if (!devices.some((device) => device.label)) {
    try {
      const stream = await media.getUserMedia({ audio: true });
      for (const track of stream.getTracks()) track.stop();
    } catch {
      // Without permission, or with no input, the list has no names; it is still read.
    }
    devices = await media.enumerateDevices().catch(() => []);
  }
  const fallback = devices.find((d) => d.kind === 'audioinput' && d.deviceId === 'default');
  const inputs = pickableDevices(devices, 'audioinput');
  return {
    outputs: pickableDevices(devices, 'audiooutput'),
    inputs,
    defaultInput: fallback?.label ?? inputs[0]?.name ?? null,
  };
}

/**
 * Makes the audio device names readable in this window on launch, before any video plays,
 * so listing them later, in Settings or a device menu, need not open the microphone during a
 * service. Done only when the permission was already given: it never asks.
 */
export async function unlockAudioDeviceNames(): Promise<void> {
  try {
    const status = await navigator.permissions?.query({ name: 'microphone' as PermissionName });
    if (status?.state === 'granted') await listAudioDevices();
  } catch {
    // A webview that cannot tell leaves it to the first listing.
  }
}

/**
 * The saved choice among the devices listed now, and whether it is missing from them. Before
 * they are listed, the choice itself. The input is found as the broadcast finds it, also on
 * another USB port.
 */
export function resolveAudioDevice(
  key: AudioDeviceKey,
  available: readonly AudioDevice[] | undefined,
  chosen: AudioDevice | null,
): { found: AudioDevice | null; missing: boolean } {
  if (!chosen || !available) return { found: chosen, missing: false };
  const found = key === 'audioInput' ? findInput(available, chosen) : findDevice(available, chosen);
  return { found, missing: !found };
}

/** What a change of device is passed on to. */
export interface AudioDeviceUsers {
  audio: Pick<AudioShare, 'inputChosen'>;
  listen: Pick<AudioListen, 'monitorChanged'> | null | undefined;
}

/** Saves a device choice on this computer and applies it at once to what uses it. */
export function chooseAudioDevice(
  cloud: AudioDeviceUsers,
  key: AudioDeviceKey,
  device: AudioDevice | null,
): DeviceSettings {
  const saved = deviceSettings.set({ [key]: device });
  // An open slideshow switches at once, even mid-video; a storage event between windows
  // is not delivered reliably.
  if (key === 'audioOutput') void emitTo(OUTPUT_WINDOW, AUDIO_OUTPUT_EVENT).catch(() => undefined);
  // A broadcast takes the new input, the old one stopped only once it is in place (§3.5).
  if (key === 'audioInput') cloud.audio.inputChosen(device);
  // **Listen** moves to the new device and stays on (M3.5).
  if (key === 'audioMonitor') void cloud.listen?.monitorChanged();
  return saved;
}
