import { isIosWebPlatform } from '@/app-shell/platform/ios-web-platform'

export type SpeechPlatform = {
  /** The Orca desktop app: Electron ships no key for the browser vendor's recognition service. */
  electron: boolean
  ios: boolean
  /** Chrome on Android must not open the microphone beside SpeechRecognition. */
  android: boolean
}

export function speechPlatformFor(userAgent: string, maxTouchPoints: number): SpeechPlatform {
  return {
    electron: /\bElectron\//.test(userAgent),
    ios: isIosWebPlatform(userAgent, maxTouchPoints),
    android: /\bAndroid\b/.test(userAgent)
  }
}

export function currentSpeechPlatform(): SpeechPlatform {
  if (typeof navigator === 'undefined') {
    return { electron: false, ios: false, android: false }
  }
  return speechPlatformFor(navigator.userAgent, navigator.maxTouchPoints ?? 0)
}
