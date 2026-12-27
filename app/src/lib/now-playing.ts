import { setAudioModeAsync } from 'expo-audio';

let stopCurrent: (() => void) | null = null;

/** Only one sound at a time: starting one player pauses the one before it. */
export function takeOver(stop: () => void) {
  if (stopCurrent !== stop) stopCurrent?.();
  stopCurrent = stop;
}

export function release(stop: () => void) {
  if (stopCurrent === stop) stopCurrent = null;
}

/** Plays in silent mode and with the screen off. Lock-screen controls need `doNotMix`. */
export function prepareAudio() {
  setAudioModeAsync({ playsInSilentMode: true, shouldPlayInBackground: true, interruptionMode: 'doNotMix' }).catch(() => {});
}
