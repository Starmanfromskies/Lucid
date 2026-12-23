import { personalQuality, sharpHD, streamValues } from './streamQuality'
// Readable name for `pushToTalkKey`, for the call view and the Keybinds settings.
export { keyName } from './microphone'

// Voice, video and push-to-talk preferences saved on this PC. The settings page
// and an active call share this store, so a change in one reaches the other.
export const defaults = {
  input: '',
  output: '',
  inputVolume: 100,
  outputVolume: 100,
  micThreshold: 0,
  camera: '',
  background: '',
  denoise: true,
  noiseMode: 'rnnoise',
  enhancement: 'off',
  smartAudioUpload: true,
  pushToTalk: false,
  pushToTalkKey: 'ControlRight',
  ...streamValues(sharpHD),
  streamVersion: 1,
  systemAudio: false,
}
export type Preferences = typeof defaults
export const settingsKey = 'driftcall.av'

export function getPreferences(): Preferences {
  try {
    const { enhancePlayback, ...saved } = JSON.parse(localStorage.getItem(settingsKey) || '{}')
    // Keep an explicit opt-out from 1.0.18 when moving EQ to playback only.
    if (enhancePlayback === false) saved.enhancement = 'off'
    return {
      ...defaults,
      ...saved,
      noiseMode: saved.noiseMode ?? (saved.denoise === false ? 'off' : defaults.noiseMode),
      ...personalQuality(saved),
      streamVersion: defaults.streamVersion,
    }
  } catch {
    return { ...defaults }
  }
}

const listeners = new Set<(next: Preferences, previous: Preferences) => void>()

// Throws if Windows could not store the value. Listeners still receive the change.
export function savePreferences(next: Preferences) {
  const previous = getPreferences()
  let failure: unknown
  try {
    localStorage.setItem(settingsKey, JSON.stringify(next))
  } catch (e) {
    failure = e
  }
  for (const listener of listeners) listener(next, previous)
  if (failure) throw failure
}

export function subscribePreferences(listener: (next: Preferences, previous: Preferences) => void) {
  listeners.add(listener)
  return () => {
    listeners.delete(listener)
  }
}

export function localStreamQuality() {
  return streamValues(getPreferences())
}

export const talkKey = (prefs: Preferences) => prefs.pushToTalkKey || defaults.pushToTalkKey
