/**
 * A small button on the Present page that shows one of this computer's audio devices and
 * changes it, without a trip to Settings: the same choices, saved and applied the same way.
 */
import { t } from '@worship-q/i18n/desktop';
import { useEffect, useState } from 'react';
import {
  chooseAudioDevice,
  listAudioDevices,
  resolveAudioDevice,
  type AudioDeviceKey,
} from '../app/audioDevices';
import { useApp } from '../app/context';
import { deviceSettings, type AudioDevice } from '../app/deviceSettings';
import { Icon } from './Icon';
import { Menu, type MenuItem } from './Menu';

const LABEL = {
  audioOutput: 'audio.output',
  audioInput: 'audio.input',
  audioMonitor: 'audio.monitor',
} as const satisfies Record<AudioDeviceKey, string>;

/**
 * The menu's items: **System default**, then the devices, the choice in use marked. A chosen
 * device that is not connected stays listed, with what happens meanwhile. `available` is
 * undefined until the devices are listed.
 */
export function audioDeviceItems(
  key: AudioDeviceKey,
  available: readonly AudioDevice[] | undefined,
  chosen: AudioDevice | null,
  choose: (device: AudioDevice | null) => void,
): MenuItem[] {
  const { found, missing } = resolveAudioDevice(key, available, chosen);
  const selected = t('audio.selected');
  const items: MenuItem[] = [
    {
      key: 'default',
      label: t('audio.systemDefault'),
      current: chosen ? null : selected,
      onSelect: () => choose(null),
    },
  ];
  if (chosen && missing) {
    const name = chosen.name || t('audio.unnamed');
    items.push({
      key: 'missing',
      label: name,
      // A broadcast waits for its input; the others play on the system default meanwhile.
      disabled: key === 'audioInput' ? t('audio.notConnected') : t('audio.missing', { name }),
      onSelect: () => undefined,
    });
  }
  for (const device of available ?? (chosen ? [chosen] : [])) {
    items.push({
      key: `device:${device.id}`,
      label: device.name || t('audio.unnamed'),
      current: device.id === found?.id ? selected : null,
      onSelect: () => choose(device),
    });
  }
  if (available?.length === 0) {
    items.push({
      key: 'none',
      label: t('audio.noneFound'),
      disabled: key === 'audioInput' ? t('audio.status.waitingDefault') : t('audio.noDevices'),
      onSelect: () => undefined,
    });
  }
  return items;
}

export function AudioDeviceButton(props: {
  kind: AudioDeviceKey;
  /** Where the button sits in its row. */
  className?: string;
  buttonClassName?: string;
  iconClassName?: string;
}) {
  const { kind } = props;
  const { cloud } = useApp();
  const [chosen, setChosen] = useState(() => deviceSettings.get()[kind]);
  const [open, setOpen] = useState(false);
  const [available, setAvailable] = useState<AudioDevice[] | undefined>(undefined);

  // Listed only while the menu is open: listing may have to open the microphone, which makes
  // a Mac's sound hiccup (see `listAudioDevices`).
  useEffect(() => {
    if (!open) return;
    let newest = 0;
    const list = () => {
      const request = ++newest;
      void listAudioDevices().then((listed) => {
        if (request !== newest) return;
        setAvailable(kind === 'audioInput' ? listed.inputs : listed.outputs);
      });
    };
    list();
    navigator.mediaDevices?.addEventListener('devicechange', list);
    return () => {
      newest = -1;
      navigator.mediaDevices?.removeEventListener('devicechange', list);
    };
  }, [open, kind]);

  return (
    <Menu
      className={`inline-flex shrink-0 ${props.className ?? ''}`}
      buttonClassName={props.buttonClassName ?? 'btn btn-sm'}
      label={t('audio.deviceButton', {
        label: t(LABEL[kind]),
        device: chosen ? chosen.name || t('audio.unnamed') : t('audio.systemDefault'),
      })}
      trigger={
        <Icon
          name={kind === 'audioInput' ? 'microphone' : 'speaker'}
          className={props.iconClassName ?? 'h-4 w-4'}
        />
      }
      items={audioDeviceItems(kind, available, chosen, (device) =>
        setChosen(chooseAudioDevice(cloud, kind, device)[kind]),
      )}
      onOpenChange={(now) => {
        setOpen(now);
        // Read and listed afresh each time, never shown from an earlier opening.
        if (now) setChosen(deviceSettings.get()[kind]);
        else setAvailable(undefined);
      }}
    />
  );
}
