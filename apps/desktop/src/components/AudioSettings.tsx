import { findInput } from '@worship-q/audio';
import { useEffect, useRef, useState } from 'react';
import { useApp, useAudio } from '../app/context';
import {
  chooseAudioDevice,
  listAudioDevices,
  resolveAudioDevice,
  type AudioDeviceKey,
  type ListedAudio,
} from '../app/audioDevices';
import { deviceSettings, isBuiltInInput, type AudioDevice } from '../app/deviceSettings';
import { t } from '@worship-q/i18n/desktop';
import {
  broadcastAdvice,
  broadcastStatusText,
  broadcastTone,
  recordingNote,
  recordingStatusText,
} from './audioText';
import { useInputLevel } from './useInputLevel';

/**
 * This computer's audio devices (U24, A11): where video sound plays, where **Listen** plays,
 * and the input for live audio with its broadcast switch, level meter and status (M2.9).
 * **System default** comes first; every choice is kept on this computer only.
 */
export function AudioSettings() {
  const { cloud } = useApp();
  const [saved, setSaved] = useState(() => deviceSettings.get());
  const [devices, setDevices] = useState<ListedAudio | null>(null);
  useEffect(() => {
    let active = true;
    const list = () => void listAudioDevices().then((listed) => active && setDevices(listed));
    list();
    navigator.mediaDevices?.addEventListener('devicechange', list);
    return () => {
      active = false;
      navigator.mediaDevices?.removeEventListener('devicechange', list);
    };
  }, []);

  const choose = (key: AudioDeviceKey, device: AudioDevice | null) => {
    setSaved(chooseAudioDevice(cloud, key, device));
  };

  const picker = (key: AudioDeviceKey, label: string, available: AudioDevice[] | undefined) => {
    const chosen = saved[key];
    const { found, missing } = resolveAudioDevice(key, available, chosen);
    return (
      <label className="block">
        <span className="label">{label}</span>
        <select
          className="field"
          value={found?.id ?? (missing ? 'missing' : '')}
          onChange={(event) => {
            const id = event.target.value;
            if (id === 'missing') return;
            choose(key, available?.find((device) => device.id === id) ?? null);
          }}
        >
          <option value="">{t('audio.systemDefault')}</option>
          {missing && chosen && <option value="missing">{chosen.name || chosen.id}</option>}
          {available?.map((device) => (
            <option key={device.id} value={device.id}>
              {device.name || t('audio.unnamed')}
            </option>
          ))}
        </select>
        {missing && chosen && key !== 'audioInput' && (
          <span className="mt-1 block text-xs text-amber-300">
            {t('audio.missing', { name: chosen.name || chosen.id })}
          </span>
        )}
      </label>
    );
  };

  // The built-in microphone warning (A16), also for what **System default** resolves to.
  const inputLabel = saved.audioInput
    ? ((devices ? findInput(devices.inputs, saved.audioInput)?.name : null) ??
      saved.audioInput.name)
    : (devices?.defaultInput ?? '');
  const builtIn = !!inputLabel && isBuiltInInput(inputLabel);

  return (
    <div className="space-y-3">
      {picker('audioOutput', t('audio.output'), devices?.outputs)}
      <div>
        {picker('audioMonitor', t('audio.monitor'), devices?.outputs)}
        <p className="mt-1 text-xs text-slate-400">{t('audio.monitorHint')}</p>
      </div>
      <div>
        {picker('audioInput', t('audio.input'), devices?.inputs)}
        {builtIn && <p className="mt-1 text-xs text-amber-300">{t('audio.builtIn')}</p>}
      </div>
      {devices && devices.outputs.length === 0 && (
        <p className="text-xs text-slate-400">{t('audio.noDevices')}</p>
      )}
      <BroadcastSettings />
    </div>
  );
}

const TONE: Record<ReturnType<typeof broadcastTone>, string> = {
  live: 'bg-emerald-400',
  waiting: 'bg-amber-400',
  error: 'bg-red-500',
  off: 'bg-slate-500',
};

/** The broadcast switch, its status with what to do, and the level meter (M2.9). */
function BroadcastSettings() {
  const { cloud } = useApp();
  const shared = useAudio();
  const advice = broadcastAdvice(shared);
  const recordedNote = recordingNote(shared);
  const recordingStatus = recordingStatusText(shared);
  const elsewhere = !shared.local && shared.state ? shared.state.ownerName : null;
  return (
    <div className="space-y-2 border-t border-slate-700 pt-3 text-sm">
      <label className="flex items-start gap-3">
        <input
          type="checkbox"
          className="mt-1 h-4 w-4"
          checked={shared.switchOn}
          onChange={(event) => {
            cloud.audio.setSwitch(event.target.checked);
            // Phones listen through the public server when there is no church server (P5).
            if (event.target.checked && cloud.usesPublicServer) {
              void cloud.ensurePublic().catch(() => undefined);
            }
          }}
        />
        <span>
          <span className="block">{t('audio.broadcast')}</span>
          <span className="block text-xs text-slate-400">{t('audio.broadcastHint')}</span>
          {recordedNote && <span className="block text-xs text-slate-400">{recordedNote}</span>}
        </span>
      </label>
      {shared.takenOverBy ? (
        <p className="notice border-sky-600 bg-sky-900/30 text-sky-100">
          {t('audio.takenOver', { name: shared.takenOverBy })}
        </p>
      ) : (
        elsewhere && (
          <p className="text-xs text-slate-400">{t('audio.elsewhere', { name: elsewhere })}</p>
        )
      )}
      {shared.switchOn && (
        <>
          <p className="flex items-center gap-2">
            <span
              className={`inline-block h-2 w-2 shrink-0 rounded-full ${TONE[broadcastTone(shared)]}`}
              aria-hidden="true"
            />
            <span>{broadcastStatusText(shared)}</span>
          </p>
          {advice && <p className="text-xs text-slate-400">{advice}</p>}
          {recordingStatus && <p className="text-xs text-slate-400">{recordingStatus}</p>}
          {shared.pickFailed && <p className="text-xs text-amber-300">{t('audio.pickFailed')}</p>}
          <LevelMeter />
          {shared.sharingBlocked && (
            <p className="notice border-amber-500 bg-amber-900/30 text-amber-100">
              {t('audio.sharingBlocked')}
            </p>
          )}
          <p className="text-xs text-slate-400">{t('audio.keepAwake')}</p>
        </>
      )}
    </div>
  );
}

/**
 * The input's level while Settings is open: the bar is the average level, the tick the held
 * peak.
 */
function LevelMeter() {
  const barRef = useRef<HTMLDivElement>(null);
  const peakRef = useRef<HTMLDivElement>(null);
  useInputLevel(({ level, peak }) => {
    const bar = barRef.current;
    const peakMark = peakRef.current;
    if (!bar || !peakMark) return;
    bar.style.width = `${level * 100}%`;
    // Kept inside the bar: at full scale the tick would otherwise sit past the right edge.
    peakMark.style.left = `min(${peak * 100}%, calc(100% - 2px))`;
  });
  return (
    <div>
      <span className="label">{t('audio.level')}</span>
      <div
        className="relative h-2 overflow-hidden rounded bg-slate-800"
        role="meter"
        aria-label={t('audio.level')}
      >
        <div ref={barRef} className="h-full bg-emerald-500" style={{ width: '0%' }} />
        <div
          ref={peakRef}
          className="absolute top-0 h-full w-0.5 bg-slate-200"
          style={{ left: '0%' }}
        />
      </div>
    </div>
  );
}
